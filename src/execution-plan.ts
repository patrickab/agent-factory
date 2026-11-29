/**
 * The execution plan: the plan's waves as entries, one JSON line per version in `<memoryStoreRoot()>/<store>/run/execution-plan.jsonl`,
 * oldest first; the last line is the execution plan. An entry is started once a wave of the plan carries its tag and never
 * changes again; a wave not started exists only as its entry. This module is the only reader and writer.
 */
import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { requireConventionalTitle } from "./commitmsg.ts";
import { mapPath } from "./repo-map.ts";
import { readPlanFile, type WrittenTask } from "./plan-file.ts";
import { memoryStoreRoot } from "./store.ts";
import { isTaskTag } from "./tasks.ts";
import { FactoryError, isRecord, readJsonl } from "./util.ts";
import { listWaves, type WaveFile, type WaveStage } from "./waves.ts";

/** Whether `path` is written as `map/<area>/<subject>`: `mapPath` would also take `docs/x.md` as `map/docs/x.md`. */
function isMapPath(path: string): boolean {
  try {
    return mapPath(path) === path;
  } catch {
    return false;
  }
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
  /** Keys of written tasks of the plan file placed in it, as they are. */
  tasks: string[];
  /** false: obvious work without an orchestrator, the wave is its written tasks. */
  orchestrated: boolean;
};
export type ExecutionPlan = {
  at: string;
  by: "planner" | "supervisor";
  waves: PlannedWave[];
};
/** An entry and where it stands. `state`: "planned" before its wave is declared, then the stage of the newest wave of the plan with its tag. `wave`: that wave's id. `waits`: its `after` tags whose wave is not merged. */
export type PlannedState = PlannedWave & {
  state: WaveStage | "planned";
  wave: string | null;
  waits: string[];
};

const executionPlanPath = (store: string) =>
  join(memoryStoreRoot(), store, "run", "execution-plan.jsonl");

const planWaves = async (store: string): Promise<WaveFile[]> =>
  (await listWaves()).filter((wave) => wave.declaration.plan === store);

/** The newest wave of the plan per tag. */
function newestWaveByTag(waves: WaveFile[]): Map<string, WaveFile> {
  return new Map(waves.map((wave) => [wave.declaration.tag, wave]));
}

export async function readExecutionPlan(
  store: string,
): Promise<ExecutionPlan | null> {
  const plan =
    (await readJsonl<ExecutionPlan>(executionPlanPath(store))).at(-1) ?? null;
  if (plan === null) return null;
  // Plans stored before the rename say `advised` for `orchestrated`.
  const waves = plan.waves.map((entry) => {
    const { advised, ...current }: PlannedWave & { advised?: boolean } = entry;
    const isStoredBeforeRename = advised !== undefined && !("orchestrated" in entry);
    return isStoredBeforeRename ? { ...current, orchestrated: advised } : entry;
  });
  return { ...plan, waves };
}

/** The entries of the last version with their state, in its order; [] without one. */
export async function plannedStates(store: string): Promise<PlannedState[]> {
  const plan = await readExecutionPlan(store);
  if (plan === null) return [];
  const newest = newestWaveByTag(await planWaves(store));
  return plan.waves.map((entry) => {
    const wave = newest.get(entry.tag);
    const waits = entry.after.filter(
      (tag) => newest.get(tag)?.fold.stage !== "merged",
    );
    return {
      ...entry,
      state: wave?.fold.stage ?? "planned",
      wave: wave?.declaration.id ?? null,
      waits,
    };
  });
}

/** `waves`: the waves not started, whole. Checks them and appends a version, unless it equals the last. */
export async function writeExecutionPlan(
  store: string,
  waves: unknown,
  by: ExecutionPlan["by"],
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
    ...checkShapes(waves, new Set(file.goals.map((goal) => goal.id)), waveTags),
  ];
  checkOrder(entries, started.length, waveTags);
  checkTasks(
    entries,
    file.goals.map((goal) => ({ id: goal.id, tasks: goal.tasks ?? [] })),
  );
  if (last !== null && Bun.deepEquals(last.waves, entries))
    return { plan: last, changed: false };
  const plan: ExecutionPlan = {
    at: new Date().toISOString(),
    by,
    waves: entries,
  };
  const path = executionPlanPath(store);
  await mkdir(dirname(path), { recursive: true });
  await appendFile(path, `${JSON.stringify(plan)}\n`);
  return { plan, changed: true };
}

/** The rules of each new entry on its own. `waveTags`: the tags the plan's waves carry. */
function checkShapes(
  input: unknown,
  goalIds: Set<string>,
  waveTags: Set<string>,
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
    if (
      !isStringList(entry.after) ||
      !isStringList(entry.reading) ||
      !isStringList(entry.tasks)
    )
      throw invalid("after, reading and tasks must be string arrays");
    const notMapPaths = entry.reading.filter((path) => !isMapPath(path));
    if (notMapPaths.length > 0)
      throw invalid(
        `reading paths must be map files map/<area>/<subject>: ${notMapPaths.join(", ")}`,
      );
    if (typeof entry.orchestrated !== "boolean")
      throw invalid("orchestrated must be a boolean");
    if (!entry.orchestrated && entry.tasks.length === 0)
      throw invalid("a wave without an orchestrator needs written tasks");
    const { title, goals, scope, after, reading, tasks, orchestrated } = entry;
    return { tag, title, goals, scope, after, reading, tasks, orchestrated };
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
    for (const key of entry.tasks) {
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
