/** One planner turn (`planner.ts`, `planner-runner.ts`) over the fixture of `core-test-kit.ts`, the model faked by its `pi`. */
import { describe, expect } from "bun:test";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { callAction, noticeInputs, type PlannerView } from "./core.ts";
import { plannerView } from "./plan-views.ts";
import { appendArchitectEvent, architectDir } from "./architect.ts";
import { plannerNoticeItems } from "./feature-planner.ts";
import { pendingNotices } from "./notify.ts";
import { caseDir, caseTests, git, makeRepo, noted, until, useCoreFixture } from "./core-test-kit.ts";
import { readExecutionPlan } from "./execution-plan.ts";
import { readStore, writeFakeMemoryStore, writeStore } from "./fake-memory-store.ts";
import { lockFile, lockHeld, unlockFile } from "./lock.ts";
import { readPlan } from "./feature-plans.ts";
import { readPlanFile } from "./plan-file.ts";
import { recordScoutState, recordScoutUsage, scoutDir, scoutDirs, scoutView, writeScoutDeclaration } from "./scouts.ts";
import { appendPlannerEvent, plannerDir, plannerDue, plannerLockPath, readPlannerLog, startPlanner, type PlannerCause, type PlannerEvent } from "./planner.ts";
import { loadSettings, resolveSettings, saveSettings } from "./settings.ts";
import { stopWaveRunners } from "./wave-poke.ts";
import { appendWaveEvent, createWave, type WaveStage, type WaveView } from "./waves.ts";

useCoreFixture();
const test = caseTests();

type Plan = { repo: string; store: string };
type TurnEvent = Extract<PlannerEvent, { kind: "turn" }>;
type EndEvent = Extract<PlannerEvent, { kind: "end" }>;

const storeRoot = () => join(caseDir, "stores");

const goal = (id: string, requirements = [`${id} works`]) => ({ id, title: `Goal ${id}`, requirements });

/** A started plan without a plan file; `name`: its repository's. */
async function emptyPlan(name = "repo"): Promise<Plan> {
  writeFakeMemoryStore(join(caseDir, "bin"));
  mkdirSync(storeRoot(), { recursive: true });
  Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: storeRoot() });
  const repo = makeRepo(true, name);
  await callAction("repos.add", {}, { cwd: repo });
  const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
  return { repo, store };
}

const writeGoals = (plan: Plan, goals: unknown[], origin?: string) => callAction("plans.write", { plan: plan.store, goals }, { cwd: plan.repo, origin });

/** A started plan with goal `a` (requirement `REQ-A`), a stale fact `map/area/topic` and a current fact `map/area/current` in its repository's map, and the planner's first turn (started by the write) ended. */
async function startedPlan(name = "repo"): Promise<Plan> {
  const plan = await emptyPlan(name);
  const lock = plannerLockPath(plannerDir(plan.store));
  mkdirSync(plannerDir(plan.store), { recursive: true });
  await lockFile(lock, "held by the test");
  try {
    await writeGoals(plan, [{ id: "a", title: "Goal a", requirements: ["REQ-A"] }]);
    const id = crypto.randomUUID();
    const planFileAt = (await readPlanFile(plan.store))!.at;
    await appendPlannerEvent(plan.store, { kind: "turn", id, cause: { kind: "asked" }, planFileAt, origin: null });
    await appendPlannerEvent(plan.store, { kind: "end", id, state: "failed", error: "recorded by the test" });
  } finally {
    await unlockFile(lock);
  }
  const mapStore = basename(plan.repo);
  const data = readStore(storeRoot(), mapStore);
  writeStore(storeRoot(), mapStore, { ...data, dirs: ["map"], memories: { ...data.memories, "map/area/topic": ["How the area works\n(explored at 0000000)"], "map/area/current": [`CURRENT-FACT\n(explored at ${git(plan.repo, "rev-parse", "HEAD")})`] } });
  return plan;
}

/** Timeout of a test that runs two real planner turns, and the budget of its waits. */
const TWO_TURNS_MS = 60_000;

const entry = (tag: string, goals: string[]) => ({ tag, title: `feat: Wave ${tag}`, goals, scope: `scope of ${tag}`, after: [], reading: [], tasks: [], orchestrated: true });
const planWaves = async (plan: Plan) => ((await callAction("waves.list", {})) as { waves: WaveView[] }).waves.filter((wave) => wave.plan === plan.store);
const ends = async (plan: Plan) => (await readPlannerLog(plan.store)).filter((event): event is EndEvent => event.kind === "end");
const turns = async (plan: Plan) => (await readPlannerLog(plan.store)).filter((event): event is TurnEvent => event.kind === "turn");
const sessionFiles = (dir: string) => readdirSync(dir).filter((name) => name.endsWith(".jsonl"));

/** Starts the planner and waits for the `end` of its turn number `count` after the plan's first. */
async function plannedTurn(plan: Plan, count = 1, budgetMs = 30_000): Promise<EndEvent> {
  expect(await startPlanner(plan.store, { origin: "session-0" }, true)).toBe(true);
  await until(async () => (await ends(plan)).length === count + 1, budgetMs);
  return (await ends(plan)).at(-1) as EndEvent;
}

async function waveAt(plan: Plan, tag: string, stages: { stage: WaveStage; at: string }[]): Promise<void> {
  const id = crypto.randomUUID();
  const base = git(plan.repo, "rev-parse", "main");
  await createWave({ id, repo: plan.repo, tag, plan: plan.store, title: `feat: ${tag}`, request: "r", branch: `main-${tag.replace("/", "-")}`, target: "main", base, origin: null, createdAt: new Date().toISOString(), overrides: {} });
  for (const { stage, at } of stages) await appendWaveEvent(id, { kind: "stage", stage, reason: null, at });
}

describe("startPlanner", () => {
  test("a turn that plans stores the execution plan and declares what can start", async () => {
    const plan = await startedPlan();
    process.env.FAKE_PLAN = JSON.stringify([{ ...entry("m1/one", ["a"]), scope: "serves REQ-A" }]);
    try {
      const end = await plannedTurn(plan);
      const turn = (await turns(plan)).at(-1) as TurnEvent;
      expect(turn).toMatchObject({ cause: { kind: "asked" }, origin: "session-0" });
      expect(end).toMatchObject({ id: turn.id, state: "done", undeclared: [] });
      expect(await readExecutionPlan(plan.store)).toMatchObject({ by: "planner", waves: [{ tag: "m1/one" }] });
      expect((await planWaves(plan)).map((wave) => wave.tag)).toEqual(["m1/one"]);

      const turnDir = join(plannerDir(plan.store), turn.id);
      expect(sessionFiles(turnDir)).toHaveLength(1);
      const brief = readFileSync(join(turnDir, "brief.md"), "utf8");
      const mapPart = brief.split("## The repository's map\n")[1]?.split("\n## ")[0] ?? "";
      expect([brief.includes("REQ-A"), mapPart.includes("CURRENT-FACT"), brief.includes("How the area works")]).toEqual([true, true, false]);
      expect(noted<{ cacheRetention: string }>("planning").map((call) => call.cacheRetention)).toEqual(["short"]);
      expect(git(plan.repo, "worktree", "list")).not.toContain("planner-");
      expect(brief.split("## What each started wave was given\n\n")[1]?.startsWith("(none)")).toBe(true);
      const plannerOrder = ["## The repository's map", "## The plan\n", "## What each started wave was given", "# Planning the plan", "The code is in", "## Agent capacity"].map((part) => brief.indexOf(part));
      expect(plannerOrder.every((index, at) => index >= 0 && (at === 0 || index > plannerOrder[at - 1]!))).toBe(true);

      await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
      await saveSettings(plan.repo, { maxMapChars: 1 });
      await writeGoals(plan, [{ id: "a", title: "Goal a", requirements: ["REQ-NEW"] }]);
      await until(async () => (await ends(plan)).length === 3, TWO_TURNS_MS);
      const next = (await turns(plan)).at(-1) as TurnEvent;
      const nextBrief = readFileSync(join(plannerDir(plan.store), next.id, "brief.md"), "utf8");
      expect(nextBrief.split("\n").find((line) => line.startsWith("- map/area/topic"))).toContain("[stale");
      const [planPart, wavesPart] = nextBrief.split("## What each started wave was given");
      const waveEntry = wavesPart?.split("\n## ")[0] ?? "";
      expect([planPart?.includes("REQ-NEW"), waveEntry.includes("### m1/one"), waveEntry.includes("REQ-A")]).toEqual([true, true, true]);
    } finally {
      await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
    }
  });

  test("a turn records its launch: the repository's planner tier, its model, thinking high", async () => {
    const plan = await startedPlan();
    await plannedTurn(plan);
    const settings = resolveSettings([await loadSettings(plan.repo)]);
    const tier = settings.roles.planner;
    const turn = (await turns(plan)).at(-1) as TurnEvent;
    const launches = (await readPlannerLog(plan.store)).filter((event) => event.kind === "launch");
    expect(launches).toMatchObject([{ id: turn.id, agent: { tier, model: settings.models[tier], thinking: "high" } }]);
  });

  test("every turn is a fresh session", async () => {
    const plan = await startedPlan();
    await plannedTurn(plan);
    await plannedTurn(plan, 2);
    const ids = (await turns(plan)).slice(1).map((turn) => turn.id);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(sessionFiles(join(plannerDir(plan.store), id))).toHaveLength(1);
  });

  const failingTurns: [name: string, env: Record<string, string>][] = [
    ["a plan for an unknown goal", { FAKE_PLAN: JSON.stringify([entry("m1/one", ["nope"])]) }],
    ["no plan stored", {}],
    ["pi exits with an error", { FAKE_PLAN: JSON.stringify([entry("m1/one", ["a"])]), FAKE_PI_EXIT: "1" }],
  ];
  for (const [name, env] of failingTurns) {
    test(`a turn that stores no plan fails and declares nothing: ${name}`, async () => {
      const plan = await startedPlan();
      Object.assign(process.env, env);
      const end = await plannedTurn(plan);
      expect(end.state).toBe("failed");
      expect(end.error).toBeTruthy();
      expect(await readExecutionPlan(plan.store)).toBeNull();
      expect(await planWaves(plan)).toEqual([]);
    });
  }

  test("answers false while a runner lives", async () => {
    const plan = await startedPlan();
    const lock = plannerLockPath(plannerDir(plan.store));
    mkdirSync(plannerDir(plan.store), { recursive: true });
    await lockFile(lock, "held by the test");
    try {
      expect(await startPlanner(plan.store, {}, true)).toBe(false);
      expect(await turns(plan)).toHaveLength(1);
    } finally {
      await unlockFile(lock);
    }
  });
});

describe("pending changes", () => {
  const writePending = (plan: Plan, requirement: string) =>
    callAction("plans.write", { plan: plan.store, goals: [{ id: "a", title: "Goal a", requirements: [requirement] }], pending: true }, { cwd: plan.repo });
  const pendingOf = async (plan: Plan) => ((await callAction("plans.pending", { plan: plan.store }, { cwd: plan.repo })) as { changes: unknown[] }).changes;
  const briefOf = (plan: Plan, turn: TurnEvent) => readFileSync(join(plannerDir(plan.store), turn.id, "brief.md"), "utf8");
  const goalA = (requirement: string) => ({ id: "a", title: "Goal a", requirements: [requirement] });

  test("an asked turn flushes them first and plans them", async () => {
    const plan = await startedPlan();
    await writePending(plan, "REQ-FLUSHED");
    await plannedTurn(plan);
    const turn = (await turns(plan)).at(-1) as TurnEvent;
    const planFile = await readPlanFile(plan.store);
    expect(turn.cause).toEqual({ kind: "plan_file", changes: [{ goal: "a", old: goalA("REQ-A"), new: goalA("REQ-FLUSHED") }] });
    expect([turn.planFileAt, planFile!.goals[0]!.requirements]).toEqual([planFile!.at, ["REQ-FLUSHED"]]);
    const brief = briefOf(plan, turn);
    expect([brief.includes("REQ-FLUSHED"), brief.includes("REQ-A")]).toEqual([true, true]);
    expect(await pendingOf(plan)).toEqual([]);
  });

  test("a flush at a milestone's end gives one milestone turn with the changes", async () => {
    const plan = await startedPlan();
    const lastTurnAt = Date.parse((await turns(plan)).at(-1)!.at);
    await waveAt(plan, "m1/a", [{ stage: "merged", at: new Date(lastTurnAt + 1).toISOString() }]);
    await writePending(plan, "REQ-FLUSHED");
    await plannedTurn(plan);
    const planTurns = await turns(plan);
    expect(planTurns).toHaveLength(2);
    const turn = planTurns[1]!;
    expect(turn.cause).toMatchObject({ kind: "milestone", changes: [{ goal: "a", old: goalA("REQ-A"), new: goalA("REQ-FLUSHED") }] });
    expect(briefOf(plan, turn).includes("REQ-FLUSHED")).toBe(true);
    expect(await pendingOf(plan)).toEqual([]);
    expect(await plannerDue(plan.store)).toBeNull();
  });

  test("cost no planner turn until flushed, then one turn on all of them", async () => {
    const plan = await emptyPlan();
    const lock = plannerLockPath(plannerDir(plan.store));
    await writeGoals(plan, [goal("a")]);
    await until(async () => (await ends(plan)).length === 1 && !(await lockHeld(lock)), 30_000);

    const write = (goals: unknown[]) => callAction("plans.write", { plan: plan.store, goals, pending: true }, { cwd: plan.repo });
    const editedA = goal("a", ["a works faster"]);
    await write([editedA]);
    await write([editedA, goal("b")]);
    expect([(await turns(plan)).length, await lockHeld(lock), await plannerDue(plan.store)]).toEqual([1, false, null]);

    await callAction("plans.flush", { plan: plan.store }, { cwd: plan.repo });
    await until(async () => (await ends(plan)).length === 2 && !(await lockHeld(lock)), 30_000);
    const flushed = await turns(plan);
    expect(flushed).toHaveLength(2);
    expect(flushed[1]!.cause).toEqual({
      kind: "plan_file",
      changes: [
        { goal: "a", old: goal("a"), new: editedA },
        { goal: "b", old: null, new: goal("b") },
      ],
    });
  });
});

describe("plannerDue", () => {
  const PAST = "2000-01-01T00:00:00.000Z";
  const FUTURE = "2999-01-01T00:00:00.000Z";

  async function turnRead(plan: Plan): Promise<string> {
    const id = crypto.randomUUID();
    const planFileAt = (await readPlanFile(plan.store))?.at ?? "";
    await appendPlannerEvent(plan.store, { kind: "turn", id, cause: { kind: "asked" }, planFileAt, origin: null });
    return id;
  }


  const withMilestone = (b: { stage: WaveStage; at: string }[], a: WaveStage = "merged", at = FUTURE) => async (plan: Plan) => {
    await writeGoals(plan, [goal("a")]);
    await turnRead(plan);
    await waveAt(plan, "m1/a", [{ stage: a, at }]);
    await waveAt(plan, "m1/b", b);
  };
  const cases: [name: string, setup: (plan: Plan) => Promise<void>, due: unknown][] = [
    ["no plan file", async () => {}, null],
    [
      "no turn yet",
      async (plan) => {
        await writeGoals(plan, [goal("a"), goal("b")]);
      },
      { kind: "plan_file", changes: [{ goal: "a", old: null, new: goal("a") }, { goal: "b", old: null, new: goal("b") }] },
    ],
    [
      "a turn read the last version",
      async (plan) => {
        await writeGoals(plan, [goal("a")]);
        await turnRead(plan);
      },
      null,
    ],
    [
      "a later write changed a",
      async (plan) => {
        await writeGoals(plan, [goal("a"), goal("b")]);
        await turnRead(plan);
        await writeGoals(plan, [goal("a", ["a works faster"]), goal("b")]);
      },
      { kind: "plan_file", changes: [{ goal: "a", old: goal("a"), new: goal("a", ["a works faster"]) }] },
    ],
    ["a milestone ended after the turn", withMilestone([{ stage: "cancelled", at: FUTURE }]), { kind: "milestone", milestones: [{ prefix: "m1/", waves: [{ tag: "m1/a", stage: "merged" }, { tag: "m1/b", stage: "cancelled" }] }], changes: [] }],
    [
      "a turn read the plan file, then a pending write changed a",
      async (plan) => {
        await writeGoals(plan, [goal("a")]);
        await turnRead(plan);
        await callAction("plans.write", { plan: plan.store, goals: [goal("a", ["a works faster"])], pending: true }, { cwd: plan.repo });
      },
      null,
    ],
    [
      "a write changed a and a milestone ended after the turn",
      async (plan) => {
        await writeGoals(plan, [goal("a")]);
        await turnRead(plan);
        await writeGoals(plan, [goal("a", ["a works faster"])]);
        await waveAt(plan, "m1/a", [{ stage: "merged", at: FUTURE }]);
      },
      {
        kind: "milestone",
        milestones: [{ prefix: "m1/", waves: [{ tag: "m1/a", stage: "merged" }] }],
        changes: [{ goal: "a", old: goal("a"), new: goal("a", ["a works faster"]) }],
      },
    ],
    [
      "two milestones ended after the turn",
      async (plan) => {
        await writeGoals(plan, [goal("a")]);
        await turnRead(plan);
        await waveAt(plan, "m1/a", [{ stage: "merged", at: FUTURE }]);
        await waveAt(plan, "m2/a", [{ stage: "merged", at: FUTURE }]);
      },
      {
        kind: "milestone",
        milestones: expect.arrayContaining([
          { prefix: "m1/", waves: [{ tag: "m1/a", stage: "merged" }] },
          { prefix: "m2/", waves: [{ tag: "m2/a", stage: "merged" }] },
        ]),
        changes: [],
      },
    ],
    ["a wave of the milestone builds", withMilestone([{ stage: "building", at: FUTURE }]), null],
    ["the milestone's waves final, none merged", withMilestone([{ stage: "cancelled", at: FUTURE }], "cancelled"), null],
    ["the milestone ended before the turn", withMilestone([{ stage: "cancelled", at: PAST }], "merged", PAST), null],
    [
      "a failed turn and nothing new",
      async (plan) => {
        await writeGoals(plan, [goal("a")]);
        const id = await turnRead(plan);
        await appendPlannerEvent(plan.store, { kind: "end", id, state: "failed", error: "broken" });
      },
      null,
    ],
  ];
  for (const [index, [name, setup, due]] of cases.entries()) {
    test(name, async () => {
      const plan = await emptyPlan(`repo-${index}`);
      const lock = plannerLockPath(plannerDir(plan.store));
      await lockFile(lock, "held by the test");
      try {
        await setup(plan);
        expect(await plannerDue(plan.store)).toEqual(due as PlannerCause | null);
      } finally {
        await unlockFile(lock);
      }
    });
  }
});

test("plans.write starts the planner with what changed, and a later write gives it another turn", async () => {
  const plan = await emptyPlan();
  process.env.FAKE_PLAN = JSON.stringify([entry("m1/one", ["a"])]);
  try {
    await writeGoals(plan, [goal("a")], "session-0");
    await until(async () => (await ends(plan)).length === 1, TWO_TURNS_MS);
    const [first] = await turns(plan);
    expect(first).toMatchObject({ cause: { kind: "plan_file", changes: [{ goal: "a", old: null, new: goal("a") }] }, origin: "session-0" });
    expect((await planWaves(plan)).map((wave) => [wave.tag, wave.origin])).toEqual([["m1/one", "session-0"]]);

    await writeGoals(plan, [goal("a", ["a works faster"])], "session-0");
    await until(async () => (await ends(plan)).length === 2, TWO_TURNS_MS);
    expect((await turns(plan))[1]?.cause).toEqual({ kind: "plan_file", changes: [{ goal: "a", old: goal("a"), new: goal("a", ["a works faster"]) }] });
  } finally {
    await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
  }
}, TWO_TURNS_MS);

describe("the planner in the views", () => {
  /** A plan whose first turn, started by a write of `session-0`, ended; `fakePlan`: the turn's `$FAKE_PLAN`, none: it fails. */
  async function viewedPlan(fakePlan?: unknown[]): Promise<Plan> {
    const plan = await emptyPlan();
    if (fakePlan !== undefined) process.env.FAKE_PLAN = JSON.stringify(fakePlan);
    await writeGoals(plan, [goal("a")], "session-0");
    await until(async () => (await ends(plan)).length === 1, 30_000);
    return plan;
  }
  const noticesOf = async (origin: string) => {
    const { tasks, waves, planners } = await noticeInputs(origin);
    return { planners, notices: pendingNotices(tasks, waves, { planner: await plannerNoticeItems(planners) }) };
  };
  const firstEntries = [entry("m1/one", ["a"]), { ...entry("m1/two", ["a"]), after: ["m1/one"] }];

  test("a turn that planned tells its origin the plan without a question, and is listed with its plan's waves", async () => {
    const plan = await viewedPlan(firstEntries);
    try {
      const [turn] = await turns(plan);
      // What Pi writes to a turn's session: the fake model only prints its messages.
      const turnDir = join(plannerDir(plan.store), turn!.id);
      const assistant = { role: "assistant", content: [], usage: { input: 100, output: 10, cacheRead: 5, cacheWrite: 1, cost: { total: 0.5 } } };
      appendFileSync(join(turnDir, sessionFiles(turnDir)[0]!), `${JSON.stringify({ type: "message", message: assistant })}\n`);
      const { planners, notices } = await noticesOf("session-0");
      expect(planners).toHaveLength(1);
      const [planner] = planners;
      expect(planner).toMatchObject({ plan: plan.store, doing: null, turns: [{ id: turn?.id, state: "done", origin: "session-0", cause: "plan_file" }] });
      expect([planner!.usage!.cost > 0, planner!.context !== null]).toEqual([true, true]);
      const planned = notices.filter((notice) => notice.key.startsWith("planner:"));
      expect(planned.map((notice) => [notice.key, notice.origin, notice.needsAnswer])).toEqual([[`planner:${plan.store}:${turn?.id}`, "session-0", false]]);
      expect((await noticeInputs("session-1")).planners).toEqual([]);

      const listed = (await callAction("waves.list", {}, { cwd: plan.repo })) as { planners: PlannerView[] };
      expect(listed.planners.map((listedPlanner) => listedPlanner.plan)).toEqual([plan.store]);
      const report = (await callAction("plans.report", { plan: plan.store })) as { cost: number; planner: { cost: number }; waves: { cost: number }[] };
      expect(report.planner.cost).toBe(planner!.usage!.cost);
      const wavesCost = report.waves.reduce((sum, wave) => sum + wave.cost, 0);
      expect(report.cost).toBeCloseTo(wavesCost + report.planner.cost, 2);
    } finally {
      delete process.env.FAKE_PLAN;
      await Promise.all((await planWaves(plan)).map((wave) => stopWaveRunners(wave.id)));
    }
  });

  test("a failed turn tells its origin with a question", async () => {
    const plan = await viewedPlan();
    const [turn] = await turns(plan);
    const { planners, notices } = await noticesOf("session-0");
    expect(planners[0]?.turns).toMatchObject([{ id: turn?.id, state: "failed" }]);
    expect(planners[0]?.turns[0]?.error).not.toBeNull();
    const failed = notices.filter((notice) => notice.key === `planner:${plan.store}:${turn?.id}`);
    expect(failed.map((notice) => [notice.origin, notice.needsAnswer])).toEqual([["session-0", true]]);
  });
});

test("a milestone's turn scouts the map files its plan made stale before its brief; a plan_file turn scouts none", async () => {
  const plan = await emptyPlan();
  const { worktree } = (await readPlan(plan.store))!;
  const explored = git(worktree, "rev-parse", "HEAD");
  writeFileSync(join(worktree, "a.txt"), "changed\n");
  git(worktree, "commit", "--quiet", "-am", "change a");
  writeStore(storeRoot(), basename(plan.repo), { memories: { "map/x/touched": [`a.txt:1 holds a\n(explored at ${explored})`] }, docs: {}, dirs: ["map"] });
  await writeGoals(plan, [goal("a")]);
  await until(async () => (await ends(plan)).length === 1, TWO_TURNS_MS);
  expect(await scoutDirs()).toEqual([]);

  await waveAt(plan, "m1/a", [{ stage: "merged", at: new Date().toISOString() }]);
  const end = await plannedTurn(plan, 1, TWO_TURNS_MS);
  const turn = (await turns(plan)).at(-1) as TurnEvent;
  expect(turn.cause.kind).toBe("milestone");
  const [scoutDir, ...others] = await scoutDirs();
  expect(others).toEqual([]);
  expect((await scoutView(scoutDir as string)).writes).toEqual(["map/x/touched"]);
  const { endedAt } = await scoutView(scoutDir as string);
  expect(endedAt !== null && endedAt <= end.at).toBe(true);
  expect(readFileSync(join(plannerDir(plan.store), turn.id, "brief.md"), "utf8")).toContain("a.txt");
}, TWO_TURNS_MS);

test("a planner's view answers the planner and its scouts as agent rows, each with its own usage", async () => {
  const plan = await emptyPlan();
  const turnId = crypto.randomUUID();
  await appendPlannerEvent(plan.store, { kind: "turn", id: turnId, cause: { kind: "asked" }, planFileAt: new Date().toISOString(), origin: null });
  const turnDir = join(plannerDir(plan.store), turnId);
  mkdirSync(turnDir, { recursive: true });
  const assistant = { type: "message", timestamp: new Date().toISOString(), message: { role: "assistant", content: [{ type: "text", text: "planned" }], usage: { input: 10, output: 2, cacheRead: 30, cost: { total: 0.5 } } } };
  writeFileSync(join(turnDir, "session.jsonl"), `${JSON.stringify(assistant)}\n`);
  await appendPlannerEvent(plan.store, { kind: "end", id: turnId, state: "done" });
  const scoutId = crypto.randomUUID();
  const caller = { kind: "plan" as const, id: plan.store };
  const dir = scoutDir(caller, scoutId);
  await writeScoutDeclaration(dir, { id: scoutId, caller, repo: plan.repo, cwd: plan.repo, concern: "the map", questions: [], store: "map", plan: plan.store, writes: ["map/a/b"], commit: "c", agent: { tier: "small", model: "test/scout", thinking: null }, createdAt: new Date().toISOString() });
  await recordScoutUsage(dir, { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0.25 });
  await recordScoutState(dir, "done");

  const view = (await plannerView(plan.store))!;
  expect(view.usage?.cost).toBe(0.75);
  expect(view.agents.map((agent) => [agent.type, agent.wave, agent.usage?.cost])).toEqual([
    ["planner", null, 0.5],
    ["scout", null, 0.25],
  ]);
  expect(view.agents[0]).toMatchObject({ id: `planner:${plan.store}`, status: "done", active: false, cacheHit: 0.75 });
});

test("a planner's view holds its architect: its turns, its agent row and its cost in the plan's sums", async () => {
  const plan = await emptyPlan();
  const writeTurnSession = (turnDir: string, cost: number) => {
    mkdirSync(turnDir, { recursive: true });
    const assistant = { type: "message", timestamp: new Date().toISOString(), message: { role: "assistant", content: [{ type: "text", text: "done" }], usage: { input: 10, output: 2, cacheRead: 0, cost: { total: cost } } } };
    writeFileSync(join(turnDir, "session.jsonl"), `${JSON.stringify(assistant)}\n`);
  };
  const plannerTurn = crypto.randomUUID();
  await appendPlannerEvent(plan.store, { kind: "turn", id: plannerTurn, cause: { kind: "asked" }, planFileAt: new Date().toISOString(), origin: null });
  writeTurnSession(join(plannerDir(plan.store), plannerTurn), 0.5);
  await appendPlannerEvent(plan.store, { kind: "end", id: plannerTurn, state: "done" });
  const architectTurn = crypto.randomUUID();
  await appendArchitectEvent(plan.store, { kind: "turn", id: architectTurn, executionPlanAt: new Date().toISOString(), origin: null });
  writeTurnSession(join(architectDir(plan.store), architectTurn), 0.25);
  await appendArchitectEvent(plan.store, { kind: "end", id: architectTurn, state: "done", decisions: [], waves: [] });

  const view = (await plannerView(plan.store))!;
  expect(view.architect).toMatchObject({ agent: null, usage: { cost: 0.25 }, turns: [{ id: architectTurn, state: "done", error: null }] });
  expect(view.architect!.context).not.toBeNull();
  expect(view.agents.find((agent) => agent.type === "architect")).toMatchObject({ id: `architect:${plan.store}`, wave: null, status: "done", usage: { cost: 0.25 } });
  expect(view.usage?.cost).toBe(0.75);
  const report = (await callAction("plans.report", { plan: plan.store })) as { cost: number; architect: { cost: number }; planner: { cost: number }; waves: { cost: number }[] };
  const wavesCost = report.waves.reduce((sum, wave) => sum + wave.cost, 0);
  expect([report.architect.cost, report.planner.cost]).toEqual([0.25, 0.5]);
  expect(report.cost).toBeCloseTo(wavesCost + 0.75, 2);
});

test("a planner's view answers the planner's and the architect's last recorded launch, not the tiers the settings name now", async () => {
  const plan = await emptyPlan();
  await saveSettings(plan.repo, { roles: { planner: "small", architect: "small" } });
  const launches = [
    { tier: "small" as const, model: "x/p1", thinking: "high" as const },
    { tier: "big" as const, model: "x/p2", thinking: "high" as const },
  ];
  for (const agent of launches) {
    const id = crypto.randomUUID();
    await appendPlannerEvent(plan.store, { kind: "turn", id, cause: { kind: "asked" }, planFileAt: new Date().toISOString(), origin: null });
    await appendPlannerEvent(plan.store, { kind: "launch", id, agent });
    await appendPlannerEvent(plan.store, { kind: "end", id, state: "done" });
  }
  const architectTurn = crypto.randomUUID();
  const architectLaunch = { tier: "huge" as const, model: "x/a", thinking: "medium" as const };
  await appendArchitectEvent(plan.store, { kind: "turn", id: architectTurn, executionPlanAt: new Date().toISOString(), origin: null });
  await appendArchitectEvent(plan.store, { kind: "launch", id: architectTurn, agent: architectLaunch });
  await appendArchitectEvent(plan.store, { kind: "end", id: architectTurn, state: "done", decisions: [], waves: [] });

  const view = (await plannerView(plan.store))!;
  const rowAgent = (type: string) => view.agents.find((agent) => agent.type === type)?.agent;
  expect([view.agent, rowAgent("planner"), view.architect?.agent, rowAgent("architect")]).toEqual([launches[1], launches[1], architectLaunch, architectLaunch]);
});
