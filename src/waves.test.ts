import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FactoryError } from "./core.ts";
import { waveTasksMerged, activeStages, orchestratedGoal, allCancelled, passedReview, stackOf, strandedKeys, appendWaveEvent, checkFileOverlaps, appendWaveEvents, createWave, fileHolders, readWave, readyForReview, startableKeys, stuckKeys, unreachableKeys, untoldContractChanges, untoldMessages, validateTaskSpecs, waveCounts, waveTaskState, type WaveDeclaration, type WaveEvent, type WaveFold, type WaveStage } from "./waves.ts";
import type { State } from "./state.ts";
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

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}
const ONE = uuid(1);

function declaration(id: string, overrides: Partial<WaveDeclaration> = {}): WaveDeclaration {
  return {
    id,
    repo: "/repo/a",
    tag: "factory/w1",
    plan: "plan/w1.md",
    title: "Wave one",
    request: "Review the wave",
    branch: "main-factory-w1",
    target: "main",
    base: "abc123",
    origin: "session-0",
    createdAt: "2026-01-01T00:00:00.000Z",
    overrides: {},
    ...overrides,
  };
}

const spec = (key: string, after: string[] = []) => ({ key, title: `Task ${key}`, request: `do ${key}`, after, id: `id-${key}` });
const states = (entries: Record<string, State | null>) => new Map(Object.entries(entries));

let waves = 100;
/** The fold `readWave` answers for a new wave with `events` (its own home: the id's first 8 characters name it). */
async function read(events: WaveEvent[], overrides: Partial<WaveDeclaration> = {}): Promise<WaveFold> {
  const id = `${String(waves++).padStart(8, "0")}-0000-4000-8000-000000000000`;
  await createWave(declaration(id, overrides));
  await appendWaveEvents(id, events);
  return (await readWave(id)).fold;
}

function folded(tasks: ReturnType<typeof spec>[], started: string[] = []): Promise<WaveFold> {
  const events: WaveEvent[] = [{ at: "t1", kind: "tasks", tasks }];
  for (const key of started) events.push({ at: "t2", kind: "task", key, taskId: `id-${key}`, sessionId: `s-${key}` });
  return read(events);
}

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

describe("scheduling", () => {
  const fold = () => folded([spec("a"), spec("b"), spec("c", ["a", "b"]), spec("d", ["c"])], ["a", "b"]);

  test("waveTaskState: pending before start, running before the first state", async () => {
    const f = await fold();
    expect(f.tasks.map((task) => waveTaskState(task, states({ a: "blocked", d: "done" })))).toEqual(["blocked", "running", "pending", "pending"]);
  });

  test("startableKeys: unstarted tasks whose after tasks are all done", async () => {
    expect(startableKeys(await fold(), states({ a: "done", b: "running" }))).toEqual([]);
    expect(startableKeys(await fold(), states({ a: "done", b: "done" }))).toEqual(["c"]);
    expect(startableKeys(await folded([spec("a"), spec("b", ["a"]), spec("c")]), states({}))).toEqual(["a", "c"]);
  });

  test("unreachableKeys: unstarted tasks behind a cancelled one, directly or not", async () => {
    expect(unreachableKeys(await fold(), states({ a: "done", b: "running" }))).toEqual([]);
    expect(unreachableKeys(await fold(), states({ a: "cancelled", b: "done" }))).toEqual(["c", "d"]);
  });

  test("stuckKeys: unreachable tasks once nothing can start and no started task is active", async () => {
    // c and d wait behind the cancelled a; b still runs (or has no state yet): it may poke the wave, nothing is stuck yet.
    expect(stuckKeys(await fold(), states({ a: "cancelled", b: "running" }))).toEqual([]);
    expect(stuckKeys(await fold(), states({ a: "cancelled" }))).toEqual([]);
    expect(stuckKeys(await fold(), states({ a: "cancelled", b: null }))).toEqual([]);
    // Every started task rests: nothing will ever move the wave without the supervisor.
    expect(stuckKeys(await fold(), states({ a: "cancelled", b: "done" }))).toEqual(["c", "d"]);
    expect(stuckKeys(await fold(), states({ a: "cancelled", b: "blocked" }))).toEqual(["c", "d"]);
    // A task that can still start is no stuck wave: the runner starts it.
    const startable = await folded([spec("a"), spec("b", ["a"]), spec("c")], ["a"]);
    expect(stuckKeys(startable, states({ a: "cancelled" }))).toEqual([]);
    expect(stuckKeys(await fold(), states({ a: "done", b: "done" }))).toEqual([]);
  });

  test("stackOf: not-done tasks reached through after, predecessors first, each once", async () => {
    const wave = await folded([spec("a"), spec("b", ["a"]), spec("c", ["b"]), spec("d", ["a", "c"]), spec("e", ["nope"])], ["a", "b", "c", "d", "e"]);
    const cases: [Record<string, State>, string[][]][] = [
      [{}, [["a", "b"], ["a", "b", "c"], ["nope"]]],
      [{ a: "done" }, [["b"], ["b", "c"], ["nope"]]],
      [{ a: "done", b: "done" }, [[], ["c"], ["nope"]]],
      [{ a: "done", b: "cancelled" }, [["b"], ["b", "c"], ["nope"]]],
    ];
    for (const [given, expected] of cases) expect(["c", "d", "e"].map((key) => stackOf(wave, key, states(given)))).toEqual(expected);
    const cycle = await folded([spec("a", ["c"]), spec("b", ["a"]), spec("c", ["b"])]);
    expect(stackOf(cycle, "c", states({}))).toEqual(["a", "b"]);
  });

  test("passedReview: merging or reviewing with the last review approved", async () => {
    const review = (verdict: "approved" | "rejected"): WaveEvent => ({ at: "t3", kind: "task_review", key: "a", taskId: "id-a", round: 1, tree: "t", base: "b", change: "c", contracts: null, sessionId: null, model: null, verdict, status: "ok", findings: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, wallMs: 0 });
    const wave = (started: boolean, verdicts: ("approved" | "rejected")[]) => {
      const events: WaveEvent[] = [{ at: "t1", kind: "tasks", tasks: [spec("a")] }];
      if (started) events.push({ at: "t2", kind: "task", key: "a", taskId: "id-a", sessionId: "s-a" });
      return read([...events, ...verdicts.map(review)]);
    };
    const cases: [boolean, ("approved" | "rejected")[], State | null, boolean][] = [
      [true, ["approved"], "merging", true],
      [true, ["rejected", "approved"], "reviewing", true],
      [true, ["approved", "rejected"], "reviewing", false],
      [true, [], "reviewing", false],
      [true, ["approved"], "running", false],
      [true, ["approved"], "done", false],
      [false, [], null, false],
    ];
    for (const [started, verdicts, state, passes] of cases) {
      const fold = await wave(started, verdicts);
      const passed = passedReview(fold, fold.tasks[0]!, states({ a: state }));
      expect(passed === null ? null : passed.verdict).toEqual(passes ? "approved" : null);
    }
  });

  test("startableKeys: unstarted tasks whose stack has passed its review", async () => {
    const approved = (key: string): WaveEvent => ({ at: "t3", kind: "task_review", key, taskId: `id-${key}`, round: 1, tree: "t", base: "b", change: "c", contracts: null, sessionId: null, model: null, verdict: "approved", status: "ok", findings: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, wallMs: 0 });
    const started = (key: string): WaveEvent => ({ at: "t2", kind: "task", key, taskId: `id-${key}`, sessionId: `s-${key}` });
    const pair = (reviewed: boolean) => read([{ at: "t1", kind: "tasks", tasks: [spec("a"), spec("b", ["a"])] }, started("a"), ...(reviewed ? [approved("a")] : [])]);
    const pairCases: [State, boolean, boolean][] = [
      ["done", false, true],
      ["merging", true, true],
      ["reviewing", true, true],
      ["reviewing", false, false],
      ["running", true, false],
      ["cancelled", true, false],
    ];
    for (const [state, reviewed, startable] of pairCases) {
      expect(startableKeys(await pair(reviewed), states({ a: state })).includes("b")).toBe(startable);
    }
    const chain = await read([{ at: "t1", kind: "tasks", tasks: [spec("a"), spec("b", ["a"]), spec("c", ["b"])] }, started("a"), started("b"), approved("a"), approved("b")]);
    expect(startableKeys(chain, states({ a: "merging", b: "reviewing" }))).toEqual(["c"]);
    expect(startableKeys(chain, states({ a: "running", b: "reviewing" }))).toEqual([]);
  });

  test("strandedKeys: started live tasks whose stack holds a cancelled or missing task", async () => {
    const wave = await folded(
      [spec("x"), spec("y"), spec("a", ["x"]), spec("b", ["a"]), spec("c", ["nope"]), spec("p", ["x"]), spec("dn", ["x"]), spec("cn", ["x"]), spec("r", ["y"])],
      ["x", "y", "a", "b", "c", "dn", "cn", "r"],
    );
    expect(strandedKeys(wave, states({ x: "cancelled", y: "blocked", dn: "done", cn: "cancelled" }))).toEqual(["a", "b", "c"]);
  });

  test("a tasks event's dropped keys: pending tasks that count as cancelled from then on; started ones stay", async () => {
    const events: WaveEvent[] = [
      { at: "t1", kind: "tasks", tasks: [spec("a"), spec("b", ["a"]), spec("c", ["b"])] },
      { at: "t2", kind: "task", key: "a", taskId: "id-a", sessionId: "s-a" },
      { at: "t3", kind: "tasks", tasks: [spec("d", ["a"])], dropped: ["a", "b", "c", "nope"] },
    ];
    const f = await read(events);
    const done = states({ a: "cancelled" });
    expect(f.tasks.map((task) => [task.key, waveTaskState(task, done)])).toEqual([
      ["a", "cancelled"],
      ["b", "cancelled"],
      ["c", "cancelled"],
      ["d", "pending"],
    ]);
    expect([unreachableKeys(f, done), startableKeys(f, states({ a: "done" })), waveCounts(f, done)]).toEqual([["d"], ["d"], { total: 1, done: 0 }]);
    expect(f.tasks[0]?.dropped).toBeUndefined();
  });

  test("readyForReview: every task done or cancelled, at least one done", async () => {
    const all = await folded([spec("a"), spec("b"), spec("c", ["a"])], ["a", "b", "c"]);
    expect(readyForReview(all, states({ a: "done", b: "cancelled", c: "done" }))).toBe(true);
    expect(readyForReview(all, states({ a: "done", b: "blocked", c: "done" }))).toBe(false);
    expect(readyForReview(all, states({ a: "cancelled", b: "cancelled", c: "cancelled" }))).toBe(false);
    expect(readyForReview(await fold(), states({ a: "done", b: "done" }))).toBe(false);
    expect(readyForReview(await folded([]), states({}))).toBe(false);
  });

  test("allCancelled: tasks, all cancelled", async () => {
    const all = await folded([spec("a"), spec("b")], ["a", "b"]);
    expect(allCancelled(all, states({ a: "cancelled", b: "cancelled" }))).toBe(true);
    expect(allCancelled(all, states({ a: "cancelled", b: "done" }))).toBe(false);
    expect(allCancelled(await folded([spec("a"), spec("b")], ["a"]), states({ a: "cancelled" }))).toBe(false);
    expect(allCancelled(await folded([]), states({}))).toBe(false);
  });

  test("waveCounts: cancelled tasks are in neither", async () => {
    expect(waveCounts(await fold(), states({ a: "done", b: "cancelled" }))).toEqual({ total: 3, done: 1 });
    expect(waveCounts(await fold(), states({}))).toEqual({ total: 4, done: 0 });
  });
});

test("validateTaskSpecs refuses each malformed spec, a repeated key, an unknown or own after, and a cycle", () => {
  const rows: [unknown, { key: string }[]][] = [
    [[], []],
    ["a", []],
    [[1], []],
    [[spec("a b")], []],
    [[spec("a"), spec("a")], []],
    [[spec("a")], [{ key: "a" }]],
    [[{ ...spec("a"), title: " " }], []],
    [[{ key: "a", title: "t" }], []],
    [[{ ...spec("a"), after: "b" }], []],
    [[{ ...spec("a"), model: "a/b" }], []],
    [[spec("a", ["x"])], [{ key: "b" }]],
    [[spec("a", ["a"])], []],
    [[spec("a", ["c"]), spec("b", ["a"]), spec("c", ["b"])], []],
  ];
  const code = ([raw, existing]: (typeof rows)[number]) => {
    try {
      validateTaskSpecs(raw, existing);
      return null;
    } catch (error) {
      return (error as FactoryError).code;
    }
  };
  expect(rows.map(code)).toEqual(rows.map(() => "invalid"));
});

test("validateTaskSpecs normalises a structured body and refuses change without tests", () => {
  const [entry] = validateTaskSpecs([{ key: "a", title: "feat: Task a", change: "do a", tests: {} }]);
  expect(entry).toMatchObject({ change: "do a", contracts: [], facts: [], tests: { acceptance: [], unit: [], integration: [] } });
  expect("request" in entry!).toBe(false);
  const refusal = (() => {
    try {
      validateTaskSpecs([{ key: "b", title: "feat: Task b", change: "do b" }]);
    } catch (error) {
      return (error as FactoryError).code;
    }
  })();
  expect(refusal).toBe("invalid");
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

test("checkFileOverlaps refuses overlapping files of unordered tasks, in the wave and against an open wave", () => {
  type Task = { key: string; after?: string[]; files?: string[] };
  const rows: [Task[], Task[], boolean][] = [
    [[{ key: "a", files: ["src/x.ts"] }, { key: "b", files: ["src/x.ts"] }], [], true],
    [[{ key: "a", files: ["src/"] }, { key: "b", files: ["src/x.ts"] }], [], true],
    [[{ key: "a", files: ["src/x.ts"] }, { key: "b", files: ["src/xy.ts"] }], [], false],
    [[{ key: "a", files: ["src/"] }, { key: "m", after: ["a"] }, { key: "b", after: ["m"], files: ["src/x.ts"] }], [], false],
    [[{ key: "a", files: ["src/x.ts"] }, { key: "b" }], [], false],
    [[{ key: "a", files: ["src/x.ts"] }], [{ key: "c", files: ["src/"] }], true],
  ];
  const refused = ([tasks, other]: (typeof rows)[number]) => {
    try {
      checkFileOverlaps(tasks, [{ tag: "other", tasks: other }]);
      return false;
    } catch (error) {
      return (error as FactoryError).code === "refused";
    }
  };
  expect(rows.map(refused)).toEqual(rows.map(([, , expected]) => expected));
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

  const held = (key: string, by: string[]): WaveEvent => ({ at: "t1", kind: "held", key, by });
  const stage = (to: "building" | "orchestrating"): WaveEvent => ({ at: "t2", kind: "stage", stage: to, reason: null });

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

  test("readyForReview: not while tasks are held", async () => {
    const done = states({ a: "done" });
    const base: WaveEvent[] = [{ at: "t1", kind: "tasks", tasks: [spec("a")] }, { at: "t1", kind: "task", key: "a", taskId: "id-a", sessionId: "s-a" }];
    expect(readyForReview(await read(base), done)).toBe(true);
    expect(readyForReview(await read([...base, held("b", ["w1"])]), done)).toBe(false);
    expect(readyForReview(await read([...base, held("b", ["w1"]), stage("orchestrating"), stage("building")]), done)).toBe(true);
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

  test("fileHolders: the waves sharing a path, each once", () => {
    const wave = (id: string, ...files: (string[] | undefined)[]) => ({ id, tasks: files.map((paths) => (paths === undefined ? {} : { files: paths })) });
    const cases: [string[], ReturnType<typeof wave>[], string[]][] = [
      [["src/a.ts"], [wave("w1", ["src/a.ts"], ["src/a.ts"])], ["w1"]],
      [["src/"], [wave("w1", ["src/a.ts"])], ["w1"]],
      [["src/a.ts"], [wave("w1", ["src/"])], ["w1"]],
      [["src/a.ts"], [wave("w1", ["src/b.ts"]), wave("w2", undefined)], []],
      [["src/a.ts", "lib/"], [wave("w1", ["lib/x.ts"]), wave("w2", ["docs/"]), wave("w3", undefined, ["src/a.ts"])], ["w1", "w3"]],
    ];
    for (const [files, others, holders] of cases) expect(fileHolders(files, others)).toEqual(holders);
  });

  test("waveTasksMerged: reviewing starts a wave after it, building does not", () => {
    expect(["building", "reviewing", "waiting_approve", "merging", "merged"].map((stage) => waveTasksMerged(stage as WaveStage))).toEqual([false, true, true, true, true]);
  });

});
