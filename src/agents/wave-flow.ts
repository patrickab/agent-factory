/**
 * How a wave's time flowed between its tasks and agents (contract agent-table `WaveFlow`), pure over spans in ms since epoch.
 * - A task is free from its declaration and the done of every `after` until it enters `done` or `cancelled`; an `after`
 *   that never completes, or names no task, keeps it never free
 * - A task's state spans are contiguous from its start: the time it was free before its first span is `unstarted`
 * - Coder figures cover the building window; the chain counts each task until done, else the window's end; idle covers
 *   the wave's span
 * - The wave's table assembly (`src/wave/wave-table.ts`) reads the spans from the wave's records and passes them in
 */
import type { State, WaveFlow } from "../answers.ts";

export type Span = { from: number; to: number };
export type FlowState = State | "gates";
export interface FlowTask {
  key: string;
  after: readonly string[];
  declaredAt: number;
  states: readonly (Span & { state: FlowState })[];
}
export interface FlowInput {
  tasks: readonly FlowTask[];
  /** Every orchestrator turn, review, running task agent and running scout. */
  agentSpans: readonly Span[];
  wave: Span;
  building: Span;
}
type Chain = { keys: string[]; ms: number };
type LongestChain = NonNullable<WaveFlow["longestChain"]>;

export function waveFlow(input: FlowInput): WaveFlow {
  const isAnyTaskStarted = input.tasks.some((task) => task.states.length > 0);
  const freeSpans = freeSpansByKey(input.tasks, input.building.to);
  const agentTimeInWave = unionLength(clipAll(input.agentSpans, input.wave));
  return {
    coders: isAnyTaskStarted ? coderFigures(input.tasks, [...freeSpans.values()], input.building) : null,
    longestChain: isAnyTaskStarted ? longestChain(input.tasks, freeSpans) : null,
    idleMs: length(input.wave) - agentTimeInWave,
  };
}

/** Each task's span free to start, ended at its done or cancel or at `windowEnd`; a task never free is absent. */
function freeSpansByKey(tasks: readonly FlowTask[], windowEnd: number): Map<string, Span> {
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  const endedAt = (task: FlowTask): number | undefined =>
    task.states.find((span) => span.state === "done" || span.state === "cancelled")?.from;
  const doneAt = (key: string): number | undefined => byKey.get(key)?.states.find((span) => span.state === "done")?.from;
  const freeSpans = new Map<string, Span>();
  for (const task of tasks) {
    const afterDoneTimes = task.after.map(doneAt);
    if (afterDoneTimes.some((time) => time === undefined)) continue;
    const from = Math.max(task.declaredAt, ...(afterDoneTimes as number[]));
    const to = Math.min(endedAt(task) ?? windowEnd, windowEnd);
    if (to > from) freeSpans.set(task.key, { from, to });
  }
  return freeSpans;
}

function coderFigures(tasks: readonly FlowTask[], freeSpans: readonly Span[], building: Span): WaveFlow["coders"] {
  const runningSpans = tasks.flatMap((task) => task.states.filter((span) => span.state === "running"));
  const running = clipAll(runningSpans, building);
  const free = clipAll(freeSpans, building);
  const windowMs = length(building);
  const average = (spans: readonly Span[]): number => (windowMs > 0 ? totalLength(spans) / windowMs : 0);
  return { averageRunning: average(running), peakRunning: peakOverlap(running), averageFree: average(free), peakFree: peakOverlap(free) };
}

/** The `after` chain of free tasks with the most free time summed, oldest first, with that time split by state. */
function longestChain(tasks: readonly FlowTask[], freeSpans: ReadonlyMap<string, Span>): WaveFlow["longestChain"] {
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  const chainTo = new Map<string, Chain>();
  const longestChainTo = (task: FlowTask): Chain => {
    const known = chainTo.get(task.key);
    if (known) return known;
    const predecessorChains = task.after.filter((key) => freeSpans.has(key)).map((key) => longestChainTo(byKey.get(key)!));
    const longestPredecessor = longest(predecessorChains) ?? { keys: [], ms: 0 };
    const chain = { keys: [...longestPredecessor.keys, task.key], ms: longestPredecessor.ms + length(freeSpans.get(task.key)!) };
    chainTo.set(task.key, chain);
    return chain;
  };
  const chain = longest(tasks.filter((task) => freeSpans.has(task.key)).map(longestChainTo));
  if (!chain) return null;
  const result: LongestChain = { ...chain, codingMs: 0, notCodingMs: {} };
  for (const key of chain.keys) addStateTimes(result, byKey.get(key)!, freeSpans.get(key)!);
  return result;
}

/** Adds the task's time within its free span to the chain: `running` as coding, every other state and `unstarted` as not. */
function addStateTimes(chain: LongestChain, task: FlowTask, freeSpan: Span): void {
  let coveredMs = 0;
  for (const span of task.states) {
    const clipped = clip(span, freeSpan);
    if (!clipped) continue;
    const ms = length(clipped);
    coveredMs += ms;
    if (span.state === "running") chain.codingMs += ms;
    else chain.notCodingMs[span.state] = (chain.notCodingMs[span.state] ?? 0) + ms;
  }
  const unstartedMs = length(freeSpan) - coveredMs;
  if (unstartedMs > 0) chain.notCodingMs.unstarted = (chain.notCodingMs.unstarted ?? 0) + unstartedMs;
}

function longest(chains: readonly Chain[]): Chain | undefined {
  return chains.reduce<Chain | undefined>((best, chain) => (!best || chain.ms > best.ms ? chain : best), undefined);
}

function length(span: Span): number {
  return span.to - span.from;
}

function totalLength(spans: readonly Span[]): number {
  return spans.reduce((sum, span) => sum + length(span), 0);
}

function clip(span: Span, window: Span): Span | null {
  const from = Math.max(span.from, window.from);
  const to = Math.min(span.to, window.to);
  return to > from ? { from, to } : null;
}

function clipAll(spans: readonly Span[], window: Span): Span[] {
  return spans.map((span) => clip(span, window)).filter((span): span is Span => span !== null);
}

function unionLength(spans: readonly Span[]): number {
  const sorted = [...spans].sort((a, b) => a.from - b.from);
  let unionMs = 0;
  let coveredUntil = -Infinity;
  for (const span of sorted) {
    unionMs += Math.max(0, span.to - Math.max(span.from, coveredUntil));
    coveredUntil = Math.max(coveredUntil, span.to);
  }
  return unionMs;
}

/** The most spans open at one time; a span ending where another starts does not overlap it. */
function peakOverlap(spans: readonly Span[]): number {
  const ENDS_FIRST = -1;
  const events = spans.flatMap((span) => [
    { at: span.from, change: 1 },
    { at: span.to, change: ENDS_FIRST },
  ]);
  events.sort((a, b) => a.at - b.at || a.change - b.change);
  let open = 0;
  let peak = 0;
  for (const event of events) {
    open += event.change;
    peak = Math.max(peak, open);
  }
  return peak;
}
