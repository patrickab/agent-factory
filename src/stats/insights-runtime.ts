/**
 * The `runtime` section of the `insights` answer (contract insights-sections): each covered wave's wall time split into
 * the runtime parts, plus its gate times by kind and step durations by name; `total` sums the covered waves.
 * - Partition by precedence (`RUNTIME_PARTS` order): a sweep over the clipped intervals' boundaries gives each segment
 *   to the first active part; `unaccounted` is the rest of the wall time, so the parts sum exactly to `wallMs`
 * - `orchestrating` is agent span time before the wave's first coder or documenter launch (all of it when none launched)
 * - Gate and step sums are raw fact durations, not clipped: parallel gates overlap, so they stand beside the partition
 * - Scope all adds plan gates (`wave` null, `plan` of a scope wave) to `total`'s gates and steps only
 * - Pure: reads only its inputs (`RunFacts` of `base/run-facts.ts`, `InsightWave` of `insights.ts`)
 */
import { RUNTIME_PARTS, type GateKind, type GateTime, type RuntimeBreakdown, type RuntimeInsight, type RuntimePart, type TimeShare } from "../answers.ts";
import type { GateFact, RunFacts, RuntimeSpan, SpanKind } from "../base/run-facts.ts";
import type { InsightWave } from "./insights.ts";

const PART_OF_SPAN: Record<SpanKind, RuntimePart> = { agent: "agents", slot_wait: "slotWait", review_wait: "reviewWait", answer_wait: "answerWait", landing: "landing" };
const WORKER_ROLES: readonly string[] = ["coder", "documenter"];

/** A clipped stretch of wall time claimed by `part`; ms since the epoch. */
type Interval = { part: RuntimePart; startMs: number; endMs: number };

/** The `RuntimeInsight` of `waves`; a live wave's wall time runs to `at`. */
export function runtimeOf(waves: readonly InsightWave[], facts: RunFacts, at: string, scope: "all" | "wave"): RuntimeInsight {
  const covered = new Set(facts.coveredWaves);
  const spansByWave = groupBy(facts.spans, (span) => span.wave);
  const gatesByWave = groupBy(facts.gates, (gate) => gate.wave);
  const coveredWaves = waves.filter((wave) => covered.has(wave.id));
  const breakdowns = new Map(
    coveredWaves.map((wave) => [wave.id, breakdownOf(wave, spansByWave.get(wave.id) ?? [], gatesByWave.get(wave.id) ?? [], firstWorkerLaunchMs(wave, facts), at)]),
  );
  const totalGates = coveredWaves.flatMap((wave) => gatesByWave.get(wave.id) ?? []);
  if (scope === "all") totalGates.push(...planGates(waves, facts.gates));
  return {
    waves: waves.map((wave) => ({ wave: wave.id, tag: wave.tag, breakdown: breakdowns.get(wave.id) ?? null })),
    total: breakdowns.size === 0 ? null : totalOf([...breakdowns.values()], totalGates),
  };
}

function breakdownOf(wave: InsightWave, spans: readonly RuntimeSpan[], gates: readonly GateFact[], firstWorkerMs: number, at: string): RuntimeBreakdown {
  const beganMs = Date.parse(wave.began);
  const endedMs = Date.parse(wave.ended ?? at);
  const intervals = [...spans.flatMap((span) => spanIntervals(span, firstWorkerMs)), ...gates.flatMap(gateIntervals)];
  const clipped = intervals.flatMap((interval) => clip(interval, beganMs, endedMs));
  const wallMs = endedMs - beganMs;
  return { wallMs, parts: sharesOf(partition(clipped, wallMs), wallMs), gates: gateTimes(gates), steps: stepTimes(gates) };
}

/** An agent span splits at the first worker launch: before it orchestrating, after it agents. */
function spanIntervals(span: RuntimeSpan, firstWorkerMs: number): Interval[] {
  const startMs = Date.parse(span.startedAt);
  const endMs = Date.parse(span.endedAt);
  if (span.kind !== "agent") return [{ part: PART_OF_SPAN[span.kind], startMs, endMs }];
  return [
    { part: "orchestrating", startMs, endMs: Math.min(endMs, firstWorkerMs) },
    { part: "agents", startMs: Math.max(startMs, firstWorkerMs), endMs },
  ];
}

function gateIntervals(gate: GateFact): Interval[] {
  const startedMs = Date.parse(gate.startedAt);
  return [
    { part: "gateQueue", startMs: Date.parse(gate.queuedAt), endMs: startedMs },
    { part: "gateRun", startMs: startedMs, endMs: Date.parse(gate.endedAt) },
  ];
}

/** `interval` cut to the wall time; nothing when no time of it is left. */
function clip(interval: Interval, beganMs: number, endedMs: number): Interval[] {
  const startMs = Math.max(interval.startMs, beganMs);
  const endMs = Math.min(interval.endMs, endedMs);
  return endMs > startMs ? [{ part: interval.part, startMs, endMs }] : [];
}

/** ms per part: each segment between boundaries goes to the first active part in `RUNTIME_PARTS` order. */
function partition(intervals: readonly Interval[], wallMs: number): Record<RuntimePart, number> {
  const ms = zeroPerPart();
  const active = zeroPerPart();
  const boundaries = intervals.flatMap((interval) => [
    { atMs: interval.startMs, part: interval.part, change: 1 },
    { atMs: interval.endMs, part: interval.part, change: -1 },
  ]);
  boundaries.sort((first, second) => first.atMs - second.atMs);
  let previousMs = boundaries[0]?.atMs ?? 0;
  for (const boundary of boundaries) {
    const leading = RUNTIME_PARTS.find((part) => active[part] > 0);
    if (leading) ms[leading] += boundary.atMs - previousMs;
    active[boundary.part] += boundary.change;
    previousMs = boundary.atMs;
  }
  const accountedMs = RUNTIME_PARTS.reduce((sum, part) => sum + ms[part], 0);
  ms.unaccounted = wallMs - accountedMs;
  return ms;
}

function zeroPerPart(): Record<RuntimePart, number> {
  return Object.fromEntries(RUNTIME_PARTS.map((part) => [part, 0])) as Record<RuntimePart, number>;
}

function sharesOf(ms: Record<RuntimePart, number>, wallMs: number): Record<RuntimePart, TimeShare> {
  const share = (partMs: number) => (wallMs === 0 ? null : partMs / wallMs);
  return Object.fromEntries(RUNTIME_PARTS.map((part) => [part, { ms: ms[part], share: share(ms[part]) }])) as Record<RuntimePart, TimeShare>;
}

function gateTimes(gates: readonly GateFact[]): Partial<Record<GateKind, GateTime>> {
  const times: Partial<Record<GateKind, GateTime>> = {};
  for (const gate of gates) {
    const time = (times[gate.kind] ??= { runs: 0, queueMs: 0, runMs: 0 });
    const startedMs = Date.parse(gate.startedAt);
    time.runs += 1;
    time.queueMs += startedMs - Date.parse(gate.queuedAt);
    time.runMs += Date.parse(gate.endedAt) - startedMs;
  }
  return times;
}

function stepTimes(gates: readonly GateFact[]): RuntimeBreakdown["steps"] {
  const byName = new Map<string, { name: string; runs: number; ms: number }>();
  for (const step of gates.flatMap((gate) => gate.steps)) {
    const sum = byName.get(step.name) ?? { name: step.name, runs: 0, ms: 0 };
    sum.runs += 1;
    sum.ms += step.durationMs;
    byName.set(step.name, sum);
  }
  return [...byName.values()].sort((first, second) => second.ms - first.ms);
}

function totalOf(breakdowns: readonly RuntimeBreakdown[], gates: readonly GateFact[]): RuntimeBreakdown {
  const wallMs = breakdowns.reduce((sum, breakdown) => sum + breakdown.wallMs, 0);
  const partMs = (part: RuntimePart) => breakdowns.reduce((sum, breakdown) => sum + breakdown.parts[part].ms, 0);
  const ms = Object.fromEntries(RUNTIME_PARTS.map((part) => [part, partMs(part)])) as Record<RuntimePart, number>;
  return { wallMs, parts: sharesOf(ms, wallMs), gates: gateTimes(gates), steps: stepTimes(gates) };
}

/** Gates of no wave run for a scope wave's plan. */
function planGates(waves: readonly InsightWave[], gates: readonly GateFact[]): GateFact[] {
  const plans = new Set(waves.map((wave) => wave.plan).filter((plan) => plan !== ""));
  return gates.filter((gate) => gate.wave === null && gate.plan !== null && plans.has(gate.plan));
}

/** ms of the wave's first coder or documenter launch; Infinity when none launched. */
function firstWorkerLaunchMs(wave: InsightWave, facts: RunFacts): number {
  const workerLaunches = facts.launches.filter((launch) => launch.wave === wave.id && WORKER_ROLES.includes(launch.role));
  return Math.min(Infinity, ...workerLaunches.map((launch) => Date.parse(launch.at)));
}

function groupBy<Item>(items: readonly Item[], keyOf: (item: Item) => string | null): Map<string | null, Item[]> {
  const groups = new Map<string | null, Item[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return groups;
}
