/**
 * `bun scout-runner.ts <scout dir>`: one scout's detached runner (`scouts.ts` spawns it).
 * - Queues for an agent slot (`test-slots.ts`; an agent's own scout runs on the agent's) and while `SCOUT_LIMIT`
 *   scouts of its caller run, then runs `pi -p` with read-only tools, a read-only `git` and the map tools, no
 *   other extension, skill or template
 * - The brief is written to `prompt.md` and passed as `@<path>`: Pi inlines it whole into the first message, and a
 *   file keeps a large brief under the argv string limit
 * - Every assistant message appends the running usage totals: a killed scout's cost stays in its record
 * - Imports only Bun, `node:` and plain plugin modules
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compose } from "./context-launcher.ts";
import { workMap } from "./repo-map.ts";
import {
  callerKey,
  FINAL_SCOUT_STATES,
  readScout,
  recordScoutState,
  recordScoutUsage,
  runningScouts,
  SCOUT_EXTENSION_PATH,
  SCOUT_LIMIT,
  scoutLockPath,
  scoutsDir,
  SCOUT_COMMIT_ENV,
  SCOUT_DIR_ENV,
  SCOUT_STORE_ENV,
  ScoutOutput,
  type ScoutDeclaration,
} from "./scouts.ts";
import { unlockFile, withLock } from "./lock.ts";
import { AGENT_HELD_ENV, slotPool, takeSlot as takeAgentSlot } from "./test-slots.ts";
import { errorText } from "./util.ts";

const POLL_MS = 1_000;

/** The scout's brief: the declaration's parts, filled with the map's listing, its paths, concern and numbered questions. */
export async function scoutBrief(declaration: ScoutDeclaration): Promise<string> {
  const questions = declaration.questions.map((question, index) => `${index + 1}. ${question}`).join("\n");
  const paths = `You write only to: ${declaration.writes.join(", ")}. The code is at commit ${declaration.commit}; it is stamped on your facts for you.`;
  const inputs = { mapListing: (await workMap(declaration.cwd, [])).listing, paths, concern: declaration.concern, questions };
  return (await compose("scout", { root: declaration.cwd, ...inputs })).first;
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
  let child: ReturnType<typeof Bun.spawn> | undefined;
  let stopping = false;
  process.on("SIGTERM", () => {
    stopping = true;
    child?.kill("SIGTERM");
    if (child === undefined) process.exit(0);
  });
  // Held until this runner exits (a holder that ends frees its slot).
  if (!process.env[AGENT_HELD_ENV]) await takeAgentSlot(slotPool("agent"));
  if (!(await takeSlot(dir, declaration))) return;

  const promptFile = join(dir, "prompt.md");
  await writeFile(promptFile, await scoutBrief(declaration));
  const argv = ["pi", "--mode", "json", "-p", "--tools", "read,grep,find,ls,git,map_read,map_write,map_retire", "-ne", "-e", SCOUT_EXTENSION_PATH];
  argv.push("--no-context-files", "--append-system-prompt", (await compose("scout", { root: declaration.cwd })).system);
  argv.push("--no-skills", "--no-prompt-templates", "--no-themes", "--session-dir", join(dir, "session"));
  argv.push("--model", declaration.agent.model);
  if (declaration.agent.thinking !== null) argv.push("--thinking", declaration.agent.thinking);
  argv.push(`@${promptFile}`, "The file above (prompt.md) is your brief as a scout: follow it and end with the report it describes.");
  const env = { ...process.env, [SCOUT_DIR_ENV]: dir, [SCOUT_STORE_ENV]: declaration.store, [SCOUT_COMMIT_ENV]: declaration.commit };
  if (stopping) return;
  child = Bun.spawn(argv, { cwd: declaration.cwd, env, stdin: "ignore", stdout: "pipe", stderr: "inherit" });

  const output = new ScoutOutput();
  let buffer = "";
  const decoder = new TextDecoder();
  for await (const chunk of child.stdout as ReadableStream<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (output.line(line)) await recordScoutUsage(dir, output.usage);
      newline = buffer.indexOf("\n");
    }
  }
  if (buffer.trim() !== "" && output.line(buffer)) await recordScoutUsage(dir, output.usage);
  const exitCode = await child.exited;
  if (stopping || (await finalState(dir))) {
    if (!(await finalState(dir))) await recordScoutState(dir, "cancelled");
    return;
  }
  if (exitCode !== 0 || output.lastText === "") {
    await recordScoutState(dir, "failed", exitCode !== 0 ? `pi exited with ${exitCode}` : "the scout ended without a report");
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
  await unlockFile(scoutLockPath(dir));
  process.exit(failed ? 1 : 0);
}
