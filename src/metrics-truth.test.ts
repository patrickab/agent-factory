/**
 * The factory's numbers against the truth on disk: every cost, count and per-task number of waves.list,
 * sessions.cost, plans.report, the plan card and the brainstorm graph equals a sum this file makes over the fixture
 * home's session files on its own, sharing no code with `metrics.ts`; a removed session file shows as unknown.
 * - The fixture: a building wave (orchestrator, reviewer mid-review, two coders, a documenter, a wave and a task
 *   scout), an ended wave inside the listing window and one outside it with its kept record, a cancelled wave, a
 *   fast-lane task with its own review, a session scout, two plans (one landed, with an architect turn and a scout)
 * - A wave task's handed review entry is the wave reviewer's call, never the task's: the ledger leaves it out
 */
import { expect } from "bun:test";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { appendArchitectEvent, architectDir } from "./architect.ts";
import { markBrainstormSession, openBrainstorm } from "./brainstorm.ts";
import type { FactoryCard } from "./cards.ts";
import { callAction } from "./core.ts";
import { git, TASK_ENTRY, writeSession, type Listing } from "./core-test-kit.ts";
import { planCard } from "./feature-report.ts";
import { createPlanStore, planNameOf } from "./feature-plans.ts";
import type { Unknown } from "./metrics.ts";
import { orchestratorHome } from "./orchestrator.ts";
import { appendPlanEvent } from "./plan-state.ts";
import type { State } from "./state.ts";
import type { TaskRole } from "./task-shape.ts";
import { writeTask } from "./tasks.ts";
import type { TreeRow } from "./view-rows.ts";
import { waveReviewsDir } from "./wave-poke.ts";
import { caseDir, commit, endedScout, sessionCall, useWaveFixture, writeJsonl } from "./wave-test-kit.ts";
import { recordWaveKept, type SessionCost } from "./wave-views.ts";
import { appendWaveEvent, createWave, RECENT_WAVES_MS, type WaveView } from "./waves.ts";

const test = useWaveFixture();

const MINUTE_MS = 60_000;
const PRECISION_DIGITS = 9;
const TOLERANCE = 10 ** -PRECISION_DIGITS;
const REVIEWER = { tier: "small" as const, model: "test/reviewer", thinking: null };

type Entry = { type: string; customType?: string; usage?: { cost: { total: number } }; message?: { role: string; usage?: { cost: { total: number } } }; data?: { usage?: { cost: number } } };

const entriesOf = (path: string): Entry[] =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as Entry);

/** The dollars of the session file's own model calls: assistant messages and `usage` entries. */
function fileCost(path: string): number {
  const callCost = (entry: Entry) => {
    if (entry.type === "usage") return entry.usage!.cost.total;
    const isAssistantCall = entry.type === "message" && entry.message!.role === "assistant" && entry.message!.usage !== undefined;
    return isAssistantCall ? entry.message!.usage!.cost.total : 0;
  };
  return entriesOf(path).reduce((sum, entry) => sum + callCost(entry), 0);
}

/** The dollars of the reviews handed to a task's session (`factory-review` entries). */
function handedReviewCost(path: string): number {
  return entriesOf(path)
    .filter((entry) => entry.customType === "factory-review")
    .reduce((sum, entry) => sum + entry.data!.usage!.cost, 0);
}

const usageOf = (cost: number) => ({ input: 10, output: 1, cacheRead: 5, cacheWrite: 0, cost });

/** One agent's truth: whose it is (a wave's id, a plan store for its own agents, `tasks` outside a wave, `scouts` the session's own) and its dollars. */
type Truth = { owner: string; cost: number };

/** What the fixture holds, each number summed from its files. */
type Home = {
  origin: string;
  stores: { landed: string; open: string };
  planRecords: { landed: string; open: string };
  waves: { building: string; recent: string; old: string; cancelled: string };
  truths: Truth[];
  /** Per wave, per task key: its own run, its scouts and its review records. */
  taskCosts: Record<string, Record<string, number>>;
  counts: Record<string, { done: number; total: number }>;
  /** The landed plan's done tasks, each its cost and its time (first state to done). */
  landedDoneTasks: { cost: number; time: number }[];
  landedPlanTime: number;
  reviewerFiles: { wave: string; path: string }[];
  /** A building coder's session file, its run's id and its dollars. */
  removable: { path: string; id: string; owner: string; cost: number };
};

const owned = (home: Home, owners: readonly string[]) => home.truths.filter((truth) => owners.includes(truth.owner)).reduce((sum, truth) => sum + truth.cost, 0);
const total = (home: Home) => owned(home, [...new Set(home.truths.map((truth) => truth.owner))]);
const landedPlanCost = (home: Home) => owned(home, [home.waves.recent, home.waves.old, home.stores.landed]);
const openPlanCost = (home: Home) => owned(home, [home.waves.building]);
const waveIds = (home: Home) => Object.values(home.waves);

async function truthHome(): Promise<Home> {
  Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores") });
  const now = Date.now();
  const ago = (minutes: number) => new Date(now - minutes * MINUTE_MS).toISOString();
  const beforeWindow = (minutes: number) => ago((2 * RECENT_WAVES_MS) / MINUTE_MS + minutes);
  const origin = `session-truth-${crypto.randomUUID()}`;
  // Unique per case: plan worktrees are named by the repository's folder and the plan.
  const repo = join(caseDir, `repo-${crypto.randomUUID().slice(0, 8)}`);
  mkdirSync(repo);
  git(repo, "init", "--quiet", "-b", "main");
  commit(repo, "factory.yaml", "gates: []\n", "init");
  const landed = (await createPlanStore(repo, "plan-landed", repo, undefined)).plan;
  const open = (await createPlanStore(repo, "plan-open", repo, undefined)).plan;
  const brainstorm = await openBrainstorm(repo);
  const planRecordOf = async (store: string) => {
    const record = await brainstorm.logs.plan.add({ plan_name: planNameOf(store), approved: "yes" }, "user");
    await brainstorm.logs.plan.edit(record.id, { factory_plans: [store] }, "factory", record.seq);
    return record.id;
  };
  const planRecords = { landed: await planRecordOf(landed), open: await planRecordOf(open) };
  await markBrainstormSession(origin, repo);

  const truths: Truth[] = [];
  const taskCosts: Home["taskCosts"] = {};
  const counts: Home["counts"] = {};
  const own = (owner: string, path: string) => truths.push({ owner, cost: fileCost(path) });

  const declare = async (tag: string, plan: string | null, createdAt: string, goal?: string) => {
    const id = crypto.randomUUID();
    await createWave({ id, repo, tag, plan, ...(goal === undefined ? {} : { goal }), title: `feat: ${tag}`, request: "r", branch: `main-${tag.replace("/", "-")}`, target: "main", base: "abc", origin, createdAt, overrides: {} });
    return id;
  };
  const stateAt = (timestamp: string, state: State) => ({ type: "custom", customType: "factory-state", timestamp, data: { state, round: 1, reason: "" } });
  const handedReview = (timestamp: string, cost: number) => ({ type: "custom", customType: "factory-review", timestamp, data: { round: 1, status: "ok", approved: true, findings: [], model: null, sessionFile: null, wallMs: 1000, usage: usageOf(cost) } });
  const taskEntry = (timestamp: string, lane?: "fast") => ({ ...TASK_ENTRY, timestamp, data: { ...TASK_ENTRY.data, settings: { ...TASK_ENTRY.data.settings, ...(lane === undefined ? {} : { lane }) } } });
  const recordOf = (key: string, wave: string | null, plan: string | null, createdAt: string) => ({ id: crypto.randomUUID(), repo, branch: `task-${key}`, title: `feat: ${key}`, sessionId: `session-${crypto.randomUUID()}`, sessionDir: join(caseDir, "sessions"), createdAt, tag: "truth/t", plan, wave, origin, start: "" });

  /** Adds the wave's tasks, each with its session of `entries` (its first entry the task's start); answers each task's id and session file by key. */
  type TaskPlan = { key: string; role?: TaskRole; entries: object[] };
  const addTasks = async (wave: string, plan: string | null, tasks: TaskPlan[]) => {
    const records = tasks.map((task) => ({ task, record: recordOf(task.key, wave, plan, (task.entries[0] as { timestamp: string }).timestamp) }));
    const specs = records.map(({ task, record }) => ({ key: task.key, title: record.title, request: `do ${task.key}`, after: [], ...(task.role === undefined ? {} : { role: task.role }), id: record.id }));
    await appendWaveEvent(wave, { kind: "tasks", tasks: specs });
    const added: Record<string, { id: string; path: string }> = {};
    for (const { task, record } of records) {
      await writeTask(record);
      const path = writeSession(record, task.entries);
      await appendWaveEvent(wave, { kind: "task", key: task.key, taskId: record.id, sessionId: record.sessionId });
      own(wave, path);
      added[task.key] = { id: record.id, path };
    }
    return added;
  };
  const taskReview = (wave: string, at: string, key: string, taskId: string, cost: number) =>
    appendWaveEvent(wave, { kind: "task_review", round: 1, at, sessionId: wave, agent: REVIEWER, verdict: "approved", status: "ok", findings: [], usage: usageOf(cost), wallMs: 1000, key, taskId, tree: "tree", base: "abc", change: "change", contracts: null });
  const waveReview = (wave: string, at: string, cost: number) => appendWaveEvent(wave, { kind: "review", round: 1, at, sessionId: wave, agent: REVIEWER, verdict: "approved", status: "ok", findings: [], usage: usageOf(cost), wallMs: 2000 });
  const reviewerFile = (wave: string, entries: object[]) => {
    const path = writeJsonl(join(waveReviewsDir(wave), `0_${wave}.jsonl`), entries);
    own(wave, path);
    return path;
  };
  const stage = (wave: string, at: string, to: "building" | "merged" | "cancelled") => appendWaveEvent(wave, { at, kind: "stage", stage: to, reason: null });

  // The building wave of the open plan.
  const building = await declare("truth/building", open, ago(60), "GOAL");
  const orchestrator = orchestratorHome(building);
  const orchestratorPrompt = { type: "message", timestamp: ago(59), message: { role: "user", content: [{ type: "text", text: "A wave needs orchestrating" }] } };
  own(building, writeJsonl(join(orchestrator.dir, `0_${orchestrator.sessionId}.jsonl`), [orchestratorPrompt, sessionCall(ago(59), 0.31), sessionCall(ago(58), 0.17)]));
  await stage(building, ago(57), "building");
  const buildingTasks = await addTasks(building, open, [
    { key: "a", entries: [taskEntry(ago(56)), stateAt(ago(56), "running"), sessionCall(ago(55), 0.23), sessionCall(ago(54), 0.05, "cache_warm"), stateAt(ago(50), "reviewing"), handedReview(ago(48), 0.13), stateAt(ago(47), "done")] },
    { key: "b", entries: [taskEntry(ago(46)), stateAt(ago(46), "running"), sessionCall(ago(45), 0.41), stateAt(ago(40), "reviewing")] },
    { key: "docs", role: "documenter", entries: [taskEntry(ago(39)), stateAt(ago(39), "running"), sessionCall(ago(38), 0.07)] },
  ]);
  const taskScout = await endedScout({ kind: "task", id: buildingTasks.a!.id }, repo, open, ago(53), [sessionCall(ago(53), 0.03)]);
  own(building, taskScout);
  own(building, await endedScout({ kind: "wave", id: building }, repo, open, ago(57), [sessionCall(ago(57), 0.02)]));
  await taskReview(building, ago(48), "a", buildingTasks.a!.id, 0.13);
  // Mid-review of b: the reviewer's session holds a call no review record has yet.
  reviewerFile(building, [sessionCall(ago(48), 0.13), sessionCall(ago(39), 0.09)]);
  taskCosts[building] = { a: fileCost(buildingTasks.a!.path) + fileCost(taskScout) + 0.13, b: fileCost(buildingTasks.b!.path), docs: fileCost(buildingTasks.docs!.path) };
  counts[building] = { done: 1, total: 3 };

  // The landed plan: an ended wave inside the listing window and one outside it.
  const endedWave = async (tag: string, at: (minutes: number) => string, costs: { work: number; taskReview: number; review: number }) => {
    const wave = await declare(tag, landed, at(120));
    await stage(wave, at(116), "building");
    const tasks = await addTasks(wave, landed, [{ key: "t", entries: [taskEntry(at(114)), stateAt(at(114), "running"), sessionCall(at(113), costs.work), stateAt(at(100), "reviewing"), handedReview(at(99), costs.taskReview), stateAt(at(98), "done")] }]);
    await taskReview(wave, at(99), "t", tasks.t!.id, costs.taskReview);
    await waveReview(wave, at(95), costs.review);
    const reviewer = reviewerFile(wave, [sessionCall(at(99), costs.taskReview), sessionCall(at(95), costs.review)]);
    await stage(wave, at(90), "merged");
    await recordWaveKept(wave);
    taskCosts[wave] = { t: fileCost(tasks.t!.path) + costs.taskReview };
    counts[wave] = { done: 1, total: 1 };
    const doneTask = { cost: taskCosts[wave].t!, time: Date.parse(at(98)) - Date.parse(at(114)) };
    return { wave, reviewer, doneTask };
  };
  const recent = await endedWave("truth/recent", ago, { work: 0.37, taskReview: 0.11, review: 0.19 });
  const old = await endedWave("truth/old", beforeWindow, { work: 0.29, taskReview: 0.08, review: 0.14 });
  await appendArchitectEvent(landed, { kind: "turn", id: "turn-1", origin });
  const architectPrompt = { type: "message", timestamp: ago(130), message: { role: "user", content: [{ type: "text", text: "plan" }] } };
  own(landed, writeJsonl(join(architectDir(landed), "turn-1", "0_architect.jsonl"), [architectPrompt, sessionCall(ago(129), 0.53)]));
  await appendArchitectEvent(landed, { kind: "end", id: "turn-1", state: "done", decisions: [], specifications: [] });
  own(landed, await endedScout({ kind: "plan", id: landed }, repo, landed, ago(128), [sessionCall(ago(128), 0.04)]));
  await appendPlanEvent(landed, { kind: "landed", target: "main", commit: git(repo, "rev-parse", "main") });

  // A cancelled wave outside any plan.
  const cancelled = await declare("truth/cancelled", null, ago(200));
  await stage(cancelled, ago(195), "building");
  await addTasks(cancelled, null, [{ key: "c", entries: [taskEntry(ago(194)), stateAt(ago(194), "running"), sessionCall(ago(193), 0.06), stateAt(ago(185), "cancelled")] }]);
  await stage(cancelled, ago(180), "cancelled");
  await recordWaveKept(cancelled);
  counts[cancelled] = { done: 0, total: 0 };

  // The session's fast-lane task with its own review, and its own scout.
  const fastTask = recordOf("fast", null, null, ago(30));
  await writeTask(fastTask);
  const fastPath = writeSession(fastTask, [taskEntry(ago(30), "fast"), stateAt(ago(30), "running"), sessionCall(ago(29), 0.21), stateAt(ago(25), "reviewing"), handedReview(ago(24), 0.12), stateAt(ago(23), "done")]);
  own("tasks", fastPath);
  truths.push({ owner: "tasks", cost: handedReviewCost(fastPath) });
  own("scouts", await endedScout({ kind: "session", id: origin }, repo, null, ago(20), [sessionCall(ago(20), 0.01)]));

  return {
    origin,
    stores: { landed, open },
    planRecords,
    waves: { building, recent: recent.wave, old: old.wave, cancelled },
    truths,
    taskCosts,
    counts,
    landedDoneTasks: [old.doneTask, recent.doneTask],
    landedPlanTime: Date.parse(ago(90)) - Date.parse(beforeWindow(120)),
    reviewerFiles: [recent, old].map(({ wave, reviewer }) => ({ wave, path: reviewer })),
    removable: { path: buildingTasks.b!.path, id: `coder:${buildingTasks.b!.id}`, owner: building, cost: fileCost(buildingTasks.b!.path) },
  };
}

type Graph = { nodes: { id: string; cost: number | null }[] };
type GraphListing = Listing & { brainstorm: { graph: Graph } };
type ReportTask = { key: string; cost: number | null };
type PlanReport = { cost: number | null; waves: { id: string; cost: number | null; tasks: ReportTask[] }[]; unknown: Unknown[] };
type Check = [name: string, actual: number | null | undefined, expected: number];

const list = async (home: Home, params: object = {}) => (await callAction("waves.list", { origin: home.origin, ...params })) as GraphListing;
const report = async (store: string) => (await callAction("plans.report", { plan: store })) as PlanReport;
const allRows = (rows: readonly TreeRow[]): TreeRow[] => rows.flatMap((row) => [row, ...allRows(row.rows)]);
const treeRow = (listing: Listing, id: string) => allRows([...listing.tree.now, ...listing.tree.plans, ...listing.tree.history]).find((row) => row.id.endsWith(`/${id}`));
const isClose = ([, actual, expected]: Check) => typeof actual === "number" && Math.abs(actual - expected) < TOLERANCE;

/** The numbers of one `waves.list` answer against the home's truths. */
function listingChecks(home: Home, name: string, listing: GraphListing): Check[] {
  const { header } = listing.tree;
  const footCost = listing.agents.foot.reduce((sum, entry) => sum + (entry.cost ?? 0), 0);
  const footCount = listing.agents.foot.reduce((sum, entry) => sum + entry.count, 0);
  const done = home.landedDoneTasks;
  const graphCost = (id: string) => listing.brainstorm.graph.nodes.find((node) => node.id === id)?.cost;
  const waveChecks = waveIds(home).flatMap((id): Check[] => {
    const row = treeRow(listing, `wave:${id}`);
    return [
      [`${name}: wave ${id} cost`, row?.cost, owned(home, [id])],
      [`${name}: wave ${id} done`, row?.count?.done, home.counts[id]!.done],
      [`${name}: wave ${id} total`, row?.count?.total, home.counts[id]!.total],
    ];
  });
  return [
    [`${name}: header cost`, header.cost, total(home)],
    [`${name}: agents foot cost`, footCost, total(home)],
    [`${name}: agents foot count`, footCount, home.truths.length],
    ...waveChecks,
    [`${name}: landed plan row cost`, treeRow(listing, `plan:${planNameOf(home.stores.landed)}`)?.cost, landedPlanCost(home)],
    [`${name}: open plan row cost`, treeRow(listing, `plan:${planNameOf(home.stores.open)}`)?.cost, openPlanCost(home)],
    [`${name}: graph landed plan cost`, graphCost(home.planRecords.landed), landedPlanCost(home)],
    [`${name}: graph open plan cost`, graphCost(home.planRecords.open), openPlanCost(home)],
    [`${name}: averaged plans`, header.averagedPlans, 1],
    [`${name}: cost per task`, header.costPerTask, done.reduce((sum, task) => sum + task.cost, 0) / done.length],
    [`${name}: time per task`, header.timePerTask, done.reduce((sum, task) => sum + task.time, 0) / done.length],
    [`${name}: all-in cost per task`, header.allInCostPerTask, landedPlanCost(home) / done.length],
    [`${name}: plan time per task`, header.planTimePerTask, home.landedPlanTime / done.length],
  ];
}

function reportChecks(home: Home, store: string, planReport: PlanReport, planCost: number): Check[] {
  const waveChecks = planReport.waves.flatMap((wave): Check[] => [
    [`report ${store}: wave ${wave.id} cost`, wave.cost, owned(home, [wave.id])],
    ...wave.tasks.map((task): Check => [`report ${store}: task ${wave.id}/${task.key} cost`, task.cost, home.taskCosts[wave.id]![task.key]!]),
  ]);
  return [[`report ${store}: cost`, planReport.cost, planCost], ...waveChecks];
}

test("every cost, count and per-task number equals an independent sum over the session files", async () => {
  const home = await truthHome();
  const windowed = await list(home);
  const all = await list(home, { all: true });
  expect(windowed.waves.map((wave) => wave.id)).not.toContain(home.waves.old);
  expect(all.waves.map((wave) => wave.id)).toContain(home.waves.old);
  const sessionCost = (await callAction("sessions.cost", { origin: home.origin })) as SessionCost;
  const landedReport = await report(home.stores.landed);
  const openReport = await report(home.stores.open);
  const card: FactoryCard = await planCard(home.stores.landed);
  const reviewerChecks = await Promise.all(
    home.reviewerFiles.map(async ({ wave, path }): Promise<Check> => {
      const { wave: view } = (await callAction("waves.get", { id: wave })) as { wave: WaveView & { taskReviews: { usage: { cost: number } }[] } };
      const recorded = [...view.taskReviews, ...view.reviews].reduce((sum, review) => sum + review.usage.cost, 0);
      return [`reviewer records of ${wave}`, recorded, fileCost(path)];
    }),
  );
  const checks: Check[] = [
    ...listingChecks(home, "{origin}", windowed),
    ...listingChecks(home, "{origin, all}", all),
    ["sessions.cost", sessionCost.cost, total(home)],
    ["sessions.cost waves", sessionCost.waves, owned(home, waveIds(home))],
    ["sessions.cost tasks", sessionCost.tasks, owned(home, ["tasks"])],
    ["sessions.cost plans", sessionCost.plans, owned(home, [home.stores.landed])],
    ["sessions.cost scouts", sessionCost.scouts, owned(home, ["scouts"])],
    ...reportChecks(home, home.stores.landed, landedReport, landedPlanCost(home)),
    ...reportChecks(home, home.stores.open, openReport, openPlanCost(home)),
    ["plan card cents", card.cost, Math.round(landedPlanCost(home) * 100)],
    ...reviewerChecks,
  ];
  expect(checks.filter((check) => !isClose(check))).toEqual([]);
  expect([windowed.tree.unknown, all.tree.unknown, sessionCost.unknown, landedReport.unknown, openReport.unknown]).toEqual([[], [], [], [], []]);
});

test("a removed session file is an unknown named in every answer, its run left out of the sums", async () => {
  const home = await truthHome();
  rmSync(home.removable.path);
  const remaining = total(home) - home.removable.cost;
  const missing = expect.arrayContaining([expect.objectContaining({ kind: "agent", id: home.removable.id })]);
  const { tree } = await list(home);
  const sessionCost = (await callAction("sessions.cost", { origin: home.origin })) as SessionCost;
  const openReport = await report(home.stores.open);
  const { unknown: waveUnknown } = (await callAction("waves.get", { id: home.removable.owner })) as { unknown: Unknown[] };
  expect([tree.unknown, sessionCost.unknown, openReport.unknown, waveUnknown]).toEqual([missing, missing, missing, missing]);
  const checks: Check[] = [
    ["header cost", tree.header.cost, remaining],
    ["sessions.cost", sessionCost.cost, remaining],
  ];
  expect(checks.filter((check) => !isClose(check))).toEqual([]);
});
