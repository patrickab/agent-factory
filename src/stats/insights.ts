/**
 * The `insights` answer (contract insights-answer): what the waves' tables hold, aggregated per role, per task and per
 * landed plan, with five-number summaries and outliers, over every final wave (scope all) or one wave.
 * - `insightsOf` is the pure core over plain per-wave inputs (the answer sample is built through it); `insights` the
 *   reading shell: a final wave reads its kept record, any other wave is computed now from its look and table
 * - Scope all reads only waves with a kept record: no session file is read, which keeps it fast over the whole history
 * - The shell reads the run facts once and the tool-failure logs scoped (contract insights-sections); each section of
 *   that contract is one pure function of `insights-runtime.ts`, `insights-roles.ts`, `insights-errors.ts`, `insights-specs.ts`
 * - Dollars and ms, unrounded; null means unknown, never 0
 */
import { ANSWER_VERSIONS, type AgentRun, type AgentType, type FiveNumbers, type InputTokens, type InsightLane, type InsightOutlier, type Insights, type InsightTask, type OutputTokens, type RoleInsight, type TrendPoint, type WaveTable, type WaveTableRow } from "../answers.ts";
import { CHARS_PER_TOKEN } from "../agents/agent-contexts.ts";
import { cost, fiveNumbers, known, sumKnown, type TaskFact } from "../agents/metrics.ts";
import { sumFigures } from "../agents/session-figures.ts";
import { readRunFacts, type RunFacts } from "../base/run-facts.ts";
import { readPlanState } from "../plan/plan-state.ts";
import type { WaveFold } from "../wave/wave-record.ts";
import { findWave, listWaves } from "../wave/wave-store.ts";
import { computeWaveTable } from "../wave/wave-table.ts";
import { lookWave } from "../wave/wave-views.ts";
import { errorsOf, failuresOf, probesOf } from "./insights-errors.ts";
import { contextOf, overheadOf, parallelismOf, toolInputOf, waitingOf } from "./insights-roles.ts";
import { runtimeOf } from "./insights-runtime.ts";
import { roundsOf, specificationsOf } from "./insights-specs.ts";
import { readToolFailures, type ToolFailure } from "./tool-failures.ts";

/** The same note as a wave table's, for a scope without a table. */
const ESTIMATED = `Estimated: tool argument and result tokens (tool_*_out_tokens, tool_*_in_tokens, output toolArguments and text) are characters divided by ${CHARS_PER_TOKEN}.`;
const OUTLIER_IQR_FACTOR = 1.5;
const NO_INPUT: InputTokens = { total: 0, cacheRead: 0, cacheWrite: 0, uncached: 0 };
const NO_OUTPUT: OutputTokens = { total: 0, reasoning: 0, toolArguments: 0, text: 0 };

/** One wave as the core reads it. `began`/`ended` ISO, `ended` null while it runs; `titles`: its tasks' titles by key. */
export type InsightWave = {
  id: string;
  tag: string;
  plan: string;
  began: string;
  ended: string | null;
  table: WaveTable;
  runs: readonly Pick<AgentRun, "id" | "type" | "task" | "started" | "time" | "usage">[];
  tasks: readonly Pick<TaskFact, "key" | "id" | "state" | "time">[];
  titles: Readonly<Record<string, string>>;
  specifications: readonly string[];
};
/** A landed plan store and when it landed (ISO). */
export type PlanLanding = { plan: string; landedAt: string };
/**
 * `at`: ISO, now; a live wave's wall time runs to it. `facts`: the scope's run facts; `failures`: the scope's
 * tool-failure entries, null when no log covers the scope.
 */
export type InsightsInput = { at: string; facts: RunFacts; failures: readonly ToolFailure[] | null } & ({ scope: "all"; waves: readonly InsightWave[]; landings: readonly PlanLanding[] } | { scope: "wave"; wave: InsightWave });

/** A table row with the wave it belongs to. */
type ScopedRow = { row: WaveTableRow; wave: string; tag: string };
/** A wave's tasks that left `pending`, and which of them are done. */
type WaveTasks = { wave: InsightWave; tasks: InsightTask[]; done: InsightTask[] };

/** The `Insights` of `input`'s waves. */
export function insightsOf(input: InsightsInput): Insights {
  const { at, facts } = input;
  const waves = input.scope === "wave" ? [input.wave] : input.waves;
  const covered = new Set(facts.coveredWaves);
  const rows = waves.flatMap(scopedRows);
  const waveTasks = waves.map(tasksOf);
  const tasks = waveTasks.flatMap((part) => part.tasks);
  return {
    version: ANSWER_VERSIONS.insights,
    scope: input.scope === "wave" ? { kind: "wave", wave: input.wave.id, tag: input.wave.tag, plan: input.wave.plan } : { kind: "all" },
    at,
    waves: waves.length,
    estimated: waves[0]?.table.estimated ?? ESTIMATED,
    totals: { cost: rowsCost(rows), wallMs: sumKnown(waves.map((wave) => wallMs(wave, at))), tasks: tasks.length, cacheShare: cacheShare(rows) },
    tasks,
    roles: rolesOf(rows),
    taskBox: { durationMs: fiveNumbers(known(tasks.map((task) => task.durationMs))), cost: fiveNumbers(known(tasks.map((task) => task.cost))) },
    lanes: input.scope === "wave" ? lanesOf(input.wave) : null,
    trend: input.scope === "all" ? trendOf(waveTasks, input.landings) : null,
    facts: { covered: waves.filter((wave) => covered.has(wave.id)).map((wave) => wave.id), uncovered: waves.filter((wave) => !covered.has(wave.id)).map((wave) => wave.id) },
    context: contextOf(waves, facts),
    runtime: runtimeOf(waves, facts, at, input.scope),
    toolInput: toolInputOf(waves),
    overhead: overheadOf(waves),
    parallelism: parallelismOf(waves, at),
    failures: failuresOf(input.failures),
    probes: probesOf(input.failures),
    waiting: waitingOf(waves),
    errors: errorsOf(waves, facts, input.scope),
    specifications: input.scope === "all" ? specificationsOf(waves, facts) : null,
  };
}

/** The `insights` answer: every final wave with a kept record, or the wave `wave` (an id or its prefix; `not_found` when none). */
export async function insights(wave?: string): Promise<Insights> {
  const at = new Date().toISOString();
  if (wave !== undefined) {
    const { fold } = await findWave(wave);
    const [insightWave, facts] = await Promise.all([fold.kept === undefined ? liveWave(fold) : keptWave(fold, fold.kept), readRunFacts({ wave: fold.id })]);
    return insightsOf({ scope: "wave", wave: insightWave, at, facts, failures: await waveFailures(insightWave, facts) });
  }
  const files = await listWaves({ scope: "all" });
  const waves = files.flatMap(({ fold }) => (fold.kept === undefined ? [] : [keptWave(fold, fold.kept)]));
  const [landings, facts, failures] = await Promise.all([landingsOf(waves), readRunFacts("all"), plansFailures(waves)]);
  return insightsOf({ scope: "all", waves, landings, at, facts, failures });
}

/** The entries of the wave's plan log made by one of its launched sessions; null for a wave that predates the run facts. */
async function waveFailures(wave: InsightWave, facts: RunFacts): Promise<ToolFailure[] | null> {
  if (!facts.coveredWaves.includes(wave.id)) return null;
  const sessions = new Set(facts.launches.filter((launch) => launch.wave === wave.id).map((launch) => launch.session));
  const failures = await readToolFailures(wave.plan === "" ? null : wave.plan);
  return failures.filter((failure) => sessions.has(failure.agent));
}

/** Every entry of the logs of the waves' plan stores; null when no wave has a plan. */
async function plansFailures(waves: readonly InsightWave[]): Promise<ToolFailure[] | null> {
  const plans = [...new Set(waves.map((wave) => wave.plan))].filter((plan) => plan !== "");
  if (plans.length === 0) return null;
  const logs = await Promise.all(plans.map(readToolFailures));
  return logs.flat();
}

function keptWave(fold: WaveFold, kept: NonNullable<WaveFold["kept"]>): InsightWave {
  return { id: fold.id, tag: fold.tag, plan: fold.plan ?? "", began: kept.began, ended: kept.ended, table: kept.table, runs: kept.runs, tasks: kept.tasks, titles: titlesOf(fold), specifications: fold.specifications ?? [] };
}

/** A wave without a kept record, computed now; its start as a kept record takes it (its declaration before it started). */
async function liveWave(fold: WaveFold): Promise<InsightWave> {
  const look = await lookWave(fold.id);
  const table = await computeWaveTable(look);
  return { id: fold.id, tag: fold.tag, plan: fold.plan ?? "", began: look.began ?? look.view.createdAt, ended: look.ended, table, runs: look.runs, tasks: look.view.tasks, titles: titlesOf(fold), specifications: fold.specifications ?? [] };
}

function titlesOf(fold: WaveFold): Record<string, string> {
  return Object.fromEntries(fold.tasks.map((task) => [task.key, task.title]));
}

/** The landings of the landed plan stores among `waves`' plans. */
async function landingsOf(waves: readonly InsightWave[]): Promise<PlanLanding[]> {
  const plans = [...new Set(waves.map((wave) => wave.plan))].filter((plan) => plan !== "");
  const states = await Promise.all(plans.map(readPlanState));
  return states.flatMap((state) => (state?.landed ? [{ plan: state.plan, landedAt: state.landed.at }] : []));
}

function scopedRows(wave: InsightWave): ScopedRow[] {
  return wave.table.rows.map((row) => ({ row, wave: wave.id, tag: wave.tag }));
}

function wallMs(wave: InsightWave, now: string): number {
  return Date.parse(wave.ended ?? now) - Date.parse(wave.began);
}

function tasksOf(wave: InsightWave): WaveTasks {
  const started = wave.tasks.filter((task) => task.state !== "pending");
  const tasks = started.map((task) => taskInsight(wave, task));
  const done = started.flatMap((task, index) => (task.state === "done" ? [tasks[index]] : []));
  return { wave, tasks, done };
}

/** The task's cost over its own runs (its agent and its scouts), its rounds from its coder or documenter row. */
function taskInsight(wave: InsightWave, task: InsightWave["tasks"][number]): InsightTask {
  const ownRuns = wave.runs.filter((run) => run.task === task.id);
  return { wave: wave.id, key: task.key, title: wave.titles[task.key] ?? task.key, durationMs: task.time, cost: cost(ownRuns), rounds: roundsOf(wave, task.id) };
}

function rowsCost(rows: readonly ScopedRow[]): number | null {
  return sumKnown(rows.map(({ row }) => row.cost));
}

/** Cache reads over every input token of the rows; null without input tokens. */
function cacheShare(rows: readonly ScopedRow[]): number | null {
  const inputs = rows.flatMap(({ row }) => (row.figures === null ? [] : [row.figures.input]));
  const cacheRead = inputs.reduce((sum, input) => sum + input.cacheRead, 0);
  const allInput = inputs.reduce((sum, input) => sum + input.uncached + input.cacheRead + input.cacheWrite, 0);
  return allInput === 0 ? null : cacheRead / allInput;
}

/** Per role, in the order of its first row. */
function rolesOf(rows: readonly ScopedRow[]): Partial<Record<AgentType, RoleInsight>> {
  const roles = [...new Set(rows.map(({ row }) => row.role))];
  return Object.fromEntries(roles.map((role) => [role, roleInsight(rows.filter(({ row }) => row.role === role))]));
}

function roleInsight(rows: readonly ScopedRow[]): RoleInsight {
  const figures = sumFigures(rows.flatMap(({ row }) => (row.figures === null ? [] : [row.figures])));
  const wallMsOf = (row: WaveTableRow) => row.wallMs;
  const outputOf = (row: WaveTableRow) => row.figures?.output.total ?? null;
  const wallMsBox = fiveNumbers(known(rows.map(({ row }) => row.wallMs)));
  const outputBox = fiveNumbers(known(rows.map(({ row }) => outputOf(row))));
  const input = figures?.input ?? NO_INPUT;
  const output = figures?.output ?? NO_OUTPUT;
  return {
    agents: rows.length,
    input,
    output,
    tokensByKind: { uncached: input.uncached, cacheRead: input.cacheRead, cacheWrite: input.cacheWrite, output: output.total, reasoning: output.reasoning },
    cost: rowsCost(rows),
    wallMs: { sum: sumKnown(rows.map(({ row }) => row.wallMs)), median: wallMsBox?.median ?? null },
    turns: figures?.turns ?? 0,
    failedCalls: figures?.failedCalls ?? 0,
    probes: figures?.probes ?? 0,
    box: { cost: fiveNumbers(known(rows.map(({ row }) => row.cost))), wallMs: wallMsBox, output: outputBox },
    outliers: [...outliersOf(rows, "wallMs", wallMsOf, wallMsBox), ...outliersOf(rows, "output", outputOf, outputBox)],
  };
}

/** The rows whose value is strictly above the box's Q3 + 1.5 × IQR. */
function outliersOf(rows: readonly ScopedRow[], metric: InsightOutlier["metric"], metricOf: (row: WaveTableRow) => number | null, box: FiveNumbers | null): InsightOutlier[] {
  if (box === null) return [];
  const threshold = box.q3 + OUTLIER_IQR_FACTOR * (box.q3 - box.q1);
  return rows.flatMap(({ row, wave, tag }) => {
    const value = metricOf(row);
    const isOutlier = value !== null && value > threshold;
    return isOutlier ? [{ metric, agent: row.id, wave, tag, value, roleMedian: box.median, threshold }] : [];
  });
}

/** The wave's runs, oldest first, in ms since it began; a run without a table row is named by its handle. */
function lanesOf(wave: InsightWave): InsightLane[] {
  const began = Date.parse(wave.began);
  const runs = wave.runs.toSorted((first, second) => first.started.localeCompare(second.started));
  return runs.map((run) => {
    const startMs = Date.parse(run.started) - began;
    const name = wave.table.rows.find((row) => row.id === run.id)?.name ?? run.id;
    return { agent: run.id, role: run.type, name, startMs, endMs: run.time === null ? null : startMs + run.time };
  });
}

/** One point per landed plan, in landing order, over its waves in scope and their done tasks. */
function trendOf(waveTasks: readonly WaveTasks[], landings: readonly PlanLanding[]): TrendPoint[] {
  const inLandingOrder = landings.toSorted((first, second) => first.landedAt.localeCompare(second.landedAt));
  return inLandingOrder.map(({ plan, landedAt }) => {
    const planParts = waveTasks.filter((part) => part.wave.plan === plan);
    const rows = planParts.flatMap((part) => scopedRows(part.wave));
    const done = planParts.flatMap((part) => part.done);
    const perTask = (total: number | null) => (done.length === 0 || total === null ? null : total / done.length);
    return {
      plan,
      landedAt,
      tasks: done.length,
      costPerTask: perTask(rowsCost(rows)),
      durationPerTask: perTask(sumKnown(done.map((task) => task.durationMs))),
      cacheShare: cacheShare(rows),
      roundsPerTask: perTask(done.reduce((sum, task) => sum + task.rounds, 0)),
    };
  });
}
