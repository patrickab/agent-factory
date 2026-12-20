/**
 * A plan's numbers per wave and task, and its agents' failed tool calls: `waveReport` builds a wave's once for the action
 * `plans.report` and for the document `run/report.md` of the plan's store, which `writePlanReport` rewrites from state.
 * It is written when a wave of the plan merges (the wave runner) and when the plan lands; `plans.report` writes nothing.
 * Both hold the plan's summary: the orchestrators' closings, migrations, decisions, frictions and open points, which the
 * lean landing card (`views/plan-card.ts`) only counts and points here for.
 * - Every cost and count derives in `metrics.ts` over the agents' runs (a final wave's from its kept record): dollars,
 *   unrounded, null when unknown; text formats them with `dollars`
 * - The map section counts overview deliveries, reads and writes only; file note lines of the map-use log count nowhere
 * - Tool failures leave out probes (`isProbe` of `agents/session-figures.ts`), which are counted per role apart
 */
import { join } from "node:path";
import { findTask } from "../wave/wave-task-steps.ts";
import { readScouts, taskTimeline } from "../task/task-views.ts";
import { type AgentLaunch, type AgentRun, MODEL_ROLES, type ModelRole, type PlanState, type State, type Usage, type WaveStage, type WaveTime } from "../answers.ts";
import { lookWave, type WaveLook, waveTaskViews } from "../wave/wave-views.ts";
import { isWavesAddCall } from "../wave/orchestrator-session.ts";
import { planView } from "../plan/plan-views.ts";
import { readColdResumes, recordColdResumes, type ColdResumeItem } from "./cold-resumes.ts";
import { planSpecifications } from "../plan/plan-store.ts";
import { planStageFields, planStageText, planWaves, servedSpecifications, specificationState } from "../views/plan-answer.ts";
import { planPoints, type Point } from "../plan/plan-points.ts";
import { waveFeedback } from "../plan/feedback.ts";
import { readMapUse, writeMapReport, type MapReport, type MapUseEntry } from "../agents/map-use.ts";
import { type OrchestrationClosing, orchestratorHome } from "../wave/orchestrator.ts";
import { CONTRACT_DIR, decisionsOfFact } from "../wave/contracts.ts";
import { waveContractName } from "../wave/contracts.ts";
import { withLock } from "../base/lock.ts";
import type { CardSection } from "../base/card.ts";
import { git } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import { readPlanState } from "../plan/plan-state.ts";
import { factoryHome } from "../base/settings.ts";
import { readArchitectLog, type ArchitectEvent } from "../plan/architect.ts";
import type { Spent, TaskAgents } from "../task/state.ts";
import { selectionText, type TestSelection } from "../task/gates.ts";
import { facts, memoryStoreRoot } from "../base/store.ts";
import { AGENT_ROLES, type AgentRole } from "../agents/agent-roles.ts";
import { readToolFailures, type ToolFailure } from "./tool-failures.ts";
import { isProbe } from "../agents/session-figures.ts";
import { tasksById, type TaskRecord } from "../task/tasks.ts";
import { addUsage, cacheHitRate, dollars, duration, errorText, FactoryError, kiloTokens, short, writeAtomic } from "../base/util.ts";
import type { WaveEvent, WaveFile } from "../wave/wave-record.ts";
import { listWaves } from "../wave/wave-store.ts";
import { cost, runsUsage, taskCost, unknownRuns } from "../agents/metrics.ts";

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
  /** What its latest gate step that printed a selection line ran; null without one. */
  testSelection: TestSelection | null;
  agents: TaskAgents | null;
  /** From its last approving task review to its merge, ms; null for a task not merged or never approved. */
  approvalToMergeMs: number | null;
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
  /** From the wave's start to its first task, ms; null before a task started. */
  timeToFirstTaskMs: number | null;
  /** Its tasks' time `running` over the wall time from its first task to its first review (or now, or its end); null without a started task. */
  averageCodersRunning: number | null;
  /** The sum of its tasks' `approvalToMergeMs`; null when none has one. */
  approvalToMergeMs: number | null;
};

/** Each distinct launch (same tier, model and thinking) in order of first use. */
function distinctLaunches(launches: readonly AgentLaunch[]): AgentLaunch[] {
  const isSame = (first: AgentLaunch, second: AgentLaunch) => first.tier === second.tier && first.model === second.model && first.thinking === second.thinking;
  return launches.filter((launch, index) => launches.findIndex((earlier) => isSame(earlier, launch)) === index);
}

/** The `read` calls of the wave's orchestrator before its first `waves.add` (all without one), its brief left out; null without a session. */
function readsBeforeFirstTask(waveId: string, orchestrator: WaveLook["orchestrator"]): number | null {
  if (orchestrator === null) return null;
  const brief = join(orchestratorHome(waveId).dir, "brief.md");
  const calls = orchestrator.turns.flatMap((turn) => turn.calls);
  const firstTask = calls.findIndex(isWavesAddCall);
  const callsBefore = firstTask === -1 ? calls : calls.slice(0, firstTask);
  return callsBefore.filter((call) => call.name === "read" && call.arguments.path !== brief).length;
}

const millisBetween = (from: string, to: string) => Date.parse(to) - Date.parse(from);

/** The wave's start: its first `orchestrating` stage event, else when it began (a declared goal writes no such event). */
function waveStart(events: readonly WaveEvent[], began: string | null): string | null {
  const orchestrating = events.find((event) => event.kind === "stage" && event.stage === "orchestrating");
  return orchestrating?.at ?? began;
}

/** The average coders running, from `firstTask` to the first review (else `ended`, else now); null without a task or wall time. */
function averageCodersRunning(events: readonly WaveEvent[], ended: string | null, runningMs: readonly number[], firstTask: string | null): number | null {
  if (firstTask === null) return null;
  const reviewStart = events.find((event) => event.kind === "stage" && event.stage === "reviewing")?.at;
  const wallMs = millisBetween(firstTask, reviewStart ?? ended ?? new Date().toISOString());
  return wallMs > 0 ? runningMs.reduce((sum, ms) => sum + ms, 0) / wallMs : null;
}

/** The numbers of `wave` and its agents' runs (a final wave's kept ones); `all` and `records` are a listing's shared reads. */
export async function waveReport({ declaration, fold }: WaveFile, all: readonly WaveFile[], records: ReadonlyMap<string, TaskRecord>): Promise<{ report: WaveReport; runs: AgentRun[]; window: WaveWindow; orchestratorReads: number | null }> {
  const look = await lookWave(declaration.id, all, { records });
  const { view, events, orchestrator, began, ended } = look;
  const taskStarts = events.flatMap((event) => (event.kind === "task" ? [event.at] : []));
  const firstTask = taskStarts.sort()[0] ?? null;
  const start = waveStart(events, began);
  const runs = fold.kept?.runs ?? look.runs;
  const { views, spents } = await waveTaskViews(fold, { records });
  type Review = { round: number; verdict: string; findings: { file: string }[] };
  const cited = (review: Review, task: string | null) => ({ task, round: review.round, files: [...new Set(review.findings.map((finding) => finding.file))] });
  const rejectedTaskReviews = fold.taskReviews.filter((review) => review.verdict === "rejected").map((review) => cited(review, review.key));
  const rejectedWaveReviews = fold.reviews.filter((review) => review.verdict === "rejected").map((review) => cited(review, null));
  const tasks = view.tasks.map(({ key, state, taskId }): TaskReport => {
    const task = views.get(key);
    const approvedAt = fold.taskReviews.findLast((review) => review.taskId === taskId && review.verdict === "approved")?.at;
    const approvalToMergeMs = task?.state === "done" && task.at !== null && approvedAt !== undefined ? millisBetween(approvedAt, task.at) : null;
    const taskCostOf = (id: string) => taskCost(runs, fold.taskReviews.filter((review) => review.taskId === id), id);
    return { key, state, cost: taskId === null ? null : taskCostOf(taskId), rounds: task?.round ?? null, timeMs: spents.get(key) ?? {}, timeouts: task?.timeouts?.length ?? 0, flaky: task?.flaky ?? [], testSelection: task?.testSelection ?? null, agents: task?.agents ?? null, approvalToMergeMs };
  });
  const approvalToMerge = tasks.flatMap((task) => (task.approvalToMergeMs === null ? [] : [task.approvalToMergeMs]));
  const orchestratorLaunches = events.flatMap((event) => (event.kind === "orchestrator_launch" ? [event.agent] : []));
  const reviews = [...fold.taskReviews, ...fold.reviews].sort((first, second) => first.at.localeCompare(second.at));
  const taskScoutReads = await Promise.all(fold.tasks.flatMap((task) => (task.started ? [readScouts({ kind: "task", id: task.id })] : [])));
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
    timeToFirstTaskMs: start === null || firstTask === null ? null : millisBetween(start, firstTask),
    averageCodersRunning: averageCodersRunning(events, ended, [...spents.values()].map((spent) => spent.running ?? 0), firstTask),
    approvalToMergeMs: approvalToMerge.length === 0 ? null : approvalToMerge.reduce((sum, ms) => sum + ms, 0),
  };
  return { report, runs, window: { began, ended }, orchestratorReads: readsBeforeFirstTask(declaration.id, orchestrator) };
}

/** When a wave ran: null before it started, `ended` null until it ends. */
export type WaveWindow = { began: string | null; ended: string | null };

/** `failures` (oldest first) and `count` leave out probes, `probes` counts them. */
export type ToolFailureSummary = { role: string; count: number; probes: number; failures: ToolFailure[] }[];

const SUPERVISOR_ROLE = "supervisor";

/**
 * Per role with any, the plan's failed tool calls and probes: its agents' from the plan's log, the supervisor's from the factory
 * home's log while the plan's waves ran (from the first start to the last end, open while one has not ended).
 */
export async function toolFailureSummary(store: string, windows: readonly WaveWindow[]): Promise<ToolFailureSummary> {
  const agentFailures = await readToolFailures(store);
  const starts = windows.flatMap((window) => (window.began === null ? [] : [window.began])).sort();
  const isOpen = windows.some((window) => window.ended === null);
  const lastEnd = windows.map((window) => window.ended ?? "").sort().at(-1) ?? "";
  const isInPlanWindow = (at: string) => starts.length > 0 && at >= starts[0]! && (isOpen || at <= lastEnd);
  const supervisorFailures = (await readToolFailures(null)).filter((failure) => failure.role === SUPERVISOR_ROLE && isInPlanWindow(failure.at));
  const entries = [...agentFailures, ...supervisorFailures];
  return [...AGENT_ROLES, SUPERVISOR_ROLE].flatMap((role) => {
    const ofRole = entries.filter((entry) => entry.role === role);
    const failures = ofRole.filter((entry) => !isProbe(entry.tool, entry.error));
    const probes = ofRole.length - failures.length;
    return ofRole.length === 0 ? [] : [{ role, count: failures.length, probes, failures }];
  });
}

export function toolFailureText(summary: ToolFailureSummary): string {
  const roleText = ({ role, count, probes }: ToolFailureSummary[number]) => `${role} ${count}${probes === 0 ? "" : ` (${probes} probes)`}`;
  return summary.length === 0 ? "none" : summary.map(roleText).join(", ");
}

function toolFailureMarkdown(summary: ToolFailureSummary): string[] {
  const failureLine = (failure: ToolFailure) => {
    const action = failure.action === null ? "" : ` ${failure.action}`;
    return `- ${failure.role} ${failure.tool}${action} (${short(failure.agent)}): ${failure.error.split("\n")[0]}`;
  };
  const lines = summary.flatMap((entry) => entry.failures.map(failureLine));
  return lines.length === 0 ? [] : ["## Tool failures", "", ...lines, ""];
}

/** Per role, the cache share of all its agents' calls summed (`cacheHitRate`), null without one. */
function wholeSessionCache(runs: readonly AgentRun[]): Record<ModelRole, number | null> {
  const rate = (role: ModelRole) => cacheHitRate(runs.filter((run) => run.type === role).reduce<Usage | null>((sum, run) => addUsage(sum, run.usage), null));
  return Object.fromEntries(MODEL_ROLES.map((role) => [role, rate(role)])) as Record<ModelRole, number | null>;
}

export type ColdResumeSummary = { role: AgentRole; count: number; extraCost: number }[];

/** Per role with at least one cold resume, their count and extra cost in dollars, unrounded. */
function coldResumeSummary(items: readonly ColdResumeItem[]): ColdResumeSummary {
  return AGENT_ROLES.flatMap((role) => {
    const ofRole = items.filter((item) => item.role === role);
    return ofRole.length === 0 ? [] : [{ role, count: ofRole.length, extraCost: ofRole.reduce((sum, item) => sum + item.extraCost, 0) }];
  });
}

/** Each role's cold resumes and their extra cost. */
export function coldResumeText(summary: ColdResumeSummary): string {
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
  const pageUses = uses.flatMap((use) => (use.kind === "delivered" || use.kind === "read" ? [use] : []));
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

/** Read-only numbers of every wave and task of the plan, from what `waves.get` and `tasks.get` compute; writes nothing. */
export async function planReport(store: string) {
  const { plan, waves } = await planWaves("plans.report", store);
  const specifications = await planSpecifications(plan.plan);
  const records = await tasksById();
  const questionsOf = async (taskId: string | null) => {
    if (taskId === null || !records.has(taskId)) return 0;
    const { entries } = await taskTimeline(await findTask(taskId), 0);
    return entries.filter((entry) => entry.kind === "question").length;
  };
  const waveRuns: AgentRun[] = [];
  const waveWindows: WaveWindow[] = [];
  const waveResults = await Promise.all(
    waves.map(async (wave) => {
      const { report, runs, window, orchestratorReads } = await waveReport(wave, waves, records);
      waveRuns.push(...runs);
      waveWindows.push(window);
      const taskIds = new Map(wave.fold.tasks.map((task) => [task.key, task.started ? task.id : null]));
      const tasks = await Promise.all(report.tasks.map(async (task) => ({ ...task, questions: await questionsOf(taskIds.get(task.key) ?? null) })));
      const feedback = (await waveFeedback(wave.declaration.plan, wave.declaration.id)).length;
      return { wave, orchestratorReads, report: { ...report, specifications: servedSpecifications(wave.declaration.specifications, specifications), feedback, tasks } };
    }),
  );
  const waveReports = waveResults.map((result) => result.report);
  const map = await mapReport(plan.plan, waveResults);
  const points = await planPoints(plan.plan);
  const open = points.filter((point) => point.state === "open");
  const toolFailures = await toolFailureSummary(plan.plan, waveWindows);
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
    cache: wholeSessionCache(runs),
    coldResumes: coldResumeSummary(await readColdResumes(plan.plan)),
    toolFailures,
    specifications: specifications.map((specification) => ({ id: specification.id, title: specification.title, ...specificationState(specification, waveReports) })),
    waves: waveReports,
    points: { open, closed: points.length - open.length },
    summary: await planSummary(plan.plan, waves, toolFailures, open),
    ...(map === undefined ? {} : { map }),
    unknown: unknownRuns(runs),
  };
}

const optionalDuration = (ms: number | null) => (ms === null ? "unknown" : duration(ms));

function waveReportMarkdown(wave: WaveReport): string[] {
  const launchText = (launch: AgentLaunch) => `${launch.tier} ${launch.model} thinking ${launch.thinking ?? "default"}`;
  const orchestrator = wave.orchestrator.launches.length === 0 ? "none" : `${wave.orchestrator.launches.map(launchText).join(", ")}, ${wave.orchestrator.output === null ? "?" : kiloTokens(wave.orchestrator.output)} output tokens, ${dollars(wave.orchestrator.cost)}`;
  const rejection = (rejected: WaveReport["rejections"][number]) => {
    const files = rejected.files.length === 0 ? "" : `: ${rejected.files.join(", ")}`;
    return `  - ${rejected.task ?? "the wave"}, round ${rejected.round}${files}`;
  };
  const taskLine = (task: TaskReport) => `- ${task.key}: ${task.state}${task.rounds === null ? "" : `, rounds ${task.rounds}`}${task.testSelection === null ? "" : `, tests ${selectionText(task.testSelection)}`}${task.approvalToMergeMs === null ? "" : `, approval to merge ${duration(task.approvalToMergeMs)}`}`;
  return [
    `## ${wave.tag} (${short(wave.id)}): ${wave.stage}`,
    "",
    `- orchestrator: ${orchestrator}`,
    `- cost: ${dollars(wave.cost)}`,
    `- reviews: ${wave.reviews}, rejections: ${wave.rejections.length}`,
    `- time to first task: ${optionalDuration(wave.timeToFirstTaskMs)}, average coders running: ${wave.averageCodersRunning?.toFixed(2) ?? "unknown"}, approval to merge: ${optionalDuration(wave.approvalToMergeMs)}`,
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

/** The plan's report document: its stage, minors waves, cold resumes, tool failures, summary and map use, per wave its orchestrator, cost, review outcome and tasks. */
function planReportMarkdown(plan: PlanState, waves: readonly WaveReport[], coldResumes: ColdResumeSummary, toolFailures: ToolFailureSummary, summary: readonly CardSection[], map: MapReport | undefined): string {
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
  return [...header, ...toolFailureMarkdown(toolFailures), ...summaryMarkdown(summary), ...mapMarkdown(map), ...waves.flatMap(waveReportMarkdown)].join("\n").trimEnd() + "\n";
}

/** Rewrites `run/report.md` of the plan's store from its plan state and the state of its waves; nothing for a store that is no plan. */
export async function writePlanReport(store: string): Promise<void> {
  const plan = await readPlanState(store);
  if (plan === null) return;
  const lock = join(factoryHome(), "locks", `${encodeURIComponent(store)}.report`);
  await withLock(lock, `the report of ${store} is being written`, Infinity, async () => {
    const planWaveFiles = await listWaves({ plan: store });
    const records = await tasksById();
    await recordColdResumes(store, planWaveFiles);
    const coldResumes = coldResumeSummary(await readColdResumes(store));
    const waves = await Promise.all(planWaveFiles.map((wave) => waveReport(wave, planWaveFiles, records)));
    const toolFailures = await toolFailureSummary(store, waves.map((wave) => wave.window));
    const reports = waves.map((wave) => wave.report);
    const map = await mapReport(store, planWaveFiles.map((wave, index) => ({ wave, orchestratorReads: waves[index]!.orchestratorReads })));
    if (map !== undefined) await writeMapReport(store, map);
    const openPoints = (await planPoints(store)).filter((point) => point.state === "open");
    const summary = await planSummary(store, planWaveFiles, toolFailures, openPoints);
    await writeAtomic(join(memoryStoreRoot(), store, "run", "report.md"), planReportMarkdown(plan, reports, coldResumes, toolFailures, summary, map));
  });
}

type OrchestratorClosing = Pick<OrchestrationClosing, "deviations" | "owner_changes" | "breaking" | "limits" | "follow_ups">;

/** The wave's closing: its last `orchestrated` event restates it whole; a field it lacks is []. */
export function orchestratorClosing(wave: WaveFile): OrchestratorClosing {
  const closing = wave.events.findLast((event) => event.kind === "orchestrated");
  if (closing?.kind !== "orchestrated") return { deviations: [], owner_changes: [], breaking: [], limits: [], follow_ups: [] };
  return { deviations: closing.deviations ?? [], owner_changes: closing.owner_changes ?? [], breaking: closing.breaking ?? [], limits: closing.limits ?? [], follow_ups: closing.follow_ups ?? [] };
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

/** `<name> <count>, ...` per distinct name in order of first appearance. */
function countText(names: readonly string[]): string {
  return [...new Set(names)].map((name) => `${name} ${names.filter((other) => other === name).length}`).join(", ");
}

function pointItem(point: Point): string {
  const place = point.file === null ? "" : ` (${point.file}${point.line === null ? "" : `:${point.line}`})`;
  return `${point.kind}: ${point.text}${place}`;
}

/**
 * The plan's closing summary, each section only with items: the orchestrators' closings, migrations, each distinct
 * decision once (every orchestrator turn's `decisions` fact restates the earlier ones), frictions and open points.
 */
async function planSummary(store: string, waves: readonly WaveFile[], toolFailures: ToolFailureSummary, openPoints: readonly Point[]): Promise<CardSection[]> {
  const closings = waves.map(orchestratorClosing);
  const migrations = (await Promise.all(waves.map(migrationLines))).flat();
  const decisions = (await Promise.all(waves.map((wave) => waveDecisions(store, wave)))).flat();
  const feedback = (await Promise.all(waves.map((wave) => waveFeedback(store, wave.declaration.id)))).flat();
  const feedbackFriction = feedback.length === 0 ? [] : [`feedback: ${countText(feedback.map((entry) => entry.kind))}`];
  const toolFriction = toolFailures.length === 0 ? [] : [`tool failures: ${toolFailureText(toolFailures)}`];
  const sections: CardSection[] = [
    { title: "deviations", items: closings.flatMap((closing) => closing.deviations) },
    { title: "owner changes", items: closings.flatMap((closing) => closing.owner_changes) },
    { title: "breaking changes", items: closings.flatMap((closing) => closing.breaking) },
    { title: "limits", items: closings.flatMap((closing) => closing.limits) },
    { title: "migrations", items: migrations },
    { title: "follow-ups", items: closings.flatMap((closing) => closing.follow_ups) },
    { title: "decisions", items: [...new Set(decisions)] },
    { title: "frictions", items: [...feedbackFriction, ...toolFriction] },
    { title: "open points", items: openPoints.map(pointItem) },
  ];
  return sections.filter((section) => section.items.length > 0);
}

function summaryMarkdown(summary: readonly CardSection[]): string[] {
  return summary.flatMap((section) => [`## ${section.title[0]!.toUpperCase()}${section.title.slice(1)}`, "", ...section.items.map((item) => `- ${item}`), ""]);
}

/** The decisions of the wave's own contract, every `decisions` fact of it. */
export async function waveDecisions(store: string, wave: WaveFile): Promise<string[]> {
  const decisionFacts = await facts(store, `${CONTRACT_DIR}/${waveContractName(wave.declaration.tag)}/decisions`);
  return decisionFacts.flatMap((fact) => decisionsOfFact(fact.text));
}

