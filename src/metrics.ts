/**
 * The factory's metrics, their one home (contract `metrics`): what a model call in a Pi session file is, one record per
 * agent (`AgentRun`), and every derivation the views read over runs and task facts. No other module adds costs,
 * times or counts.
 * - A model call is an assistant message with `usage`, or a `usage` entry (kind `cache_warm`) with its own `usage`;
 *   both count for every role
 * - A `factory-review` custom entry is a review handed to a task session, never the session's own call
 * - A `usage` entry is no turn: readers keep turns and times on messages
 * - Units: cost in dollars unrounded, time in ms; unknown is null, never 0, and named in an `Unknown`
 * - Imports at run time only `util.ts`, `state.ts` and `waves.ts`, none of which imports it back, so runner-loaded
 *   modules (`scouts.ts`, `cold-resumes.ts`) may import it
 */
import type { ModelRole } from "./settings.ts";
import { closeSpan, type Spent, type State } from "./state.ts";
import type { TaskRole } from "./task-shape.ts";
import { addUsage, isRecord, NO_USAGE, piUsage, type Usage } from "./util.ts";
import { waveFinal, type WaveFold } from "./waves.ts";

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

export type AgentType = ModelRole | TaskRole;

/** One agent, wherever it ran (contract `metrics`). */
export interface AgentRun {
  /** `<type>:<id>`, its `contexts.get` handle. */
  id: string;
  type: AgentType;
  /** The Pi session that caused it; null for a plan's own agents (architect, plan scouts). */
  origin: string | null;
  /** The plan store it ran for; null outside a plan. */
  plan: string | null;
  /** The wave's id; null outside a wave. */
  wave: string | null;
  /** The id of the task it belongs to (its coder or documenter, its scouts); null otherwise. */
  task: string | null;
  /** ISO, its first call. */
  started: string;
  /** ms at work; null: unknown. */
  time: number | null;
  /** Its own model calls; null: unknown (no session file). A session without a call is zero. */
  usage: Usage | null;
  /** The first-turn usages of its sessions summed; null without one. */
  firstTurn: Usage | null;
  active: boolean;
}

/** A task's fact: `time` from its first state to done (or to its last state), all states, ms; `pending`: never started. */
export interface TaskFact {
  key: string;
  id: string;
  role: TaskRole;
  state: State | "pending";
  time: number | null;
}

/** A final wave's kept record: its runs and task facts, not sums. `began`: its start event, else its declaration; `ended`: its final stage. */
export interface Kept {
  runs: AgentRun[];
  tasks: TaskFact[];
  began: string;
  ended: string;
}

/** Data a derivation could not know; `why`: one line. */
export interface Unknown {
  kind: "wave" | "agent";
  id: string;
  why: string;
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

/** Which plans the per-task numbers span: `all` and `listed` every plan given (`listed`: a listing's window of `ms`), `plans` the newest `n`. */
export type Window = { kind: "all" } | { kind: "listed"; ms: number } | { kind: "plans"; n: number };

/** A plan as `perTask` reads it: its done tasks, its whole cost (dollars) and its duration (ms). */
export type PlanTasks = { done: DoneTasks; cost: number | null; time: number | null };

/**
 * Per done task of the window's plans, each over the same tasks: `cost` and `time` the means of the tasks' own,
 * `allInCost` the plans' whole cost, `throughput` the plans' durations; null without a done task or with an unknown member.
 */
export interface PerTask {
  window: Window;
  plans: number;
  tasks: number;
  cost: number | null;
  allInCost: number | null;
  time: number | null;
  throughput: number | null;
}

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

/** Wall time in ms. Parallel tasks sum, so the parts may exceed `total` (from its first `building` to its end or now). */
export type WaveTime = { coding: number; gates: number; review: number; merge: number; waiting: number; total: number };

/**
 * Where the wave's wall time went, until `now`. `tasks`: each started task's time by state (`spentUntil`). The wave's
 * `reviewing` and `merging` time not spent in its gates or reviews is its rebase and landing (`merge`); `queued` counts nowhere.
 */
export function waveTime(fold: WaveFold, tasks: readonly Spent<State | "gates">["ms"][], interrupted: boolean, now: string): WaveTime {
  const { queued: _queued, ...ms } = waveFinal(fold.stage) ? fold.spent.ms : closeSpan(fold.spent, interrupted ? "blocked" : fold.stage, now).ms;
  // A state or stage never entered is absent from its spans: no time, not unknown time.
  const of = (stage: keyof typeof ms) => ms[stage] ?? 0;
  const sum = (key: State | "gates") => tasks.reduce((total, task) => total + (task[key] ?? 0), 0);
  const gates = fold.gates.reduce((total, gate) => total + gate.wallMs, 0);
  const reviews = fold.reviews.reduce((total, review) => total + review.wallMs, 0);
  return {
    coding: sum("running"),
    gates: sum("gates") + gates,
    review: sum("reviewing") + reviews,
    merge: sum("merging") + of("reviewing") + of("merging") - gates - reviews,
    waiting: sum("waiting_answer") + sum("blocked") + of("blocked"),
    total: Object.values(ms).reduce((total, part) => total + part, 0),
  };
}
