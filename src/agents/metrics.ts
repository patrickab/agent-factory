/**
 * The factory's metrics, their one home (contract `metrics`): what a model call in a Pi session file is, one run per
 * agent (`AgentRun`), and every derivation the views read over runs and task facts. No other module adds costs,
 * times or counts.
 * - An agent's run is computed from its agent records (`agent-runs.ts`): its id is their handle, its usage that of the
 *   sessions they name; a final wave keeps its runs (`Kept`) so they outlive the session files
 * - A final wave keeps its table (contract agent-table) too: `session-figures.ts`, `wave-flow.ts` and the wave's
 *   `role-figures.ts` compute its figures, `wave-table.ts` assembles it; none of them adds costs, they read `AgentRun`
 * - A model call is an assistant message with `usage`, or a `usage` entry (kind `cache_warm`) with its own `usage`;
 *   both count for every role
 * - A `factory-review` custom entry is a review handed to a task session, never the session's own call
 * - A `usage` entry is no turn: readers keep turns and times on messages
 * - Units: cost in dollars unrounded, time in ms; unknown is null, never 0, and named in an `Unknown`
 * - Imports at run time only `base/util.ts`, so runner-loaded modules (`scouts.ts`, `cold-resumes.ts`) may import it; the
 *   wave's spans reach `waveTime` already closed (`waveSpentUntil` of `wave-record.ts`)
 */
import type { AgentRun, AgentType, FiveNumbers, PerTask, State, TaskRole, Unknown, Usage, WaveGate, WaveReview, WaveStage, WaveTable, WaveTime, Window } from "../answers.ts";
import { addUsage, isRecord, NO_USAGE, piUsage } from "../base/util.ts";

type Entry = Record<string, unknown>;

/** The record of the model call `entry` holds (its `usage`, `provider`, `model`): the message's or the `usage` entry's; null for any other entry. */
export function modelCall(entry: Entry): Entry | null {
  if (entry.type === "usage") return isRecord(entry.usage) ? entry : null;
  if (entry.type !== "message" || !isRecord(entry.message)) return null;
  const message = entry.message;
  return message.role === "assistant" && isRecord(message.usage) ? message : null;
}

/** The usage of the model call `entry` holds, null for any other entry. */
export function callUsage(entry: Entry): Usage | null {
  return piUsage(modelCall(entry)?.usage);
}

/** The usage of every model call among a session file's entries; zero without one. */
export function sessionUsage(entries: readonly Entry[]): Usage {
  return entries.reduce<Usage>((sum, entry) => addUsage(sum, callUsage(entry)), { ...NO_USAGE });
}

/** A task's fact: `time` from its first state to done (or to its last state), all states, ms; `pending`: never started. */
export interface TaskFact {
  key: string;
  id: string;
  role: TaskRole;
  state: State | "pending";
  time: number | null;
}

/** A final wave's kept record: its runs and task facts, not sums, and its table. `began`: its start event, else its declaration; `ended`: its final stage. */
export interface Kept {
  runs: AgentRun[];
  tasks: TaskFact[];
  began: string;
  ended: string;
  table: WaveTable;
}

/** Per agent type: how many, their cost (dollars) and time (ms), each summed as `sumKnown`. */
export type TypeTotals = Partial<Record<AgentType, { count: number; cost: number | null; time: number | null }>>;

/** The sum of the known values; null when none is known. */
export function sumKnown(values: readonly (number | null)[]): number | null {
  const known = values.filter((value) => value !== null);
  return known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0);
}

/** The sum, null as soon as one value is unknown: a mean over it must not leave a member out. */
function sumAll(values: readonly (number | null)[]): number | null {
  return values.includes(null) ? null : values.reduce<number>((sum, value) => sum + value!, 0);
}

/** The known usages summed; null when none is known. */
export function runsUsage(runs: readonly { usage: Usage | null }[]): Usage | null {
  return runs.reduce<Usage | null>((sum, run) => addUsage(sum, run.usage), null);
}

/** The runs' known costs summed; null when none is known. A run of unknown usage is never summed as 0: `unknownRuns` names it. */
export function cost(runs: readonly Pick<AgentRun, "usage">[]): number | null {
  return runsUsage(runs)?.cost ?? null;
}

/** The runs whose usage is unknown, named. */
export function unknownRuns(runs: readonly Pick<AgentRun, "id" | "usage">[]): Unknown[] {
  return runs.filter((run) => run.usage === null).map((run) => ({ kind: "agent", id: run.id, why: "its session file is missing" }));
}

/** The runs by type, in the order of each type's first run. */
export function byType(runs: readonly Pick<AgentRun, "type" | "usage" | "time">[]): TypeTotals {
  const types = [...new Set(runs.map((run) => run.type))];
  return Object.fromEntries(
    types.map((type) => {
      const ofType = runs.filter((run) => run.type === type);
      return [type, { count: ofType.length, cost: cost(ofType), time: sumKnown(ofType.map((run) => run.time)) }];
    }),
  );
}

/** Done tasks, and every task but the cancelled ones: the one rule for a look and a kept record alike. */
export function taskCount(tasks: readonly { state: State | "pending" }[]): { done: number; total: number } {
  return { done: tasks.filter((task) => task.state === "done").length, total: tasks.filter((task) => task.state !== "cancelled").length };
}

/** A task's whole usage: its own run and its scouts' (the runs of its id) and its review records (contract review-records). */
export function taskUsage(runs: readonly Pick<AgentRun, "task" | "usage">[], reviews: readonly { usage: Usage | null }[], taskId: string): Usage | null {
  return runsUsage([...runs.filter((run) => run.task === taskId), ...reviews]);
}

export function taskCost(runs: readonly Pick<AgentRun, "task" | "usage">[], reviews: readonly { usage: Usage | null }[], taskId: string): number | null {
  return taskUsage(runs, reviews, taskId)?.cost ?? null;
}

/** Done tasks summed: how many, their own cost (dollars) and time (ms); a sum with an unknown member is null. */
export type DoneTasks = { count: number; cost: number | null; time: number | null };

/** The done ones of `tasks`, summed. */
export function doneTasks(tasks: readonly { state: State | "pending"; cost: number | null; time: number | null }[]): DoneTasks {
  const done = tasks.filter((task) => task.state === "done");
  return { count: done.length, cost: sumAll(done.map((task) => task.cost)), time: sumAll(done.map((task) => task.time)) };
}

/** Several waves' done tasks as one. */
export function addDoneTasks(parts: readonly DoneTasks[]): DoneTasks {
  return { count: parts.reduce((sum, part) => sum + part.count, 0), cost: sumAll(parts.map((part) => part.cost)), time: sumAll(parts.map((part) => part.time)) };
}

/** A plan as `perTask` reads it: its done tasks, its whole cost (dollars) and its duration (ms). */
export type PlanTasks = { done: DoneTasks; cost: number | null; time: number | null };

/** `plans`: newest first. */
export function perTask(plans: readonly PlanTasks[], window: Window): PerTask {
  const spanned = window.kind === "plans" ? plans.slice(0, window.n) : plans;
  const done = addDoneTasks(spanned.map((plan) => plan.done));
  const perDoneTask = (total: number | null) => (total === null || done.count === 0 ? null : total / done.count);
  return {
    window,
    plans: spanned.length,
    tasks: done.count,
    cost: perDoneTask(done.cost),
    allInCost: perDoneTask(sumAll(spanned.map((plan) => plan.cost))),
    time: perDoneTask(done.time),
    throughput: perDoneTask(sumAll(spanned.map((plan) => plan.time))),
  };
}

/** A wave as `waveTime` reads it: its time by stage (`waveSpentUntil`), its gate runs and its reviews. */
export type WaveSpans = { stages: Partial<Record<WaveStage, number>>; gates: readonly WaveGate[]; reviews: readonly WaveReview[] };

/**
 * Where the wave's wall time went. `tasks`: each started task's time by state (`spentUntil`). The wave's
 * `reviewing` and `merging` time not spent in its gates or reviews is its rebase and landing (`merge`); `queued` counts nowhere.
 */
export function waveTime(wave: WaveSpans, tasks: readonly Partial<Record<State | "gates", number>>[]): WaveTime {
  const { queued: _queued, ...ms } = wave.stages;
  // A state or stage never entered is absent from its spans: no time, not unknown time.
  const of = (stage: keyof typeof ms) => ms[stage] ?? 0;
  const sum = (key: State | "gates") => tasks.reduce((total, task) => total + (task[key] ?? 0), 0);
  const gates = wave.gates.reduce((total, gate) => total + gate.wallMs, 0);
  const reviews = wave.reviews.reduce((total, review) => total + review.wallMs, 0);
  return {
    coding: sum("running"),
    gates: sum("gates") + gates,
    review: sum("reviewing") + reviews,
    merge: sum("merging") + of("reviewing") + of("merging") - gates - reviews,
    waiting: sum("waiting_answer") + sum("blocked") + of("blocked"),
    total: Object.values(ms).reduce((total, part) => total + part, 0),
  };
}

export function known(values: readonly (number | null)[]): number[] {
  return values.filter((value) => value !== null);
}

/** Min, quartiles and max of `values`, quartiles interpolated at (n − 1) × p of the sorted values; null for none. */
export function fiveNumbers(values: readonly number[]): FiveNumbers | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((first, second) => first - second);
  const quantile = (share: number) => {
    const position = (sorted.length - 1) * share;
    const lower = sorted[Math.floor(position)]!;
    const upper = sorted[Math.ceil(position)]!;
    return lower + (upper - lower) * (position - Math.floor(position));
  };
  return { min: sorted[0]!, q1: quantile(0.25), median: quantile(0.5), q3: quantile(0.75), max: sorted.at(-1)!, n: sorted.length };
}
