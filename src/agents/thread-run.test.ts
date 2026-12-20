/**
 * A read-only role child as a t3 thread (`role-child.ts`): a scout on harness-bridge's t3 test rig with its fake Pi
 * harness, and the same call on Pi (the host's fake pi) without an engine.
 */
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callServerTool, fakePiPrompt, reply, writeFakePiLauncher, writeFileToolCall } from "../../node_modules/harness-bridge/test/support/fakePi.ts";
import { startT3Server } from "../../node_modules/harness-bridge/test/support/t3Server.ts";
import { lockHeld } from "../base/lock.ts";
import { sessionFolder } from "../base/session-move.ts";
import { agentConfigPath } from "../base/settings.ts";
import { stopProcesses } from "../base/spawn.ts";
import type { PiEvent } from "../pool/pi-slot-host.ts";
import type { PiSlot } from "../pool/pi-slots.ts";
import { caseDir, git, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";
import { saveDeadTaskWork } from "../task/merge.ts";
import { sessionEntries } from "../task/session-inbox.ts";
import { sessionFile } from "./agent-runs.ts";
import { runRoleChild, withRoleSlot, type RoleLaunch } from "./role-child.ts";
import { toolServerPaths } from "./tool-server.ts";

useCoreFixture();

const RIG_TEST_TIMEOUT_MS = 180_000;
const HOST_TEST_TIMEOUT_MS = 60_000;
const SCOUT_ID = "scout-7";

/** A scout's run in a slot of a fresh repository, its session's folder pointed at the slot. */
async function runScout(prompt: string, values: Record<string, string> = {}) {
  const repo = makeRepo(true, "repo");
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
    values: { FACTORY_SCOUT_ID: SCOUT_ID, ...values },
    log: () => {},
    cancelled: () => false,
  });
  const run = await withRoleSlot(request, (slot) => {
    slotDir = slot.dir;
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

test(
  "without an engine the scout runs on Pi: no handoff, its report is its last text",
  async () => {
    const { run } = await runScout("explore", { FAKE_SCOUT: JSON.stringify({ report: "PI REPORT" }) });
    expect(run).toMatchObject({ end: { kind: "settled" }, handoff: null, edited: [] });
    expect(assistantTexts(run.events).at(-1)).toBe("PI REPORT");
  },
  HOST_TEST_TIMEOUT_MS,
);

test(
  "with an engine the scout runs as a thread: typed handoff, Pi-shaped events and session file, its edit put back",
  async () => {
    const t3 = await startT3Server({ providerConfig: { "pi-bare": { binaryPath: await writeFakePiLauncher(mkdtempSync(join(caseDir, "fake-pi-"))) } } });
    try {
      writeFileSync(agentConfigPath(), `engine:\n  url: ${t3.url}\n  token: ${t3.token}\n`);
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

      const [header, ...entries] = await sessionEntries(await sessionFile(session));
      expect(header).toMatchObject({ type: "session", id: session.id, cwd: sessionFolder(session) });
      expect(entries.map((entry) => (entry.message as { role: string }).role)).toContain("toolResult");
    } finally {
      await stopToolServer();
      await t3.stop();
    }
  },
  RIG_TEST_TIMEOUT_MS,
);
