/**
 * Declaring a wave (`declareWave`) and adding its tasks (`addWaveTasks`), with the checks of their params.
 * - `declareWave` declares a wave in full or not at all: a step that fails leaves no branch, no record, no task
 * - A plan's wave that gets a gate proof starts on its central branch synced with the plan's target
 * - A wave without `after` starts at once on a base proof (`gates-prove.ts`); one with `after` waits in the queue (`wave-queue.ts`)
 * - The plan's steps (`WavePlanSteps`) come from the caller in plan/ or actions/: plan/ lies above wave
 * - A declared wave records its `wave` run fact (contract run-facts) once it stands: it puts the wave into the covered
 *   waves; recording never fails the declaration
 * - A plan's wave stores its cross-repository `dependencies` (contract dependency-checkouts), fixed for its life; one
 *   declared without them gets its plan store's (`storeDependencies`)
 */
import { realpath, rm } from "node:fs/promises";
import { baseProof } from "./gates-prove.ts";
import { waveContracts } from "./contracts.ts";
import { cancelTask, findTask } from "./wave-task-steps.ts";
import { checkedOutBranch, git } from "../base/git.ts";
import { deleteTask, localBranchExists, type RunnerEnv, requireTarget } from "../task/launch.ts";
import { runCommand } from "../base/run.ts";
import { recordRunFact, storeText } from "../base/run-facts.ts";
import { requireModels } from "../base/models.ts";
import type { PlanState, StoredSettings, ThinkingLevel, WaveDeclaration, WaveDependency, WaveOverrides, WaveStage } from "../answers.ts";
import { loadSettings, registeredRepos, resolveSettings, roleModel, coderModels } from "../base/settings.ts";
import { requireConventionalTitle } from "../task/commitmsg.ts";
import { FactoryError, isRecord, nonEmpty, oneLine, short } from "../base/util.ts";
import { waveClosed, type NewWaveEvent, type WaveFold } from "./wave-record.ts";
import { appendWaveEvent, appendWaveEvents, createWave, findWave, listWaves, readWave, removeWave, planNameOf, pokeWaveRunner, stopWaveRunners, storeDependencies, waveDir, waveRecords } from "./wave-store.ts";
import { unreachableKeys, validateTaskSpecs, checkFileOverlaps, type TaskStates } from "./wave-tasks.ts";
import { lookWave, taskView, waveTaskViews } from "./wave-views.ts";
import { resolveAfter } from "./wave-queue.ts";
import { detachOrphanedBranch } from "./wave-cancel.ts";

/** The wave branch of `tag` on `target`: `<target>-<tag with "/" as "-">`. */
export function waveBranchName(target: string, tag: string): string {
  return `${target}-${tag.replaceAll("/", "-")}`;
}

/** Free an existing wave branch that only cancelled waves name, so `waves.start` may declare its tag again.
 *  An empty branch is deleted; one with commits the target lacks is renamed after the newest of those waves. */
async function freeCancelledWavesBranch(repo: string, branch: string, target: string, tag: string): Promise<void> {
  const holders = (await listWaves({ repo, scope: "all" })).filter(({ fold }) => fold.branch === branch);
  if (holders.length === 0 || holders.some(({ fold }) => fold.stage !== "cancelled")) {
    throw new FactoryError("refused", `${repo}: the wave branch ${branch} exists already (another wave of tag ${tag} on ${target}?)`);
  }
  await detachOrphanedBranch(repo, branch);
  const isEmpty = (await runCommand(["git", "merge-base", "--is-ancestor", branch, target], { cwd: repo })).exitCode === 0;
  const newest = holders.reduce((latest, wave) => (wave.fold.createdAt > latest.fold.createdAt ? wave : latest)).declaration.id;
  const command = isEmpty ? ["git", "branch", "-D", branch] : ["git", "branch", "-m", branch, `${branch}-${newest.slice(0, 8)}`];
  const freed = await runCommand(command, { cwd: repo });
  if (freed.exitCode !== 0) throw new FactoryError("failed", `${repo}: freeing the wave branch ${branch} failed: ${oneLine(freed.output)}`);
}

/**
 * The tasks the new `specs` replace (the orchestrator's `waves.add` with `replaces`), by the old key the new one: each old
 * one a task of the wave not done, which `waves.add` cancels. Throws a `FactoryError` `refused`.
 */
function replacements(specs: readonly unknown[], fold: WaveFold, states: TaskStates): Map<string, string> {
  const replacing = new Map<string, string>();
  for (const spec of specs) {
    if (!isRecord(spec) || spec.replaces === undefined) continue;
    const old = String(spec.replaces);
    if (!fold.tasks.some((task) => task.key === old) || states.get(old) === "done") throw new FactoryError("refused", `task ${String(spec.key)} replaces ${old}, which is no task of the wave that is not done`);
    replacing.set(old, String(spec.key));
  }
  return replacing;
}

/** A task's `after` with each replaced key swapped for its replacement. */
function retargetedAfter(task: WaveFold["tasks"][number], replacing: ReadonlyMap<string, string>): string[] {
  return (task.after ?? []).map((key) => replacing.get(key) ?? key);
}

/** The new task takes each replaced one's place in every `after`. */
function retargetEvents(fold: WaveFold, replacing: ReadonlyMap<string, string>): NewWaveEvent[] {
  const waiting = fold.tasks.filter((task) => (task.after ?? []).some((key) => replacing.has(key)));
  return waiting.map((task) => ({ kind: "update", key: task.key, after: retargetedAfter(task, replacing) }));
}

/** A `specifications` param: specification ids, duplicates dropped, order kept; undefined when not given. */
export function specificationIds(action: string, specifications: unknown): string[] | undefined {
  if (specifications === undefined) return undefined;
  const isIdList = Array.isArray(specifications) && specifications.every((id) => typeof id === "string");
  if (!isIdList) throw new FactoryError("invalid", `${action}: specifications must be an array of specification ids`);
  return [...new Set(specifications)];
}

/** What a wave is declared from: `waves.start`'s params, checked by its schema, its tag checked and its repo the primary checkout. */
export interface WaveInput {
  repo: string;
  tag: string;
  title: string;
  request?: string;
  tasks?: unknown[];
  goal?: string;
  specifications?: string[];
  thinking?: ThinkingLevel;
  plan?: string;
  after?: string[];
  contracts?: string[];
  /** A plan wave's cross-repository dependencies; absent: its plan store's. */
  dependencies?: WaveDependency[];
  overrides?: StoredSettings;
}

/** Who declares: `cwd` names the target of a wave without a plan (its checked-out branch). */
export type DeclareContext = { cwd: string | undefined; env: RunnerEnv | undefined; origin: string | undefined };

/** The plan steps of declaring or updating a plan's wave (`WAVE_PLAN_STEPS` in `plan-store.ts`), run where its checks reach them. */
export type WavePlanSteps = {
  /** Refuses `ids` the plan store `plan` has no specification of, naming `action`. */
  requireSpecifications: (action: string, plan: string, ids: readonly string[]) => Promise<void>;
  /** The plan of a store; null for a store without a plan log. */
  readPlan: (plan: string) => Promise<PlanState | null>;
  /** Brings the plan's target into its central branch; refuses on a conflict. */
  syncCentralBranch: (plan: PlanState) => Promise<void>;
};

/** Declares a wave (`waves.start`) and pokes its runner; answers its view. */
export async function declareWave(params: WaveInput, { cwd, env, origin }: DeclareContext, planSteps: WavePlanSteps) {
  const { tag } = params;
  const title = nonEmpty(params.title);
  const request = nonEmpty(params.request);
  if (title === undefined) throw new FactoryError("invalid", "waves.start needs a title that is not empty");
  requireConventionalTitle("waves.start: title", title);
  if (params.plan !== undefined && nonEmpty(params.plan) === undefined) throw new FactoryError("invalid", "waves.start: plan must not be empty");
  const goal = nonEmpty(params.goal);
  if (goal === undefined && request === undefined) throw new FactoryError("invalid", "waves.start needs a goal or a request (an instruction for the wave's reviewer) that is not empty");
  if (goal === undefined && params.tasks === undefined) throw new FactoryError("invalid", "waves.start needs tasks, a goal (its orchestrator writes the tasks) or both");
  if (goal !== undefined && params.plan === undefined) throw new FactoryError("invalid", "waves.start: a wave with a goal needs a plan");
  const specifications = specificationIds("waves.start", params.specifications);
  if (specifications !== undefined && params.plan === undefined) throw new FactoryError("invalid", "waves.start: specifications need a plan");
  const specs = params.tasks === undefined ? [] : validateTaskSpecs(params.tasks);
  if (specifications !== undefined && specifications.length > 0) await planSteps.requireSpecifications("waves.start", params.plan as string, specifications);
  const contracts = await waveContracts(params.plan, params.contracts);
  const dependencies = params.dependencies ?? (params.plan === undefined ? [] : await storeDependencies(params.plan));
  const { repo } = params;
  if (!(await registeredRepos()).includes(repo)) throw new FactoryError("not_found", `${repo} is not registered, add it with repos.add first`);
  const stored = await loadSettings(repo);
  // Resolved once, here: the wave's tasks, review and merge read only the declaration.
  // DECISION GATE: Wave rounds limit and models: factory, from repo settings over the caller's overrides, copied to the wave
  const { maxRounds, models, roles } = resolveSettings([stored, params.overrides ?? {}]);
  const overrides: WaveOverrides = { maxRounds, models, roles };
  const tiers = { models, roles };
  // DECISION GATE: Models a wave needs: factory, reviewer, a coder per task spec tier, an orchestrator only when the wave has a goal
  await requireModels({ reviewer: roleModel(tiers, "reviewer"), ...coderModels(tiers, specs), ...(goal === undefined ? {} : { orchestrator: roleModel(tiers, "orchestrator") }) });
  // A plan's wave reads its target from the plan alone, whatever the caller's cwd.
  const plan = params.plan === undefined ? null : await planSteps.readPlan(params.plan);
  const target = plan?.branch ?? (await checkedOutBranch(runCommand, cwd));
  await requireTarget(repo, target);
  const branch = waveBranchName(target, tag);
  if ((await runCommand(["git", "check-ref-format", "--branch", branch], { cwd: repo })).exitCode !== 0) {
    throw new FactoryError("invalid", `waves.start: ${branch} (target and tag) is no valid branch name`);
  }
  const after = resolveAfter(params.after, await listWaves({ repo }), { id: "", tag, target }, "waves.start");
  checkFileOverlaps(specs);
  // The tip proven below holds what landed on the plan's target meanwhile; a wave with after starts on its waves' merges.
  if (plan !== null && after.length === 0) await planSteps.syncCentralBranch(plan);
  // Last of the checks: freeing changes git state, so a refused start leaves it as it was.
  if (await localBranchExists(repo, branch)) await freeCancelledWavesBranch(repo, branch, target, tag);
  // A queued wave's branch moves to the target's tip when it starts (`startQueuedWave`); one without `after` starts at once, its tasks wait for the proof.
  const base = await git(runCommand, repo, ["rev-parse", "--verify", `refs/heads/${target}^{commit}`]);
  // A wave after others starts on a tip their merge produced: known green.
  const proofDependencies = params.plan === undefined ? null : { plan: planNameOf(params.plan), dependencies };
  const proof = after.length > 0 ? null : await baseProof(repo, target, base, origin ?? null, proofDependencies, env ?? process.env);
  await git(runCommand, repo, ["branch", branch, base]);
  const declaration: WaveDeclaration = {
    id: crypto.randomUUID(),
    repo,
    tag,
    plan: params.plan ?? null,
    title,
    ...(request === undefined ? {} : { request }),
    ...(goal === undefined ? {} : { goal }),
    ...(specifications === undefined || specifications.length === 0 ? {} : { specifications }),
    // DECISION GATE: Wave thinking level: the caller of waves.start (supervisor); stored on the declaration, absent = DEFAULT_THINKING
    ...(params.thinking === undefined ? {} : { thinking: params.thinking }),
    branch,
    target,
    base,
    ...(after.length > 0 ? { after } : {}),
    ...(proof === null ? {} : { proof }),
    ...(contracts === undefined ? {} : { contracts }),
    ...(dependencies.length > 0 ? { dependencies } : {}),
    origin: origin ?? null,
    createdAt: new Date().toISOString(),
    overrides,
  };
  // Declared in full or not at all: a step that fails leaves no branch, no record (and no task a runner started).
  try {
    await createWave(declaration);
    if (specs.length > 0) await appendWaveEvent(declaration.id, { kind: "tasks", tasks: specs });
    await pokeWaveRunner(declaration.id, env);
  } catch (error) {
    await undoWaveStart(declaration).catch(() => undefined);
    throw error;
  }
  await recordWaveFact(declaration);
  return { wave: (await lookWave(declaration.id)).view };
}

/** Adds `tasks` (`waves.add`'s, unchecked specs) to the wave `waveId` names and pokes its runner; answers its view. */
export async function addWaveTasks(waveId: string, tasks: unknown[], env: RunnerEnv | undefined) {
  const file = await findWave(waveId);
  const { id } = file.declaration;
  // Task states only move on: pending tasks that can never start now never will (a cancel is final).
  const current = file.fold;
  const { states } = await waveTaskViews(current);
  // The models list is read before the log lock; the specs are checked again under it. `waves.start` checked the
  // default coder tier; only a task naming its tier can bring a model the wave has not checked.
  const tieredSpecs = validateTaskSpecs(tasks, current.tasks).filter((spec) => spec.model !== undefined);
  if (tieredSpecs.length > 0) await requireModels(coderModels(resolveSettings([file.declaration.overrides]), tieredSpecs));
  let replaced: string[] = [];
  // Checked and appended under the log lock: a runner's stage change after it loses, never the added tasks.
  await appendWaveEvents(id, (fold) => {
    if (waveClosed(fold.stage)) throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage}, it takes no more tasks`);
    const added = validateTaskSpecs(tasks, fold.tasks);
    const replacing = replacements(tasks, fold, states);
    // Done and cancelled tasks change no file any more; a replaced one is cancelled below.
    const isOpen = (task: WaveFold["tasks"][number]) => !replacing.has(task.key) && !task.dropped && states.get(task.key) !== "done" && states.get(task.key) !== "cancelled";
    // The retarget events rewrite `after` the same way, so the check sees the order as it will stand.
    const retargeted = (task: WaveFold["tasks"][number]) => ({ ...task, after: retargetedAfter(task, replacing) });
    checkFileOverlaps([...fold.tasks.filter(isOpen).map(retargeted), ...added]);
    // The supervisor acts on a wave whose pending tasks can never start: they leave it (count as cancelled).
    // A replaced task that never started is dropped with them; one that started is cancelled after the append.
    replaced = [...replacing.keys()];
    const replacedPending = fold.tasks.filter((task) => replacing.has(task.key) && !task.started).map((task) => task.key);
    const dropped = [...unreachableKeys(fold, states), ...replacedPending];
    const events: NewWaveEvent[] = [{ kind: "tasks", tasks: added, ...(dropped.length > 0 ? { dropped } : {}) }, ...retargetEvents(fold, replacing)];
    // A wave that never started (queued, or blocked at its start) waits for its waves again.
    const builds: WaveStage = fold.started ? "building" : "queued";
    // The orchestrator's `waves.add` leaves the wave orchestrating: it builds once the orchestrator is done.
    if (fold.stage !== builds && fold.stage !== "orchestrating") events.push({ kind: "stage", stage: builds, reason: null });
    return events;
  });
  // After the append: the new task stands before the old one goes, so a failed cancel leaves no gap.
  const startedReplaced = (await readWave(id)).fold.tasks.filter((task) => replaced.includes(task.key) && task.started);
  for (const task of startedReplaced) {
    const record = await findTask(task.id);
    if ((await taskView(record)).state === "cancelled") continue;
    await cancelTask(record, env);
  }
  await pokeWaveRunner(id, env);
  return { wave: (await lookWave(id)).view };
}

const FACTORY_YAML_MAX_CHARS = 1_000_000;

/** Records the declared wave's `wave` fact: its settings are the factory.yaml text at its base, stored once by hash. */
async function recordWaveFact({ id, plan, repo, base, createdAt }: WaveDeclaration): Promise<void> {
  const factoryYaml = await runCommand(["git", "show", `${base}:factory.yaml`], { cwd: repo, maxStdoutChars: FACTORY_YAML_MAX_CHARS });
  const factoryYamlHash = factoryYaml.exitCode === 0 ? await storeText(factoryYaml.stdout) : null;
  await recordRunFact({ fact: "wave", at: createdAt, wave: id, plan, repo, base, factoryYaml: factoryYamlHash });
}

/** Undoes a `waves.start` that failed midway: its runner, any task it started, its home, its record and its branch. */
async function undoWaveStart(declaration: WaveDeclaration): Promise<void> {
  await stopWaveRunners(declaration.id).catch(() => undefined);
  for (const record of await waveRecords(declaration.id)) await deleteTask(record).catch(() => undefined);
  await rm(await realpath(waveDir(declaration.id)), { recursive: true, force: true }).catch(() => undefined);
  await removeWave(declaration.id);
  await runCommand(["git", "branch", "-D", declaration.branch], { cwd: declaration.repo });
}
