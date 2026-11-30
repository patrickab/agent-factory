/**
 * A plan's numbers per wave and task: `waveReport` builds them once for the action `plans.report` and for the document
 * `run/report.md` of the plan's store, which `writePlanReport` rewrites from state (the wave runner calls it).
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { card } from "./cards.ts";
import type { Handler } from "./core-shared.ts";
import { TASK_HANDLERS, type TimelineEntry } from "./core-tasks.ts";
import { waveTaskViews } from "./core-waves.ts";
import { lookWave, type AgentRow } from "./wave-views.ts";
import { plannerView } from "./plan-views.ts";
import { feature, spec, type Handlers } from "./feature.ts";
import { goalRow, goalState, planWaves, servedGoals, type GoalState } from "./feature-plans.ts";
import { planPoints, pointRow, type Point } from "./feature-points.ts";
import { waveFeedback } from "./feedback.ts";
import { withLock } from "./lock.ts";
import { readPlanFile } from "./plan-file.ts";
import { factoryHome, MODEL_ROLES, type ModelRole } from "./settings.ts";
import type { Spent, State } from "./state.ts";
import { memoryStoreRoot } from "./store.ts";
import { tasksById, type TaskRecord } from "./tasks.ts";
import { addUsage, cacheHitRate, cents, dollars, kiloTokens, short, writeAtomic, type Usage } from "./util.ts";
import { DEFAULT_THINKING, listWaves, type ThinkingLevel, type WaveFile, type WaveStage, type WaveTime } from "./waves.ts";

export type TaskReport = {
  key: string;
  /** `pending` before it started. */
  state: State | "pending";
  cost: number;
  /** The coder's round; null for a task without a record (pending, or removed). */
  rounds: number | null;
  timeMs: Spent<State | "gates">["ms"];
  timeouts: number;
  flaky: string[];
};

export type WaveReport = {
  id: string;
  tag: string;
  stage: WaveStage;
  /** Its orchestrator's level; null for a wave without a goal: it has no orchestrator. */
  thinking: ThinkingLevel | null;
  /** Its orchestrator's session, every turn: output tokens, and cost in cents; zeros without a session. */
  orchestrator: { output: number; cost: number };
  cost: number;
  timeMs: WaveTime;
  /** How many reviews of the whole wave ran, whatever their verdict. */
  reviews: number;
  rejections: { task: string | null; round: number; files: string[] }[];
  timeouts: number;
  flaky: string[];
  tasks: TaskReport[];
};

/** The numbers of `wave` and its agents; `all` and `records` are a listing's shared reads. */
async function waveReport({ declaration, fold }: WaveFile, all: readonly WaveFile[], records: ReadonlyMap<string, TaskRecord>): Promise<{ report: WaveReport; agents: AgentRow[] }> {
  const { view, orchestratorUsage, agents } = await lookWave(declaration.id, all, { records });
  const { views, usages, spents } = await waveTaskViews(fold, { records });
  type Review = { round: number; verdict: string; findings: { file: string }[] };
  const cited = (review: Review, task: string | null) => ({ task, round: review.round, files: [...new Set(review.findings.map((finding) => finding.file))] });
  const rejectedTaskReviews = fold.taskReviews.filter((review) => review.verdict === "rejected").map((review) => cited(review, review.key));
  const rejectedWaveReviews = fold.reviews.filter((review) => review.verdict === "rejected").map((review) => cited(review, null));
  const tasks = view.tasks.map(({ key, state }): TaskReport => {
    const task = views.get(key);
    return { key, state, cost: usages.get(key)?.cost ?? 0, rounds: task?.round ?? null, timeMs: spents.get(key) ?? {}, timeouts: task?.timeouts?.length ?? 0, flaky: task?.flaky ?? [] };
  });
  const flaky = [...new Set([...view.gates.flatMap((gate) => gate.flaky ?? []), ...tasks.flatMap((task) => task.flaky)])];
  const report: WaveReport = {
    id: declaration.id,
    tag: declaration.tag,
    stage: view.stage,
    thinking: fold.goal === undefined ? null : (fold.thinking ?? DEFAULT_THINKING),
    orchestrator: { output: orchestratorUsage?.output ?? 0, cost: cents(orchestratorUsage?.cost ?? 0) },
    cost: view.usage?.cost ?? 0,
    timeMs: view.time,
    reviews: fold.reviews.length,
    rejections: [...rejectedTaskReviews, ...rejectedWaveReviews],
    timeouts: view.timeouts.length,
    flaky,
    tasks,
  };
  return { report, agents };
}

/** Per role, the cache share of its agents' first turns summed (`cacheHitRate`), null without one. */
function firstTurnCache(agents: readonly AgentRow[]): Record<ModelRole, number | null> {
  const rate = (role: ModelRole) => cacheHitRate(agents.filter((agent) => agent.type === role).reduce<Usage | null>((sum, agent) => addUsage(sum, agent.firstTurn), null));
  return Object.fromEntries(MODEL_ROLES.map((role) => [role, rate(role)])) as Record<ModelRole, number | null>;
}

/** Read-only numbers of every wave and task of the plan, from what `waves.get` and `tasks.get` compute. */
const reportPlan: Handler = async (params) => {
  const { plan, waves } = await planWaves("plans.report", params);
  const file = await readPlanFile(plan.store);
  const all = await listWaves();
  const records = await tasksById();
  const questionsOf = async (taskId: string | null) => {
    if (taskId === null || !records.has(taskId)) return 0;
    const { entries } = (await TASK_HANDLERS["tasks.timeline"]({ id: taskId })) as { entries: TimelineEntry[] };
    return entries.filter((entry) => entry.kind === "question").length;
  };
  const waveAgents: AgentRow[] = [];
  const waveReports = await Promise.all(
    waves.map(async (wave) => {
      const { report, agents } = await waveReport(wave, all, records);
      waveAgents.push(...agents);
      const taskIds = new Map(wave.fold.tasks.map((task) => [task.key, task.taskId]));
      const tasks = await Promise.all(report.tasks.map(async (task) => ({ ...task, questions: await questionsOf(taskIds.get(task.key) ?? null) })));
      const feedback = (await waveFeedback(wave.declaration.plan, wave.declaration.id)).length;
      return { ...report, goals: servedGoals(wave.declaration.goals, file), feedback, tasks };
    }),
  );
  // Each wave's cost holds its own orchestrator session; `orchestrator` names their sum.
  const orchestrator = cents(waveReports.reduce((sum, wave) => sum + wave.orchestrator.cost, 0));
  const points = await planPoints(plan.store);
  const open = points.filter((point) => point.state === "open");
  // The planner's turns, scouts and architect belong to no wave: counted once beside them.
  const planner = await plannerView(plan.store);
  const plannerCost = planner?.usage?.cost ?? 0;
  const architectCost = planner?.architect?.usage?.cost ?? 0;
  return {
    store: plan.store,
    cost: cents(waveReports.reduce((sum, wave) => sum + wave.cost, plannerCost)),
    orchestrator: { cost: orchestrator },
    architect: { cost: architectCost },
    planner: { cost: cents(plannerCost - architectCost) },
    cache: firstTurnCache([...waveAgents, ...(planner?.agents ?? [])]),
    goals: (file?.goals ?? []).map((goal) => ({ id: goal.id, title: goal.title, ...goalState(goal, waveReports) })),
    waves: waveReports,
    points: { open, closed: points.length - open.length },
  };
};

function waveReportMarkdown(wave: WaveReport): string[] {
  const orchestrator = wave.thinking === null ? "none" : `thinking ${wave.thinking}, ${kiloTokens(wave.orchestrator.output)} output tokens, ${dollars(wave.orchestrator.cost)}`;
  const rejection = (rejected: WaveReport["rejections"][number]) => {
    const files = rejected.files.length === 0 ? "" : `: ${rejected.files.join(", ")}`;
    return `  - ${rejected.task ?? "the wave"}, round ${rejected.round}${files}`;
  };
  const taskLine = (task: TaskReport) => `- ${task.key}: ${task.state}${task.rounds === null ? "" : `, rounds ${task.rounds}`}`;
  return [
    `## ${wave.tag} (${short(wave.id)}): ${wave.stage}`,
    "",
    `- orchestrator: ${orchestrator}`,
    `- cost: ${dollars(wave.cost)}`,
    `- reviews: ${wave.reviews}, rejections: ${wave.rejections.length}`,
    ...wave.rejections.map(rejection),
    "",
    "### Tasks",
    "",
    ...wave.tasks.map(taskLine),
    "",
  ];
}

/** The plan's report document: per wave its orchestrator, cost, review outcome and tasks. */
export function planReportMarkdown(store: string, waves: readonly WaveReport[]): string {
  return [`# Report of plan ${store}`, "", ...waves.flatMap(waveReportMarkdown)].join("\n").trimEnd() + "\n";
}

/** Rewrites `run/report.md` of the plan's store from the state of the plan's waves. */
export async function writePlanReport(store: string): Promise<void> {
  const storeDir = join(memoryStoreRoot(), store);
  if (!existsSync(storeDir)) return;
  const lock = join(factoryHome(), "locks", `${encodeURIComponent(store)}.report`);
  await withLock(lock, `the report of ${store} is being written`, Infinity, async () => {
    const all = await listWaves();
    const records = await tasksById();
    const planWaveFiles = all.filter((wave) => wave.declaration.plan === store);
    const reports = await Promise.all(planWaveFiles.map(async (wave) => (await waveReport(wave, all, records)).report));
    await writeAtomic(join(storeDir, "run", "report.md"), planReportMarkdown(store, reports));
  });
}

/** Each role with a first-turn cache share, as a rounded percentage. */
function cacheText(cache: Record<ModelRole, number | null>): string {
  const shares = MODEL_ROLES.flatMap((role) => (cache[role] === null ? [] : [`${role} ${Math.round(cache[role] * 100)}%`]));
  return shares.length === 0 ? "none" : shares.join(", ");
}

export const REPORT = feature({
  name: "report",
  actions: {
    "plans.report": spec(
      "Read-only numbers of a plan for the retro, by goal and per wave and task: per goal of the plan file its waves and their summed cost (a wave serving several goals counts whole in each, so the goals need not add up to the total); per wave its id, its orchestrator's thinking level (null without an orchestrator), its orchestrator's output tokens and cost, cost (the orchestrator's turns in the waves they served), time per stage, the count of wave reviews, rejections with the files their findings cite, timeouts, flaky test names, count of feedback entries, and every task of the wave with its state (pending before it started), rounds, time, questions asked, timeouts and flaky tests; and the plan's open points with kind, place, wave and task. Answers {store, cost (the plan's total, every wave, the planner and the architect once), orchestrator {cost}, architect {cost} (its turns), planner {cost} (its turns and its scouts), cache {coder, reviewer, orchestrator, scout, planner, architect} (per role the share of first-turn input tokens read from the cache, summed over the first assistant message of each of its session files, 0..1; null without one), goals {id, title, cost, waves}[], waves {id, tag, stage, thinking, orchestrator {output, cost}, cost, timeMs, reviews, rejections, timeouts, flaky, goals, feedback, tasks}[], points {open, closed}}",
      { plan: { type: "string", description: "The plan's store, as plans.start answered" } },
      ["plan"],
      false,
      (
        _params,
        report: {
          store: string;
          cost: number;
          orchestrator: { cost: number };
          planner: { cost: number };
          cache: Record<ModelRole, number | null>;
          goals: ({ id: string; title: string } & GoalState)[];
          waves: { tag: string; cost: number; goals: string[]; tasks: unknown[] }[];
          points: { open: Point[]; closed: number };
        },
      ) =>
        card("action", "quiet", `report of plan ${report.store}: $${report.cost}`, {
          rows: [
            { label: "orchestrator", text: `$${report.orchestrator.cost}` },
            { label: "planner", text: `$${report.planner.cost}` },
            { label: "cache", text: cacheText(report.cache) },
            ...report.goals.map((goal) => goalRow(goal)),
            ...report.waves.filter((wave) => wave.goals.length === 0).map((wave) => ({ label: wave.tag, text: `$${wave.cost}, ${wave.tasks.length} tasks` })),
            ...report.points.open.map(pointRow),
            ...(report.points.closed === 0 ? [] : [{ label: "closed points", text: String(report.points.closed) }]),
          ],
        }),
    ),
  },
  get handlers(): Handlers {
    return { "plans.report": reportPlan };
  },
});
