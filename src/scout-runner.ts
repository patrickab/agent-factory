/**
 * `bun scout-runner.ts <scout dir>`: one scout's detached runner (`scouts.ts` spawns it).
 * - Queues for an agent slot (`test-slots.ts`; an agent's own scout runs on the agent's) and while `SCOUT_LIMIT`
 *   scouts of its caller run, then runs `pi -p` with read-only tools, a read-only `git` and the map tools, no
 *   other extension, skill or template
 * - Every assistant message appends the running usage totals: a killed scout's cost stays in its record
 * - Imports only Bun, `node:` and plain plugin modules
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { agentPrompt } from "./prompts.ts";
import { agentMap, mapListing, type MapFile } from "./repo-map.ts";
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

/** The scout's brief, most stable first: the role text and the report's shape, the map (rendered when it fits, else its listing), then its paths. */
export function scoutPrompt(declaration: ScoutDeclaration, map: { files: MapFile[]; rendered: string | null }): string {
  const mapPart = map.rendered === null ? `Its files:\n\n${mapListing(map.files).trim() || "(empty)"}` : `Its current facts:\n\n${map.rendered}`;
  const firstStep =
    map.rendered === null
      ? "Read the listing below, then with map_read the files on the concern"
      : "Read the map below, then with map_read the files you write to and the files on the concern it lacks (they show the stale facts the map leaves out)";
  return `You are a scout: you explore the code in your working directory, read-only, for a caller who needs one concern answered.

## How you work

1. ${firstStep}
2. Facts not marked [stale are current: answer from them without exploring again
3. Else explore with read, grep, find and ls, the history with git (read-only: log, show, diff, blame, ...), and write what you learn with map_write to one of your paths: a fact is what the code does, each claim with file:line. An existing file is extended: add a fact, do not repeat what it holds
4. A fact marked [stale, or one you find wrong: check it against the code and replace it (map_write with its id), or retire it when it no longer holds (map_retire)
5. Facts only: no design, decision, proposal or plan goes into the map; what the caller must decide goes into the report's DECISIONS
6. You cannot change files, run other commands or start scouts

## Your last message

The report, complete and untruncated: answer the questions first and directly, then the sections below in this order with exactly these names. Bringing things to the point is valuable; do not restate the concern; leave out a section with nothing in it.

MISSING
1. what the caller's plan or request does not cover, numbered

DECISIONS
- what the caller must rule on, with the options

KEY FACTS
- each with file:line

FILES
- the files an orchestrator should read for the concern, most important first, each with one reason

MEMORY
- the map paths you wrote

## The map

The repository's map keeps what was learned about its code, a file per subject with several facts. ${mapPart}

You write only to: ${declaration.writes.join(", ")}. The code is at commit ${declaration.commit}; it is stamped on your facts for you.
`;
}

/** The first message: the concern and questions travel here, not in the brief file, whose map can exceed what `read` returns at once. */
export function scoutMessage(declaration: ScoutDeclaration, promptFile: string): string {
  const questions = declaration.questions.map((question, index) => `${index + 1}. ${question}`).join("\n");
  const questionsPart = declaration.questions.length === 0 ? "" : `\n\n## Questions\n\n${questions}`;
  return `## Concern\n\n${declaration.concern}${questionsPart}\n\nYour brief as a scout is in ${promptFile}: read it whole with the read tool (continue with offset when it is cut), follow it, and end with the report it describes.`;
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
  await writeFile(promptFile, scoutPrompt(declaration, await agentMap(declaration.cwd)));
  const argv = ["pi", "--mode", "json", "-p", "--tools", "read,grep,find,ls,git,map_read,map_write,map_retire", "-ne", "-e", SCOUT_EXTENSION_PATH];
  argv.push("--no-context-files", "--append-system-prompt", agentPrompt("scout", declaration.cwd));
  argv.push("--no-skills", "--no-prompt-templates", "--no-themes", "--session-dir", join(dir, "session"));
  argv.push("--model", declaration.agent.model);
  if (declaration.agent.thinking !== null) argv.push("--thinking", declaration.agent.thinking);
  argv.push(scoutMessage(declaration, promptFile));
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
