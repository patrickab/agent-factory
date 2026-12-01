/**
 * A wave's tasks: when each may start (from the wave's fold and its tasks' states) and the checks of the task specs a
 * wave declares or adds. Pure: reads nothing from disk.
 */
import { WAVE_TIERS, type Tier } from "./settings.ts";
import { isFactoryTurn, isFinal, isResting, type State } from "./state.ts";
import { requireConventionalTitle } from "./commitmsg.ts";
import { checkTaskBody, TASK_ROLES, type TaskRole } from "./task-shape.ts";
import { FactoryError, isRecord } from "./util.ts";
import type { FoldedTask, WaveFold, WaveStage, WaveTaskEntry, WaveTaskReview } from "./waves.ts";

const TASK_KEY = /^[A-Za-z0-9._-]+$/;

// ---- scheduling ----

/** Task states by wave task key; a key missing or null means no state is known yet. */
export type TaskStates = ReadonlyMap<string, State | null>;

/** A wave task's state: `pending` before it started (`cancelled` when dropped), `running` once started but before its first state. */
export function waveTaskState(task: FoldedTask, states: TaskStates): State | "pending" {
  if (task.taskId === null) return task.dropped ? "cancelled" : "pending";
  return states.get(task.key) ?? "running";
}

/** Whether the wave starts its tasks now: building, or orchestrating (the orchestrator's tasks start while it writes the next). */
export const startsTasks = (stage: WaveStage): boolean => stage === "building" || stage === "orchestrating";

/** The keys of tasks not yet started (nor dropped) whose stack has passed its review, in declaration order. */
export function startableKeys(fold: WaveFold, states: TaskStates): string[] {
  const byKey = new Map(fold.tasks.map((task) => [task.key, task]));
  const passed = (key: string) => {
    const task = byKey.get(key);
    return task !== undefined && passedReview(fold, task, states) !== null;
  };
  return fold.tasks.filter((task) => task.taskId === null && !task.dropped && stackOf(fold, task.key, states).every(passed)).map((task) => task.key);
}

/** The approved review of a task that passed its review: `merging` or `reviewing`, its last review approved; else null. */
export function passedReview(fold: WaveFold, task: FoldedTask, states: TaskStates): WaveTaskReview | null {
  const state = waveTaskState(task, states);
  if (state !== "merging" && state !== "reviewing") return null;
  const last = fold.taskReviews.findLast((review) => review.taskId === task.taskId);
  return last?.verdict === "approved" ? last : null;
}

/**
 * The stack of the task `key`: the tasks it reaches through `after`, transitively, that are not `done`, predecessors
 * first. The walk stops at a `done` task; a key no task has is part of the stack. A cycle (hand-edited log) ends the walk.
 */
export function stackOf(fold: WaveFold, key: string, states: TaskStates): string[] {
  const byKey = new Map(fold.tasks.map((task) => [task.key, task]));
  const visited = new Set<string>([key]);
  const stack: string[] = [];
  const walk = (afterKeys: string[]) => {
    for (const afterKey of afterKeys) {
      if (visited.has(afterKey)) continue;
      visited.add(afterKey);
      const task = byKey.get(afterKey);
      if (task !== undefined && waveTaskState(task, states) === "done") continue;
      if (task !== undefined) walk(task.after);
      stack.push(afterKey);
    }
  };
  walk(byKey.get(key)?.after ?? []);
  return stack;
}

/** The started tasks, neither `done` nor `cancelled`, whose stack holds a `cancelled` task or a key no task has; in declaration order. */
export function strandedKeys(fold: WaveFold, states: TaskStates): string[] {
  const byKey = new Map(fold.tasks.map((task) => [task.key, task]));
  const isDeadEnd = (key: string) => {
    const task = byKey.get(key);
    return task === undefined || waveTaskState(task, states) === "cancelled";
  };
  return fold.tasks
    .filter((task) => {
      const state = waveTaskState(task, states);
      const isLive = task.taskId !== null && state !== "done" && state !== "cancelled";
      return isLive && stackOf(fold, task.key, states).some(isDeadEnd);
    })
    .map((task) => task.key);
}

/**
 * The keys of tasks not yet started (nor dropped) that never can: an `after` task, directly or through others, is
 * `cancelled`.
 */
export function unreachableKeys(fold: WaveFold, states: TaskStates): string[] {
  const byKey = new Map(fold.tasks.map((task) => [task.key, task]));
  const memo = new Map<string, boolean>();
  const dead = (key: string): boolean => {
    const known = memo.get(key);
    if (known !== undefined) return known;
    memo.set(key, false); // a cycle (only in a hand-edited log) is no proof of anything
    const task = byKey.get(key);
    const state = task === undefined ? "cancelled" : waveTaskState(task, states);
    const result = state === "cancelled" || (state === "pending" && task !== undefined && task.after.some(dead));
    memo.set(key, result);
    return result;
  };
  return fold.tasks.filter((task) => task.taskId === null && !task.dropped && task.after.some(dead)).map((task) => task.key);
}

/**
 * The keys of the tasks that can never start while nothing else can move the wave: no task can start and no started
 * task is active (every one rests). Empty otherwise. A `building` wave with such keys waits for the supervisor
 * (`waves.cancel`, or `waves.add`, which drops them): it needs attention and its runner rests.
 */
export function stuckKeys(fold: WaveFold, states: TaskStates): string[] {
  const unreachable = unreachableKeys(fold, states);
  if (unreachable.length === 0 || startableKeys(fold, states).length > 0) return [];
  const active = fold.tasks.some((task) => {
    if (task.taskId === null) return false;
    const state = states.get(task.key) ?? null;
    return state === null || !isResting(state) || isFactoryTurn(state);
  });
  return active ? [] : unreachable;
}

/** Every task, started or pending, is `done` or `cancelled`, and at least one is `done`. */
export function readyForReview(fold: WaveFold, states: TaskStates): boolean {
  const all = fold.tasks.map((task) => waveTaskState(task, states));
  return fold.heldBy.length === 0 && all.every((state) => state !== "pending" && isFinal(state)) && all.includes("done");
}

/** The wave has tasks and every one of them is `cancelled`. */
export function allCancelled(fold: WaveFold, states: TaskStates): boolean {
  return fold.tasks.length > 0 && fold.tasks.every((task) => waveTaskState(task, states) === "cancelled");
}

/** `total`: tasks not cancelled; `done`: tasks done. */
export function waveCounts(fold: WaveFold, states: TaskStates): { total: number; done: number } {
  const all = fold.tasks.map((task) => waveTaskState(task, states));
  return { total: all.filter((state) => state !== "cancelled").length, done: all.filter((state) => state === "done").length };
}

// ---- validation ----

/**
 * Checks task specs a wave adds against the keys it has: an object each, unique key of `[A-Za-z0-9._-]+`, non-empty
 * title, a body (`checkTaskBody`), `after` naming keys of the wave (existing or added), no cycle, `model` one of `WAVE_TIERS` when
 * given (never a concrete model: the wave's settings name those). Gives each a new task id. Throws a `FactoryError` `invalid`.
 */
export function validateTaskSpecs(raw: unknown, existing: readonly { key: string; after?: readonly string[] }[] = []): WaveTaskEntry[] {
  const invalid = (message: string) => new FactoryError("invalid", message);
  if (!Array.isArray(raw) || raw.length === 0) throw invalid("tasks must be a non-empty array of {key, title, request, after?, model?}");
  const keys = new Set(existing.map((task) => task.key));
  const specs: WaveTaskEntry[] = [];
  for (const [index, item] of raw.entries()) {
    if (!isRecord(item)) throw invalid(`tasks[${index}] must be an object`);
    const { key, title, after = [], model = null, role, files } = item;
    if (typeof key !== "string" || !TASK_KEY.test(key)) throw invalid(`tasks[${index}].key must be a string of A-Z a-z 0-9 . _ -`);
    if (keys.has(key)) throw invalid(`task key ${key} is not unique in the wave`);
    if (typeof title !== "string" || title.trim() === "") throw invalid(`tasks[${index}].title must be a non-empty string`);
    requireConventionalTitle(`tasks[${index}].title`, title);
    const body = checkTaskBody(item, `tasks[${index}]`);
    if (!Array.isArray(after) || !after.every((name) => typeof name === "string")) throw invalid(`tasks[${index}].after must be an array of keys`);
    if (model !== null && !WAVE_TIERS.includes(model as Tier)) {
      throw invalid(`tasks[${index}].model must be a tier (${WAVE_TIERS.join(", ")}), not ${JSON.stringify(model)}`);
    }
    if (files !== undefined && !(Array.isArray(files) && files.every((path) => typeof path === "string" && path.trim() !== ""))) {
      throw invalid(`tasks[${index}].files must be an array of repository paths (a directory ends in /)`);
    }
    keys.add(key);
    if (role !== undefined && !TASK_ROLES.includes(role as TaskRole)) {
      throw invalid(`tasks[${index}].role must be one of ${TASK_ROLES.join(", ")}`);
    }
    specs.push({ key, title, ...body, after: [...new Set(after as string[])], ...(model === null ? {} : { model: model as Tier }), ...(role === undefined ? {} : { role: role as TaskRole }), ...(files === undefined ? {} : { files: files as string[] }), id: crypto.randomUUID() });
  }
  checkTaskGraph([...specs, ...existing]);
  return specs;
}

type FilesTask = { key: string; after?: readonly string[]; files?: readonly string[] };

/** A path both lists cover (equal, or the inner one of a directory ending in `/` and a path in it), or undefined. */
function sharedPath(a: readonly string[], b: readonly string[]): string | undefined {
  const holds = (outer: string, inner: string) => outer === inner || (outer.endsWith("/") && inner.startsWith(outer));
  for (const x of a) {
    const overlapping = b.find((y) => holds(x, y) || holds(y, x));
    if (overlapping !== undefined) return overlapping.length > x.length ? overlapping : x;
  }
  return undefined;
}

/** The ids of the `others` with a task whose `files` share a path with `files`, each once. */
export function fileHolders(files: readonly string[], others: readonly { id: string; tasks: readonly { files?: readonly string[] }[] }[]): string[] {
  const holds = (wave: (typeof others)[number]) => wave.tasks.some((task) => task.files !== undefined && sharedPath(files, task.files) !== undefined);
  return [...new Set(others.filter(holds).map((wave) => wave.id))];
}

/**
 * Refuses tasks that may change the same file in parallel: two tasks of `tasks` (the whole wave) with overlapping
 * `files` where neither waits for the other through `after`, and a task of `tasks` overlapping one of an `others` wave
 * (open waves this one is not ordered with). Throws a `FactoryError` `refused`.
 */
export function checkFileOverlaps(tasks: readonly FilesTask[], others: readonly { tag: string; tasks: readonly FilesTask[] }[]): void {
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  // The graph is acyclic (`checkTaskGraph`), so the walk ends.
  const waitsFor = (key: string, other: string): boolean => (byKey.get(key)?.after ?? []).some((name) => name === other || waitsFor(name, other));
  for (const [index, task] of tasks.entries()) {
    if (task.files === undefined) continue;
    for (const other of tasks.slice(index + 1)) {
      const path = other.files === undefined ? undefined : sharedPath(task.files, other.files);
      if (path === undefined || waitsFor(task.key, other.key) || waitsFor(other.key, task.key)) continue;
      throw new FactoryError("refused", `tasks ${task.key} and ${other.key} both change ${path}: let one wait for the other (after) or split the files`);
    }
    for (const wave of others) {
      for (const other of wave.tasks) {
        const path = other.files === undefined ? undefined : sharedPath(task.files, other.files);
        if (path !== undefined) throw new FactoryError("refused", `task ${task.key} changes ${path}, as task ${other.key} of the open wave ${wave.tag}: wait for that wave (after) or split the files`);
      }
    }
  }
}

/**
 * Checks that the wave's tasks wait only for other tasks of the wave and not in a cycle; a cycle is named from the
 * first of `tasks` in it. Throws a `FactoryError` `invalid`.
 */
export function checkTaskGraph(tasks: readonly { key: string; after?: readonly string[] }[]): void {
  const invalid = (message: string) => new FactoryError("invalid", message);
  const graph = new Map(tasks.map((task) => [task.key, task.after ?? []]));
  const finished = new Set<string>();
  const visit = (key: string, path: string[]): void => {
    if (finished.has(key)) return;
    if (path.includes(key)) throw invalid(`tasks wait for each other in a cycle: ${[...path.slice(path.indexOf(key)), key].join(" -> ")}`);
    for (const name of graph.get(key) ?? []) {
      if (name === key) throw invalid(`task ${key} waits for itself`);
      if (!graph.has(name)) throw invalid(`task ${key} waits for ${name}, no task of the wave`);
      visit(name, [...path, key]);
    }
    finished.add(key);
  };
  for (const key of graph.keys()) visit(key, []);
}
