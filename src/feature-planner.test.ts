/** Late declaration of a plan's waves from its execution plan (`feature-planner.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { callAction } from "./core.ts";
import { caseDir, caseTests, expectError, git, makeRepo, until, useCoreFixture } from "./core-test-kit.ts";
import { readArchitectLog } from "./architect.ts";
import { plannedStates, readExecutionPlan, type PlannedState } from "./execution-plan.ts";
import { writeFakeMemoryStore, writeStore } from "./fake-memory-store.ts";
import { advancePlan, declarePlanned, planSettled, returnWaves, rewriteStaleMap } from "./feature-planner.ts";
import { readPlan } from "./feature-plans.ts";
import { scoutDirs, scoutView } from "./scouts.ts";
import { lockFile, lockHeld, unlockFile } from "./lock.ts";
import { readPlanFile } from "./plan-file.ts";
import { appendPlannerEvent, plannerDir, plannerLockPath, readPlannerLog } from "./planner.ts";
import { stopWaveRunners } from "./wave-poke.ts";
import { appendWaveEvent, readWave, type WaveView } from "./waves.ts";
import { joinQueue, leaveQueue } from "./queue.ts";
import { runWave } from "./wave-runner.ts";

useCoreFixture();
const test = caseTests();

type Plan = { repo: string; store: string; branch: string; worktree: string };
type Arranged = { waves: PlannedState[]; declared: string[]; failed: unknown[] };
type WaveWithRequests = Omit<WaveView, "tasks"> & { tasks: (WaveView["tasks"][number] & { request: string })[] };

async function startedPlan(): Promise<Plan> {
  writeFakeMemoryStore(join(caseDir, "bin"));
  mkdirSync(join(caseDir, "stores"));
  Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
  const repo = makeRepo();
  await callAction("repos.add", {}, { cwd: repo });
  const plan = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as Omit<Plan, "repo">;
  return { repo, ...plan };
}

const writtenTask = (key: string) => ({ key, title: `feat: Task ${key}`, request: `do ${key} as written` });
const entry = (tag: string, goals: string[], extra: Record<string, unknown> = {}) => ({ tag, title: `feat: Wave ${tag}`, goals, scope: `scope of ${tag}`, after: [], reading: [], tasks: [], orchestrated: true, ...extra });

/** Hold the planner's lock so that no write or arrange starts a planner runner; answers its release. */
async function holdPlanner(plan: Plan): Promise<() => Promise<void>> {
  const lock = plannerLockPath(plannerDir(plan.store));
  mkdirSync(plannerDir(plan.store), { recursive: true });
  await lockFile(lock, "held by the test");
  return () => unlockFile(lock);
}

async function writeGoals(plan: Plan, goals: unknown[]): Promise<void> {
  await callAction("plans.write", { plan: plan.store, goals }, { cwd: plan.repo });
}
const arrange = async (plan: Plan, waves: unknown[]) => (await callAction("plans.arrange", { plan: plan.store, waves }, { cwd: plan.repo })) as Arranged;
const planWaves = async (plan: Plan) => ((await callAction("waves.list", {})) as { waves: WaveView[] }).waves.filter((wave) => wave.plan === plan.store);
const waveTagged = async (plan: Plan, tag: string) => (await planWaves(plan)).find((wave) => wave.tag === tag);
const plannerEnds = async (plan: Plan) => (await readPlannerLog(plan.store)).filter((event) => event.kind === "end");
const getWave = async (id: string) => ((await callAction("waves.get", { id })) as { wave: WaveWithRequests }).wave;

/** Goals `a` (a written task `t1`) and `b`; `m1/one` declared as the tasks of `a`, `m1/two` after it planned. */
async function arrangedPlan(): Promise<{ plan: Plan; first: Arranged; releasePlanner: () => Promise<void> }> {
  const plan = await startedPlan();
  const releasePlanner = await holdPlanner(plan);
  await writeGoals(plan, [
    { id: "a", title: "Goal a", requirements: ["REQ-A"], tasks: [writtenTask("t1")] },
    { id: "b", title: "Goal b", requirements: ["REQ-B"] },
  ]);
  const first = await arrange(plan, [entry("m1/one", ["a"], { tasks: ["t1"], orchestrated: false }), entry("m1/two", ["b"], { after: ["m1/one"], scope: "SCOPE-TWO", thinking: "low" })]);
  return { plan, first, releasePlanner };
}

describe("plans.arrange", () => {
  test("declares an entry once the wave it comes after is merging", async () => {
    const { plan, releasePlanner } = await arrangedPlan();
    try {
      const one = (await waveTagged(plan, "m1/one"))!;
      await stopWaveRunners(one.id);
      await appendWaveEvent(one.id, { kind: "stage", stage: "merging", reason: null });
      expect((await advancePlan(plan.store, {})).declared).toEqual(["m1/two"]);
      expect((await waveTagged(plan, "m1/two"))?.after).toEqual([one.id]);
    } finally {
      await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
      await releasePlanner();
    }
  });

  test("a merging wave's runner starts the next entry's wave before its merge", async () => {
    const { plan, releasePlanner } = await arrangedPlan();
    const ahead = await joinQueue(join(plan.repo, ".git"));
    try {
      const one = (await waveTagged(plan, "m1/one"))!;
      await stopWaveRunners(one.id);
      await appendWaveEvent(one.id, { kind: "stage", stage: "merging", reason: null });
      const running = runWave(one.id);
      const isTwoStarted = async () => {
        const two = await waveTagged(plan, "m1/two");
        return two !== undefined && (await readWave(two.id)).events.some((event) => event.kind === "start");
      };
      await until(isTwoStarted);
      expect((await readWave(one.id)).fold.stage).toBe("merging");
      await leaveQueue(ahead);
      expect(await running).toBe(0);
    } finally {
      await leaveQueue(ahead);
      await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
      await releasePlanner();
    }
  });

  test("declares the entries that wait for nothing, and the rest once what they wait for merged", async () => {
    const { plan, first, releasePlanner } = await arrangedPlan();
    try {
      expect(first.declared).toEqual(["m1/one"]);
      expect(first.waves.find((wave) => wave.tag === "m1/two")).toMatchObject({ state: "planned", waits: ["m1/one"] });
      const one = await getWave((await waveTagged(plan, "m1/one"))!.id);
      expect([one.goals, one.goal, one.tasks.map((task) => [task.key, task.request])]).toEqual([["a"], undefined, [["t1", "do t1 as written"]]]);
      expect("thinking" in one).toBe(false);
      expect(await waveTagged(plan, "m1/two")).toBeUndefined();

      await stopWaveRunners(one.id);
      await appendWaveEvent(one.id, { kind: "stage", stage: "merged", reason: null });
      expect((await advancePlan(plan.store, {})).declared).toEqual(["m1/two"]);
      const two = await getWave((await waveTagged(plan, "m1/two"))!.id);
      expect([two.goals, two.thinking]).toEqual([["b"], "low"]);
      expect([two.goal?.includes("SCOPE-TWO"), two.goal?.includes("REQ-B"), two.goal?.includes("REQ-A")]).toEqual([true, true, false]);
      expect((await advancePlan(plan.store, {})).declared).toEqual([]);
    } finally {
      await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
      await releasePlanner();
    }
  });

  const pendingCases = [
    { name: "a pending change of the declared wave's goal is flushed whole before it is declared", goalB: "REQ-B-NEW", isFlushed: true },
    { name: "a pending change of another goal stays pending", goalB: "REQ-B", isFlushed: false },
  ];
  for (const { name, goalB, isFlushed } of pendingCases) test(name, async () => {
    const { plan, releasePlanner } = await arrangedPlan();
    try {
      const one = (await waveTagged(plan, "m1/one"))!;
      await stopWaveRunners(one.id);
      await appendWaveEvent(one.id, { kind: "stage", stage: "merged", reason: null });
      const pendingGoals = [
        { id: "a", title: "Goal a renamed", requirements: ["REQ-A"], tasks: [writtenTask("t1")] },
        { id: "b", title: "Goal b", requirements: [goalB] },
      ];
      await callAction("plans.write", { plan: plan.store, goals: pendingGoals, pending: true }, { cwd: plan.repo });

      expect((await advancePlan(plan.store, {})).declared).toEqual(["m1/two"]);
      const two = await getWave((await waveTagged(plan, "m1/two"))!.id);
      const pending = (await callAction("plans.pending", { plan: plan.store })) as { changes: { goal: string }[] };
      const state = (await callAction("plans.get", { plan: plan.store })) as { goals: { id: string; title: string; requirements: string[] }[] };
      const [goalA, goalBState] = state.goals;
      expect([two.goal?.includes(goalB), two.goal?.includes("REQ-B-NEW") === isFlushed]).toEqual([true, true]);
      expect(pending.changes.map((change) => change.goal)).toEqual(isFlushed ? [] : ["a"]);
      expect([goalA.title, goalBState.requirements]).toEqual([isFlushed ? "Goal a renamed" : "Goal a", [goalB]]);
    } finally {
      await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
      await releasePlanner();
    }
  });

  test("declares an entry without an orchestrator with its written and planned tasks", async () => {
    const plan = await startedPlan();
    const releasePlanner = await holdPlanner(plan);
    await writeGoals(plan, [
      { id: "a", title: "Goal a", requirements: ["REQ-A"], tasks: [writtenTask("t1")] },
      { id: "b", title: "Goal b", requirements: ["REQ-B"] },
    ]);
    const planned = { key: "p1", title: "feat: Task p1", change: "CHANGE-P1", files: ["p1.ts"], after: ["t1"], tests: {} };
    try {
      const arranged = await arrange(plan, [entry("m1/one", ["a", "b"], { tasks: ["t1", planned], orchestrated: false })]);
      expect(arranged.declared).toEqual(["m1/one"]);
      const wave = await getWave((await waveTagged(plan, "m1/one"))!.id);
      const [t1, p1] = wave.tasks;
      expect([wave.goal, wave.tasks.length, t1.key, t1.request, p1.key, p1.after]).toEqual([undefined, 2, "t1", "do t1 as written", "p1", ["t1"]]);
      expect(p1.request).toContain("CHANGE-P1");
    } finally {
      await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
      await releasePlanner();
    }
  });

  test("regroups only what has no wave yet; an invalid list or a store that is no plan changes nothing", async () => {
    const { plan, releasePlanner } = await arrangedPlan();
    try {
      const regrouped = await arrange(plan, [entry("m2/other", ["b"])]);
      expect(regrouped.declared).toEqual(["m2/other"]);
      expect((await readExecutionPlan(plan.store))?.waves.map((wave) => wave.tag)).toEqual(["m1/one", "m2/other"]);

      const before = await readExecutionPlan(plan.store);
      await expectError(arrange(plan, [entry("m1/one", ["a"])]), "invalid");
      expect(await readExecutionPlan(plan.store)).toEqual(before);
      await expectError(callAction("plans.arrange", { plan: "nobody/none", waves: [] }, { cwd: plan.repo }), "not_found");
      expect((await planWaves(plan)).map((wave) => wave.tag).sort()).toEqual(["m1/one", "m2/other"]);
    } finally {
      await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
      await releasePlanner();
    }
  });
});

describe("plans.arrange without waves", () => {
  test("is invalid for a plan without a plan file and starts no planner", async () => {
    const plan = await startedPlan();
    await expectError(callAction("plans.arrange", { plan: plan.store }, { cwd: plan.repo }), "invalid");
    expect(await readPlannerLog(plan.store)).toEqual([]);
    expect(await lockHeld(plannerLockPath(plannerDir(plan.store)))).toBe(false);
  });

  test("gives the planner a turn at once, also after a failed one; refused while its runner lives", async () => {
    const plan = await startedPlan();
    const lock = plannerLockPath(plannerDir(plan.store));
    const releasePlanner = await holdPlanner(plan);
    try {
      await writeGoals(plan, [{ id: "a", title: "Goal a", requirements: ["REQ-A"] }]);
      const id = crypto.randomUUID();
      const planFileAt = (await readPlanFile(plan.store))!.at;
      await appendPlannerEvent(plan.store, { kind: "turn", id, cause: { kind: "asked" }, planFileAt, origin: null });
      await appendPlannerEvent(plan.store, { kind: "end", id, state: "failed", error: "recorded by the test" });
      await expectError(callAction("plans.arrange", { plan: plan.store }, { cwd: plan.repo }), "refused");
    } finally {
      await releasePlanner();
    }
    const asked = (await callAction("plans.arrange", { plan: plan.store }, { cwd: plan.repo })) as { planner: boolean };
    expect(asked.planner).toBe(true);
    await until(async () => (await plannerEnds(plan)).length === 2 && !(await lockHeld(lock)), 30_000);
    expect((await readPlannerLog(plan.store)).findLast((event) => event.kind === "turn")).toMatchObject({ cause: { kind: "asked" } });
  });
});

test("planSettled: not while a turn is due, after a failed turn or while an entry is planned; once the planner is done and every entry has a wave, and for a plan without a plan file", async () => {
  const plan = await startedPlan();
  const lock = plannerLockPath(plannerDir(plan.store));
  await lockFile(lock, "held by the test");
  const turnEnded = async (state: "done" | "failed") => {
    const id = crypto.randomUUID();
    const planFileAt = (await readPlanFile(plan.store))?.at ?? "";
    await appendPlannerEvent(plan.store, { kind: "turn", id, cause: { kind: "asked" }, planFileAt, origin: null });
    await appendPlannerEvent(plan.store, { kind: "end", id, state });
  };
  try {
    await writeGoals(plan, [{ id: "a", title: "Goal a", requirements: ["REQ-A"], tasks: [writtenTask("t1")] }]);
    expect(await planSettled(plan.store)).toBe(false);
    await turnEnded("failed");
    expect(await planSettled(plan.store)).toBe(false);
    await turnEnded("done");
    await arrange(plan, [entry("m1/one", ["a"], { tasks: ["t1"], orchestrated: false }), entry("m1/two", ["a"], { after: ["m1/one"] })]);
    expect(await planSettled(plan.store)).toBe(false);
    await arrange(plan, []);
    expect(await planSettled(plan.store)).toBe(true);
    const bare = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: plan.repo })) as { store: string };
    expect(await planSettled(bare.store)).toBe(true);
  } finally {
    await unlockFile(lock);
    await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
  }
});

const API_CONTRACT = { name: "api", op: { op: "add", path: "shape", description: "The api shape", text: "the api shape" } };
const ARCHITECT_MS = 60_000;

test("the architect writes the contracts between the waves before they are declared, each wave lists them", async () => {
  const plan = await startedPlan();
  process.env.FAKE_PLAN = JSON.stringify([entry("m1/a", ["a"]), entry("m1/b", ["a"])]);
  const waves = [{ tag: "m1/a", provides: ["api"], consumes: [] }, { tag: "m1/b", provides: [], consumes: ["api"] }];
  process.env.FAKE_ARCHITECT = JSON.stringify({ contracts: [API_CONTRACT], done: { decisions: [{ decision: "m1/a owns the api", reason: "it builds it" }], waves } });
  try {
    await writeGoals(plan, [{ id: "a", title: "Goal a", requirements: ["REQ-A"] }]);
    await until(async () => (await plannerEnds(plan)).length === 1, ARCHITECT_MS);
    expect(await plannerEnds(plan)).toEqual([expect.objectContaining({ state: "done" })]);
    const architectEnds = (await readArchitectLog(plan.store)).filter((event) => event.kind === "end");
    expect(architectEnds).toEqual([expect.objectContaining({ state: "done" })]);
    const declared = await Promise.all((await planWaves(plan)).map(async (wave) => readWave(wave.id)));
    expect(declared.map((wave) => wave.declaration.tag).sort()).toEqual(["m1/a", "m1/b"]);
    for (const wave of declared) {
      expect(wave.declaration.contracts).toContain("api");
      expect(wave.declaration.createdAt >= architectEnds[0]!.at).toBe(true);
    }
  } finally {
    await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
  }
}, ARCHITECT_MS);

const EARLY_START_CASES = [
  { name: "a consumer is declared at once, merge-only on its provider", consumes: ["api"], isEarly: true },
  { name: "an entry that consumes nothing of its predecessor keeps waiting", consumes: [], isEarly: false },
];
for (const { name, consumes, isEarly } of EARLY_START_CASES) test(`after the architect's turn, ${name}`, async () => {
  const plan = await startedPlan();
  process.env.FAKE_PLAN = JSON.stringify([entry("m1/a", ["a"]), entry("m1/b", ["a"], { after: ["m1/a"] })]);
  const waves = [{ tag: "m1/a", provides: ["api"], consumes: [] }, { tag: "m1/b", provides: [], consumes }];
  process.env.FAKE_ARCHITECT = JSON.stringify({ contracts: [API_CONTRACT], done: { decisions: [{ decision: "m1/a owns the api", reason: "it builds it" }], waves } });
  try {
    await writeGoals(plan, [{ id: "a", title: "Goal a", requirements: ["REQ-A"] }]);
    await until(async () => (await plannerEnds(plan)).length === 1, ARCHITECT_MS);
    expect(await plannerEnds(plan)).toEqual([expect.objectContaining({ state: "done" })]);
    const provider = (await waveTagged(plan, "m1/a"))!;
    const consumer = await waveTagged(plan, "m1/b");
    if (!isEarly) {
      expect(consumer).toBeUndefined();
      expect(await plannedStates(plan.store)).toContainEqual(expect.objectContaining({ tag: "m1/b", state: "planned", waits: ["m1/a"] }));
      return;
    }
    const { declaration } = await readWave(consumer!.id);
    expect(declaration.after).toEqual([provider.id]);
    expect(declaration.mergeOnly).toEqual([provider.id]);
    await until(async () => (await readWave(consumer!.id)).fold.started, ARCHITECT_MS);
    expect((await readWave(consumer!.id)).fold.base).toBe(git(plan.repo, "rev-parse", plan.branch));
  } finally {
    await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
  }
}, ARCHITECT_MS);

test("a failed architect turn fails the planner's turn and holds every wave not started", async () => {
  const plan = await startedPlan();
  process.env.FAKE_PLAN = JSON.stringify([entry("m1/a", ["a"])]);
  const waves = [{ tag: "m1/none", provides: [], consumes: [] }];
  process.env.FAKE_ARCHITECT = JSON.stringify({ contracts: [], done: { decisions: [{ decision: "nothing", reason: "no entry" }], waves } });
  await writeGoals(plan, [{ id: "a", title: "Goal a", requirements: ["REQ-A"] }]);
  await until(async () => (await plannerEnds(plan)).length === 1, ARCHITECT_MS);
  const [end] = await plannerEnds(plan);
  expect(end).toMatchObject({ state: "failed", error: expect.stringMatching(/^the architect/) });
  expect(await plannedStates(plan.store)).toEqual([expect.objectContaining({ tag: "m1/a", state: "planned" })]);
  expect(await declarePlanned(plan.store, {})).toEqual({ declared: [], failed: [] });
  expect(await planSettled(plan.store)).toBe(false);
}, ARCHITECT_MS);

const LANDING_MS = 120_000;
test("a plan runs from its plan file to its landing: the planner plans, the waves run, the ended milestone gets a turn", async () => {
  process.env.FAKE_PI_START_END = "done";
  const plan = await startedPlan();
  writeFileSync(join(plan.worktree, "planned.txt"), "planned\n");
  git(plan.worktree, "add", "planned.txt");
  git(plan.worktree, "commit", "-qm", "feat: planned");
  const taskWaves = [entry("m1/one", ["a"], { tasks: ["t1"], orchestrated: false }), entry("m1/two", ["a"], { tasks: ["t2"], orchestrated: false, after: ["m1/one"] })];
  process.env.FAKE_PLAN = JSON.stringify([taskWaves, []]);
  await writeGoals(plan, [{ id: "a", title: "Goal a", requirements: ["REQ-A"], tasks: [writtenTask("t1"), writtenTask("t2")] }]);
  const isMerged = async (tag: string) => (await waveTagged(plan, tag))?.stage === "merged";
  await until(() => isMerged("m1/one"), LANDING_MS);
  await until(() => isMerged("m1/two"), LANDING_MS);
  await until(() => git(plan.repo, "rev-parse", "HEAD") === git(plan.repo, "rev-parse", plan.branch), LANDING_MS);
  const milestoneTurn = (await readPlannerLog(plan.store)).find((event) => event.kind === "turn" && event.cause.kind === "milestone");
  expect(milestoneTurn).toBeDefined();
  expect(await plannerEnds(plan)).toContainEqual(expect.objectContaining({ id: milestoneTurn?.id, state: "done" }));
}, LANDING_MS);

describe("plans.write and the planner's emergency on a started wave", () => {
  type Written = Record<string, unknown>;
  const goalA = (requirement: string) => ({ id: "a", title: "Goal a", requirements: [requirement] });
  const goalB = (requirement: string) => ({ id: "b", title: "Goal b", requirements: [requirement] });
  const write = async (plan: Plan, goals: unknown[]) => (await callAction("plans.write", { plan: plan.store, goals }, { cwd: plan.repo })) as Written;

  /** Goals `a` and `b`; the orchestrated wave `m1/one` serving `a`, declared from the execution plan and moved to `stage`. */
  async function startedWave(stage: WaveView["stage"]): Promise<{ plan: Plan; id: string; releasePlanner: () => Promise<void> }> {
    const plan = await startedPlan();
    const releasePlanner = await holdPlanner(plan);
    await writeGoals(plan, [goalA("REQ-A1"), goalB("REQ-B1")]);
    await arrange(plan, [entry("m1/one", ["a"])]);
    const { id } = (await waveTagged(plan, "m1/one"))!;
    await stopWaveRunners(id);
    const task = { key: "w1", title: "feat: Task w1", request: "do w1", after: [], id: crypto.randomUUID() };
    await appendWaveEvent(id, { kind: "tasks", tasks: [task] });
    await appendWaveEvent(id, { kind: "orchestrated", summary: "s", goal: (await getWave(id)).goal! });
    await appendWaveEvent(id, { kind: "stage", stage, reason: null });
    return { plan, id, releasePlanner };
  }
  const stopAll = async (plan: Plan, releasePlanner: () => Promise<void>) => {
    await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
    await releasePlanner();
  };

  test("plans.write changes no started wave", async () => {
    const { plan, id, releasePlanner } = await startedWave("building");
    try {
      const before = await getWave(id);
      const written = await write(plan, [goalA("REQ-A2"), goalB("REQ-B1")]);
      expect(written).not.toHaveProperty("waves");
      const after = await getWave(id);
      expect([after.goal, after.request, after.stage, after.tasks.map((task) => task.key)]).toEqual([before.goal, before.request, "building", ["w1"]]);
    } finally {
      await stopAll(plan, releasePlanner);
    }
  });

  test("returnWaves gives a building wave the requirement once and returns it to its orchestrator", async () => {
    const { plan, id, releasePlanner } = await startedWave("building");
    try {
      const given = (await getWave(id)).goal!;
      const returns = [{ wave: "m1/one", requirement: "REQ-URGENT" }];
      expect(await returnWaves(plan.store, returns, {})).toEqual(["m1/one"]);
      expect(await returnWaves(plan.store, returns, {})).toEqual(["m1/one"]);
      const after = await getWave(id);
      expect(after.goal!.startsWith(given)).toBe(true);
      expect([after.goal!.split("REQ-URGENT").length, after.goal!.endsWith("REQ-URGENT"), after.request === after.goal, after.stage]).toEqual([2, true, true, "orchestrating"]);
      expect(after.tasks.map((task) => task.key)).toEqual(["w1"]);
    } finally {
      await stopAll(plan, releasePlanner);
    }
  });

  const refusals: { name: string; stage: WaveView["stage"]; tag: string; code: "refused" | "invalid" }[] = [
    { name: "reviewing", stage: "reviewing", tag: "m1/one", code: "refused" },
    { name: "merged", stage: "merged", tag: "m1/one", code: "invalid" },
    { name: "no such wave", stage: "building", tag: "m9/none", code: "invalid" },
  ];
  for (const { name, stage, tag, code } of refusals) {
    test(`returnWaves refuses: ${name}`, async () => {
      const { plan, id, releasePlanner } = await startedWave(stage);
      try {
        const before = await getWave(id);
        await expectError(returnWaves(plan.store, [{ wave: tag, requirement: "REQ-URGENT" }], {}), code);
        const after = await getWave(id);
        expect([after.goal, after.request, after.stage], name).toEqual([before.goal, before.request, before.stage]);
      } finally {
        await stopAll(plan, releasePlanner);
      }
    });
  }
});

test("rewriteStaleMap scouts each map file with a stale fact citing a file the plan changed, and waits for them", async () => {
  const plan = await startedPlan();
  writeFileSync(join(plan.worktree, "b.txt"), "b\n");
  git(plan.worktree, "add", "-A");
  git(plan.worktree, "commit", "--quiet", "-m", "add b");
  const before = git(plan.worktree, "rev-parse", "HEAD");
  writeFileSync(join(plan.worktree, "a.txt"), "changed\n");
  git(plan.worktree, "commit", "--quiet", "-am", "change a");
  git(plan.repo, "merge", "--quiet", "--ff-only", before);
  const memories = {
    "map/x/touched": [`a.txt:1 holds a\n(explored at ${before})`],
    "map/x/current": [`b.txt:1 holds b\n(explored at ${before})`],
    "map/x/elsewhere": ["b.txt:1 holds b"],
  };
  writeStore(join(caseDir, "stores"), basename(plan.repo), { memories, docs: {}, dirs: ["map"] });

  expect(await rewriteStaleMap((await readPlan(plan.store))!, process.env)).toEqual(["a.txt"]);
  const scouts = await Promise.all((await scoutDirs()).map((dir) => scoutView(dir)));
  expect(scouts.map((scout) => ({ caller: scout.caller, writes: scout.writes, running: scout.running }))).toEqual([
    { caller: { kind: "plan", id: plan.store }, writes: ["map/x/touched"], running: false },
  ]);
});
