/**
 * A read-only role child as a t3 thread (`role-child.ts`): a scout on harness-bridge's t3 test rig with its fake Pi
 * harness, and the same call on Pi (the host's fake pi) without an engine. The thread resolves its places under the
 * test's own home, so the machine's global place file never applies.
 */
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callServerTool, fakePiPrompt, loadedDefinition, reply, writeFakePiLauncher, writeFileToolCall } from "../../node_modules/harness-bridge/test/support/fakePi.ts";
import { startT3Server, type T3Server } from "../../node_modules/harness-bridge/test/support/t3Server.ts";
import { lockHeld } from "../base/lock.ts";
import { agentConfigPath } from "../base/settings.ts";
import { stopProcesses } from "../base/spawn.ts";
import type { PiEvent } from "../pool/pi-slot-host.ts";
import type { PiSlot } from "../pool/pi-slots.ts";
import { caseDir, git, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";
import { saveDeadTaskWork } from "../task/merge.ts";
import { sessionFile } from "./agent-runs.ts";
import { agentSessionEntries } from "./thread-transcript.ts";
import { runRoleChild, withRoleSlot, type RoleLaunch } from "./role-child.ts";
import { toolServerPaths } from "./tool-server.ts";

useCoreFixture();

const RIG_TEST_TIMEOUT_MS = 180_000;
const HOST_TEST_TIMEOUT_MS = 60_000;
const SCOUT_ID = "scout-7";

type ScoutSetUp = {
  values?: Record<string, string>;
  /** Changes the fresh repository before the slot is checked out at its HEAD. */
  repo?: (repo: string) => void;
  /** Changes the leased slot's folder before the scout starts. */
  slot?: (slotDir: string) => void;
};

/** A scout's run in a slot of a fresh repository, its session's folder pointed at the slot. */
async function runScout(prompt: string, setUp: ScoutSetUp = {}) {
  const repo = makeRepo(true, "repo");
  setUp.repo?.(repo);
  const session = { dir: join(caseDir, "scout-session"), id: "scout-session-id" };
  const request = { repo, checkout: { commit: git(repo, "rev-parse", "HEAD") }, owner: { kind: "scout" as const, id: SCOUT_ID }, child: false, session, cancelled: () => false, saveDeadHolderWork: saveDeadTaskWork };
  let slotDir = "";
  const launch = (slot: PiSlot): RoleLaunch => ({
    slot,
    dir: session.dir,
    sessionId: session.id,
    agentRole: "scout",
    handle: `scout:${SCOUT_ID}`,
    caller: { kind: "session", id: "caller" },
    agent: { tier: "small", model: "fake/echo", thinking: null },
    rolePrompt: undefined,
    prompt,
    values: { FACTORY_SCOUT_ID: SCOUT_ID, ...setUp.values },
    log: () => {},
    cancelled: () => false,
  });
  const run = await withRoleSlot(request, (slot) => {
    slotDir = slot.dir;
    setUp.slot?.(slot.dir);
    return runRoleChild("scout", launch(slot));
  });
  return { run: run!, session, slotDir };
}

const assistantTexts = (events: PiEvent[]) =>
  events.flatMap((event) => {
    const message = event.message as { role?: string; content?: { type: string; text?: string }[] } | undefined;
    if (event.type !== "message_end" || message?.role !== "assistant") return [];
    return (message.content ?? []).flatMap((part) => (part.type === "text" ? [part.text] : []));
  });

async function stopToolServer(): Promise<void> {
  const { lock } = toolServerPaths();
  const pid = Number(readFileSync(lock, "utf8").split(" ")[0]);
  await stopProcesses(async () => ((await lockHeld(lock)) ? [pid] : []), "the tool server");
}

/** The file's one t3 rig, its `pi-bare` the fake Pi: the factory connects to its engine once per process (`base/engine.ts`). */
let rig: Promise<T3Server> | undefined;
afterAll(async () => {
  if (rig !== undefined) await (await rig).stop();
});

/** Runs `body` with agents on the file's t3 rig; stops the tool server after. */
async function withThreadEngine(body: () => Promise<void>): Promise<void> {
  rig ??= (async () => startT3Server({ providerConfig: { "pi-bare": { binaryPath: await writeFakePiLauncher(mkdtempSync(join(caseDir, "fake-pi-"))) } } }))();
  const t3 = await rig;
  try {
    writeFileSync(agentConfigPath(), `engine:\n  url: ${t3.url}\n  token: ${t3.token}\n  agents: true\n`);
    await body();
  } finally {
    await stopToolServer();
  }
}

/** A project place file that adds the context file `note` of its own folder. */
const placeAdding = (note: string) => `---\ncontextFiles: ["role:${note}"]\n---\n`;

test(
  "without an engine the scout runs on Pi: no handoff, its report is its last text",
  async () => {
    const { run } = await runScout("explore", { values: { FAKE_SCOUT: JSON.stringify({ report: "PI REPORT" }) } });
    expect(run).toMatchObject({ end: { kind: "settled" }, handoff: null, edited: [] });
    expect(assistantTexts(run.events).at(-1)).toBe("PI REPORT");
  },
  HOST_TEST_TIMEOUT_MS,
);

test(
  "with an engine the scout runs as a thread: typed handoff, Pi-shaped events, no session file, its edit put back",
  () =>
    withThreadEngine(async () => {
      const prompt = fakePiPrompt(
        callServerTool("factory", "bash", { command: 'printf %s "$FACTORY_SCOUT_ID"' }),
        writeFileToolCall("stray.txt", "an edit"),
        reply(JSON.stringify({ report: "THREAD REPORT" })),
      );
      const { run, session, slotDir } = await runScout(prompt);

      expect(run.end).toEqual({ kind: "settled", error: null });
      expect(run.handoff).toEqual({ report: "THREAD REPORT" });
      const toolEnd = run.events.find((event) => event.type === "tool_execution_end" && event.toolName === "bash");
      expect(toolEnd).toMatchObject({ isError: false, result: { content: [{ type: "text", text: SCOUT_ID }] } });
      const answered = run.events.filter((event) => event.type === "message_end" && (event.message as { role: string }).role === "assistant");
      expect(answered.some((event) => (event.message as { usage: { output: number } }).usage.output > 0)).toBe(true);

      expect(run.edited).toContain("stray.txt");
      expect(existsSync(join(slotDir, "stray.txt"))).toBe(false);

      expect(await sessionFile(session)).toBeNull();
      const entries = await agentSessionEntries(session);
      expect(entries.map((entry) => (entry.message as { role: string }).role)).toContain("toolResult");
    }),
  RIG_TEST_TIMEOUT_MS,
);

test(
  "a scout thread's definition holds the project place committed on the default branch, not the working tree's",
  () =>
    withThreadEngine(async () => {
      const committedNote = "NOTE OF THE COMMITTED PLACE";
      const workingTreeNote = "NOTE OF THE UNCOMMITTED PLACE";
      const commitPlace = (repo: string) => {
        mkdirSync(join(repo, ".agents"));
        writeFileSync(join(repo, ".agents", "place.md"), placeAdding("committed-note.md"));
        writeFileSync(join(repo, ".agents", "committed-note.md"), committedNote);
        writeFileSync(join(repo, ".agents", "working-tree-note.md"), workingTreeNote);
        git(repo, "add", "-A");
        git(repo, "commit", "--quiet", "-m", "place");
      };
      const editPlace = (slotDir: string) => writeFileSync(join(slotDir, ".agents", "place.md"), placeAdding("working-tree-note.md"));
      const prompt = fakePiPrompt(loadedDefinition(), reply(JSON.stringify({ report: "PLACED" })));

      const { run } = await runScout(prompt, { repo: commitPlace, slot: editPlace });

      expect(run.end).toEqual({ kind: "settled", error: null });
      const { instructions } = JSON.parse(assistantTexts(run.events)[0]!) as { instructions: string };
      expect(instructions).toContain(committedNote);
      expect(instructions).not.toContain(workingTreeNote);
    }),
  RIG_TEST_TIMEOUT_MS,
);
