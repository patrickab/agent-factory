import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WaveStage } from "./answers.ts";
import { awaitsWaveRuling, waveTasksMerged, activeStages, orchestratedGoal, appendWaveEvent, appendWaveEvents, createWave, listWaves, readWave, untoldContractChanges, untoldMessages, RECENT_WAVES_MS, type WaveEvent, type WaveFilter } from "./waves.ts";
import { declaration, read, spec, uuid } from "./wave-test-kit.ts";
import { waveDir, wavePath } from "./wave-poke.ts";
import { restoreEnv } from "./core-test-kit.ts";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "factory-waves-test-")));
const savedEnv = { ...process.env };
process.env.PI_CODING_AGENT_DIR = join(scratch, "agent");
process.env.MEMORY_STORE_ROOT = join(scratch, "stores");

afterAll(() => {
  restoreEnv(savedEnv);
  rmSync(scratch, { recursive: true, force: true });
});

beforeEach(() => {
  rmSync(join(scratch, "agent"), { recursive: true, force: true });
  rmSync(join(scratch, "stores"), { recursive: true, force: true });
});

const ONE = uuid(1);
/** Ids of the waves this file creates beside `read`'s (its counter starts at 100 in `wave-test-kit.ts`). */
let waves = 900;

describe("wave records", () => {

  test("events append one per line and read back in order; at defaults to now", async () => {
    await createWave(declaration(ONE));
    await appendWaveEvent(ONE, { at: "t1", kind: "tasks", tasks: [spec("a")] });
    const stage = await appendWaveEvent(ONE, { kind: "stage", stage: "reviewing", reason: null });
    expect(stage.at).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect((await readWave(ONE)).events).toEqual([{ at: "t1", kind: "tasks", tasks: [spec("a")] }, stage]);
  });

  test("a torn line is skipped and the next append starts a line of its own", async () => {
    await createWave(declaration(ONE));
    appendFileSync(wavePath(ONE), '{"at":"t1","kind":"sta');
    expect((await readWave(ONE)).events).toEqual([]);
    await appendWaveEvent(ONE, { at: "t2", kind: "stage", stage: "blocked", reason: "infra" });
    expect((await readWave(ONE)).events).toEqual([{ at: "t2", kind: "stage", stage: "blocked", reason: "infra" }]);
  });

  test("listWaves answers by scope, plan and ids whatever the scope, narrowed by repo and tag", async () => {
    const [open, recent, old] = [uuid(11), uuid(12), uuid(13)];
    const plan = "repo-dir/plan-a";
    mkdirSync(join(scratch, "stores", plan, "run"), { recursive: true });
    const longAgo = new Date(Date.now() - 2 * RECENT_WAVES_MS).toISOString();
    await createWave(declaration(open, { repo: "/r1", tag: "x/open", plan, createdAt: "2026-01-01T00:00:01.000Z" }));
    await createWave(declaration(recent, { repo: "/r1", tag: "y/recent", plan: null, createdAt: "2026-01-01T00:00:02.000Z" }));
    await createWave(declaration(old, { repo: "/r2", tag: "x/old", plan, createdAt: "2026-01-01T00:00:03.000Z" }));
    await appendWaveEvent(recent, { kind: "stage", stage: "merged", reason: null });
    await appendWaveEvent(old, { at: longAgo, kind: "stage", stage: "cancelled", reason: null });
    const cases: [WaveFilter, string[]][] = [
      [{ scope: "open" }, [open]],
      [{}, [open, recent]],
      [{ scope: "all" }, [open, recent, old]],
      [{ plan, scope: "open" }, [open, old]],
      [{ ids: [old, uuid(99)], scope: "open" }, [old]],
      [{ repo: "/r1" }, [open, recent]],
      [{ repo: "/r2", scope: "all" }, [old]],
      [{ tag: "x", scope: "all" }, [open, old]],
    ];
    for (const [filter, ids] of cases) expect([filter, (await listWaves(filter)).map((wave) => wave.declaration.id)]).toEqual([filter, ids]);
  });

  test("concurrent compare-and-appends of two processes each decide from the fold with every earlier append in it", async () => {
    await createWave(declaration(ONE));
    const appendsPerProcess = 10;
    const script = `import { appendWaveEvents } from ${JSON.stringify(join(import.meta.dir, "waves.ts"))};
import { spec } from ${JSON.stringify(join(import.meta.dir, "wave-test-kit.ts"))};
for (let i = 0; i < ${appendsPerProcess}; i++) await appendWaveEvents(${JSON.stringify(ONE)}, (fold) => [{ kind: "tasks", tasks: [spec("k" + fold.tasks.length)] }]);`;
    const run = () => promisify(execFile)(process.execPath, ["-e", script], { env: { ...process.env }, encoding: "utf8" });
    await Promise.all([run(), run()]);
    const wave = await readWave(ONE);
    const keysInLogOrder = wave.events.flatMap((event) => (event.kind === "tasks" ? event.tasks.map((task) => task.key) : []));
    const expectedKeys = Array.from({ length: 2 * appendsPerProcess }, (_, index) => `k${index}`);
    expect([keysInLogOrder, wave.fold.tasks.map((task) => task.key)]).toEqual([expectedKeys, expectedKeys]);
  });

  test("a wave read back after its kept fold was removed folds the same state; no fold.json is written", async () => {
    await createWave(declaration(ONE));
    await appendWaveEvents(ONE, [{ kind: "tasks", tasks: [spec("a")] }, { kind: "stage", stage: "reviewing", reason: null }]);
    const before = await readWave(ONE);
    rmSync(join(waveDir(ONE), "wave.fold"));
    expect(await readWave(ONE)).toEqual(before);
    expect(existsSync(join(waveDir(ONE), "fold.json"))).toBe(false);
  });

});

describe("foldWave", () => {

  test("a goal update clears the orchestration until a turn on that goal ends; orchestratedGoal names the last turn's goal", async () => {
    const readGoalWave = async (events: WaveEvent[]) => {
      const id = `${String(waves++).padStart(8, "0")}-0000-4000-8000-000000000000`;
      await createWave(declaration(id, { goal: "G0" }));
      await appendWaveEvents(id, events);
      return readWave(id);
    };
    const orchestratedG0: WaveEvent = { at: "t1", kind: "orchestrated", summary: "s0", goal: "G0" };
    const toG1: WaveEvent = { at: "t2", kind: "update", goal: "G1" };
    const cases: [WaveEvent[], [string | undefined, string | null, string | null]][] = [
      [[], ["G0", null, null]],
      [[{ at: "t1", kind: "orchestrated", summary: "s0", goal: "G0" }], ["G0", "s0", "G0"]],
      [[orchestratedG0, toG1], ["G1", null, "G0"]],
      [[orchestratedG0, toG1, { at: "t3", kind: "orchestrated", summary: "s1", goal: "G1" }], ["G1", "s1", "G1"]],
      [[orchestratedG0, toG1, { at: "t3", kind: "update", goal: "G2" }, { at: "t4", kind: "orchestrated", summary: "s1", goal: "G1" }], ["G2", null, "G1"]],
    ];
    for (const [events, expected] of cases) {
      const file = await readGoalWave(events);
      expect([file.fold.goal, file.fold.orchestration, orchestratedGoal(file)]).toEqual(expected);
    }
    const updated = await readGoalWave([toG1, { at: "t3", kind: "update", title: "T" }]);
    expect(updated.fold.updates.map((update) => update.fields)).toEqual([["goal"], ["title"]]);
  });

  test("returning to orchestrating ends the review: tasks may merge again", async () => {
    const reviewed: WaveEvent[] = [{ at: "t1", kind: "stage", stage: "reviewing", reason: null }, { at: "t2", kind: "stage", stage: "blocked", reason: "rejected" }];
    expect((await read(reviewed)).reviewBegan).toBe(true);
    expect((await read([...reviewed, { at: "t3", kind: "stage", stage: "orchestrating", reason: null }])).reviewBegan).toBe(false);
  });

  test("tasks and task: specs in order, ids once started; unknown keys and repeated keys change nothing", async () => {
    const fold = await read([
      { at: "t1", kind: "tasks", tasks: [spec("a"), spec("b", ["a"])] },
      { at: "t2", kind: "task", key: "a", taskId: "id-a", sessionId: "s-a" },
      { at: "t3", kind: "task", key: "zz", taskId: "id-z", sessionId: "s-z" },
      { at: "t4", kind: "tasks", tasks: [spec("c", ["a", "b"]), { ...spec("a"), title: "dup" }] },
    ]);
    expect(fold.tasks).toEqual([
      { ...spec("a"), taskId: "id-a", sessionId: "s-a" },
      { ...spec("b", ["a"]), taskId: null, sessionId: null },
      { ...spec("c", ["a", "b"]), taskId: null, sessionId: null },
    ]);
  });

  test("stage: the last one wins, the reason only while blocked", async () => {
    const blocked = await read([
      { at: "t1", kind: "stage", stage: "reviewing", reason: null },
      { at: "t2", kind: "stage", stage: "blocked", reason: "conflict" },
    ]);
    expect([blocked.stage, blocked.reason]).toEqual(["blocked", "conflict"]);
    const reviewing = await read([{ at: "t1", kind: "stage", stage: "reviewing", reason: "gates" }]);
    expect([reviewing.stage, reviewing.reason]).toEqual(["reviewing", null]);
  });

  test("gate, review and merge collect in order; merge keeps the last", async () => {
    const review = {
      round: 1,
      sessionId: "r-1",
      agent: { tier: "big" as const, model: "anthropic/claude", thinking: null },
      verdict: "rejected" as const,
      status: "ok",
      findings: [{ severity: "major" as const, file: "src/a.ts", line: 3, text: "wrong" }],
      usage: { input: 10, output: 5, cacheRead: 40, cacheWrite: 2, cost: 0.1 },
      wallMs: 900,
    };
    const step = (exitCode: number, durationMs: number, outputTail: string, flaky?: string[]) => ({ argv: ["bun", "test"], exitCode, killed: false, durationMs, outputTail, ...(flaky === undefined ? {} : { flaky }) });
    const fold = await read([
      { at: "t1", kind: "gate", phase: "review", steps: [step(0, 60, "types ok", ["a > b"]), step(0, 40, "tests ok")], commit: "c1" },
      { at: "t2", kind: "review", ...review },
      { at: "t3", kind: "gate", phase: "merge", steps: [step(1, 50, "1 failed")], baseRed: ["x.test.ts"] },
      { at: "t4", kind: "merge", from: "abc", to: "def" },
      { at: "t5", kind: "merge", from: "def", to: "fed" },
    ]);
    expect(fold.gates).toEqual([
      { at: "t1", phase: "review", passed: true, wallMs: 100, log: "tests ok", flaky: ["a > b"] },
      { at: "t3", phase: "merge", passed: false, wallMs: 50, log: "1 failed", baseRed: ["x.test.ts"] },
    ]);
    expect(fold.gatedCommit).toBe("c1");
    expect(fold.reviews).toEqual([{ at: "t2", ...review }]);
    expect(fold.merge).toEqual({ at: "t5", from: "def", to: "fed" });
  });

});

test("an update event sets the given body fields of a structured task and names them", async () => {
  const unitTest = { file: "src/a.test.ts", kind: "lasting" as const, proves: "a works" };
  const declared = { key: "a", title: "Task a", change: "do a", contracts: [{ name: "core" }], tests: [], after: [], id: "id-a" };
  const tests = [unitTest];
  const fold = await read([
    { at: "t1", kind: "tasks", tasks: [declared] },
    { at: "t2", kind: "update", key: "a", tests, contracts: [{ name: "api" }] },
  ]);
  expect(fold.tasks[0]).toMatchObject({ change: "do a", contracts: [{ name: "api" }], tests });
  expect(fold.updates.at(-1)?.fields.toSorted()).toEqual(["contracts", "tests"]);
});

test("the active stages of a wave come from its stored stage, its tasks, its scouts and its orchestrator, several at once", () => {
  const cases: [Parameters<typeof activeStages>[0], string[]][] = [
    [{ stage: "queued", tasks: ["pending"], scouting: false, orchestrating: false }, ["queued"]],
    [{ stage: "orchestrating", tasks: [], scouting: true, orchestrating: true }, ["scouting", "orchestrating"]],
    [{ stage: "orchestrating", tasks: ["running", "pending"], scouting: false, orchestrating: true }, ["orchestrating", "building"]],
    [{ stage: "orchestrating", tasks: ["done"], scouting: false, orchestrating: false }, []],
    [{ stage: "building", tasks: ["waiting_answer"], scouting: true, orchestrating: false }, ["scouting", "building"]],
    [{ stage: "reviewing", tasks: ["done"], scouting: false, orchestrating: false }, ["reviewing"]],
    [{ stage: "merging", tasks: ["done"], scouting: false, orchestrating: false }, ["merging"]],
    [{ stage: "merged", tasks: ["done"], scouting: false, orchestrating: false }, []],
  ];
  for (const [facts, stages] of cases) expect(activeStages(facts)).toEqual(stages);
});

describe("messages and a changed order", () => {

  test("an update with the wave's after queues it again until its start", async () => {
    for (const goal of [undefined, "G"]) {
      const events: WaveEvent[] = [{ at: "t1", kind: "tasks", tasks: [spec("a")] }, { at: "t2", kind: "update", after: ["w9"] }];
      const queued = await read(events, { goal });
      expect([queued.stage, queued.started, queued.after]).toEqual(["queued", false, ["w9"]]);
      expect(queued.updates.map((update) => update.fields)).toEqual([["after"]]);
      const started = await read([...events, { at: "t3", kind: "start", base: "b1" }], { goal });
      expect([started.started, started.stage]).toEqual([true, goal === undefined ? "building" : "orchestrating"]);
    }
  });

  test("untoldMessages: the messages after those told, each with the question it answers", () => {
    const question = (text: string, taskId: string | null = null): WaveEvent => ({ at: "t", kind: "note", by: "orchestrator", taskId, text });
    const message = (text: string): WaveEvent => ({ at: "t", kind: "message", text });
    const told = (count: number): WaveEvent => ({ at: "t", kind: "told", count });
    const cases: [WaveEvent[], { text: string; question: string | null }[]][] = [
      [[], []],
      [[question("Q1"), message("M1")], [{ text: "M1", question: "Q1" }]],
      [[question("Q1"), message("M1"), told(1)], []],
      [[question("Q1"), message("M1"), told(1), message("M2")], [{ text: "M2", question: null }]],
      [[message("M1"), message("M2"), told(1)], [{ text: "M2", question: null }]],
      [[question("coder's", "task-1"), message("M1")], [{ text: "M1", question: null }]],
    ];
    for (const [events, untold] of cases) expect(untoldMessages(events)).toEqual(untold);
  });

  test("untoldContractChanges: the changes after those told, never the wave's own writes", () => {
    const changes = [{ path: "run/contract/api/x", old: null, new: "x" }];
    const contract = (name: string, author: { by?: string; orchestrator?: string } = {}): WaveEvent => ({ at: "t", kind: "contract", name, paths: [], changes, done: [], ...author });
    const told = (count: number, contracts?: number): WaveEvent => ({ at: "t", kind: "told", count, ...(contracts === undefined ? {} : { contracts }) });
    const cases: [WaveEvent[], string[]][] = [
      [[], []],
      [[contract("other", { orchestrator: "w2" }), contract("session", { by: "s1" }), contract("nobody")], ["other", "session", "nobody"]],
      [[contract("own", { orchestrator: "w1" })], []],
      [[contract("first"), told(0, 1), contract("later")], ["later"]],
      [[contract("first"), told(1)], ["first"]],
    ];
    for (const [events, untold] of cases) expect(untoldContractChanges(events, "w1").map((event) => (event.kind === "contract" ? event.name : ""))).toEqual(untold);
  });

  test("awaitsWaveRuling: an orchestrated wave blocked as rejected awaits one ruling since its block", () => {
    const rejected: WaveEvent = { at: "t2", kind: "stage", stage: "blocked", reason: "rejected" };
    const reviewing: WaveEvent = { at: "t1", kind: "stage", stage: "reviewing", reason: null };
    const ruled: WaveEvent = { at: "t3", kind: "ruling", key: null };
    const cases: [events: WaveEvent[], isOrchestrated: boolean, expected: boolean][] = [
      [[reviewing, rejected], true, true],
      [[reviewing, rejected, ruled], true, false],
      [[reviewing, rejected], false, false],
      [[reviewing, { ...rejected, reason: "infra" }], true, false],
    ];
    for (const [events, isOrchestrated, expected] of cases) expect(awaitsWaveRuling("blocked", isOrchestrated, events)).toBe(expected);
  });

  test("waveTasksMerged: reviewing starts a wave after it, building does not", () => {
    expect(["building", "reviewing", "merging", "merged"].map((stage) => waveTasksMerged(stage as WaveStage))).toEqual([false, true, true, true]);
  });

});
