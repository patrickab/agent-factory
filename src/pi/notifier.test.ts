/**
 * Notifications delivered by the extension, against a temp factory home: task records with an origin and session files
 * holding their state, a fake `pi` that notes `sendMessage`. No runner, no model.
 */
import { afterAll, afterEach, describe, expect, setSystemTime } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { caseDigits, caseSerial, caseTests, restoreEnv, TASK_ENTRY, until } from "../core-test-kit.ts";
import factory from "./index.ts";
import { startNotifier } from "./notifier.ts";
import { TASK_SESSION_ENV } from "../runner.ts";
import { writeTask, type TaskRecord } from "../tasks.ts";
import { lockFile } from "../lock.ts";
import { appendScoutEvent, scoutDir, scoutLockPath, writeScoutDeclaration } from "../scouts.ts";

const scratch = mkdtempSync(join(tmpdir(), "factory-notifier-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const stops: (() => void)[] = [];
// These tests may run inside a factory task's own Pi (the runner sets it): each test sets it itself.
const savedEnv = { ...process.env };
afterAll(() => restoreEnv(savedEnv));

const test = caseTests(() => {
  delete process.env[TASK_SESSION_ENV];
  process.env.PI_CODING_AGENT_DIR = join(scratch, `agent-${caseSerial()}`);
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  setSystemTime();
  delete process.env[TASK_SESSION_ENV];
});

const ID = (n: number) => `00000000-0000-4000-8000-${caseDigits(caseSerial() * 10 + n)}`;

/** A task of `origin` whose session holds the state `state`. Answers the session file's path. */
async function taskOf(n: number, origin: string | null, state: string): Promise<{ record: TaskRecord; file: string }> {
  const sessionDir = join(process.env.PI_CODING_AGENT_DIR!, "factory", "sessions", "repo");
  const record: TaskRecord = {
    id: ID(n),
    repo: join(scratch, "repo"),
    worktree: join(scratch, `wt-${n}`),
    branch: `task-${n}`,
    title: `task ${n}`,
    sessionId: `session-${caseSerial()}-${n}`,
    sessionDir,
    createdAt: `2026-01-01T00:00:0${n}.000Z`,
    tag: "team/a",
    plan: null,
    wave: null,
    start: "",
    origin,
  };
  mkdirSync(sessionDir, { recursive: true });
  const file = join(sessionDir, `2026-01-01T00-00-00-000Z_${record.sessionId}.jsonl`);
  writeFileSync(file, `${JSON.stringify(TASK_ENTRY)}\n${JSON.stringify({ type: "custom", customType: "factory-state", data: { state, round: 1, reason: "gates_failed" }, timestamp: "2026-01-01T00:01:00.000Z" })}\n`);
  await writeTask(record);
  return { record, file };
}

/** The extension in a session `sessionId`; `branch` = the session's entries. */
function piSession(sessionId: string, branch: { type: string; customType?: string; data?: unknown }[] = []) {
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const sent: { message: { customType: string; content: string; details?: unknown }; options: unknown }[] = [];
  const pi = {
    registerCommand: () => undefined,
    registerMessageRenderer: () => undefined,
    registerShortcut: () => undefined,
    registerTool: () => undefined,
    on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => handlers.set(name, handler),
    appendEntry: () => undefined,
    sendUserMessage: () => undefined,
    sendMessage: (message: { customType: string; content: string; details?: unknown }, options: unknown) => sent.push({ message, options }),
    setModel: async () => true,
  };
  const ctx = {
    cwd: scratch,
    ui: { setStatus: () => undefined, notify: () => undefined, setWidget: () => undefined },
    sessionManager: { getSessionId: () => sessionId, getBranch: () => branch },
  };
  factory(pi as unknown as ExtensionAPI);
  const emit = (name: string) => handlers.get(name)?.({}, ctx);
  stops.push(() => void emit("session_shutdown"));
  return { sent, emit };
}

/** A notifier of `origin` started directly; `sent` holds what it delivered. */
function notifierOf(origin: string) {
  const sent: string[] = [];
  const notifier = startNotifier({ origin, send: (text) => sent.push(text), isTaskSession: () => false });
  stops.push(() => notifier.stop());
  return { sent, look: () => notifier.look() };
}

/** A scout session `origin` started; `report` makes it done with that report. Answers its directory. */
async function scoutOf(n: number, origin: string, report?: string): Promise<string> {
  const caller = { kind: "session" as const, id: origin };
  const dir = scoutDir(caller, ID(n));
  // Held by this process, as by a live runner: the scout is not interrupted.
  await lockFile(scoutLockPath(dir), "held by the test");
  await writeScoutDeclaration(dir, { id: ID(n), caller, repo: join(scratch, "repo"), cwd: scratch, concern: "how a works", questions: [], store: "app/plan", commit: "abc", model: null, createdAt: "2026-01-01T00:00:00.000Z" });
  await appendScoutEvent(dir, { kind: "state", state: "running" });
  if (report !== undefined) await scoutDone(dir, report);
  return dir;
}

async function scoutDone(dir: string, report: string): Promise<void> {
  writeFileSync(join(dir, "report.md"), report);
  await appendScoutEvent(dir, { kind: "state", state: "done" });
}

/** A proof of `origin` whose runner holds no lock, `lines` after its declaration. */
function proofOf(n: number, origin: string, lines: object[] = []): string {
  const dir = join(process.env.PI_CODING_AGENT_DIR!, "factory", "proofs");
  mkdirSync(dir, { recursive: true });
  const declaration = { id: ID(n), repo: join(scratch, "repo"), branch: "main", commit: "0".repeat(40), origin, createdAt: "2026-01-01T00:00:00.000Z" };
  const file = join(dir, `${ID(n)}.jsonl`);
  writeFileSync(file, [declaration, ...lines].map((line) => `${JSON.stringify(line)}\n`).join(""));
  return file;
}

describe("scout reports to the session that started them", () => {
  test("a report arrives once as a factory report with its text; another session's scout is left alone", async () => {
    const dir = await scoutOf(1, "sess-A");
    await scoutOf(2, "sess-B", "B's report");
    const a = notifierOf("sess-A");
    await a.look();
    expect(a.sent).toEqual([]);
    // Heard through the watch of the scout's directory: no look of the test's.
    await scoutDone(dir, "MISSING\n1. nothing");
    await until(() => a.sent.length > 0);
    expect(a.sent[0]).toContain("MISSING\n1. nothing");
    const again = notifierOf("sess-A");
    await again.look();
    expect([a.sent.length, again.sent]).toEqual([1, []]);
  });
});

describe("the extension delivers notices", () => {
  test("on start: the notice of its own task, as a message that starts a turn; another session's is left alone", async () => {
    await taskOf(1, "sess-A", "blocked");
    await taskOf(2, "sess-B", "blocked");
    const a = piSession("sess-A");
    await a.emit("session_start");
    await until(() => a.sent.length > 0);
    expect(a.sent).toHaveLength(1);
    expect(a.sent[0].options).toEqual({ triggerTurn: true });
    expect(a.sent[0].message.content).toContain(ID(1).slice(0, 8));
    const b = piSession("sess-B");
    await b.emit("session_start");
    await until(() => b.sent.length > 0);
    expect(b.sent[0].message.content).toContain(`task ${ID(2).slice(0, 8)}`);
  });

  test("when a record changes", async () => {
    const { file } = await taskOf(1, "sess-A", "done");
    const a = notifierOf("sess-A");
    await a.look();
    expect(a.sent).toEqual([]);
    appendFileSync(file, `${JSON.stringify({ type: "custom", customType: "factory-question", data: { text: "Which branch?" } })}\n`);
    appendFileSync(file, `${JSON.stringify({ type: "custom", customType: "factory-state", data: { state: "waiting_answer", round: 1, reason: "asked" }, timestamp: "2026-01-01T00:02:00.000Z" })}\n`);
    // Heard through the watch of the session dir: no look of the test's.
    await until(() => a.sent.length > 0);
    expect(a.sent).toHaveLength(1);
  });

  test("a task's own session delivers nothing: a runner's Pi, or a session holding a factory-task entry", async () => {
    await taskOf(1, "sess-A", "blocked");
    process.env[TASK_SESSION_ENV] = "1";
    const runner = piSession("sess-A");
    await runner.emit("session_start");
    delete process.env[TASK_SESSION_ENV];
    const own = piSession("sess-A", [{ type: "custom", customType: "factory-task", data: {} }]);
    await own.emit("session_start");
    // Its notice is still unclaimed: a session of the same origin that is no task's gets it.
    const probe = notifierOf("sess-A");
    await probe.look();
    expect([runner.sent, own.sent, probe.sent.length]).toEqual([[], [], 1]);
  });
});

describe("gate proofs", () => {
  test("an interrupted proof that later ends is reported again with its result; another origin's proof is not reported", async () => {
    const own = proofOf(1, "sess-A");
    proofOf(2, "sess-B");
    const { sent, look } = notifierOf("sess-A");
    await look();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("interrupted");
    appendFileSync(own, `${JSON.stringify({ state: "passed", at: "2026-01-01T00:01:00.000Z", steps: [] })}\n`);
    await look();
    expect(sent).toHaveLength(2);
    // Delivered once.
    await look();
    expect(sent).toHaveLength(2);
  });
});

describe("reminders of an open notice that needs an answer", () => {
  const MINUTE = 60_000;

  test("one per interval after its last sending (10, 30, then 60 minutes), none once the state that raised it ends", async () => {
    let now = Date.parse("2026-02-01T00:00:00.000Z");
    const pass = async (minutes: number) => {
      now += minutes * MINUTE;
      setSystemTime(now);
      await a.look();
      return a.sent.length;
    };
    setSystemTime(now);
    const { file } = await taskOf(1, "sess-A", "waiting_answer");
    const a = notifierOf("sess-A");
    await a.look();
    expect([await pass(9), await pass(2), await pass(29), await pass(2), await pass(59), await pass(2), await pass(61)]).toEqual([1, 2, 2, 3, 3, 4, 5]);
    appendFileSync(file, `${JSON.stringify({ type: "custom", customType: "factory-state", data: { state: "done", round: 1, reason: "approved" }, timestamp: "2026-01-01T00:02:00.000Z" })}\n`);
    expect([await pass(0), await pass(120)]).toEqual([5, 5]);
  });

  test("a new notifier sends an open one at its first look, whatever the time", async () => {
    await taskOf(1, "sess-A", "blocked");
    const first = notifierOf("sess-A");
    await first.look();
    const restarted = notifierOf("sess-A");
    await restarted.look();
    await restarted.look();
    expect([first.sent.length, restarted.sent.length]).toEqual([1, 1]);
  });

  test("the notices of one look start one turn, with its last message, only when one needs an answer", async () => {
    for (const [origin, needsAnswer, n] of [["sess-A", true, 1], ["sess-B", false, 4]] as const) {
      await scoutOf(n, origin, "a report");
      proofOf(n + 1, origin, [{ state: "passed", at: "2026-01-01T00:01:00.000Z", steps: [] }]);
      if (needsAnswer) await taskOf(n + 2, origin, "blocked");
      const session = piSession(origin);
      await session.emit("session_start");
      await until(() => session.sent.length === (needsAnswer ? 3 : 2));
      expect(session.sent.map((sent) => (sent.options as { triggerTurn: boolean }).triggerTurn)).toEqual(needsAnswer ? [false, false, true] : [false, false]);
    }
  });
});
