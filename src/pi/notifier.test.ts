/**
 * Notifications delivered by the extension, against a temp factory home: task records with an origin and session files
 * holding their state, a fake `pi` that notes `sendMessage`. No runner, no model.
 */
import { afterAll, afterEach, describe, expect, setSystemTime } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { assignAgentValues, caseDigits, caseSerial, caseTests, restoreEnv, TASK_ENTRY, until } from "../task/core-test-kit.ts";
import factory from "./index.ts";
import { startNotifier } from "./notifier.ts";
import type { AgentTable, FactoryTree } from "../answers.ts";
import { agentTable, factoryTree, type TreeInput } from "../views/view-rows.ts";
import { callAction } from "../core.ts";
import { TASK_SESSION_ENV } from "../task/session-inbox.ts";
import { ASSIGNMENT_ENV } from "./agent-values.ts";
import { writeTask, type TaskRecord } from "../task/tasks.ts";
import { lockFile } from "../base/lock.ts";
import { recordScoutState, scoutDir, scoutLockPath, writeScoutDeclaration } from "../agents/scouts.ts";
import { saveSettings } from "../base/settings.ts";
import { appendArchitectEvent } from "../plan/architect.ts";
import type { NewWaveEvent } from "../wave/wave-record.ts";
import { appendWaveEvent, createWave, noteToSupervisor, waveLockPath } from "../wave/wave-store.ts";
import { card } from "../base/card.ts";

const scratch = mkdtempSync(join(tmpdir(), "factory-notifier-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const stops: (() => void)[] = [];
// These tests may run inside a factory task's own Pi (the runner sets it): each test sets it itself.
const savedEnv = { ...process.env };
afterAll(() => restoreEnv(savedEnv));

const test = caseTests(() => {
  delete process.env[ASSIGNMENT_ENV];
  process.env.PI_CODING_AGENT_DIR = join(scratch, `agent-${caseSerial()}`);
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  setSystemTime();
  delete process.env[ASSIGNMENT_ENV];
});

const ID = (n: number) => `00000000-0000-4000-8000-${caseDigits(caseSerial() * 10 + n)}`;

/** A task of `origin` whose session holds the state `state`, `fields` over the record's. Answers the session file's path. */
async function taskOf(n: number, origin: string | null, state: string, fields: Partial<TaskRecord> = {}): Promise<{ record: TaskRecord; file: string }> {
  const sessionDir = join(process.env.PI_CODING_AGENT_DIR!, "factory", "sessions", "repo");
  const record: TaskRecord = {
    id: ID(n),
    repo: join(scratch, "repo"),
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
    ...fields,
  };
  mkdirSync(sessionDir, { recursive: true });
  const file = join(sessionDir, `2026-01-01T00-00-00-000Z_${record.sessionId}.jsonl`);
  writeFileSync(file, `${JSON.stringify(TASK_ENTRY)}\n${JSON.stringify({ type: "custom", customType: "factory-state", data: { state, round: 1, reason: "gates_failed" }, timestamp: "2026-01-01T00:01:00.000Z" })}\n`);
  await writeTask(record);
  return { record, file };
}

/** The extension in a session `sessionId`; `branch` = the session's entries. */
function piSession(sessionId: string, branch: { type: string; customType?: string; data?: unknown; message?: unknown; timestamp?: string }[] = []) {
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const sent: { message: { customType: string; content: string; display?: boolean; details?: unknown }; options: unknown }[] = [];
  const entries: { customType: string; data: { text: string; brief: string } }[] = [];
  const pi = {
    registerCommand: () => undefined,
    registerMessageRenderer: () => undefined,
    registerEntryRenderer: () => undefined,
    registerShortcut: () => undefined,
    registerTool: () => undefined,
    on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => handlers.set(name, handler),
    appendEntry: (customType: string, data: { text: string; brief: string }) => entries.push({ customType, data }),
    sendUserMessage: () => undefined,
    sendMessage: (message: { customType: string; content: string; display?: boolean; details?: unknown }, options: unknown) => sent.push({ message, options }),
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
  return { sent, entries, emit };
}

/** A notifier of `origin` started directly; `sent` holds what it delivered, `peers` the keys of its peer notes. */
function notifierOf(origin: string, lastTurnAt: string | null = null) {
  const sent: string[] = [];
  const peers: string[] = [];
  const notifier = startNotifier({ origin, send: (text, notice) => (notice.key.startsWith("peer:") ? peers : sent).push(text), isTaskSession: () => false, lastTurnAt });
  stops.push(() => notifier.stop());
  return { sent, peers, look: () => notifier.look() };
}

/** A wave of `origin` on the test repository, targeting `main`, with `events` in its log. */
async function waveOf(n: number, origin: string, events: NewWaveEvent[] = []): Promise<void> {
  const declaration = { id: ID(n), repo: join(scratch, "repo"), tag: `team/w${n}`, plan: null, title: `wave ${n}`, request: "", branch: `wave-${n}`, target: "main", base: "0".repeat(40), contracts: ["api"], origin, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} };
  await createWave(declaration);
  for (const event of events) await appendWaveEvent(ID(n), event);
}

/** A scout session `origin` started; `report` makes it done with that report. Answers its directory. */
async function scoutOf(n: number, origin: string, report?: string): Promise<string> {
  const caller = { kind: "session" as const, id: origin };
  const dir = scoutDir(caller, ID(n));
  // Held by this process, as by a live runner: the scout is not interrupted.
  await lockFile(scoutLockPath(dir), "held by the test");
  await writeScoutDeclaration(dir, { id: ID(n), caller, repo: join(scratch, "repo"), cwd: scratch, concern: "how a works", questions: [], mapStore: "app", plan: null, writes: ["map/a/b"], length: "normal", commit: "abc", agent: { tier: "small", model: "test/scout", thinking: null }, createdAt: "2026-01-01T00:00:00.000Z" });
  await recordScoutState(dir, "running");
  if (report !== undefined) await scoutDone(dir, report);
  return dir;
}

async function scoutDone(dir: string, report: string): Promise<void> {
  writeFileSync(join(dir, "report.md"), report);
  await recordScoutState(dir, "done");
}

/** A proof of `origin` whose runner holds no lock, `lines` after its declaration. */
function proofOf(n: number, origin: string, lines: Record<string, unknown>[] = []): string {
  const dir = join(process.env.PI_CODING_AGENT_DIR!, "factory", "proofs");
  mkdirSync(dir, { recursive: true });
  const declaration = { repo: join(scratch, "repo"), branch: "main", commit: "0".repeat(40), origin };
  const added = { seq: 1, at: "2026-01-01T00:00:00.000Z", by: "factory", op: "add", id: "proof-1", data: declaration };
  const events = lines.map(({ at, ...data }, index) => ({ seq: index + 2, at, by: "factory", op: "event", data }));
  const file = join(dir, `${ID(n)}.jsonl`);
  writeFileSync(file, [added, ...events].map((line) => `${JSON.stringify(line)}\n`).join(""));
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

describe("the widget's input", () => {
  test("holds every wave's look (a merged one as read again after a write) and its plans' agents", async () => {
    process.env.MEMORY_STORE_ROOT = join(scratch, `stores-${caseSerial()}`);
    const store = `app/plan-${caseSerial()}`;
    await appendArchitectEvent(store, { kind: "turn", id: ID(9), origin: "sess-A" });
    await appendArchitectEvent(store, { kind: "end", id: ID(9), state: "done", decisions: [], specifications: [] });
    await waveOf(1, "sess-A", [{ kind: "stage", stage: "merged", reason: null }]);
    await createWave({ id: ID(2), repo: join(scratch, "repo"), tag: "p/open", plan: store, title: "open", request: "", branch: "wave-2", target: "main", base: "0".repeat(40), contracts: [], origin: "sess-A", createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    const inputs: TreeInput[] = [];
    const notifier = startNotifier({ origin: "sess-A", send: () => {}, isTaskSession: () => false, lastTurnAt: null, onWaves: (input) => inputs.push(input) });
    stops.push(() => notifier.stop());
    await notifier.look();
    // A write after the wave became final: it is read again, and shows it cancelled.
    await appendWaveEvent(ID(1), { kind: "stage", stage: "cancelled", reason: null });
    await notifier.look();
    const last = inputs.at(-1)!;
    const waves = Object.fromEntries(last.waves.map((wave) => [wave.view.id, wave]));
    expect(waves[ID(1)]).toMatchObject({ view: { stage: "cancelled" }, ended: expect.any(String) });
    expect(waves[ID(2)]).toMatchObject({ ended: null, agents: [] });
    expect(waves[ID(2)].began).toBe(waves[ID(2)].view.createdAt);
    expect(last.plans.map((plan) => plan.plan)).toEqual([store]);
  });

  // The plugin reads through a CLI child, which runs on the real clock: the times are set relative to it.
  test("builds the same tree and agents as waves.list {origin}, a cached final look included; a wave ended before the window comes as its fold", async () => {
    process.env.MEMORY_STORE_ROOT = join(scratch, `stores-${caseSerial()}`);
    const store = `app/plan-${caseSerial()}`;
    const day = 24 * 3_600_000;
    const now = Date.now();
    await waveOf(1, "sess-A", [{ at: new Date(now - 2 * day).toISOString(), kind: "stage", stage: "merged", reason: null }]);
    await waveOf(2, "sess-A", [{ kind: "stage", stage: "merged", reason: null }]);
    // Final from the start: an open wave's time runs on between the child's look and the listing.
    await createWave({ id: ID(3), repo: join(scratch, "repo"), tag: "p/open", plan: store, title: "open", request: "", branch: "wave-3", target: "main", base: "0".repeat(40), contracts: [], origin: "sess-A", createdAt: new Date(now).toISOString(), overrides: {} });
    await appendWaveEvent(ID(3), { kind: "stage", stage: "merged", reason: null });
    await appendArchitectEvent(store, { kind: "turn", id: ID(9), origin: "sess-A" });
    await taskOf(4, "sess-A", "done");
    const inputs: TreeInput[] = [];
    const notifier = startNotifier({ origin: "sess-A", send: () => {}, isTaskSession: () => false, lastTurnAt: null, onWaves: (input) => inputs.push(input) });
    stops.push(() => notifier.stop());
    const expectSameAsListing = async () => {
      await notifier.look();
      const input = inputs.at(-1)!;
      const at = new Date().toISOString();
      const listing = (await callAction("waves.list", { origin: "sess-A" })) as { tree: FactoryTree; agents: AgentTable };
      expect({ tree: factoryTree(input, at), agents: agentTable(input, at) }).toEqual({ tree: listing.tree, agents: listing.agents });
      return { looks: input.waves.map((wave) => wave.view.id).toSorted(), folds: input.ended.map((fold) => fold.id) };
    };
    expect(await expectSameAsListing()).toEqual({ looks: [ID(2), ID(3)], folds: [ID(1)] });
    // A look first read is read once more; from then on the kept looks stand in for fresh ones.
    expect(await expectSameAsListing()).toEqual({ looks: [ID(2), ID(3)], folds: [ID(1)] });
    expect(await expectSameAsListing()).toEqual({ looks: [ID(2), ID(3)], folds: [ID(1)] });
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

  test("the model gets a notice's brief in a hidden message; its whole text is a transcript entry", async () => {
    await taskOf(1, "sess-A", "blocked");
    const a = piSession("sess-A");
    await a.emit("session_start");
    await until(() => a.sent.length > 0);
    const [entry] = a.entries;
    expect(a.sent[0].message).toMatchObject({ customType: "factory-notice", content: entry.data.brief, display: false });
    // The task's title row is the whole text's, not the brief's.
    expect([entry.customType, entry.data.text.includes("task 1\n"), entry.data.brief.includes("task 1\n")]).toEqual(["factory-notice", true, false]);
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
    const unassign = assignAgentValues({ [TASK_SESSION_ENV]: "1" });
    const runner = piSession("sess-A");
    await runner.emit("session_start");
    unassign();
    const own = piSession("sess-A", [{ type: "custom", customType: "factory-task", data: {} }]);
    await own.emit("session_start");
    // Its notice is still unclaimed: a session of the same origin that is no task's gets it.
    const probe = notifierOf("sess-A");
    await probe.look();
    expect([runner.sent, own.sent, probe.sent.length]).toEqual([[], [], 1]);
  });
});

describe("interrupted work", () => {
  test("a task found interrupted is retried once; it is reported meanwhile and after", async () => {
    await taskOf(1, "sess-A", "running");
    const errors: unknown[] = [];
    const notifier = startNotifier({ origin: "sess-A", send: () => undefined, isTaskSession: () => false, lastTurnAt: null, onError: (error) => errors.push(error) });
    stops.push(() => notifier.stop());
    await notifier.look();
    await notifier.look();
    // No `pi` to start: the one retry fails, and is not repeated.
    expect(errors).toHaveLength(1);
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
    appendFileSync(own, `${JSON.stringify({ seq: 2, at: "2026-01-01T00:01:00.000Z", by: "factory", op: "event", data: { state: "passed", steps: [] } })}\n`);
    await look();
    expect(sent).toHaveLength(2);
    // Delivered once.
    await look();
    expect(sent).toHaveLength(2);
  });
});

describe("a notice that needs an answer", () => {
  test("is sent once per key: not on a timer, not after a restart; a new state of its task is sent once", async () => {
    let now = Date.parse("2026-02-01T00:00:00.000Z");
    setSystemTime(now);
    const { file } = await taskOf(1, "sess-A", "waiting_answer");
    const a = notifierOf("sess-A");
    await a.look();
    for (const hours of [1, 3, 24]) {
      now += hours * 3_600_000;
      setSystemTime(now);
      await a.look();
    }
    const restarted = notifierOf("sess-A");
    await restarted.look();
    expect([a.sent.length, restarted.sent.length]).toEqual([1, 0]);
    appendFileSync(file, `${JSON.stringify({ type: "custom", customType: "factory-state", data: { state: "waiting_answer", round: 2, reason: "gates_failed" }, timestamp: "2026-01-01T00:02:00.000Z" })}\n`);
    await restarted.look();
    await a.look();
    await restarted.look();
    expect(a.sent.length + restarted.sent.length).toBe(2);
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

describe("peer notes: what other sessions' work did on the repository", () => {
  const LATER = "2026-01-02T00:00:00.000Z";
  // sess-A causes each event; sess-B has open work on the same repository and target.
  const causes: [string, () => Promise<unknown>][] = [
    ["a wave merged into the target", () => waveOf(5, "sess-A", [{ kind: "merge", at: LATER, from: "a", to: "b", files: 2, config: true }])],
    [
      "a task merged into the target",
      async () => {
        const { file } = await taskOf(5, "sess-A", "done");
        appendFileSync(file, `${JSON.stringify({ type: "custom", customType: "factory-merge", data: { ok: true, commit: "c".repeat(40), error: null, depsSynced: false, files: 1, config: false } })}\n`);
      },
    ],
    ["the repository's settings changed", () => saveSettings(join(scratch, "repo"), { maxRounds: 3 }, "sess-A")],
    [
      "a contract the waves list changed",
      async () => {
        for (const [n, origin] of [[5, "sess-A"], [6, "sess-B"]] as const) await waveOf(n, origin, [{ kind: "contract", name: "api", paths: ["run/contract/api.md"], changes: [], done: [], by: "sess-A" }]);
      },
    ],
    ["another session's wave blocked by infra", () => waveOf(5, "sess-A", [{ kind: "stage", stage: "blocked", reason: "infra", detail: "the merge worktree: gone" }])],
  ];
  for (const [name, cause] of causes) {
    test(`${name}: the causing session gets none, the other one once`, async () => {
      await taskOf(1, "sess-A", "running");
      await taskOf(2, "sess-B", "running");
      const [a, b] = [notifierOf("sess-A"), notifierOf("sess-B")];
      const lookBoth = async () => {
        await a.look();
        await b.look();
        return [a.peers.length, b.peers.length];
      };
      await lookBoth();
      await cause();
      expect([await lookBoth(), await lookBoth()]).toEqual([
        [0, 1],
        [0, 1],
      ]);
    });
  }
});

describe("informing notices of states before the session's last turn", () => {
  const LAST_TURN = "2999-01-01T00:00:00.000Z";
  const MERGED: NewWaveEvent = { kind: "stage", stage: "merged", reason: null };

  /** Waves 1 and 2 merged without a plan (wave 3 building keeps their milestone open), wave 4 merged in a plan, task 5 blocked. */
  async function informedWork(origin: string): Promise<void> {
    process.env.MEMORY_STORE_ROOT = join(scratch, `stores-${caseSerial()}`);
    for (const n of [1, 2]) await waveOf(n, origin, [MERGED]);
    await waveOf(3, origin);
    // Held by this process, as by a live runner: the open wave is not interrupted.
    await lockFile(waveLockPath(ID(3)), "held by the test");
    await createWave({ id: ID(4), repo: join(scratch, "repo"), tag: "p/w4", plan: `app/plan-${caseSerial()}`, title: "wave 4", request: "", branch: "wave-4", target: "main", base: "0".repeat(40), contracts: [], origin, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(ID(4), MERGED);
    await taskOf(5, origin, "blocked");
  }

  test("arrive as one quiet line per plan, not again after a restart; one that needs an answer arrives complete", async () => {
    await informedWork("sess-A");
    const session = piSession("sess-A", [{ type: "message", message: { role: "assistant" }, timestamp: LAST_TURN }]);
    await session.emit("session_start");
    await until(() => session.sent.length === 3);
    const lines = session.sent.map(({ message, options }) => ({ key: (message.details as { key: string }).key, text: message.content, triggersTurn: (options as { triggerTurn: boolean }).triggerTurn }));
    const [planless, plan, task] = lines;
    expect([planless.text.includes("team/w1"), planless.text.includes("team/w2"), planless.triggersTurn]).toEqual([true, true, false]);
    expect([plan.text.includes("p/w4"), plan.text.includes("team/w1"), plan.triggersTurn]).toEqual([true, false, false]);
    expect([task.key.startsWith(`task:${ID(5)}`), task.triggersTurn]).toEqual([true, true]);
    const restarted = notifierOf("sess-A", LAST_TURN);
    await restarted.look();
    expect(restarted.sent).toEqual([]);
  });

  for (const [name, lastTurnAt] of [["a state newer than the last turn", "2000-01-01T00:00:00.000Z"], ["a session without a last turn", null]] as const) {
    test(`${name} arrives one by one`, async () => {
      await informedWork("sess-A");
      const session = notifierOf("sess-A", lastTurnAt);
      await session.look();
      expect(session.sent).toHaveLength(4);
    });
  }
});

describe("an origin-less plan wave reports to the supervisor sessions of its repository", () => {
  test("its notices and its task's reach one session of the repository once, none of another, and wait while none is open", async () => {
    process.env.MEMORY_STORE_ROOT = join(scratch, `stores-${caseSerial()}`);
    const repo = join(scratch, "repo");
    const plan = `app/plan-${caseSerial()}`;
    const planWave = (n: number) => ({ id: ID(n), repo, tag: `p/w${n}`, plan, title: `wave ${n}`, request: "", branch: `wave-${n}`, target: "main", base: "0".repeat(40), contracts: [], origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await createWave(planWave(1));
    await appendWaveEvent(ID(1), { kind: "stage", stage: "blocked", reason: "gates" });
    await createWave(planWave(2));
    await appendWaveEvent(ID(2), { kind: "stage", stage: "building", reason: null });
    // Held by this process, as by a live runner: the building wave is not interrupted.
    await lockFile(waveLockPath(ID(2)), "held by the test");
    await taskOf(3, null, "blocked", { wave: ID(2), plan });
    const sessionOf = (origin: string, sessionRepo: string) => {
      const sent: { key: string; origin: string }[] = [];
      const notifier = startNotifier({ origin, repo: sessionRepo, send: (_text, notice) => sent.push({ key: notice.key, origin: notice.origin }), isTaskSession: () => false, lastTurnAt: null });
      stops.push(() => notifier.stop());
      return { sent, look: () => notifier.look() };
    };
    const elsewhere = sessionOf("sess-C", join(scratch, "other"));
    await elsewhere.look();
    const [a, b] = [sessionOf("sess-A", repo), sessionOf("sess-B", repo)];
    for (const session of [a, b, a, b, elsewhere]) await session.look();
    const delivered = [...a.sent.map((each) => ({ ...each, receiver: "sess-A" })), ...b.sent.map((each) => ({ ...each, receiver: "sess-B" }))];
    const keys = delivered.map((each) => each.key.split(":").slice(0, 2).join(":")).sort();
    expect([keys, delivered.every((each) => each.origin === each.receiver), elsewhere.sent]).toEqual([[`task:${ID(3)}`, `wave:${ID(1)}`], true, []]);
  });
});

describe("a write to a final wave", () => {
  test("a plan's landing note appended after the wave settled is delivered once and starts a turn", async () => {
    process.env.MEMORY_STORE_ROOT = join(scratch, `stores-${caseSerial()}`);
    const plan = `app/plan-${caseSerial()}`;
    await createWave({ id: ID(1), repo: join(scratch, "repo"), tag: "p/w1", plan, title: "wave 1", request: "", branch: "wave-1", target: "main", base: "0".repeat(40), contracts: [], origin: "sess-A", createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(ID(1), { kind: "stage", stage: "merged", reason: null });
    const sent: { key: string; startsTurn: boolean }[] = [];
    const notifier = startNotifier({ origin: "sess-A", send: (_text, notice, startsTurn) => sent.push({ key: notice.key, startsTurn }), isTaskSession: () => false, lastTurnAt: null });
    stops.push(() => notifier.stop());
    // Read, read once more, then skipped as final and delivered.
    for (let lookCount = 0; lookCount < 3; lookCount++) await notifier.look();
    const mergeNotices = sent.length;
    expect(mergeNotices).toBeGreaterThan(0);
    const landing = `plan ${plan} landed on main at ${"c".repeat(40)}`;
    await noteToSupervisor(ID(1), landing, null, "plan", card("plan", "quiet", landing));
    await notifier.look();
    await notifier.look();
    const afterLanding = sent.slice(mergeNotices).map(({ key, startsTurn }) => ({ isNote: key.startsWith(`wave:${ID(1)}:note:`), startsTurn }));
    expect(afterLanding).toEqual([{ isNote: true, startsTurn: true }]);
    const fresh = notifierOf("sess-A");
    await fresh.look();
    expect(fresh.sent).toEqual([]);
  });
});
