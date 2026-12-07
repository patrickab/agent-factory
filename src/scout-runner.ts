/**
 * `bun scout-runner.ts <scout dir>`: one scout's detached runner (`scouts.ts` spawns it).
 * - Waits while `SCOUT_LIMIT` scouts of its caller run, then runs the scout in a pi-slot at the snapshot of its caller's
 *   folder (`scoutSnapshotRef`, deleted on the way out; `withRoleSlot`, `runRoleChild`): read-only tools, a read-only `git` and the map tools (`role-settings.ts`)
 * - The brief is the first message itself (the host has no `@file` inlining); `prompt.md` keeps it for the record
 * - Every assistant message records the running usage totals: a killed scout's cost stays in its record
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compose, moduleMapInputs } from "./context-launcher.ts";
import { runRoleChild, withRoleSlot } from "./review.ts";
import {
  callerKey,
  FINAL_SCOUT_STATES,
  readScout,
  recordScoutState,
  recordScoutUsage,
  runningScouts,
  SCOUT_LIMIT,
  scoutLockPath,
  scoutSnapshotRef,
  scoutsDir,
  SCOUT_COMMIT_ENV,
  SCOUT_DIR_ENV,
  SCOUT_ID_ENV,
  SCOUT_STORE_ENV,
  ScoutOutput,
  type ScoutDeclaration,
} from "./scouts.ts";
import { git } from "./git.ts";
import { unlockFile, withLock } from "./lock.ts";
import { runCommand } from "./run.ts";
import { errorText } from "./util.ts";

const POLL_MS = 1_000;
const BRIEF_INSTRUCTION = "The text above is your brief as a scout: follow it and end with the report it describes.";

/** The scout's brief: the declaration's parts, filled with the map's listing, its paths, concern and numbered questions. */
export async function scoutBrief(declaration: ScoutDeclaration, root: string): Promise<string> {
  const questions = declaration.questions.map((question, index) => `${index + 1}. ${question}`).join("\n");
  const paths = `You write only to: ${declaration.writes.join(", ")}. Your folder holds your caller's folder as it is: commit ${declaration.commit} plus its uncommitted and new files; that commit is stamped on your facts for you.`;
  const { moduleMap, mapListing, staleArea } = await moduleMapInputs(root, { named: [], area: declaration.writes });
  const inputs = { moduleMap, mapListing, staleArea, paths, concern: declaration.concern, questions };
  return (await compose("scout", { root, ...inputs })).first;
}

async function finalState(dir: string): Promise<boolean> {
  return FINAL_SCOUT_STATES.includes((await readScout(dir)).fold.state);
}

/** Waits for a free slot of the caller (`SCOUT_LIMIT`), then records `running`. False when the scout ended meanwhile. */
async function takeSlot(dir: string, declaration: ScoutDeclaration): Promise<boolean> {
  const lock = join(scoutsDir(), callerKey(declaration.caller), "queue.lock");
  for (;;) {
    const taken = await withLock(lock, "the scout queue is busy", Infinity, async () => {
      if (await finalState(dir)) return false;
      if ((await runningScouts(declaration.caller)) >= SCOUT_LIMIT) return undefined;
      await recordScoutState(dir, "running");
      return true;
    });
    if (taken !== undefined) return taken;
    await Bun.sleep(POLL_MS);
  }
}

async function main(dir: string): Promise<void> {
  const { declaration } = await readScout(dir);
  let isStopping = false;
  process.on("SIGTERM", () => (isStopping = true));
  if (!(await takeSlot(dir, declaration))) return;

  const snapshot = await git(runCommand, declaration.repo, ["rev-parse", scoutSnapshotRef(declaration.id)]);
  const output = new ScoutOutput();
  const run = await withRoleSlot(
    { repo: declaration.repo, checkout: { commit: snapshot }, owner: { kind: "scout", id: declaration.id }, child: declaration.caller.kind !== "session", cancelled: () => isStopping },
    async (slot) => {
      const brief = await scoutBrief(declaration, slot.dir);
      await writeFile(join(dir, "prompt.md"), brief);
      return runRoleChild("scout", {
        slot,
        dir: join(dir, "session"),
        sessionId: crypto.randomUUID(),
        agentRole: "scout",
        agent: declaration.agent,
        rolePrompt: undefined,
        prompt: `${brief}\n\n${BRIEF_INSTRUCTION}`,
        values: { [SCOUT_DIR_ENV]: dir, [SCOUT_STORE_ENV]: declaration.store, [SCOUT_COMMIT_ENV]: declaration.commit, [SCOUT_ID_ENV]: declaration.id },
        log: (text) => console.error(text),
        cancelled: () => isStopping,
        onEvent: async (event) => {
          if (output.event(event)) await recordScoutUsage(dir, output.usage);
        },
      });
    },
  );
  if (await finalState(dir)) return;
  if (isStopping || run === null || run.end.kind === "cancelled") {
    await recordScoutState(dir, "cancelled");
    return;
  }
  if (run.end.kind !== "settled" || output.lastText === "") {
    await recordScoutState(dir, "failed", run.end.kind !== "settled" ? (run.end.error ?? `the scout's run ended ${run.end.kind}`) : "the scout ended without a report");
    return;
  }
  await writeFile(join(dir, "report.md"), `${output.lastText}\n`);
  await recordScoutState(dir, "done");
}

if (import.meta.main) {
  const dir = process.argv[2];
  const failed = await main(dir).then(
    () => false,
    async (error: unknown) => {
      console.error(`scout runner: ${errorText(error)}`);
      await recordScoutState(dir, "failed", errorText(error)).catch(() => undefined);
      return true;
    },
  );
  try {
    const { declaration } = await readScout(dir);
    // Deleting a ref that is already gone succeeds.
    await git(runCommand, declaration.repo, ["update-ref", "-d", scoutSnapshotRef(declaration.id)]);
  } finally {
    await unlockFile(scoutLockPath(dir));
  }
  process.exit(failed ? 1 : 0);
}
