import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FactoryError } from "./core.ts";
import type { TaskRole } from "./task-shape.ts";
import type { WaveEvent } from "./waves.ts";
import { allCancelled, passedReview, stackOf, strandedKeys, checkFileOverlaps, fileHolders, readyForReview, startableKeys, stuckKeys, unreachableKeys, validateTaskSpecs, waveCounts, waveTaskState } from "./wave-tasks.ts";
import { folded, held, read, spec, stage, states } from "./wave-test-kit.ts";
import type { State } from "./state.ts";
import { restoreEnv } from "./core-test-kit.ts";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "factory-wave-tasks-test-")));
const savedEnv = { ...process.env };
process.env.PI_CODING_AGENT_DIR = join(scratch, "agent");

afterAll(() => {
  restoreEnv(savedEnv);
  rmSync(scratch, { recursive: true, force: true });
});

beforeEach(() => {
  rmSync(join(scratch, "agent"), { recursive: true, force: true });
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
    const review = (verdict: "approved" | "rejected"): WaveEvent => ({ at: "t3", kind: "task_review", key: "a", taskId: "id-a", round: 1, tree: "t", base: "b", change: "c", contracts: null, sessionId: null, agent: { tier: "small", model: "test/reviewer", thinking: null }, verdict, status: "ok", findings: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, wallMs: 0 });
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
    const approved = (key: string): WaveEvent => ({ at: "t3", kind: "task_review", key, taskId: `id-${key}`, round: 1, tree: "t", base: "b", change: "c", contracts: null, sessionId: null, agent: { tier: "small", model: "test/reviewer", thinking: null }, verdict: "approved", status: "ok", findings: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, wallMs: 0 });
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

test("validateTaskSpecs keeps a task role when given and refuses an unknown one", () => {
  const cases: { role?: string; expected: TaskRole | undefined | "invalid" }[] = [{ role: "documenter", expected: "documenter" }, { expected: undefined }, { role: "writer", expected: "invalid" }];
  for (const { role, expected } of cases) {
    const raw = [{ key: "a", title: "feat: Task a", request: "do a", ...(role === undefined ? {} : { role }) }];
    if (expected === "invalid") {
      expect(() => validateTaskSpecs(raw)).toThrow(expect.objectContaining({ code: "invalid" }));
      continue;
    }
    const [entry] = validateTaskSpecs(raw);
    expect(entry!.role).toBe(expected);
    expect("role" in entry!).toBe(expected !== undefined);
  }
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

describe("held tasks, messages and a changed order", () => {

  test("readyForReview: not while tasks are held", async () => {
    const done = states({ a: "done" });
    const base: WaveEvent[] = [{ at: "t1", kind: "tasks", tasks: [spec("a")] }, { at: "t1", kind: "task", key: "a", taskId: "id-a", sessionId: "s-a" }];
    expect(readyForReview(await read(base), done)).toBe(true);
    expect(readyForReview(await read([...base, held("b", ["w1"])]), done)).toBe(false);
    expect(readyForReview(await read([...base, held("b", ["w1"]), stage("orchestrating"), stage("building")]), done)).toBe(true);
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
});
