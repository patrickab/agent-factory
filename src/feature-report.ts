/**
 * A plan's numbers per wave and task, and its agents' failed tool calls: `waveReport` builds a wave's once for the action
 * `plans.report` and for the document `run/report.md` of the plan's store, which `writePlanReport` rewrites from state.
 * It is written when a wave of the plan merges (the wave runner) and when the plan lands; `plans.report` writes nothing.
 * - Every cost and count derives in `metrics.ts` over the agents' runs (a final wave's from its kept record): dollars,
 *   unrounded, null when unknown; text formats them with `dollars`
 */
import { basename, join } from "node:path";
import { card, cardTask, cents, type CardCommit, type CardSection, type CardSpecification, type CardTask, type FactoryCard } from "./cards.ts";
import type { Handler } from "./core-shared.ts";
import { readScouts, TASK_HANDLERS, type TimelineEntry } from "./core-tasks.ts";
import { waveTaskViews } from "./core-waves.ts";
import { type AgentLaunch, type AgentRow, type AgentRun, MODEL_ROLES, type ModelRole, type PlanSpecification, type PlanStageFields, type PlanState, type SpecificationState, type State, type Usage, type WaveStage, type WaveTime } from "./answers.ts";
import { lookWave, type WaveLook } from "./wave-views.ts";
import { planView } from "./plan-views.ts";
import { readColdResumes, recordColdResumes, SESSION_ROLES, type ColdResumeItem, type SessionRole } from "./cold-resumes.ts";
import { feature, spec, type Handlers } from "./feature.ts";
import { planNameOf, planSpecifications, planStageFields, planStageText, planWaves, servedSpecifications, specificationRow, specificationState } from "./feature-plans.ts";
import { planPoints, pointRow, type Point } from "./feature-points.ts";
import { waveFeedback } from "./feedback.ts";
import { readMapUse, writeMapReport, type MapReport, type MapUseEntry } from "./map-use.ts";
import { orchestratorHome } from "./orchestrator.ts";
import { CONTRACT_DIR, decisionsOfFact } from "./contracts.ts";
import { waveContractName } from "./core-contracts.ts";
import { withLock } from "./lock.ts";
import { readPlanState } from "./plan-state.ts";
import { factoryHome } from "./settings.ts";
import { readArchitectLog, type ArchitectEvent } from "./architect.ts";
import type { Spent, TaskAgents } from "./state.ts";
import { facts, memoryStoreRoot } from "./store.ts";
import { AGENT_ROLES } from "./role-settings.ts";
import { readToolFailures, type ToolFailure } from "./tool-failures.ts";
import { tasksById, type TaskRecord } from "./tasks.ts";
import { addUsage, cacheHitRate, dollars, errorText, FactoryError, kiloTokens, short, writeAtomic } from "./util.ts";
import { git } from "./git.ts";
import { runCommand } from "./run.ts";
import { listWaves, type WaveFile } from "./waves.ts";
import { cost, runsUsage, sumKnown, taskCost, unknownRuns } from "./metrics.ts";

export type TaskReport = {
  key: string;
  /** `pending` before it started. */
  state: State | "pending";
  /** Its own run, its scouts' and its review records (`taskCost`); null: unknown. */
  cost: number | null;
  /** The coder's round; null for a task without a record (pending, or removed). */
  rounds: number | null;
  timeMs: Spent<State | "gates">["ms"];
  timeouts: number;
  flaky: string[];
  agents: TaskAgents | null;
};

export type WaveReport = {
  id: string;
  tag: string;
  stage: WaveStage;
  /** Its orchestrator's run, every turn: output tokens and cost (null without a session) and its distinct launches. */
  orchestrator: { output: number | null; cost: number | null; launches: AgentLaunch[] };
  /** The distinct launches of its reviewer, task reviews and wave reviews by time. */
  reviewer: { launches: AgentLaunch[] };
  /** Every scout of the wave and of its tasks, oldest first: each is one launch. */
  scouts: { id: string; concern: string; agent: AgentLaunch }[];
  cost: number | null;
  timeMs: WaveTime;
  /** How many reviews of the whole wave ran, whatever their verdict. */
  reviews: number;
  rejections: { task: string | null; round: number; files: string[] }[];
  timeouts: number;
  flaky: string[];
  tasks: TaskReport[];
};

/** Each distinct launch (same tier, model and thinking) in order of first use. */
function distinctLaunches(launches: readonly AgentLaunch[]): AgentLaunch[] {
  const isSame = (first: AgentLaunch, second: AgentLaunch) => first.tier === second.tier && first.model === second.model && first.thinking === second.thinking;
  return launches.filter((launch, index) => launches.findIndex((earlier) => isSame(earlier, launch)) === index);
}

/** The `read` calls of the wave's orchestrator before its first `add_task` (all without one), its brief left out; null without a session. */
function readsBeforeFirstTask(waveId: string, orchestrator: WaveLook["orchestrator"]): number | null {
  if (orchestrator === null) return null;
  const brief = join(orchestratorHome(waveId).dir, "brief.md");
  const calls = orchestrator.turns.flatMap((turn) => turn.calls);
  const firstTask = calls.findIndex((call) => call.name === "add_task");
  const callsBefore = firstTask === -1 ? calls : calls.slice(0, firstTask);
  return callsBefore.filter((call) => call.name === "read" && call.arguments.path !== brief).length;
}

/** The numbers of `wave` and its agents' runs (a final wave's kept ones); `all` and `records` are a listing's shared reads. */
async function waveReport({ declaration, fold }: WaveFile, all: readonly WaveFile[], records: ReadonlyMap<string, TaskRecord>): Promise<{ report: WaveReport; runs: AgentRun[]; window: WaveWindow; orchestratorReads: number | null }> {
  const look = await lookWave(declaration.id, all, { records });
  const { view, events, orchestrator, began, ended } = look;
  const runs = fold.kept?.runs ?? look.runs;
  const { views, spents } = await waveTaskViews(fold, { records });
  type Review = { round: number; verdict: string; findings: { file: string }[] };
  const cited = (review: Review, task: string | null) => ({ task, round: review.round, files: [...new Set(review.findings.map((finding) => finding.file))] });
  const rejectedTaskReviews = fold.taskReviews.filter((review) => review.verdict === "rejected").map((review) => cited(review, review.key));
  const rejectedWaveReviews = fold.reviews.filter((review) => review.verdict === "rejected").map((review) => cited(review, null));
  const tasks = view.tasks.map(({ key, state, taskId }): TaskReport => {
    const task = views.get(key);
    const taskCostOf = (id: string) => taskCost(runs, fold.taskReviews.filter((review) => review.taskId === id), id);
    return { key, state, cost: taskId === null ? null : taskCostOf(taskId), rounds: task?.round ?? null, timeMs: spents.get(key) ?? {}, timeouts: task?.timeouts?.length ?? 0, flaky: task?.flaky ?? [], agents: task?.agents ?? null };
  });
  const orchestratorLaunches = events.flatMap((event) => (event.kind === "orchestrator_launch" ? [event.agent] : []));
  const reviews = [...fold.taskReviews, ...fold.reviews].sort((first, second) => first.at.localeCompare(second.at));
  const taskScoutReads = await Promise.all(fold.tasks.flatMap((task) => (task.taskId === null ? [] : [readScouts({ kind: "task", id: task.taskId })])));
  const scoutViews = [...(await readScouts({ kind: "wave", id: fold.id })), ...taskScoutReads.flat()].map((scout) => scout.view);
  scoutViews.sort((first, second) => first.createdAt.localeCompare(second.createdAt));
  const orchestratorRuns = runs.filter((run) => run.type === "orchestrator");
  const flaky = [...new Set([...view.gates.flatMap((gate) => gate.flaky ?? []), ...tasks.flatMap((task) => task.flaky)])];
  const report: WaveReport = {
    id: declaration.id,
    tag: declaration.tag,
    stage: view.stage,
    orchestrator: { output: runsUsage(orchestratorRuns)?.output ?? null, cost: cost(orchestratorRuns), launches: distinctLaunches(orchestratorLaunches) },
    reviewer: { launches: distinctLaunches(reviews.map((review) => review.agent)) },
    scouts: scoutViews.map(({ id, concern, agent }) => ({ id, concern, agent })),
    cost: cost(runs),
    timeMs: view.time,
    reviews: fold.reviews.length,
    rejections: [...rejectedTaskReviews, ...rejectedWaveReviews],
    timeouts: view.timeouts.length,
    flaky,
    tasks,
  };
  return { report, runs, window: { began, ended }, orchestratorReads: readsBeforeFirstTask(declaration.id, orchestrator) };
}

/** When a wave ran: null before it started, `ended` null until it ends. */
type WaveWindow = { began: string | null; ended: string | null };

type ToolFailureSummary = { role: string; count: number; failures: ToolFailure[] }[];

const SUPERVISOR_ROLE = "supervisor";

/**
 * Per role with any, the plan's failed tool calls: its agents' from the plan's log, the supervisor's from the factory
 * home's log while the plan's waves ran (from the first start to the last end, open while one has not ended).
 */
async function toolFailureSummary(store: string, windows: readonly WaveWindow[]): Promise<ToolFailureSummary> {
  const agentFailures = await readToolFailures(store);
  const starts = windows.flatMap((window) => (window.began === null ? [] : [window.began])).sort();
  const isOpen = windows.some((window) => window.ended === null);
  const lastEnd = windows.map((window) => window.ended ?? "").sort().at(-1) ?? "";
  const isInPlanWindow = (at: string) => starts.length > 0 && at >= starts[0]! && (isOpen || at <= lastEnd);
  const supervisorFailures = (await readToolFailures(null)).filter((failure) => failure.role === SUPERVISOR_ROLE && isInPlanWindow(failure.at));
  const failures = [...agentFailures, ...supervisorFailures];
  return [...AGENT_ROLES, SUPERVISOR_ROLE].flatMap((role) => {
    const ofRole = failures.filter((failure) => failure.role === role);
    return ofRole.length === 0 ? [] : [{ role, count: ofRole.length, failures: ofRole }];
  });
}

function toolFailureText(summary: ToolFailureSummary): string {
  return summary.length === 0 ? "none" : summary.map(({ role, count }) => `${role} ${count}`).join(", ");
}

function toolFailureMarkdown(summary: ToolFailureSummary): string[] {
  const failureLine = (failure: ToolFailure) => {
    const action = failure.action === null ? "" : ` ${failure.action}`;
    return `- ${failure.role} ${failure.tool}${action} (${short(failure.agent)}): ${failure.error.split("\n")[0]}`;
  };
  const lines = summary.flatMap((entry) => entry.failures.map(failureLine));
  return lines.length === 0 ? [] : ["## Tool failures", "", ...lines, ""];
}

/** Per role, the cache share of its agents' first turns summed (`cacheHitRate`), null without one. */
function firstTurnCache(runs: readonly AgentRun[]): Record<ModelRole, number | null> {
  const rate = (role: ModelRole) => cacheHitRate(runs.filter((run) => run.type === role).reduce<Usage | null>((sum, run) => addUsage(sum, run.firstTurn), null));
  return Object.fromEntries(MODEL_ROLES.map((role) => [role, rate(role)])) as Record<ModelRole, number | null>;
}

type ColdResumeSummary = { role: SessionRole; count: number; extraCost: number }[];

/** Per role with at least one cold resume, their count and extra cost in dollars, unrounded. */
function coldResumeSummary(items: readonly ColdResumeItem[]): ColdResumeSummary {
  return SESSION_ROLES.flatMap((role) => {
    const ofRole = items.filter((item) => item.role === role);
    return ofRole.length === 0 ? [] : [{ role, count: ofRole.length, extraCost: ofRole.reduce((sum, item) => sum + item.extraCost, 0) }];
  });
}

/** Each role's cold resumes and their extra cost. */
function coldResumeText(summary: ColdResumeSummary): string {
  return summary.length === 0 ? "none" : summary.map(({ role, count, extraCost }) => `${role} ${count} ${dollars(extraCost)}`).join(", ");
}

/** The map-use log of the plan, failing with the file it could not read. */
async function readPlanMapUse(store: string): Promise<MapUseEntry[]> {
  try {
    return await readMapUse(store);
  } catch (error) {
    throw new FactoryError("failed", `${join(memoryStoreRoot(), store, "run", "map-use.jsonl")} is unreadable: ${errorText(error)}`);
  }
}

const PATH_CHARACTER = /[A-Za-z0-9._/-]/;

/** Whether `text` holds `path` starting at a token boundary, so `src/pi/` does not cite `pi/`. */
function isNamedAt(text: string, path: string): boolean {
  for (let at = text.indexOf(path); at !== -1; at = text.indexOf(path, at + 1)) {
    if (at === 0 || !PATH_CHARACTER.test(text[at - 1]!)) return true;
  }
  return false;
}

/** The plan's map section from its map-use log and its waves' decisions; undefined without any map-use line. */
async function mapReport(store: string, waves: readonly { wave: WaveFile; orchestratorReads: number | null }[]): Promise<MapReport | undefined> {
  const uses = await readPlanMapUse(store);
  if (uses.length === 0) return undefined;
  const outcomes = uses.flatMap((use) => (use.kind === "write" ? [use.outcome] : []));
  const pageUses = uses.flatMap((use) => (use.kind === "write" ? [] : [use]));
  const pagesDelivered = pageUses.filter((use) => use.kind === "delivered" && use.overview !== "none");
  const decisions = (await Promise.all(waves.map(({ wave }) => waveDecisions(store, wave)))).flat();
  const pageDirectories = new Set(pageUses.map((use) => use.directory).filter((directory) => directory !== ""));
  const isCited = (directory: string) => decisions.some((decision) => isNamedAt(decision, `${directory}/`));
  return {
    pagesDelivered: pagesDelivered.length,
    pagesCurrent: pagesDelivered.filter((use) => use.overview === "current").length,
    confirms: outcomes.filter((outcome) => outcome === "confirm").length,
    replacements: outcomes.filter((outcome) => outcome === "replace").length,
    refusedWrites: outcomes.filter((outcome) => outcome === "refused").length,
    pagesCited: [...pageDirectories].filter(isCited).length,
    orchestratorReadsBeforeFirstTask: waves.flatMap(({ wave, orchestratorReads }) => (orchestratorReads === null ? [] : [{ wave: wave.declaration.tag, reads: orchestratorReads }])),
  };
}

function mapText(map: MapReport): string {
  const reads = map.orchestratorReadsBeforeFirstTask.map(({ wave, reads }) => `${wave} ${reads}`).join(", ") || "none";
  const writes = `${map.confirms} confirms, ${map.replacements} replacements, ${map.refusedWrites} refused`;
  return `${map.pagesDelivered} pages delivered (${map.pagesCurrent} current), ${map.pagesCited} cited, writes: ${writes}; orchestrator reads before its first task: ${reads}`;
}

/** Read-only numbers of every wave and task of the plan, from what `waves.get` and `tasks.get` compute; writes nothing. */
const reportPlan: Handler = async (params) => {
  const { plan, waves } = await planWaves("plans.report", params);
  const specifications = await planSpecifications(plan.plan);
  const records = await tasksById();
  const questionsOf = async (taskId: string | null) => {
    if (taskId === null || !records.has(taskId)) return 0;
    const { entries } = (await TASK_HANDLERS["tasks.timeline"]({ id: taskId })) as { entries: TimelineEntry[] };
    return entries.filter((entry) => entry.kind === "question").length;
  };
  const waveRuns: AgentRun[] = [];
  const waveWindows: WaveWindow[] = [];
  const waveResults = await Promise.all(
    waves.map(async (wave) => {
      const { report, runs, window, orchestratorReads } = await waveReport(wave, waves, records);
      waveRuns.push(...runs);
      waveWindows.push(window);
      const taskIds = new Map(wave.fold.tasks.map((task) => [task.key, task.taskId]));
      const tasks = await Promise.all(report.tasks.map(async (task) => ({ ...task, questions: await questionsOf(taskIds.get(task.key) ?? null) })));
      const feedback = (await waveFeedback(wave.declaration.plan, wave.declaration.id)).length;
      return { wave, orchestratorReads, report: { ...report, specifications: servedSpecifications(wave.declaration.specifications, specifications), feedback, tasks } };
    }),
  );
  const waveReports = waveResults.map((result) => result.report);
  const map = await mapReport(plan.plan, waveResults);
  const points = await planPoints(plan.plan);
  const open = points.filter((point) => point.state === "open");
  // The plan's architect and scouts belong to no wave: counted once beside them.
  const planRuns = (await planView(plan.plan))?.agents ?? [];
  const runs = [...waveRuns, ...planRuns];
  const runsOfType = (agentRuns: readonly AgentRun[], type: AgentRun["type"]) => agentRuns.filter((run) => run.type === type);
  const launchesOf = (log: readonly ArchitectEvent[]) => distinctLaunches(log.flatMap((event) => (event.kind === "launch" ? [event.agent] : [])));
  return {
    plan: plan.plan,
    ...planStageFields(plan),
    cost: cost(runs),
    orchestrator: { cost: cost(runsOfType(waveRuns, "orchestrator")) },
    architect: { cost: cost(runsOfType(planRuns, "architect")), launches: launchesOf(await readArchitectLog(plan.plan)) },
    scouts: { cost: cost(runsOfType(planRuns, "scout")) },
    cache: firstTurnCache(runs),
    coldResumes: coldResumeSummary(await readColdResumes(plan.plan)),
    toolFailures: await toolFailureSummary(plan.plan, waveWindows),
    specifications: specifications.map((specification) => ({ id: specification.id, title: specification.title, ...specificationState(specification, waveReports) })),
    waves: waveReports,
    points: { open, closed: points.length - open.length },
    ...(map === undefined ? {} : { map }),
    unknown: unknownRuns(runs),
  };
};

function waveReportMarkdown(wave: WaveReport): string[] {
  const launchText = (launch: AgentLaunch) => `${launch.tier} ${launch.model} thinking ${launch.thinking ?? "default"}`;
  const orchestrator = wave.orchestrator.launches.length === 0 ? "none" : `${wave.orchestrator.launches.map(launchText).join(", ")}, ${wave.orchestrator.output === null ? "?" : kiloTokens(wave.orchestrator.output)} output tokens, ${dollars(wave.orchestrator.cost)}`;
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

function mapMarkdown(map: MapReport | undefined): string[] {
  if (map === undefined) return [];
  const readLines = map.orchestratorReadsBeforeFirstTask.map(({ wave, reads }) => `  - ${wave}: ${reads}`);
  return [
    "## Map",
    "",
    `- pages delivered: ${map.pagesDelivered}, current: ${map.pagesCurrent}`,
    `- writes: ${map.confirms} confirms, ${map.replacements} replacements, ${map.refusedWrites} refused`,
    `- pages cited in decisions: ${map.pagesCited}`,
    `- orchestrator reads before its first task:${readLines.length === 0 ? " none" : ""}`,
    ...readLines,
    "",
  ];
}

/** The plan's report document: its stage, minors waves, cold resumes, tool failures and map use, per wave its orchestrator, cost, review outcome and tasks. */
function planReportMarkdown(plan: PlanState, waves: readonly WaveReport[], coldResumes: ColdResumeSummary, toolFailures: ToolFailureSummary, map: MapReport | undefined): string {
  const minorsWaves = plan.minorsWaves.length === 0 ? "none" : plan.minorsWaves.map(short).join(", ");
  const header = [
    `# Report of plan ${plan.plan}`,
    "",
    `- stage: ${planStageText(plan)}`,
    `- minors waves: ${minorsWaves}`,
    `- cold resumes: ${coldResumeText(coldResumes)}`,
    `- tool failures: ${toolFailureText(toolFailures)}`,
    "",
  ];
  return [...header, ...toolFailureMarkdown(toolFailures), ...mapMarkdown(map), ...waves.flatMap(waveReportMarkdown)].join("\n").trimEnd() + "\n";
}

/** Rewrites `run/report.md` of the plan's store from its plan state and the state of its waves; nothing for a store that is no plan. */
export async function writePlanReport(store: string): Promise<void> {
  const plan = await readPlanState(store);
  if (plan === null) return;
  const lock = join(factoryHome(), "locks", `${encodeURIComponent(store)}.report`);
  await withLock(lock, `the report of ${store} is being written`, Infinity, async () => {
    const planWaveFiles = await listWaves({ plan: store });
    const records = await tasksById();
    await recordColdResumes(store, planWaveFiles, records);
    const coldResumes = coldResumeSummary(await readColdResumes(store));
    const waves = await Promise.all(planWaveFiles.map((wave) => waveReport(wave, planWaveFiles, records)));
    const toolFailures = await toolFailureSummary(store, waves.map((wave) => wave.window));
    const reports = waves.map((wave) => wave.report);
    const map = await mapReport(store, planWaveFiles.map((wave, index) => ({ wave, orchestratorReads: waves[index]!.orchestratorReads })));
    if (map !== undefined) await writeMapReport(store, map);
    await writeAtomic(join(memoryStoreRoot(), store, "run", "report.md"), planReportMarkdown(plan, reports, coldResumes, toolFailures, map));
  });
}

/** `<name> <count>, ...` per distinct name in order of first appearance; `none` without any. */
function countText(names: readonly string[]): string {
  if (names.length === 0) return "none";
  return [...new Set(names)].map((name) => `${name} ${names.filter((other) => other === name).length}`).join(", ");
}

type OrchestratorClosing = { deviations: string[]; owner_changes: string[]; breaking: string[]; follow_ups: string[] };
const MAX_FOLLOW_UPS_PER_ORCHESTRATOR = 2;

/** The wave's closing: its last `orchestrated` event restates it whole; a field it lacks is []. */
function orchestratorClosing(wave: WaveFile): OrchestratorClosing {
  const closing = wave.events.findLast((event) => event.kind === "orchestrated");
  if (closing?.kind !== "orchestrated") return { deviations: [], owner_changes: [], breaking: [], follow_ups: [] };
  return { deviations: closing.deviations ?? [], owner_changes: closing.owner_changes ?? [], breaking: closing.breaking ?? [], follow_ups: closing.follow_ups ?? [] };
}

/** The deploy line of each migration script the wave's merge added; a failed git call is a line of its own. */
async function migrationLines(wave: WaveFile): Promise<string[]> {
  const merge = wave.fold.merge;
  if (merge === null) return [];
  try {
    const added = await git(runCommand, wave.declaration.repo, ["diff", "--name-only", "--diff-filter=A", merge.from, merge.to, "--", "scripts/migrate-*.ts"]);
    return added.split("\n").filter(Boolean).map((path) => `run once at deploy: bun ${path}`);
  } catch (error) {
    return [`migrations: not known (${errorText(error)})`];
  }
}

/** A wave of the landed plan: its cost in dollars (null: unknown), the specifications it serves, and its tasks with their commits once merged. */
type LandedWave = { wave: WaveFile; cost: number | null; specifications: string[]; tasks: CardTask[] };

/** The wave's tasks; each merged one with its commit, whose subject is the task's title (a conventional title is the commit's title, `commitmsg.ts`). */
async function cardTasks(wave: WaveFile, report: WaveReport, records: ReadonlyMap<string, TaskRecord>): Promise<CardTask[]> {
  const { views } = await waveTaskViews(wave.fold, { records });
  const titles = new Map(wave.fold.tasks.map((task) => [task.key, task.title]));
  return report.tasks.map(({ key, state }) => {
    const title = titles.get(key) ?? key;
    const view = views.get(key);
    return cardTask({ key, title, state, interrupted: view?.interrupted ?? false, merged: view?.merged ?? null });
  });
}

/** The squash commit of a wave that landed squashed: its subject is the wave's title. */
function squashCommits({ fold }: WaveFile): CardCommit[] {
  const merge = fold.merge;
  const isSquashed = merge?.ref !== undefined && (merge.commits ?? 0) >= 2;
  return isSquashed ? [{ sha: short(merge.to), subject: fold.title }] : [];
}

/** A specification of the repository `repo` served by `serving`: their known costs summed in dollars, the merged ones' tasks and squash commits. */
function specificationOf(id: string, title: string, repo: string, serving: readonly LandedWave[]): CardSpecification {
  const merged = serving.filter((entry) => entry.wave.fold.merge !== null);
  return { id, title, repo: basename(repo), cost: sumKnown(serving.map((entry) => entry.cost)) ?? undefined, tasks: merged.flatMap((entry) => entry.tasks), landed: merged.flatMap((entry) => squashCommits(entry.wave)) };
}

/** One card specification per specification of the plan, then one in the plan's repository for the merged waves serving none. */
function cardSpecifications(specifications: readonly PlanSpecification[], landedWaves: readonly LandedWave[], planRepo: string): CardSpecification[] {
  const planned = specifications.map((specification) => {
    const serving = landedWaves.filter((entry) => entry.specifications.includes(specification.id));
    return specificationOf(specification.id, specification.title, specification.repo, serving);
  });
  const unserved = landedWaves.filter((entry) => entry.specifications.length === 0 && entry.wave.fold.merge !== null);
  return unserved.length === 0 ? planned : [...planned, specificationOf("other", "waves serving no specification", planRepo, unserved)];
}

function pointItem(point: Point): string {
  const place = point.file === null ? "" : ` (${point.file}${point.line === null ? "" : `:${point.line}`})`;
  return `${point.kind}: ${point.text}${place}`;
}

/** The decisions of the wave's own contract, every `decisions` fact of it. */
async function waveDecisions(store: string, wave: WaveFile): Promise<string[]> {
  const decisionFacts = await facts(store, `${CONTRACT_DIR}/${waveContractName(wave.declaration.tag)}/decisions`);
  return decisionFacts.flatMap((fact) => decisionsOfFact(fact.text));
}

/** Decisions listed in the summary at most; the rest become one count. */
const MAX_SUMMARY_DECISIONS = 10;

/** Each distinct decision once in first-seen order, at most `MAX_SUMMARY_DECISIONS`, then the count of the rest: every orchestrator turn's `decisions` fact restates the earlier ones. */
function summaryDecisions(decisions: readonly string[]): string[] {
  const distinct = [...new Set(decisions)];
  const restCount = distinct.length - MAX_SUMMARY_DECISIONS;
  const listed = distinct.slice(0, MAX_SUMMARY_DECISIONS);
  return restCount > 0 ? [...listed, `${restCount} more`] : listed;
}

/** The summary's sections in order, each only with items: the orchestrators' closings, migrations, decisions, frictions and open points. */
async function summarySections(store: string, waves: readonly WaveFile[], windows: readonly WaveWindow[], openPoints: readonly Point[]): Promise<CardSection[]> {
  const closings = waves.map(orchestratorClosing);
  const migrations = (await Promise.all(waves.map(migrationLines))).flat();
  const decisions = (await Promise.all(waves.map((wave) => waveDecisions(store, wave)))).flat();
  const feedback = (await Promise.all(waves.map((wave) => waveFeedback(store, wave.declaration.id)))).flat();
  const toolFailures = await toolFailureSummary(store, windows);
  const frictions = [...(feedback.length === 0 ? [] : [`feedback: ${countText(feedback.map((entry) => entry.kind))}`]), ...(toolFailures.length === 0 ? [] : [`tool failures: ${toolFailureText(toolFailures)}`])];
  const sections: CardSection[] = [
    { title: "deviations", items: closings.flatMap((closing) => closing.deviations) },
    { title: "owner changes", items: closings.flatMap((closing) => closing.owner_changes) },
    { title: "breaking changes", items: closings.flatMap((closing) => closing.breaking) },
    { title: "migrations", items: migrations },
    { title: "follow-ups", items: closings.flatMap((closing) => closing.follow_ups.slice(0, MAX_FOLLOW_UPS_PER_ORCHESTRATOR)) },
    { title: "decisions", items: summaryDecisions(decisions) },
    { title: "frictions", items: frictions },
    { title: "open points", items: openPoints.map(pointItem) },
  ];
  return sections.filter((section) => section.items.length > 0);
}

/** The plan's landing card for the supervisor (contract `cards-plan`): landing, time, specifications, minors and summary; no wave tag or id. */
export async function planCard(store: string): Promise<FactoryCard> {
  const plan = await readPlanState(store);
  if (plan === null) throw new FactoryError("not_found", `${store} has no plan`);
  const { landed } = plan;
  if (landed === null) throw new FactoryError("refused", `plan ${store} has not landed`);
  const waves = await listWaves({ plan: store });
  const records = await tasksById();
  const specifications = await planSpecifications(store);
  const reports = await Promise.all(waves.map((wave) => waveReport(wave, waves, records)));
  const landedWaves = await Promise.all(
    waves.map(async (wave, index): Promise<LandedWave> => {
      const { report } = reports[index]!;
      return { wave, cost: report.cost, specifications: servedSpecifications(wave.declaration.specifications, specifications), tasks: await cardTasks(wave, report, records) };
    }),
  );
  const windows = reports.map((wave) => wave.window);
  const points = await planPoints(store);
  const minors = points.filter((point) => point.kind === "minor");
  const fixedMinors = minors.filter((point) => point.state === "closed").length;
  const began = windows.flatMap((window) => (window.began === null ? [] : [window.began])).sort()[0];
  const ended = windows.flatMap((window) => (window.ended === null ? [] : [window.ended])).sort().at(-1);
  const planRuns = (await planView(store))?.agents ?? [];
  const runs = [...reports.flatMap((wave) => wave.runs), ...planRuns];
  const subject = await git(runCommand, plan.repo, ["log", "-1", "--format=%s", landed.commit]);
  const planName = planNameOf(store);
  return card("plan", "quiet", `plan ${planName} landed`, {
    tag: planName,
    cost: cents(cost(runs)),
    landing: { sha: short(landed.commit), subject, target: landed.target },
    time: began === undefined || ended === undefined ? undefined : Date.parse(ended) - Date.parse(began),
    specifications: cardSpecifications(specifications, landedWaves, plan.repo),
    minors: minors.length === 0 ? undefined : { fixed: fixedMinors, open: minors.length - fixedMinors },
    summary: await summarySections(store, waves, windows, points.filter((point) => point.state === "open")),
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
      {
        summary: "Read-only numbers of a plan for the retro, by specification and per wave and task",
        help: [
          "- Read-only: writes nothing; `coldResumes` are as the plan's last wave merge or landing recorded them",
          "- Costs in dollars, unrounded, each over the agents' runs (a final wave's from its kept record); null when unknown",
          "- `plan`, `cost`: the plan's total, the runs of every wave, the architect and the plan's scouts counted once",
          "- `unknown {kind, id, why}[]`: each agent whose usage is unknown, left out of every cost",
          "- `stage` (open, landed, landing_failed), `landed {target, commit, at} | null` (the last landing), `landingFailure {reason, at} | null` (the last failed landing, cleared by a landing), `minorsWaves` (ids of the minors waves the plan declared)",
          "- `orchestrator {cost}`: the waves' orchestrators summed (already inside each wave's cost)",
          "- `architect {cost, launches}` (its turns), `scouts {cost}` (the plan's own scouts); launches are distinct (tier, model, thinking) in order of first use",
          "- `cache {coder, reviewer, orchestrator, scout, architect}`: per role the share of first-turn input tokens read from the cache, 0..1; null without one",
          "- `coldResumes {role, count, extraCost}[]`: per role with any, requests sent after the prompt cache expired and their extra cost in dollars",
          "- `toolFailures {role, count, failures {at, role, agent, tool, action, error}[]}[]`: per role with any, failed tool calls oldest first; the supervisor's while the plan's waves ran",
          "- `specifications {id, title, cost, waves}[]`: per specification of the plan its waves and summed cost; a wave serving several counts whole in each",
          "- `waves[]`: id, tag, stage, orchestrator {output, cost, launches}, reviewer {launches}, scouts {id, concern, agent}[], cost, timeMs per stage, reviews, rejections with cited files, timeouts, flaky, specifications, feedback count",
          "- `waves[].tasks[]`: key, state (pending before it started), cost, rounds, timeMs, timeouts, flaky, questions, agents (coder and reviewer launches)",
          "- `points {open, closed}`: the open points with kind, place, wave and task; the count of closed ones",
          "- `map {pagesDelivered, pagesCurrent, confirms, replacements, refusedWrites, pagesCited, orchestratorReadsBeforeFirstTask {wave, reads}[]}`: the plan's use of the repository map, absent without any: delivered pages with an overview and how many were current, map_write outcomes, directories delivered or read that a wave decision names as `<directory>/`, per wave with an orchestrator its `read` calls before its first add_task (its brief left out)",
        ].join("\n"),
      },
      { plan: { type: "string", description: "The plan's store, as plans.get names it" } },
      ["plan"],
      false,
      (
        _params,
        report: PlanStageFields & {
          plan: string;
          cost: number | null;
          orchestrator: { cost: number | null };
          scouts: { cost: number | null };
          cache: Record<ModelRole, number | null>;
          coldResumes: ColdResumeSummary;
          toolFailures: ToolFailureSummary;
          specifications: ({ id: string; title: string } & SpecificationState)[];
          map?: MapReport;
          waves: { tag: string; cost: number | null; specifications: string[]; tasks: unknown[] }[];
          points: { open: Point[]; closed: number };
        },
      ) =>
        card("action", "quiet", `report of plan ${report.plan}: ${dollars(report.cost)}`, {
          rows: [
            { label: "stage", text: planStageText(report) },
            { label: "orchestrator", text: dollars(report.orchestrator.cost) },
            { label: "plan scouts", text: dollars(report.scouts.cost) },
            { label: "cache", text: cacheText(report.cache) },
            { label: "cold resumes", text: coldResumeText(report.coldResumes) },
            { label: "tool failures", text: toolFailureText(report.toolFailures) },
            ...(report.map === undefined ? [] : [{ label: "map", text: mapText(report.map) }]),
            ...report.specifications.map((specification) => specificationRow(specification)),
            ...report.waves.filter((wave) => wave.specifications.length === 0).map((wave) => ({ label: wave.tag, text: `${dollars(wave.cost)}, ${wave.tasks.length} tasks` })),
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
