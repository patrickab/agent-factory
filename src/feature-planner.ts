/**
 * From the execution plan (`execution-plan.ts`) to waves: an entry gets its wave when every wave it comes after has
 * merged its tasks, or is declared and provides a contract it consumes (`declarePlanned`), through `waves.start` called directly.
 * `plans.arrange` is the supervisor's write of the execution plan; a wave's runner advances the plan on every step of a merging or final wave and lands it only
 * once settled.
 * Its notices tell a turn's origin how the turn ended: the execution plan, or why it planned nothing.
 */
import { join } from "node:path";
import { architectPending, architectWaveContracts } from "./architect.ts";
import { card, notice, type FactoryCard } from "./cards.ts";
import { nonEmpty } from "./core-shared.ts";
import { WAVE_START_HANDLERS } from "./wave-start.ts";
import { type PlannerView } from "./plan-views.ts";
import type { Notice } from "./notify.ts";
import { plannedStates, plannedTaskKey, writeExecutionPlan, type ExecutionPlan, type PlannedState, type PlannedTask, type PlannedWave } from "./execution-plan.ts";
import { feature, spec, type Handlers, type Schema } from "./feature.ts";
import { readPlan, type Plan } from "./feature-plans.ts";
import { sendScout, waitForScout } from "./core-scouts.ts";
import { git } from "./git.ts";
import { mapStore, readMap } from "./repo-map.ts";
import { runCommand } from "./run.ts";
import { withLock } from "./lock.ts";
import { PLAN_HANDLERS } from "./core-plan.ts";
import { readExecutionPlan } from "./execution-plan.ts";
import { flushPlanFile, goalMarkdown, pendingChanges, readPlanFile, type PlanFile, type WrittenTask } from "./plan-file.ts";
import { plannerDue, readPlannerLog, startPlanner } from "./planner.ts";
import { factoryHome, WAVE_TIERS } from "./settings.ts";
import { TASK_BODY_PROPERTIES, TASK_ROLES } from "./task-shape.ts";
import type { RunnerEnv } from "./spawn.ts";
import { errorText, FactoryError } from "./util.ts";
import { listWaves, THINKING_LEVELS, waveFinal } from "./waves.ts";

type PlanContext = { origin?: string; env?: RunnerEnv };
type Declared = { declared: string[]; failed: { tag: string; error: string }[] };
type ArrangeResult = { store: string; at: string | null; by: ExecutionPlan["by"] | null; waves: PlannedState[]; changed: boolean; planner: boolean } & Declared;

const STRINGS: Schema = { type: "array", items: { type: "string" } };

/** A task written into the execution plan: the fields of the orchestrator's `add_task`, without `replaces`. */
const PLANNED_TASK: Schema = {
  type: "object",
  required: ["key", "title", "change", "files", "tests"],
  properties: {
    key: { type: "string", description: "Unique in the wave (A-Z a-z 0-9 . _ -)" },
    title: { type: "string", description: "A conventional commit title" },
    change: TASK_BODY_PROPERTIES.change,
    contracts: TASK_BODY_PROPERTIES.contracts,
    facts: TASK_BODY_PROPERTIES.facts,
    tests: TASK_BODY_PROPERTIES.tests,
    files: { ...STRINGS, description: "The repository paths it changes (a directory ends in /)" },
    after: { ...STRINGS, description: "Keys of the wave's tasks it waits for, written tasks or tasks written here" },
    model: { type: "string", enum: [...WAVE_TIERS], description: "The coder's tier, one of the wave's roles.coder, default its last" },
    role: { type: "string", enum: [...TASK_ROLES], description: "documenter for documentation, prompts, skills and pure writing; coder (default) for code" },
  },
};

/** One entry of the execution plan: `plans.arrange` and the planner's tool take the same items. */
export const PLANNED_WAVE: Schema = {
  type: "object",
  required: ["tag", "title", "goals", "scope", "after", "reading", "tasks", "orchestrated"],
  properties: {
    tag: { type: "string", description: "The wave's tag, <milestone>/<wave>; unique in the plan" },
    title: { type: "string", description: "The wave's title: a conventional commit title" },
    goals: { ...STRINGS, description: "The goal ids of the plan file it serves, at least one" },
    scope: { type: "string", description: "What of its goals this wave builds, a few lines; the wave's goal text starts with it" },
    after: { ...STRINGS, description: "Tags of waves of the plan it comes after; []: it starts at once" },
    reading: { ...STRINGS, description: "Map files map/<area>/<subject> of the repository's map: the facts its orchestrator starts from" },
    tasks: {
      type: "array",
      items: { anyOf: [{ type: "string" }, PLANNED_TASK] },
      description:
        "Its tasks in order. A string: the key of a written task of the plan file (placed as it is) or of a task this entry already holds. An object: a task written here, only in a wave without an orchestrator",
    },
    orchestrated: { type: "boolean", description: "false: obvious work without an orchestrator, the wave is its tasks (written tasks by key and tasks written here); true: task keys only" },
    thinking: {
      type: "string",
      enum: [...THINKING_LEVELS],
      description: "The thinking level of the wave's orchestrator; absent: medium. high for a complex design, low for an easy one",
    },
  },
};

/** One wave the planner returns to its orchestrator in an emergency: `plan_done`'s `returns` items. */
export const WAVE_RETURN: Schema = {
  type: "object",
  required: ["wave", "requirement"],
  properties: {
    wave: { type: "string", description: "The tag of a started wave of the plan, not merged or cancelled" },
    requirement: { type: "string", minLength: 1, description: "The changed requirement, whole, as the wave's orchestrator must read it" },
  },
};

/** The goal text of an entry's wave. */
export function waveGoalText(entry: PlannedWave, file: PlanFile): string {
  const served = file.goals.filter((goal) => entry.goals.includes(goal.id));
  return [entry.scope, ...served.map(goalMarkdown)].join("\n\n");
}

/** The entry's tasks for `waves.start`, in order: a key as the plan file's written task, a planned task as it is. */
function waveTasks(entry: PlannedWave, file: PlanFile): (WrittenTask | PlannedTask)[] {
  const byKey = new Map(file.goals.flatMap((goal) => goal.tasks ?? []).map((task) => [task.key, task]));
  return entry.tasks.flatMap((task) => (typeof task === "string" ? (byKey.get(task) ?? []) : [task]));
}

/**
 * Rewrites the map facts the plan's branch made stale, at a milestone's end: one scout per map file with a stale fact
 * citing a file the branch changed since it left its target, all sent at once and awaited. Answers the changed files.
 * - A scout that failed or ran out of time leaves its facts marked stale; it does not fail the turn
 * - `env`: the planner runner's, without an agent slot held, so the scouts take slots of their own
 */
export async function rewriteStaleMap(plan: Plan, env: RunnerEnv): Promise<string[]> {
  const diff = await git(runCommand, plan.repo, ["diff", "--name-only", `${plan.target}...refs/heads/${plan.branch}`]);
  const changedFiles = diff.split("\n").filter((line) => line !== "");
  const isChanged = (path: string) => changedFiles.includes(path);
  const files = await readMap(mapStore(plan.repo), plan.worktree);
  const staleFiles = files.filter((file) => file.facts.some((fact) => fact.stale && fact.changed.some(isChanged)));
  const questions = [
    `The plan's branch changed ${changedFiles.join(", ")}.`,
    "Check each stale fact of the file against the code: replace it (map_write with its id) or retire it (map_retire).",
  ];
  const scouts = await Promise.all(
    staleFiles.map((file) =>
      sendScout(
        { caller: { kind: "plan", id: plan.store }, plan: plan.store, wave: null, dir: plan.worktree, concern: `rewrite the stale facts of ${file.path}`, questions, writes: [file.path] },
        env,
      ),
    ),
  );
  await Promise.all(scouts.map((scout) => waitForScout(scout.dir)));
  return changedFiles;
}

// DECISION GATE: Whether a wave gets an orchestrator and its thinking: the planner's entry (`orchestrated`, `thinking`); a goal is set only when orchestrated
/**
 * Declares, in the plan's order and under the plan's advance lock, every entry whose remaining waits are merge-only:
 * declared waves providing a contract it consumes (passed as `mergeOnly`; it orchestrates at once, starts its tasks once they merged theirs and merges after them).
 * Repeats until a pass declares nothing new, so a provider declared in this call lets its consumer follow. Idempotent.
 */
export async function declarePlanned(store: string, context: PlanContext): Promise<Declared> {
  const lock = join(factoryHome(), "locks", `plan-advance-${store.replaceAll("/", "-")}`);
  return withLock(lock, `plan ${store} is being advanced`, Infinity, async () => {
    const result: Declared = { declared: [], failed: [] };
    if (await architectPending(store)) return result;
    const architectContracts = await architectWaveContracts(store);
    const tried = new Set<string>();
    for (;;) {
      const entries = await plannedStates(store);
      const hasWave = new Set(entries.filter((entry) => entry.state !== "planned" && entry.state !== "cancelled").map((entry) => entry.tag));
      const isMergeOnly = (entry: PlannedState, wait: string): boolean => {
        const consumes = architectContracts.get(entry.tag)?.consumes ?? [];
        const provides = architectContracts.get(wait)?.provides ?? [];
        return hasWave.has(wait) && provides.some((name) => consumes.includes(name));
      };
      const startable = entries.filter(
        (entry) => entry.state === "planned" && !tried.has(entry.tag) && entry.waits.every((wait) => isMergeOnly(entry, wait)),
      );
      if (startable.length === 0) return result;
      const pendingGoals = new Set((await pendingChanges(store)).map((change) => change.goal));
      const isStartingChangedGoal = startable.some((entry) => entry.goals.some((goal) => pendingGoals.has(goal)));
      if (isStartingChangedGoal) await flushPlanFile(store);
      const plan = await readPlan(store);
      const file = await readPlanFile(store);
      if (plan === undefined || file === null) return result;
      for (const entry of startable) {
        tried.add(entry.tag);
        const wave = architectContracts.get(entry.tag);
        const contracts = [...new Set([...(wave?.provides ?? []), ...(wave?.consumes ?? [])])];
        const goalText = waveGoalText(entry, file);
        const tasks = waveTasks(entry, file);
        const params = {
          repo: plan.repo,
          tag: entry.tag,
          title: entry.title,
          plan: store,
          goals: entry.goals,
          after: entry.after,
          ...(entry.waits.length > 0 ? { mergeOnly: entry.waits } : {}),
          request: goalText,
          ...(entry.orchestrated ? { goal: goalText } : {}),
          ...(tasks.length > 0 ? { tasks } : {}),
          ...(entry.thinking === undefined ? {} : { thinking: entry.thinking }),
          ...(contracts.length > 0 ? { contracts } : {}),
        };
        try {
          await WAVE_START_HANDLERS["waves.start"](params, { cwd: plan.repo, signal: undefined, env: context.env, origin: context.origin });
          result.declared.push(entry.tag);
        } catch (error) {
          result.failed.push({ tag: entry.tag, error: errorText(error) });
        }
      }
    }
  });
}

/** What the plan needs now, from state: `declarePlanned`, then the planner's turn when one is due. */
export async function advancePlan(store: string, context: PlanContext): Promise<Declared> {
  const declared = await declarePlanned(store, context);
  if ((await plannerDue(store)) !== null) await startPlanner(store, context);
  return declared;
}

const CHANGED_REQUIREMENT_HEADING = "\n\n### Changed requirement (replaces what contradicts it above)\n\n";

/** The planner's emergency: returns each started wave to its orchestrator with a changed requirement; answers the tags. */
export async function returnWaves(store: string, returns: { wave: string; requirement: string }[], context: PlanContext): Promise<string[]> {
  const plan = await readPlan(store);
  if (plan === undefined) throw new FactoryError("not_found", `returnWaves: ${store} is no plan store`);
  const waves = (await listWaves(plan.repo)).filter((wave) => wave.declaration.plan === store && !waveFinal(wave.fold.stage));
  for (const { wave: tag, requirement } of returns) {
    const wave = waves.findLast((candidate) => candidate.declaration.tag === tag);
    if (wave === undefined) throw new FactoryError("invalid", `the plan has no started wave ${tag} that is not merged or cancelled: plan the requirement as a follow-up wave`);
    const section = CHANGED_REQUIREMENT_HEADING + requirement;
    const held = wave.fold.goal ?? "";
    if (held.endsWith(section)) continue;
    const goal = held + section;
    await PLAN_HANDLERS["waves.update"]({ id: wave.declaration.id, goal, request: goal }, { cwd: plan.repo, signal: undefined, env: context.env, origin: context.origin });
  }
  return returns.map((item) => item.wave);
}

/** Whether nothing of the plan is left to do but landing it. */
export async function planSettled(store: string): Promise<boolean> {
  if ((await readPlanFile(store)) === null) return true;
  const lastEnd = (await readPlannerLog(store)).findLast((event) => event.kind === "turn" || event.kind === "end");
  const isLastTurnDone = lastEnd === undefined || (lastEnd.kind === "end" && lastEnd.state === "done");
  if (!isLastTurnDone || (await plannerDue(store)) !== null || (await architectPending(store))) return false;
  return (await plannedStates(store)).every((entry) => entry.state !== "planned");
}

async function arrange(params: Record<string, unknown>, { env, origin }: PlanContext): Promise<ArrangeResult> {
  const store = nonEmpty(params.plan);
  if (store === undefined || (await readPlan(store)) === undefined) throw new FactoryError("not_found", `plans.arrange: ${store ?? "(none)"} is no plan store; give the store plans.start answered`);
  if (params.waves === undefined) return askPlanner(store, { env, origin });
  const { plan, changed } = await writeExecutionPlan(store, params.waves, "supervisor", false);
  const declared = await advancePlan(store, { env, origin });
  return { store, at: plan.at, by: plan.by, waves: await plannedStates(store), changed, ...declared, planner: false };
}

/** `plans.arrange` without waves: the planner takes a turn now. */
async function askPlanner(store: string, context: PlanContext): Promise<ArrangeResult> {
  if ((await readPlanFile(store)) === null) throw new FactoryError("invalid", `plans.arrange: the plan ${store} has no plan file; write it with plans.write first`);
  if (!(await startPlanner(store, context, true))) throw new FactoryError("refused", `plans.arrange: the planner of ${store} is taking a turn; it looks again for what is due when it ends`);
  const plan = await readExecutionPlan(store);
  return { store, at: plan?.at ?? null, by: plan?.by ?? null, waves: await plannedStates(store), changed: false, declared: [], failed: [], planner: true };
}

/** What the notifier's look hands to the notices: a planner and the entries of its plan with their state. */
export type PlannerNoticeItem = { planner: PlannerView; planned: PlannedState[] };

export async function plannerNoticeItems(planners: readonly PlannerView[]): Promise<PlannerNoticeItem[]> {
  return Promise.all(planners.map(async (planner) => ({ planner, planned: await plannedStates(planner.plan) })));
}

/** The notice of the planner's latest turn once it ended: quiet with the waves not started, else attention with why. */
function plannerNotice({ planner, planned }: PlannerNoticeItem): Notice | null {
  const turn = planner.turns.at(-1)!;
  if (turn.origin === null || turn.state === "running") return null;
  const key = `planner:${planner.plan}:${turn.id}`;
  const isPlanned = turn.state === "done" && turn.undeclared.length === 0;
  if (isPlanned) {
    const title = `planner of ${planner.plan}: execution plan`;
    const rows = planned.filter((entry) => entry.state === "planned").map(plannedRow);
    return notice(key, turn.origin, title, () => card("action", "quiet", title, { rows: rows.length === 0 ? [{ label: "waves", text: "none left to start" }] : rows }));
  }
  const title = `planner of ${planner.plan}: turn ${turn.state === "done" ? "could not declare every wave" : turn.state}`;
  const why = turn.error ?? (turn.state === "interrupted" ? "its runner ended without finishing the turn" : "");
  const rows = [...turn.undeclared.map((entry) => ({ label: entry.tag, text: `not declared: ${entry.error}` })), { label: "next", text: "plans.arrange" }];
  return { ...notice(key, turn.origin, title, () => card("action", "attention", title, { text: why, rows })), needsAnswer: true };
}

function plannedRow(entry: PlannedState) {
  const row = entryRow(entry);
  const scopeHead = entry.scope.split("\n")[0];
  return { label: row.label, text: `${row.text}; ${scopeHead}` };
}

function entryRow(entry: PlannedState) {
  const after = entry.after.length === 0 ? "" : `, after ${entry.after.join(", ")}`;
  const tasks = entry.tasks.length === 0 ? "" : `, tasks ${entry.tasks.map(plannedTaskKey).join(", ")}`;
  const tasksOnly = entry.orchestrated ? "" : ", tasks only";
  const thinking = entry.thinking === undefined ? "" : `, thinking ${entry.thinking}`;
  return { label: entry.tag, text: `${entry.title}; goals ${entry.goals.join(", ")}${after}${tasks}${tasksOnly}${thinking}` };
}

export const PLANNER = feature({
  name: "planner",
  actions: {
    "plans.arrange": spec(
      "Set the order and grouping of the plan's waves not started. Without waves the planner takes a turn now (refused while it takes one; invalid without a plan file). With waves: they replace every entry of the execution plan that has no wave yet (a started wave is kept and never named). An entry without an orchestrator may hold tasks written here (with change and tests) beside written-task keys; a string keeps a task the entry already holds. The factory declares an entry's wave once every wave it comes after is merged; entries that wait for nothing are declared now. Invalid when an entry breaks a rule (unknown goal or task, a task placed twice or nowhere, a cycle, a started tag); nothing changes then. Answers {store, at, by, waves (the execution plan with each entry's state, wave and waits), changed, declared (tags), failed {tag, error}[], planner}",
      {
        plan: { type: "string", description: "The plan's store, as plans.start answered" },
        waves: { type: "array", items: PLANNED_WAVE, description: "The waves not started, in order, whole; absent: the planner plans them" },
      },
      ["plan"],
      true,
      (_params, result: ArrangeResult) =>
        card("action", result.failed.length > 0 ? "attention" : "quiet", `arranged the waves of ${result.store}`, {
          rows: [
            ...result.waves.filter((entry) => entry.state === "planned").map(entryRow),
            ...result.failed.map((failure) => ({ label: failure.tag, text: `not declared: ${failure.error}` })),
          ],
        }),
    ),
  },
  get handlers(): Handlers {
    return { "plans.arrange": arrange };
  },
  notices: (items) => (items as readonly PlannerNoticeItem[]).flatMap((item) => plannerNotice(item) ?? []),
  toolBlurb: '"plans.arrange" sets the order and grouping of a plan\'s waves not started; the factory declares each when the waves it comes after are merged.',
});
