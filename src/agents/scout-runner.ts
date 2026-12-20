/**
 * `bun scout-runner.ts <scout dir>`: one scout's detached runner (`scouts.ts` spawns it).
 * - Waits while `SCOUT_LIMIT` scouts of its caller run, then runs the scout in a pi-slot at the snapshot of its caller's
 *   folder (`scoutSnapshotRef`, deleted on the way out; `withRoleSlot`, `runRoleChild`): read-only tools, a read-only `git` and the map tools (`context-map.ts`)
 * - Its main runs through `runJob` (`base/job.ts`): a thrown error records `failed`, the snapshot ref is deleted, then the job module gives the lock up
 * - The brief is the first message itself (the host has no `@file` inlining); `prompt.md` keeps it for the record; the
 *   scout's fixed prompt is its system prompt (its role file, `roles/scout.role.md`)
 * - Its run facts carry its caller's wave (a task caller's: the task record's, null once the task is gone) and the
 *   declaration's plan
 * - `report.md` is the report plus a MEMORY section built from the written log (`writtenLog`), not from the model; the
 *   report is a thread's handoff `{ report }`, on Pi the model's last text
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compose } from "./context-launcher.ts";
import { deliveredUses, taskMap, type DeliveredOverview } from "./context-map.ts";
import { recordMapUse } from "./map-use.ts";
import { SCOUT_MEMORY_SECTION, SCOUT_REPORT_BUDGETS } from "./prompts.ts";
import { callerKey } from "./agent-runs.ts";
import { composedPrompt, runRoleChild, withRoleSlot, type ComposedPrompt } from "./role-child.ts";
import { FINAL_SCOUT_STATES } from "../answers.ts";
import {
  readScout,
  recordScoutState,
  runningScouts,
  SCOUT_LIMIT,
  scoutJob,
  scoutSnapshotRef,
  scoutsDir,
  SCOUT_COMMIT_ENV,
  SCOUT_DIR_ENV,
  SCOUT_ID_ENV,
  SCOUT_MAP_STORE_ENV,
  writtenLog,
  type ScoutDeclaration,
} from "./scouts.ts";
import { git } from "../base/git.ts";
import { runJob } from "../base/job.ts";
import { withLock } from "../base/lock.ts";
import { runCommand } from "../base/run.ts";
import { errorText, isRecord } from "../base/util.ts";
import type { PiEvent } from "../pool/pi-slot-host.ts";
import { saveDeadTaskWork } from "../task/merge.ts";
import { messageText } from "../task/state.ts";
import { readTask } from "../task/tasks.ts";

const POLL_MS = 1_000;

/** A map entry as the scout reads it: a directory or file path, the root by name. */
const mapEntryName = (path: string) => path || "(the root)";

/** The report of the scout's events: its last assistant text. */
class ScoutOutput {
  lastText = "";

  /** Reads one event of the scout's pi. */
  event(event: PiEvent): void {
    if (!isRecord(event) || event.type !== "message_end" || !isRecord(event.message) || event.message.role !== "assistant") return;
    const text = messageText(event.message).trim();
    if (text !== "") this.lastText = text;
  }
}

/**
 * The scout's brief: the declaration's parts, filled with the map of the directories it may write (the index of
 * directories and their description views at its declaration's commit), concern, numbered questions and the report
 * budget of its length; and the overviews it delivered.
 */
export async function scoutBrief(declaration: ScoutDeclaration, root: string): Promise<ComposedPrompt & { delivered: DeliveredOverview[] }> {
  const questions = declaration.questions.map((question, index) => `${index + 1}. ${question}`).join("\n");
  const overviews = declaration.writes.length === 0 ? "no overview" : `only the overviews of: ${declaration.writes.map(mapEntryName).join(", ")}`;
  const writable = `You write the note of every file you read, wherever it lies, and ${overviews}.`;
  const paths = `${writable} Your folder holds your caller's folder as it is: commit ${declaration.commit} plus its uncommitted and new files; your map tools read and write the map at that commit.`;
  const map = await taskMap(root, declaration.writes, declaration.commit);
  const inputs = { ...map.inputs, paths, concern: declaration.concern, questions, budget: SCOUT_REPORT_BUDGETS[declaration.length] };
  return { ...composedPrompt(await compose("scout", { root, ...inputs })), delivered: map.delivered };
}

/** The report's MEMORY section: each map entry of the scout's written log once; empty when it wrote none. */
async function memorySection(dir: string): Promise<string> {
  const paths = new Set((await writtenLog(dir).state()).map((item) => item.path));
  if (paths.size === 0) return "";
  const entries = [...paths].map((path) => `- ${mapEntryName(path)}`);
  return `\n\n${SCOUT_MEMORY_SECTION}\n${entries.join("\n")}`;
}

/** The wave the scout's run facts carry: a wave caller's, a task caller's task's, else null. */
async function callerWave({ caller }: ScoutDeclaration): Promise<string | null> {
  if (caller.kind === "wave") return caller.id;
  if (caller.kind !== "task" || caller.id === null) return null;
  // A removed task leaves its scout's facts without a wave: recording never fails a scout.
  return readTask(caller.id).then((task) => task.wave, () => null);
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
  const facts = { wave: await callerWave(declaration), plan: declaration.plan };
  const run = await withRoleSlot(
    { repo: declaration.repo, checkout: { commit: snapshot }, owner: { kind: "scout", id: declaration.id }, child: declaration.caller.kind !== "session", cancelled: () => isStopping, saveDeadHolderWork: saveDeadTaskWork },
    async (slot) => {
      const brief = await scoutBrief(declaration, slot.dir);
      const sessionId = crypto.randomUUID();
      await writeFile(join(dir, "prompt.md"), brief.text);
      await recordMapUse(declaration.plan, deliveredUses(brief.delivered, "scout", sessionId));
      return runRoleChild("scout", {
        slot,
        dir: join(dir, "session"),
        sessionId,
        agentRole: "scout",
        handle: `scout:${declaration.id}`,
        caller: declaration.caller,
        agent: declaration.agent,
        rolePrompt: undefined,
        prompt: brief.text,
        promptParts: brief.parts,
        facts,
        values: { [SCOUT_DIR_ENV]: dir, [SCOUT_MAP_STORE_ENV]: declaration.mapStore, [SCOUT_COMMIT_ENV]: declaration.commit, [SCOUT_ID_ENV]: declaration.id },
        log: (text) => console.error(text),
        cancelled: () => isStopping,
        onEvent: async (event) => output.event(event),
      });
    },
  );
  if (await finalState(dir)) return;
  if (isStopping || run === null || run.end.kind === "cancelled") {
    await recordScoutState(dir, "cancelled");
    return;
  }
  const report = run.handoff === null ? output.lastText : (run.handoff as { report: string }).report.trim();
  if (run.end.kind !== "settled" || report === "") {
    await recordScoutState(dir, "failed", run.end.kind !== "settled" ? (run.end.error ?? `the scout's run ended ${run.end.kind}`) : "the scout ended without a report");
    return;
  }
  await writeFile(join(dir, "report.md"), `${report}${await memorySection(dir)}\n`);
  await recordScoutState(dir, "done");
}

if (import.meta.main) {
  const dir = process.argv[2];
  await runJob(scoutJob, dir, async () => {
    try {
      await main(dir);
    } catch (error) {
      await recordScoutState(dir, "failed", errorText(error)).catch(() => undefined);
      throw error;
    } finally {
      const { declaration } = await readScout(dir);
      // Deleting a ref that is already gone succeeds.
      await git(runCommand, declaration.repo, ["update-ref", "-d", scoutSnapshotRef(declaration.id)]);
    }
  });
}
