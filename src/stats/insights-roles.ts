/**
 * The per-role sections of the `insights` answer (contract insights-sections): context cost, tool input share,
 * orchestration overhead, effective parallelism and waiting share, each a pure function over the scope's waves.
 * - Read the waves' tables (`InsightWave` of `insights.ts`) and, for launch composition, the run facts' launches
 * - Launch facts count only when their wave is a scope wave that the run facts cover (`coveredWaves`)
 * - Null means unknown, never 0; a role without a row that carries the figure a section needs is left out of it
 */
import { CONTEXT_PART_KINDS, type AgentType, type ContextPartKind, type LaunchComposition, type OrchestrationOverhead, type ParallelismInsight, type RoleContext, type RoleWaiting, type ToolInputShare, type WaveParallelism, type WaveTableRow } from "../answers.ts";
import type { LaunchFact, RunFacts } from "../base/run-facts.ts";
import { fiveNumbers, known, sumKnown } from "../agents/metrics.ts";
import type { InsightWave } from "./insights.ts";

const OVERHEAD_ROLES: readonly AgentType[] = ["orchestrator", "architect", "scout"];
const TOP_WAITING_AGENTS = 3;

/** A table row with the wave it belongs to. */
type ScopedRow = { row: WaveTableRow; wave: string; tag: string };

/** Context cost per role: tokens of its rows with figures, launch composition of its launches in covered scope waves. */
export function contextOf(waves: readonly InsightWave[], facts: RunFacts): Partial<Record<AgentType, RoleContext>> {
  const scopeWaves = new Set(waves.map((wave) => wave.id));
  const coveredScopeLaunches = facts.launches.filter((launch) => launch.wave !== null && scopeWaves.has(launch.wave) && facts.coveredWaves.includes(launch.wave));
  return perRole(scopedRows(waves), (role, rows) => roleContext(rows, coveredScopeLaunches.filter((launch) => launch.role === role)));
}

/** Per role, its tools' summed result tokens and their share of the role's, most first; a role that read no tool result is left out. */
export function toolInputOf(waves: readonly InsightWave[]): Partial<Record<AgentType, ToolInputShare[]>> {
  return perRole(scopedRows(waves), (_role, rows) => {
    const inTokensByTool = new Map<string, number>();
    for (const { row } of rows) {
      for (const [tool, use] of Object.entries(row.figures?.tools ?? {})) inTokensByTool.set(tool, (inTokensByTool.get(tool) ?? 0) + use.inTokens);
    }
    const roleInTokens = [...inTokensByTool.values()].reduce((sum, inTokens) => sum + inTokens, 0);
    if (roleInTokens === 0) return null;
    const shares = [...inTokensByTool].map(([tool, inTokens]) => ({ tool, inTokens, share: inTokens / roleInTokens }));
    return shares.toSorted((first, second) => second.inTokens - first.inTokens);
  });
}

/** Cost and output of the orchestrating roles against every row, and each wave's time to its first task. */
export function overheadOf(waves: readonly InsightWave[]): OrchestrationOverhead {
  const rows = scopedRows(waves).map(({ row }) => row);
  const overheadRows = rows.filter((row) => OVERHEAD_ROLES.includes(row.role));
  const overheadCost = sumKnown(overheadRows.map((row) => row.cost));
  const overheadOutput = outputOf(overheadRows);
  const firstTaskWaves = waves.map((wave) => ({ wave: wave.id, tag: wave.tag, ms: firstTaskMs(wave) }));
  return {
    cost: overheadCost,
    costShare: shareOf(overheadCost, sumKnown(rows.map((row) => row.cost))),
    output: overheadOutput,
    outputShare: shareOf(overheadOutput, outputOf(rows)),
    firstTask: { median: fiveNumbers(known(firstTaskWaves.map((wave) => wave.ms)))?.median ?? null, waves: firstTaskWaves },
  };
}

/** Per wave, its rows' known agent time over its wall time (a live wave's runs to `at`), with the box over the known ratios. */
export function parallelismOf(waves: readonly InsightWave[], at: string): ParallelismInsight {
  const parallelism = waves.map((wave) => waveParallelism(wave, at));
  return { waves: parallelism, box: fiveNumbers(known(parallelism.map((wave) => wave.effective))) };
}

/** Per role, waiting time over wall time of its rows with both known, and its 3 rows of highest share; a role without such a row is left out. */
export function waitingOf(waves: readonly InsightWave[]): Partial<Record<AgentType, RoleWaiting>> {
  return perRole(scopedRows(waves), (_role, rows) => {
    const timed = rows.flatMap(({ row, wave, tag }) => {
      const { figures, wallMs } = row;
      return figures === null || wallMs === null ? [] : [{ agent: row.id, name: row.name, wave, tag, waitingMs: figures.waitingMs, wallMs }];
    });
    if (timed.length === 0) return null;
    const waitingMs = timed.reduce((sum, row) => sum + row.waitingMs, 0);
    const wallMs = timed.reduce((sum, row) => sum + row.wallMs, 0);
    const shared = timed.flatMap(({ wallMs: rowWallMs, ...row }) => (rowWallMs === 0 ? [] : [{ ...row, share: row.waitingMs / rowWallMs }]));
    const top = shared.toSorted((first, second) => second.share - first.share).slice(0, TOP_WAITING_AGENTS);
    return { waitingMs, wallMs, share: wallMs === 0 ? null : waitingMs / wallMs, top };
  });
}

function scopedRows(waves: readonly InsightWave[]): ScopedRow[] {
  return waves.flatMap((wave) => wave.table.rows.map((row) => ({ row, wave: wave.id, tag: wave.tag })));
}

/** `section` of each role's rows, in the order of its first row; a role whose section is null is left out. */
function perRole<Section>(rows: readonly ScopedRow[], section: (role: AgentType, rows: readonly ScopedRow[]) => Section | null): Partial<Record<AgentType, Section>> {
  const roles = [...new Set(rows.map(({ row }) => row.role))];
  return Object.fromEntries(
    roles.flatMap((role) => {
      const roleSection = section(role, rows.filter(({ row }) => row.role === role));
      return roleSection === null ? [] : [[role, roleSection]];
    }),
  );
}

function roleContext(rows: readonly ScopedRow[], launches: readonly LaunchFact[]): RoleContext {
  const figures = rows.flatMap(({ row }) => (row.figures === null ? [] : [row.figures]));
  const perAgent = figures.map((figure) => ({ uncached: figure.input.uncached, cacheRead: figure.input.cacheRead, output: figure.output.total }));
  const sumOf = (key: keyof (typeof perAgent)[number]) => perAgent.reduce((sum, agent) => sum + agent[key], 0);
  const medianOf = (key: keyof (typeof perAgent)[number]) => fiveNumbers(perAgent.map((agent) => agent[key]))!.median;
  const allInput = figures.reduce((sum, figure) => sum + figure.input.uncached + figure.input.cacheRead + figure.input.cacheWrite, 0);
  return {
    tokens: { uncached: sumOf("uncached"), cacheRead: sumOf("cacheRead"), output: sumOf("output") },
    medianPerAgent: perAgent.length === 0 ? null : { uncached: medianOf("uncached"), cacheRead: medianOf("cacheRead"), output: medianOf("output") },
    cacheShare: allInput === 0 ? null : sumOf("cacheRead") / allInput,
    launch: launches.length === 0 ? null : launchComposition(launches),
  };
}

function launchComposition(launches: readonly LaunchFact[]): LaunchComposition {
  const charsOf = (kind: ContextPartKind) => launches.reduce((sum, launch) => sum + launch.chars[kind], 0);
  const chars = Object.fromEntries(CONTEXT_PART_KINDS.map((kind) => [kind, charsOf(kind)])) as Record<ContextPartKind, number>;
  const allChars = CONTEXT_PART_KINDS.reduce((sum, kind) => sum + chars[kind], 0);
  const share = Object.fromEntries(CONTEXT_PART_KINDS.map((kind) => [kind, allChars === 0 ? null : chars[kind] / allChars])) as Record<ContextPartKind, number | null>;
  return { launches: launches.length, chars, share };
}

/** Output tokens of the rows with figures. */
function outputOf(rows: readonly WaveTableRow[]): number {
  return rows.reduce((sum, row) => sum + (row.figures?.output.total ?? 0), 0);
}

/** `part` over `whole`; null when either is unknown or the whole is 0. */
function shareOf(part: number | null, whole: number | null): number | null {
  return part === null || whole === null || whole === 0 ? null : part / whole;
}

/** The wave's start to its first task's start, from its orchestrator's figures; null when no task started or unknown. */
function firstTaskMs(wave: InsightWave): number | null {
  const orchestratorRow = wave.table.rows.find((row) => row.orchestrator?.beforeFirstTask != null);
  return orchestratorRow?.orchestrator?.beforeFirstTask?.ms ?? null;
}

function waveParallelism(wave: InsightWave, at: string): WaveParallelism {
  const wallMs = Date.parse(wave.ended ?? at) - Date.parse(wave.began);
  const agentMs = sumKnown(wave.table.rows.map((row) => row.wallMs));
  const coders = wave.table.flow.coders;
  return {
    wave: wave.id,
    tag: wave.tag,
    agentMs,
    wallMs,
    effective: agentMs === null || wallMs === 0 ? null : agentMs / wallMs,
    codersAverage: coders?.averageRunning ?? null,
    codersPeak: coders?.peakRunning ?? null,
  };
}
