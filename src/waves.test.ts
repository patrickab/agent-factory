import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { waveTasksMerged, activeStages, orchestratedGoal, appendWaveEvent, appendWaveEvents, createWave, readWave, untoldContractChanges, untoldMessages, type WaveDeclaration, type WaveEvent, type WaveFold, type WaveStage } from "./waves.ts";
import { declaration, held, read, spec, stage, uuid } from "./wave-test-kit.ts";
import { wavePath } from "./wave-poke.ts";
import { restoreEnv } from "./core-test-kit.ts";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "factory-waves-test-")));
const savedEnv = { ...process.env };
process.env.PI_CODING_AGENT_DIR = join(scratch, "agent");

afterAll(() => {
  restoreEnv(savedEnv);
  rmSync(scratch, { recursive: true, force: true });
});

beforeEach(() => {
  rmSync(join(scratch, "agent"), { recursive: true, force: true });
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

});

test("a log written before the rename reads as the same log in today's names", async () => {
  const at = "2026-01-01T00:00:00.000Z";
  const wave = (n: number, roles: Record<string, string>, events: Record<string, unknown>[]) => {
    const id = `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
    const lines = [{ ...declaration(id), overrides: { roles } }, ...events].map((line) => JSON.stringify(line));
    return { id, text: `${lines.join("\n")}\n` };
  };
  const oldWave = wave(201, { advisor: "big", coder: "small" }, [
    { at, kind: "stage", stage: "advising", reason: null },
    { at, kind: "advised", summary: "planned two tasks", goal: "build it" },
    { at, kind: "note", text: "which file?", taskId: null, by: "advisor" },
    { at, kind: "contract", name: "c", paths: ["p"], done: [], advisor: ONE },
  ]);
  const newWave = wave(202, { coder: "small", orchestrator: "big" }, [
    { at, kind: "stage", stage: "orchestrating", reason: null },
    { at, kind: "orchestrated", summary: "planned two tasks", goal: "build it" },
    { at, kind: "note", text: "which file?", taskId: null, by: "orchestrator" },
    { at, kind: "contract", name: "c", paths: ["p"], done: [], orchestrator: ONE },
  ]);
  for (const { id, text } of [oldWave, newWave]) {
    await createWave(declaration(id));
    writeFileSync(wavePath(id), text);
  }
  const [oldRead, newRead] = [await readWave(oldWave.id), await readWave(newWave.id)];
  expect(oldRead.declaration.overrides).toEqual(newRead.declaration.overrides);
  expect(oldRead.events).toEqual(newRead.events);
  const withoutIdentity = (fold: WaveFold) => JSON.parse(JSON.stringify(fold).replaceAll(fold.id, "ID"));
  expect(withoutIdentity(oldRead.fold)).toEqual(withoutIdentity(newRead.fold));
  expect(readFileSync(wavePath(oldWave.id), "utf8")).toBe(oldWave.text);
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
      [[{ at: "t1", kind: "orchestrated", summary: "s0" }], ["G0", "s0", "G0"]],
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
    const reviewed: WaveEvent[] = [{ at: "t1", kind: "stage", stage: "reviewing", reason: null }, { at: "t2", kind: "stage", stage: "rejected", reason: null }];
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
    const rejected = await read([{ at: "t1", kind: "stage", stage: "rejected", reason: "gates" }]);
    expect([rejected.stage, rejected.reason]).toEqual(["rejected", null]);
  });

  test("gate, review and merge collect in order; merge keeps the last", async () => {
    const review = {
      round: 1,
      sessionId: "r-1",
      model: "anthropic/claude",
      verdict: "rejected" as const,
      status: "ok",
      findings: [{ severity: "major" as const, file: "src/a.ts", line: 3, text: "wrong" }],
      usage: { input: 10, output: 5, cacheRead: 40, cacheWrite: 2, cost: 0.1 },
      wallMs: 900,
    };
    const fold = await read([
      { at: "t1", kind: "gate", phase: "review", passed: true, wallMs: 100, log: "/logs/g1" },
      { at: "t2", kind: "review", ...review },
      { at: "t3", kind: "gate", phase: "merge", passed: false, wallMs: 50, log: null },
      { at: "t4", kind: "merge", from: "abc", to: "def" },
      { at: "t5", kind: "merge", from: "def", to: "fed" },
    ]);
    expect(fold.gates).toEqual([
      { at: "t1", phase: "review", passed: true, wallMs: 100, log: "/logs/g1" },
      { at: "t3", phase: "merge", passed: false, wallMs: 50, log: null },
    ]);
    expect(fold.reviews).toEqual([{ at: "t2", ...review }]);
    expect(fold.merge).toEqual({ at: "t5", from: "def", to: "fed" });
  });

});

test("an update event sets the given body fields of a structured task and names them", async () => {
  const unitTest = { file: "src/a.test.ts", interface: "a()", given: "g", when: "w", then: "t" };
  const declared = { key: "a", title: "Task a", change: "do a", contracts: [{ name: "core" }], facts: ["map/a"], tests: { acceptance: [], unit: [], integration: [] }, after: [], id: "id-a" };
  const tests = { acceptance: [], unit: [unitTest], integration: [] };
  const fold = await read([
    { at: "t1", kind: "tasks", tasks: [declared] },
    { at: "t2", kind: "update", key: "a", tests, facts: ["map/b"] },
  ]);
  expect(fold.tasks[0]).toMatchObject({ change: "do a", contracts: [{ name: "core" }], facts: ["map/b"], tests });
  expect(fold.updates.at(-1)?.fields.toSorted()).toEqual(["facts", "tests"]);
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

describe("held tasks, messages and a changed order", () => {

  test("heldBy collects the holders until the wave orchestrates or queues again", async () => {
    const twoHeld = [held("a", ["w1"]), held("b", ["w1", "w2"])];
    const cases: [WaveEvent[], Partial<WaveDeclaration>, string[]][] = [
      [twoHeld, {}, ["w1", "w2"]],
      [[...twoHeld, stage("building")], {}, ["w1", "w2"]],
      [[...twoHeld, stage("building"), stage("orchestrating")], {}, []],
      [[held("a", ["w1"]), { at: "t2", kind: "update", after: ["w3"] }], {}, []],
      [[held("a", ["w1"]), { at: "t2", kind: "start", base: "b1" }], { after: ["w0"] }, []],
    ];
    for (const [events, overrides, heldBy] of cases) expect((await read(events, overrides)).heldBy).toEqual(heldBy);
  });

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
    const contract = (name: string, author: { by?: string; orchestrator?: string } = {}, withChanges = true): WaveEvent => ({ at: "t", kind: "contract", name, paths: [], done: [], ...(withChanges ? { changes } : {}), ...author });
    const told = (count: number, contracts?: number): WaveEvent => ({ at: "t", kind: "told", count, ...(contracts === undefined ? {} : { contracts }) });
    const cases: [WaveEvent[], string[]][] = [
      [[], []],
      [[contract("other", { orchestrator: "w2" }), contract("session", { by: "s1" }), contract("nobody")], ["other", "session", "nobody"]],
      [[contract("own", { orchestrator: "w1" })], []],
      [[contract("bare", {}, false)], []],
      [[contract("first"), told(0, 1), contract("later")], ["later"]],
      [[contract("first"), told(1)], ["first"]],
    ];
    for (const [events, untold] of cases) expect(untoldContractChanges(events, "w1").map((event) => (event.kind === "contract" ? event.name : ""))).toEqual(untold);
  });

  test("waveTasksMerged: reviewing starts a wave after it, building does not", () => {
    expect(["building", "reviewing", "waiting_approve", "merging", "merged"].map((stage) => waveTasksMerged(stage as WaveStage))).toEqual([false, true, true, true, true]);
  });

});
