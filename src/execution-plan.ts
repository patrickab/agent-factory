/**
 * The execution plan: the plan's waves as entries, one `execution_plan` item per version in the log
 * `<memoryStoreRoot()>/<store>/run/execution-plan.jsonl` (items only added), oldest first; the last item is the execution plan. An entry is started once a wave of the plan carries its tag and never
 * changes again; a wave not started exists only as its entry. This module is the only reader and writer.
 */
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { requireConventionalTitle } from "./commitmsg.ts";
import { mapPath } from "./repo-map.ts";
import { readPlanFile, type WrittenTask } from "./plan-file.ts";
import { memoryStoreRoot } from "./store.ts";
import { isTaskTag } from "./tasks.ts";
import { line, Log, record, text } from "./records.ts";
import { FactoryError, isRecord } from "./util.ts";
import { waveTasksMerged } from "./waves.ts";
import type { Tier } from "./settings.ts";
import type { StructuredBody, TaskRole } from "./task-shape.ts";
import {
  isThinkingLevel,
  listWaves,
  type ThinkingLevel,
  type WaveFile,
  type WaveStage,
} from "./waves.ts";
import {
  checkFileOverlaps,
  validateTaskSpecs,
} from "./wave-tasks.ts";

/** Whether `path` is written as `map/<area>/<subject>`: `mapPath` would also take `docs/x.md` as `map/docs/x.md`. */
function isMapPath(path: string): boolean {
  try {
    return mapPath(path) === path;
  } catch {
    return false;
  }
}

/** A task written into the execution plan: a `waves.start` task with `change`, as `validateTaskSpecs` normalises it, without its id. */
export type PlannedTask = {
  key: string;
  title: string;
  after: string[];
  model?: Tier;
  role?: TaskRole;
  files?: string[];
} & StructuredBody;

/** The key of an entry's task. */
export function plannedTaskKey(task: string | PlannedTask): string {
  return typeof task === "string" ? task : task.key;
}

export type PlannedWave = {
  /** The wave's tag, `<milestone>/<wave>`; unique in the plan. */
  tag: string;
  /** The wave's title: a conventional commit title. */
  title: string;
  /** The goal ids of the plan file it serves, at least one. */
  goals: string[];
  /** What of its goals this wave builds, a few lines: the supervisor is told it, the wave's goal text starts with it. */
  scope: string;
  /** Tags of waves of the plan it comes after; []: it starts at once. */
  after: string[];
  /** Map files `map/<area>/<subject>` of the repository's map (`mapPath`): the facts its orchestrator starts from. */
  reading: string[];
  /** Its tasks in order: a string is the key of a written task of the plan file (placed as it is), an object a task written into the execution plan. */
  tasks: (string | PlannedTask)[];
  /** false: obvious work without an orchestrator, the wave is its tasks. true: strings only, its orchestrator writes the rest. */
  // DECISION GATE: Whether a planned wave gets an orchestrator: the planner, per entry
  orchestrated: boolean;
  /** Its orchestrator's thinking level when it orchestrates the wave; absent: the default (`DEFAULT_THINKING`). */
  thinking?: ThinkingLevel;
};
export type ExecutionPlan = {
  at: string;
  by: "planner" | "supervisor";
  waves: PlannedWave[];
  /** The planner asked for an architect turn before any entry not started is declared (`architectPending`). */
  architect: boolean;
};
/** An entry and where it stands. `state`: "planned" before its wave is declared, then the stage of the newest wave of the plan with its tag. `wave`: that wave's id. `waits`: its `after` tags whose newest wave has not merged its tasks (`waveTasksMerged`). */
export type PlannedState = PlannedWave & {
  state: WaveStage | "planned";
  wave: string | null;
  waits: string[];
};

const executionPlanVersion = record("execution_plan", {
  describe: "One version of the execution plan; waves holds the entries as JSON, architect is \"true\" when it asks for an architect turn",
  fields: { waves: text({ required: true }), architect: line() },
});

const executionPlanLog = (store: string) =>
  new Log(executionPlanVersion, join(memoryStoreRoot(), store, "run", "execution-plan.jsonl"), {});

const planWaves = async (store: string): Promise<WaveFile[]> =>
  (await listWaves()).filter((wave) => wave.declaration.plan === store);

/** The newest wave of the plan per tag. */
function newestWaveByTag(waves: WaveFile[]): Map<string, WaveFile> {
  return new Map(waves.map((wave) => [wave.declaration.tag, wave]));
}

export async function readExecutionPlan(
  store: string,
): Promise<ExecutionPlan | null> {
  const last = (await executionPlanLog(store).state()).at(-1);
  if (last === undefined) return null;
  return { at: last.at, by: last.by as ExecutionPlan["by"], waves: JSON.parse(last.waves) as PlannedWave[], architect: last.architect === "true" };
}

/** The map files a wave's execution-plan entry reads; [] without a plan or an entry. */
export async function waveReading(plan: string | null, tag: string): Promise<string[]> {
  if (plan === null) return [];
  return (await readExecutionPlan(plan))?.waves.find((wave) => wave.tag === tag)?.reading ?? [];
}

/** The entries of the last version with their state, in its order; [] without one. */
export async function plannedStates(store: string): Promise<PlannedState[]> {
  const plan = await readExecutionPlan(store);
  if (plan === null) return [];
  const newest = newestWaveByTag(await planWaves(store));
  return plan.waves.map((entry) => {
    const wave = newest.get(entry.tag);
    const waits = entry.after.filter((tag) => {
      const stage = newest.get(tag)?.fold.stage;
      return stage === undefined || !waveTasksMerged(stage);
    });
    return {
      ...entry,
      state: wave?.fold.stage ?? "planned",
      wave: wave?.declaration.id ?? null,
      waits,
    };
  });
}

/**
 * `waves`: the waves not started, whole. Checks them and appends a version, unless it equals the last.
 * `architect` true always appends: each such version asks for one architect turn.
 */
export async function writeExecutionPlan(
  store: string,
  waves: unknown,
  by: ExecutionPlan["by"],
  architect: boolean,
): Promise<{ plan: ExecutionPlan; changed: boolean }> {
  const file = await readPlanFile(store);
  if (file === null)
    throw new FactoryError(
      "invalid",
      `execution plan: plan ${store} has no plan file, write it with plans.write first`,
    );
  const last = await readExecutionPlan(store);
  const waveTags = new Set(
    (await planWaves(store)).map((wave) => wave.declaration.tag),
  );
  const started = (last?.waves ?? []).filter((entry) =>
    waveTags.has(entry.tag),
  );
  const entries = [
    ...started,
    ...checkShapes(
      waves,
      new Set(file.goals.map((goal) => goal.id)),
      waveTags,
      heldTasksByTag(last),
    ),
  ];
  checkOrder(entries, started.length, waveTags);
  const goals = file.goals.map((goal) => ({ id: goal.id, tasks: goal.tasks ?? [] }));
  checkTasks(entries, goals);
  checkWaveTasks(entries, started.length, goals.flatMap((goal) => goal.tasks));
  const isUnchanged = last !== null && !architect && !last.architect && Bun.deepEquals(last.waves, entries);
  if (isUnchanged) return { plan: last, changed: false };
  const log = executionPlanLog(store);
  await mkdir(dirname(log.file), { recursive: true });
  const item = await log.add({ waves: JSON.stringify(entries), architect: architect ? "true" : "" }, by);
  const plan: ExecutionPlan = { at: item.at, by, waves: entries, architect };
  return { plan, changed: true };
}

/** The `PlannedTask`s each entry of the last version holds, by tag. */
function heldTasksByTag(last: ExecutionPlan | null): Map<string, PlannedTask[]> {
  return new Map(
    (last?.waves ?? []).map((entry) => [
      entry.tag,
      entry.tasks.filter((task): task is PlannedTask => typeof task !== "string"),
    ]),
  );
}

/**
 * The rules of each new entry on its own. `waveTags`: the tags the plan's waves carry. `heldTasks`: the `PlannedTask`s
 * of the last version by tag; a string naming one of its entry stands for it.
 */
function checkShapes(
  input: unknown,
  goalIds: Set<string>,
  waveTags: Set<string>,
  heldTasks: Map<string, PlannedTask[]>,
): PlannedWave[] {
  if (!Array.isArray(input))
    throw new FactoryError("invalid", "execution plan: waves must be an array");
  const seen = new Set<string>();
  return input.map((entry, index) => {
    if (!isRecord(entry) || typeof entry.tag !== "string")
      throw new FactoryError(
        "invalid",
        `execution plan: waves[${index}] must be an object with a tag`,
      );
    const { tag } = entry;
    const invalid = (rule: string) =>
      new FactoryError("invalid", `execution plan: wave ${tag}: ${rule}`);
    const isStringList = (value: unknown): value is string[] =>
      Array.isArray(value) && value.every((item) => typeof item === "string");
    if (!isTaskTag(tag))
      throw invalid("the tag is no task tag (segments of A-Z a-z 0-9 . _ @ + - joined by /)");
    if (seen.has(tag)) throw invalid("the tag is named twice");
    if (waveTags.has(tag))
      throw invalid(
        "a wave of the plan carries this tag already, it is started and kept as it is",
      );
    seen.add(tag);
    if (typeof entry.title !== "string")
      throw invalid("title must be a string");
    requireConventionalTitle(`execution plan: wave ${tag}`, entry.title);
    if (!isStringList(entry.goals) || entry.goals.length === 0)
      throw invalid("goals must name at least one goal");
    const unknownGoals = entry.goals.filter((id) => !goalIds.has(id));
    if (unknownGoals.length > 0)
      throw invalid(`no goal ${unknownGoals.join(", ")} in the plan file`);
    if (typeof entry.scope !== "string" || entry.scope.trim() === "")
      throw invalid("scope must not be empty");
    if (!isStringList(entry.after) || !isStringList(entry.reading))
      throw invalid("after and reading must be string arrays");
    if (
      !Array.isArray(entry.tasks) ||
      !entry.tasks.every((task) => typeof task === "string" || isRecord(task))
    )
      throw invalid("tasks must be an array of task keys and task objects");
    const notMapPaths = entry.reading.filter((path) => !isMapPath(path));
    if (notMapPaths.length > 0)
      throw invalid(
        `reading paths must be map files map/<area>/<subject>: ${notMapPaths.join(", ")}`,
      );
    if (typeof entry.orchestrated !== "boolean")
      throw invalid("orchestrated must be a boolean");
    if (entry.thinking !== undefined && !isThinkingLevel(entry.thinking))
      throw invalid("thinking must be one of low, medium, high");
    const hasObjectTask = entry.tasks.some((task) => typeof task !== "string");
    if (entry.orchestrated && hasObjectTask)
      throw invalid("a wave with an orchestrator holds task keys only, its orchestrator writes its tasks");
    if (!entry.orchestrated && entry.tasks.length === 0)
      throw invalid("a wave without an orchestrator needs tasks");
    if (entry.tasks.some((task) => isRecord(task) && !("change" in task)))
      throw invalid("a task written into the execution plan has change, a task as one text is a written task of the plan file");
    const held = heldTasks.get(tag) ?? [];
    const tasks = entry.tasks.map(
      (task) =>
        (typeof task === "string" && held.find((stored) => stored.key === task)) ||
        (task as string | PlannedTask),
    );
    const { title, goals, scope, after, reading, orchestrated, thinking } = entry;
    return {
      tag, title, goals, scope, after, reading, tasks, orchestrated,
      ...(thinking === undefined ? {} : { thinking }),
    };
  });
}

/** `after` names known waves, never the entry itself, and forms no cycle. Only the new entries (from `firstNew`) are checked. */
function checkOrder(
  entries: PlannedWave[],
  firstNew: number,
  waveTags: Set<string>,
): void {
  const byTag = new Map(entries.map((entry) => [entry.tag, entry]));
  for (const entry of entries.slice(firstNew)) {
    const unknown = entry.after.filter(
      (tag) => !byTag.has(tag) && !waveTags.has(tag),
    );
    if (unknown.length > 0)
      throw new FactoryError(
        "invalid",
        `execution plan: wave ${entry.tag}: after names no wave of the plan: ${unknown.join(", ")}`,
      );
    if (entry.after.includes(entry.tag))
      throw new FactoryError(
        "invalid",
        `execution plan: wave ${entry.tag}: after names the wave itself`,
      );
  }
  const done = new Set<string>();
  const visit = (tag: string, path: string[]): void => {
    if (path.includes(tag))
      throw new FactoryError(
        "invalid",
        `execution plan: wave ${tag}: after forms a cycle (${[...path, tag].join(" -> ")})`,
      );
    if (done.has(tag)) return;
    for (const next of byTag.get(tag)?.after ?? []) visit(next, [...path, tag]);
    done.add(tag);
  };
  for (const entry of entries) visit(entry.tag, []);
}

/** Every written task in exactly one entry serving its goal, together with the tasks it waits for. */
function checkTasks(
  entries: PlannedWave[],
  goals: { id: string; tasks: WrittenTask[] }[],
): void {
  const goalOfTask = new Map(
    goals.flatMap((goal) =>
      goal.tasks.map((task) => [task.key, { goal: goal.id, task }] as const),
    ),
  );
  const entryOfTask = new Map<string, string>();
  for (const entry of entries) {
    const invalid = (rule: string) =>
      new FactoryError("invalid", `execution plan: wave ${entry.tag}: ${rule}`);
    const writtenKeys = entry.tasks.filter((task) => typeof task === "string");
    for (const key of writtenKeys) {
      const written = goalOfTask.get(key);
      if (written === undefined || !entry.goals.includes(written.goal))
        throw invalid(`task ${key} is no written task of a goal it serves`);
      if (entryOfTask.has(key))
        throw invalid(`task ${key} is placed in ${entryOfTask.get(key)} too`);
      entryOfTask.set(key, entry.tag);
    }
  }
  for (const [key, { task }] of goalOfTask) {
    const tag = entryOfTask.get(key);
    if (tag === undefined)
      throw new FactoryError(
        "invalid",
        `execution plan: written task ${key} is placed in no wave`,
      );
    const apart = (task.after ?? []).filter(
      (before) => entryOfTask.get(before) !== tag,
    );
    if (apart.length > 0)
      throw new FactoryError(
        "invalid",
        `execution plan: wave ${tag}: task ${key} waits for ${apart.join(", ")} of another wave`,
      );
  }
}

/**
 * Checks each new entry's tasks as one wave's (`validateTaskSpecs`), then their files against each other and against the
 * new entries it is not ordered with (`checkFileOverlaps`). Replaces each object with its normalised form, without id.
 */
function checkWaveTasks(
  entries: PlannedWave[],
  firstNew: number,
  writtenTasks: WrittenTask[],
): void {
  const writtenByKey = new Map(writtenTasks.map((task) => [task.key, task]));
  const newEntries = entries.slice(firstNew).filter((entry) => entry.tasks.length > 0);
  const waveTasks = new Map<string, PlannedTask[]>();
  for (const entry of newEntries) {
    const list = entry.tasks.map((task) =>
      typeof task === "string" ? writtenByKey.get(task) : task,
    );
    const validated = withWave(entry.tag, () => validateTaskSpecs(list));
    entry.tasks = entry.tasks.map((task, index) => {
      if (typeof task === "string") return task;
      const { id: _id, ...planned } = validated[index] as PlannedTask & { id: string };
      return planned;
    });
    waveTasks.set(entry.tag, validated as PlannedTask[]);
  }
  const earlier = earlierTags(entries);
  const isOrdered = (a: string, b: string) =>
    earlier.get(a)?.has(b) === true || earlier.get(b)?.has(a) === true;
  for (const entry of newEntries) {
    const others = newEntries
      .filter((other) => other.tag !== entry.tag && !isOrdered(entry.tag, other.tag))
      .map((other) => ({ tag: other.tag, tasks: waveTasks.get(other.tag) ?? [] }));
    withWave(entry.tag, () => checkFileOverlaps(waveTasks.get(entry.tag) ?? [], others));
  }
}

/** Per tag the tags it comes after, transitively. `after` is acyclic (`checkOrder`). */
function earlierTags(entries: PlannedWave[]): Map<string, Set<string>> {
  const byTag = new Map(entries.map((entry) => [entry.tag, entry]));
  const earlier = new Map<string, Set<string>>();
  const collect = (tag: string): Set<string> => {
    const known = earlier.get(tag);
    if (known !== undefined) return known;
    const tags = new Set<string>();
    for (const before of byTag.get(tag)?.after ?? []) {
      tags.add(before);
      for (const further of collect(before)) tags.add(further);
    }
    earlier.set(tag, tags);
    return tags;
  };
  for (const entry of entries) collect(entry.tag);
  return earlier;
}

/** Runs `check`, prefixing a `FactoryError` it throws with the wave, its code kept. */
function withWave<T>(tag: string, check: () => T): T {
  try {
    return check();
  } catch (error) {
    if (!(error instanceof FactoryError)) throw error;
    throw new FactoryError(error.code, `execution plan: wave ${tag}: ${error.message}`);
  }
}
