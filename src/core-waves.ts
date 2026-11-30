/**
 * The core's wave actions (`waves.*`), the wave as clients see it, and what the wave's runner, the plugin and the
 * notifier ask of the core about waves.
 * - A stage change is a compare-and-append on the log (`waves.ts`), then a poke; `WaveView.actions` holds the same
 *   predicates
 * - `waves.start` declares a wave in full or not at all: a step that fails leaves no branch, no record, no task
 */
import { agentTable, factoryTree, type PendingPlan, type PlannedRow } from "./view-rows.ts";
import { plannedStates, readExecutionPlan } from "./execution-plan.ts";
import { existsSync } from "node:fs";
import { readdir, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { ORCHESTRATOR_TURN_LOCK, orchestratorHome, turnSubject } from "./orchestrator.ts";
import { sessionEntries } from "./runner.ts";
import { baseProof, proofNeedsAttention, proofRests, proofView } from "./gates-prove.ts";
import { waveContracts } from "./core-contracts.ts";
import { withContractsLock } from "./contracts.ts";
import { planBranch, readPlan } from "./feature-plans.ts";
import { plannersRoot, plannerDir, plannerLockPath, readPlannerLog, type PlannerCause, type PlannerTurnState } from "./planner.ts";
import { launchSpec } from "./core-plan.ts";
import { byId, nonEmpty, oneLine, primaryOf, tagParam, type Handler } from "./core-shared.ts";
import { coderModels } from "./core-settings.ts";
import { approveRestingTask, cancelTask, droppedWork, findTask, refusal, retryRestingTask, sessionSummary, taskLook, taskView, withTaskLock, type ReviewTotal, type SessionSummary, type TaskView } from "./core-tasks.ts";
import { dropPackageSnapshots, git, mergeTrees, taskBase, worktreeChanges } from "./git.ts";
import { deleteTask, launchTask, localBranchExists, type RunnerEnv, stackCommit, targetOf, worktreePath } from "./launch.ts";
import { runCommand } from "./run.ts";
import { requireModels } from "./models.ts";
import { BASE_RED } from "./pipeline.ts";
import { checkSettings, loadSettings, registeredRepos, resolveSettings, roleModel, type ModelRole, type Tier, type StoredSettings } from "./settings.ts";
import { CONFLICT_TASKS, isFinal, messageText, minorFindings, type MinorFinding, type Spent, type State } from "./state.ts";
import { listTasks, sessionTask, tagInGroup, tasksById, writeTask, type TaskRecord } from "./tasks.ts";
import { requireConventionalTitle } from "./commitmsg.ts";
import { taskMarkdown, testFiles } from "./task-shape.ts";
import { addUsage, cacheHitRate, cents, errorText, FactoryError, isBusy, isRecord, piUsage, short, type Usage } from "./util.ts";
import {
  appendWaveEvent,
  appendWaveEvents,
  createWave,
  listWaves,
  readWave,
  removeWave,
  waveRests,
  waveAttention,
  waveFinal,
  waveTasksMerged,
  waveClosed,
  passedReview,
  stackOf,
  startableKeys,
  startsTasks,
  stuckKeys,
  unreachableKeys,
  validateTaskSpecs,
  checkFileOverlaps,
  fileHolders,
  waveCounts,
  waveTaskState,
  waveTime,
  activeStages,
  isThinkingLevel,
  type NewWaveEvent,
  type ScoutRow,
  type WaveEvent,
  type WaveConflict,
  type WaveDeclaration,
  type WaveFile,
  type TaskStates,
  type WaveFold,
  type WaveOverrides,
  type WaveReason,
  type WaveStage,
  type WaveTaskEntry,
  type WaveView,
} from "./waves.ts";
import { liveWaveRunners, lockWave, pokeWave, stopWaveRunners, waveDir, waveLockPath, waveReviewsDir } from "./wave-poke.ts";
import { lastReviewerWrite, reviewerSession } from "./review.ts";
import { lockHeld, unlockFile } from "./lock.ts";
import { cancelScouts, scoutDirs, scoutUsage, scoutView, type ScoutCaller, type ScoutView } from "./scouts.ts";
import { waveFeedback } from "./feedback.ts";
import { slotWaitingFor } from "./test-slots.ts";
import { pendingChanges, requireGoals } from "./plan-file.ts";

export type WaveActionName = "waves.add" | "waves.retry" | "waves.approve" | "waves.cancel" | "waves.remove";

/** `waves.remove` removes a done task with its wave: it refuses only a running task or one waiting for its answer. */
function requireRemovable(view: TaskView): void {
  const refused = refusal(view, "tasks.remove", null);
  if (refused !== null) throw refused;
}

/** The wave branch of `tag` on `target`: `<target>-<tag with "/" as "-">`. */
export function waveBranchName(target: string, tag: string): string {
  return `${target}-${tag.replaceAll("/", "-")}`;
}

/** The wave's review worktree (`wave-runner.ts`): one per wave, next to the tasks' worktrees. */
export function waveReviewWorktree(declaration: Pick<WaveDeclaration, "id" | "repo">): string {
  return worktreePath(declaration.repo, `wave-${short(declaration.id)}-review`);
}

/**
 * The wave of the task in the Pi session `sessionId` (null: none) and why the task's merge must not land now
 * (`mergeRefusal`, null when it may; invariant 2): a task of a wave whose review began (`reviewBegan`) would bring commits onto the wave's branch that
 * its gates and reviewer never saw, or that are lost once it merged. The plugin asks right before a task merges, so
 * no path (an action, a `/factory` command typed into the session, a resume) gets past it. A task outside a wave
 * merges as before. `testFiles`: the test files the wave's task names now, read at every call so a `tasks.update`
 * holds for the next round.
 */
export async function sessionWave(sessionId: string): Promise<{ id: string; mergeRefusal: string | null; testFiles: string[] } | null> {
  const record = await sessionTask(sessionId);
  if (record === undefined || record.wave === null) return null;
  const id = record.wave;
  let file: WaveFile;
  try {
    file = await readWave(id);
  } catch (error) {
    if (error instanceof FactoryError && error.code === "not_found") return { id, mergeRefusal: `its wave ${short(id)} is removed: nothing more reaches its branch`, testFiles: [] };
    throw error;
  }
  const { stage, branch, reviewBegan, tasks } = file.fold;
  const waveTask = tasks.find((task) => task.taskId === record.id || task.id === record.id);
  const files = waveTask === undefined ? [] : testFiles(waveTask);
  if (!reviewBegan) return { id, mergeRefusal: null, testFiles: files };
  return { id, mergeRefusal: `its wave ${short(id)} is ${stage}, its review began: nothing more reaches its branch ${branch} (the reviewed tree is what merges); give the work to the wave with waves.add`, testFiles: files };
}

/** Sets the title of the task in the Pi session `sessionId`: its record and, for a wave's task, the wave's `update` event. */
export async function retitleSessionTask(sessionId: string, title: string): Promise<void> {
  // Read and written under the contracts lock, as every change of a started task's record: no stamp or note is lost.
  const record = await withContractsLock(async () => {
    const found = await sessionTask(sessionId);
    if (found !== undefined) await writeTask({ ...found, title });
    return found;
  });
  if (record === undefined) return;
  if (record.wave === null) return;
  await appendWaveEvents(record.wave, (fold) => {
    const task = fold.tasks.find((candidate) => candidate.taskId === record.id);
    return task === undefined ? null : [{ kind: "update", key: task.key, title }];
  });
}

/** The wave whose id is `id` or starts with it. */
export async function findWave(id: unknown): Promise<WaveFile> {
  return byId(await listWaves(), (wave) => wave.declaration.id, id, "wave");
}

/** Pokes the wave's runner (`wave-poke.ts`); a runner that cannot start is `failed`. */
async function pokeWaveRunner(id: string, env?: RunnerEnv): Promise<void> {
  try {
    await pokeWave(id, env);
  } catch (error) {
    throw new FactoryError("failed", `wave ${short(id)}: its runner did not start (${oneLine(errorText(error))}); a later poke tries again`);
  }
}

/**
 * The views of the wave's started tasks by key, their unrounded usage, their coders' own usage and their wall time by state. A started task whose record is gone
 * (removed) counts as `cancelled`: it never finishes.
 */
export async function waveTaskViews(
  fold: WaveFold,
  read: ListingReads = {},
): Promise<{ states: TaskStates; views: Map<string, TaskView>; usages: Map<string, Usage | null>; ownUsages: Map<string, Usage | null>; spents: Map<string, Spent<State | "gates">["ms"]> }> {
  const records = read.records ?? await tasksById();
  const states = new Map<string, State | null>();
  const views = new Map<string, TaskView>();
  const usages = new Map<string, Usage | null>();
  const ownUsages = new Map<string, Usage | null>();
  const spents = new Map<string, Spent<State | "gates">["ms"]>();
  await Promise.all(
    fold.tasks.map(async (task) => {
      if (task.taskId === null) return;
      const record = records.get(task.taskId);
      if (record === undefined) {
        states.set(task.key, "cancelled");
        return;
      }
      const { view, usage, ownUsage, spent } = await taskLook(record, fold.stage);
      views.set(task.key, view);
      usages.set(task.key, usage);
      ownUsages.set(task.key, ownUsage);
      spents.set(task.key, spent);
      states.set(task.key, view.state);
    }),
  );
  return { states, views, usages, ownUsages, spents };
}

/** What a listing reads once for all its waves: every task record by id. */
type ListingReads = { records?: ReadonlyMap<string, TaskRecord> };

/**
 * A wave's view and the log it was folded from (a notice keys on it), its agents, when it left the queue and when it
 * reached its final stage. `orchestrator`: its session read once for the look, null before its first turn.
 */
export type WaveLook = { view: WaveView; events: WaveEvent[]; orchestratorUsage: Usage | null; orchestrator: WaveOrchestrator | null; agents: AgentRow[]; began: string | null; ended: string | null };

/** One agent of a wave or a plan as one row (contract views-data/agent-row). */
export interface AgentRow {
  /** `<type>:<id>`; id = the plan's store (planner), the wave's id (orchestrator, a wave's reviewer), the task's id (coder, the reviewer of a task outside a wave), the scout's id. */
  id: string;
  type: ModelRole;
  /** ISO time its first call began. */
  started: string;
  /** Its own wall time at work so far, ms. */
  time: number;
  tier: Tier;
  /** Its wave's tag; null for an agent outside a wave: a planner and its scouts, a task started outside a wave with its reviewer and scouts, a scout a Pi session sent itself. */
  wave: string | null;
  /** Its own model calls only, `cost` in dollars rounded to cents; null before its first call. */
  usage: Usage | null;
  /** The tokens its session holds now; null before a request. */
  context: number | null;
  /** `cacheHitRate(usage)`: cache reads over all input tokens, 0..1; null without input tokens. */
  cacheHit: number | null;
  /** Its state in its type's own words. */
  status: string;
  active: boolean;
  name: string;
  /** What it does now, or what it is for. One line. */
  description: string;
}

/** The usage fields of a row: `usage` with `cost` in dollars rounded to cents, `cacheHit` from the unrounded usage. */
function rowUsage(usage: Usage | null): Pick<AgentRow, "usage" | "cacheHit"> {
  return { usage: usage === null ? null : { ...usage, cost: cents(usage.cost) }, cacheHit: cacheHitRate(usage) };
}

function byStarted(rows: AgentRow[]): AgentRow[] {
  return rows.sort((a, b) => a.started.localeCompare(b.started));
}

/** Free an existing wave branch that only cancelled waves name, so `waves.start` may declare its tag again.
 *  An empty branch is deleted; one with commits the target lacks is renamed after the newest of those waves. */
async function freeCancelledWavesBranch(repo: string, branch: string, target: string, tag: string): Promise<void> {
  const holders = (await listWaves(repo)).filter(({ fold }) => fold.branch === branch);
  if (holders.length === 0 || holders.some(({ fold }) => fold.stage !== "cancelled")) {
    throw new FactoryError("refused", `${repo}: the wave branch ${branch} exists already (another wave of tag ${tag} on ${target}?)`);
  }
  for (const { declaration } of holders) {
    const review = waveReviewWorktree(declaration);
    if (!existsSync(review)) continue;
    await dropPackageSnapshots(runCommand, review);
    const removed = await runCommand(["git", "worktree", "remove", review], { cwd: repo });
    if (removed.exitCode !== 0) {
      throw new FactoryError("refused", `${repo}: the cancelled wave ${short(declaration.id)} keeps its review worktree ${review} (${oneLine(removed.output)}), give waves.remove of it force: true first`);
    }
  }
  const isEmpty = (await runCommand(["git", "merge-base", "--is-ancestor", branch, target], { cwd: repo })).exitCode === 0;
  const newest = holders.reduce((latest, wave) => (wave.fold.createdAt > latest.fold.createdAt ? wave : latest)).declaration.id;
  const command = isEmpty ? ["git", "branch", "-D", branch] : ["git", "branch", "-m", branch, `${branch}-${newest.slice(0, 8)}`];
  const freed = await runCommand(command, { cwd: repo });
  if (freed.exitCode !== 0) throw new FactoryError("failed", `${repo}: freeing the wave branch ${branch} failed: ${oneLine(freed.output)}`);
}

/**
 * The waves among `files` not final that name the wave `id` in `after`, started or not: a merge or a passed review
 * pokes them, a cancel makes those not started never start, and the wave is not removed under them.
 */
function wavesAfter(id: string, files: readonly WaveFile[]): WaveFold[] {
  return files.map((file) => file.fold).filter((fold) => !waveFinal(fold.stage) && fold.after.includes(id));
}

/** The waves after `fold` that keep it from being removed: those not started, and every one while it is not merged. */
function removalBlockers(fold: WaveFold, files: readonly WaveFile[]): WaveFold[] {
  return wavesAfter(fold.id, files).filter((after) => !after.started || fold.stage !== "merged");
}

type AfterLook = { waiting: string[]; stackedOn: string[]; never: string | null };

/**
 * A queued wave that can start and that nothing starts: every wave it names is merged, its proof rests, and neither its
 * runner nor one of theirs lives (a merged wave's runner died before it poked). It counts as interrupted; `waves.retry`
 * pokes it. One it would stack on waits for that wave's runner, which pokes it (a stack that conflicts waits for the merge).
 */
async function queueStalled(fold: WaveFold, look: AfterLook, running: boolean): Promise<boolean> {
  const isWaiting = look.waiting.length > 0 || look.stackedOn.length > 0;
  if (fold.stage !== "queued" || running || look.never !== null || isWaiting) return false;
  for (const id of fold.after) if ((await liveWaveRunners(id)).length > 0) return false;
  return fold.proof === undefined || proofRests(await proofView(fold.proof));
}

/**
 * One walk over the waves `fold` names, in `after` order. `waiting`: those that keep a wave not started from starting
 * (not passed their review); `stackedOn`: those it would start on, or for a started wave its stack (not merged);
 * `never`: why it can never start or merge (a named wave cancelled, or removed before it started), else null. A
 * removed wave counts as merged for a started wave: the removal guard lets only a merged wave go under it. `all`: the
 * waves read already (else each is read).
 */
export async function afterLook(fold: WaveFold, all?: readonly WaveFile[]): Promise<AfterLook> {
  const waiting: string[] = [];
  const stackedOn: string[] = [];
  for (const id of fold.after) {
    const shown = short(id);
    let file = all?.find((candidate) => candidate.declaration.id === id);
    if (file === undefined) {
      try {
        file = await readWave(id);
      } catch (error) {
        if (!(error instanceof FactoryError && error.code === "not_found")) throw error;
        if (fold.started) continue;
        return { waiting, stackedOn, never: `it waits for wave ${shown}, which was removed: it can never start; waves.cancel or waves.remove it` };
      }
    }
    const named = file.fold;
    if (named.stage === "cancelled") {
      const never = fold.started
        ? `it is stacked on wave ${named.tag} (${shown}), which was cancelled: its branch holds that wave's change, which never merges`
        : `it waits for wave ${named.tag} (${shown}), which was cancelled: it can never start; waves.cancel or waves.remove it`;
      return { waiting, stackedOn, never };
    }
    if (named.stage === "merged") continue;
    if (fold.started || waveTasksMerged(named.stage)) stackedOn.push(id);
    else waiting.push(id);
  }
  return { waiting, stackedOn, never: null };
}

/** Records why the queued wave can never start (one `stage` event, still `queued`, once). True when it never can. */
async function recordNeverStart(fold: WaveFold): Promise<boolean> {
  const { never } = await afterLook(fold);
  if (never === null) return false;
  await appendWaveEvents(fold.id, (now) => (now.stage === "queued" && now.detail !== never ? [{ kind: "stage", stage: "queued", reason: null, detail: never }] : null));
  return true;
}

/**
 * The wave's runner on a queued wave: when every wave it names passed its review it starts (its branch moved to the
 * target's tip, or to a stack commit of the changes of the waves not merged yet, then a `start` event with that commit
 * as `base`), else it rests, recording why when it never can. Its branch holding commits of its own, or the move
 * failing: `blocked`. A stack that cannot be built (a conflict, a stacked branch gone) rests until the next poke.
 * Resolves with whether the wave moved on (look again).
 */
export async function startQueuedWave(id: string): Promise<boolean> {
  const { fold } = await readWave(id);
  if (fold.stage !== "queued") return true;
  if (await recordNeverStart(fold)) return false;
  const { waiting, stackedOn } = await afterLook(fold);
  if (waiting.length > 0) return false;
  const block = async (detail: string, reason: WaveReason = "infra") =>
    (await appendWaveEvents(id, (now) => (now.stage === "queued" ? [{ kind: "stage", stage: "blocked", reason, detail }] : null))) !== null;
  if (fold.proof !== undefined) {
    const proof = await proofView(fold.proof);
    if (!proofRests(proof)) return false;
    if (proofNeedsAttention(proof)) {
      const failure = proof.failing === null ? "was interrupted" : `failed at ${proof.failing.step}: ${proof.failing.tail}\n(full output: ${proof.failing.log})`;
      return block(`the gate proof ${short(proof.id)} of ${fold.target} ${failure}; fix the target, then waves.cancel and start the wave again`, "gates");
    }
  }
  const { repo, branch, target } = fold;
  let base: string;
  try {
    const tip = await git(runCommand, repo, ["rev-parse", "--verify", `refs/heads/${target}^{commit}`]);
    // Still empty: its tip is its base (a stacked start's commit) or on the target.
    const isAtBase = (await git(runCommand, repo, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`])) === fold.base;
    const isOnTarget = isAtBase || (await runCommand(["git", "merge-base", "--is-ancestor", branch, tip], { cwd: repo })).exitCode === 0;
    if (!isOnTarget) throw new Error(`it holds commits ${target} lacks`);
    const stack = stackedOn.length === 0 ? tip : await waveStackCommit(repo, target, stackedOn);
    if (stack === null) return false;
    base = stack;
    await git(runCommand, repo, ["branch", "--force", branch, base]);
  } catch (error) {
    return block(`its branch ${branch} cannot start on ${target}: ${oneLine(errorText(error))}; waves.retry`);
  }
  await appendWaveEvents(id, (now) => (now.stage === "queued" ? [{ kind: "start", base }] : null));
  return true;
}

/** The stack commit on `target` of the changes of the waves `ids`, in order; null when they conflict or a branch is gone. */
async function waveStackCommit(repo: string, target: string, ids: readonly string[]): Promise<string | null> {
  const changes: { base: string; tree: string }[] = [];
  for (const stackedId of ids) {
    const stacked = (await readWave(stackedId)).fold;
    const read = await runCommand(["git", "rev-parse", "--verify", `refs/heads/${stacked.branch}^{commit}`], { cwd: repo });
    // A squash landing deletes the branch: the wave merges now, the next poke starts on the target.
    if (read.exitCode !== 0) return null;
    const tip = read.output.trim();
    const base = await taskBase(runCommand, repo, { mainBranch: stacked.target, baseSha: stacked.base }, tip);
    changes.push({ base, tree: await git(runCommand, repo, ["rev-parse", `${tip}^{tree}`]) });
  }
  return stackCommit(runCommand, repo, target, changes);
}

/**
 * Pokes every wave not final that names the wave `id`: a queued one whose last named wave this was starts. A poke
 * that fails is left to the next one (`waves.retry`); the error is returned for the runner's log.
 */
export async function pokeQueuedAfter(id: string, env?: RunnerEnv): Promise<string[]> {
  const failures: string[] = [];
  for (const fold of wavesAfter(id, await listWaves())) {
    await pokeWave(fold.id, env).catch((error: unknown) => failures.push(`wave ${short(fold.id)}: ${oneLine(errorText(error))}`));
  }
  return failures;
}

/**
 * The work of a wave whose stage is `cancelled` already: its scouts and tasks cancelled, a conflict task's move of its
 * branch undone. Resolves with what failed. It stops no runner: the wave's own runner calls it too.
 */
export async function cancelWaveWork(id: string, env?: RunnerEnv): Promise<string[]> {
  await cancelScouts({ kind: "wave", id });
  const failures: string[] = [];
  for (const record of await waveRecords(id)) {
    const view = await taskView(record);
    if (view.state !== null && isFinal(view.state)) continue;
    try {
      await cancelTask(record, env);
    } catch (error) {
      failures.push(`${short(record.id)}: ${oneLine(errorText(error))}`);
    }
  }
  // A conflict task that did not finish moved the wave's branch onto the target's tip: back to the wave's own commits.
  const { fold } = await readWave(id);
  try {
    const undone = await undoConflictBranch(fold, (await waveTaskViews(fold)).states);
    if (undone !== null && undone.includes("checked out")) failures.push(`its branch ${fold.branch}: ${undone}`);
  } catch (error) {
    failures.push(`its branch ${fold.branch}: ${oneLine(errorText(error))}`);
  }
  return failures;
}

/**
 * The wave `id` as clients see it: its fold, its tasks' states and usage, whether its runner lives. `all`: every wave,
 * read already (else they are read); `read`: a listing's shared reads.
 */
export async function lookWave(id: string, all?: readonly WaveFile[], read: ListingReads = {}): Promise<WaveLook> {
  // Liveness before the log: a runner writes its last stage before it exits, so the log read after a dead runner is its
  // last one. A copy read before, by a runner that wrote `merged` and exited since, would look interrupted.
  const runners = await liveWaveRunners(id);
  // A poke's lock before its runner has it counts too: the wave is starting, not interrupted.
  const held = runners.length > 0 || (await lockHeld(waveLockPath(id)));
  const file = await readWave(id);
  const full = file.fold;
  const { overrides: _overrides, base: _base, contracts: _contracts, conflicts: _conflicts, taskReviews: _taskReviews, fixes: _fixes, reviewBegan: _began, gatedCommit: _gated, started: _started, spent: _spent, ...fold } = full;
  const { states, views, usages, ownUsages, spents } = await waveTaskViews(full, read);
  const running = runners.length > 0;
  const waitingForSlot = await slotWaitingFor(runners);
  const waves = all ?? (await listWaves());
  const look = full.started || fold.stage === "queued" ? await afterLook(full, waves) : null;
  const stackedOn = full.started && !waveFinal(fold.stage) ? (look?.stackedOn ?? []) : [];
  const queue = fold.stage === "queued" ? look : null;
  const stuck = (fold.stage === "building" && stuckKeys(full, states).length > 0) || (queue !== null && queue.never !== null);
  const interrupted = (!waveRests(fold.stage) && !held && !stuck) || (queue !== null && (await queueStalled(full, queue, running)));
  let usage: Usage | null = null;
  const tasks = fold.tasks.map((task) => {
    usage = addUsage(usage, usages.get(task.key) ?? null);
    const state = waveTaskState(task, states);
    const isStacked = task.taskId !== null && state !== "done" && state !== "cancelled";
    return { key: task.key, title: task.title, after: task.after, stackedOn: isStacked ? stackOf(full, task.key, states) : [], model: task.model, taskId: task.taskId, sessionId: task.sessionId, state, interrupted: views.get(task.key)?.interrupted ?? false, usage: views.get(task.key)?.usage ?? null, context: views.get(task.key)?.context ?? null, time: Object.values(spents.get(task.key) ?? {}).reduce((total, ms) => total + ms, 0), id: task.taskId ?? task.id };
  });
  for (const review of fold.reviews) usage = addUsage(usage, review.usage);
  const minors: MinorFinding[] = [
    ...fold.tasks.flatMap((task) => (views.get(task.key)?.minors ?? []).map((minor) => ({ ...minor, task: task.key }))),
    ...fold.reviews.flatMap((review) => minorFindings(review.round, review.findings)),
  ];
  const notes = fold.tasks.flatMap((task) => (views.get(task.key)?.notes ?? []).map((note) => ({ ...note, task: task.key })));
  // The wave's own scouts (its reviewer's), then its tasks' (in their usage already).
  usage = addUsage(usage, await scoutUsage({ kind: "wave", id: fold.id }));
  const orchestrator = await readWaveOrchestrator(full);
  const orchestratorUsage = orchestrator?.summary.usage ?? null;
  usage = addUsage(usage, orchestratorUsage);
  const waveScoutReads = await readScouts({ kind: "wave", id: fold.id });
  const scouts = waveScoutReads.map(scoutRow);
  const scouting = scouts.some((scout) => scout.state === "running");
  const orchestrating = fold.stage === "orchestrating" && orchestrator?.subject === "orchestrating";
  const stages = activeStages({ stage: fold.stage, tasks: tasks.map((task) => task.state), scouting, orchestrating });
  // The predicates of the wave actions' own checks, as one list for clients.
  const allowed: Record<WaveActionName, boolean> = {
    "waves.add": !waveClosed(fold.stage),
    "waves.retry": fold.stage === "blocked" || interrupted,
    "waves.approve": fold.stage === "waiting_approve",
    "waves.cancel": !waveFinal(fold.stage),
    // `tasks.remove` of a task maybe only with force, as for the task itself; its done tasks go with the wave. Not
    // while a wave after it has not started, or is stacked on it unmerged.
    "waves.remove": !running && [...views.values()].every((view) => refusal(view, "tasks.remove", null) === null) && removalBlockers(full, waves).length === 0,
  };
  const actions = (Object.keys(allowed) as WaveActionName[]).filter((name) => allowed[name]);
  const reviews = fold.reviews.map((review) => ({ ...review, usage: { ...review.usage, cost: cents(review.usage.cost) } }));
  const total = usage === null ? null : { ...usage, cost: cents(usage.cost) };
  const attention = interrupted || stuck || waveAttention(fold.stage);
  const time = waveTime(full, [...spents.values()], interrupted, new Date().toISOString());
  const silentSince = running ? await reviewerSilentSince(full, [...views.values()]) : null;
  const view: WaveView = { ...fold, stackedOn, stages, scouts: scouting || fold.stage === "orchestrating" ? scouts : [], reviews, minors, notes, running, interrupted, stuck, attention, tasks, counts: waveCounts(full, states), usage: total, time, silentSince, actions, ...(waitingForSlot ? { waitingForSlot } : {}) };
  const agents = await waveAgents(full, view, { views, ownUsages, spents }, orchestrator, waveScoutReads);
  const began = full.started ? (file.events.find((event) => event.kind === "start")?.at ?? full.createdAt) : null;
  const ended = waveFinal(full.stage) ? full.spent.since : null;
  return { view, events: file.events, orchestratorUsage, orchestrator, agents, began, ended };
}

/** The agents of a wave by `started`: its orchestrator, its reviewer, the coder of each started task, every scout of the wave and its tasks. */
async function waveAgents(
  fold: WaveFold,
  view: WaveView,
  tasks: Pick<Awaited<ReturnType<typeof waveTaskViews>>, "views" | "ownUsages" | "spents">,
  orchestrator: WaveOrchestrator | null,
  waveScoutReads: ScoutRead[],
): Promise<AgentRow[]> {
  const roles = resolveSettings([fold.overrides], "").roles;
  const rows: AgentRow[] = [];
  if (orchestrator !== null) rows.push(orchestratorRow(view, orchestrator));
  const reviewerSessionPath = await reviewerSession(waveReviewsDir(fold.id), fold.id);
  if (reviewerSessionPath !== null) rows.push(reviewerRow(fold, view, tasks.views, await sessionSummary(reviewerSessionPath), roles.reviewer));
  const scoutReads = [...waveScoutReads];
  for (const task of fold.tasks) {
    const taskView = tasks.views.get(task.key);
    if (taskView === undefined) continue;
    const tier = task.model ?? roles.coder.at(-1)!;
    rows.push(coderRow(task.key, taskView, tasks.ownUsages.get(task.key) ?? null, tasks.spents.get(task.key)?.running ?? 0, tier, fold.tag));
    scoutReads.push(...(await readScouts({ kind: "task", id: taskView.id })));
  }
  rows.push(...scoutReads.map((scout) => scoutAgentRow(scout, roles.scout, fold.tag)));
  return byStarted(rows);
}

function orchestratorRow(view: WaveView, orchestrator: WaveOrchestrator): AgentRow {
  const { turns, summary, subject, tier } = orchestrator;
  const idle = waveFinal(view.stage) ? "done" : "idle";
  const status = subject === null ? idle : typeof subject === "object" ? "answering" : subject;
  const description = subject === null ? "idle" : typeof subject === "object" ? `answering ${subject.task}` : subject;
  return {
    id: `orchestrator:${view.id}`,
    type: "orchestrator",
    started: turns[0]?.began ?? summary.started ?? view.createdAt,
    time: turnsTime(turns),
    tier,
    wave: view.tag,
    ...rowUsage(summary.usage),
    context: summary.context,
    status,
    active: subject !== null,
    name: "orchestrator",
    description,
  };
}

/** The wave's reviewer: one session for its task reviews and its fit passes; its time the `wallMs` of each. */
function reviewerRow(fold: WaveFold, view: WaveView, taskViews: Map<string, TaskView>, summary: SessionSummary, tier: Tier): AgentRow {
  const active = view.silentSince !== null;
  const reviewedTask = fold.tasks.find((task) => {
    const taskView = taskViews.get(task.key);
    return taskView !== undefined && isAwaitingReviewer(fold, taskView);
  });
  const description = reviewedTask !== undefined ? `reviewing ${reviewedTask.key}` : fold.stage === "reviewing" ? "reviewing the wave" : "idle";
  const passes = [...fold.taskReviews, ...fold.reviews];
  return {
    id: `reviewer:${fold.id}`,
    type: "reviewer",
    started: summary.started ?? fold.createdAt,
    time: passes.reduce((total, pass) => total + pass.wallMs, 0),
    tier,
    wave: fold.tag,
    ...rowUsage(summary.usage),
    context: summary.context,
    status: active ? "reviewing" : waveFinal(fold.stage) ? "done" : "idle",
    active,
    name: "reviewer",
    description,
  };
}

/** A started task's coder, named by its key: its own usage (`ownUsage`) and its time in state `running` (`runningMs`). */
function coderRow(key: string, task: TaskView, ownUsage: Usage | null, runningMs: number, tier: Tier, wave: string | null): AgentRow {
  return {
    id: `coder:${task.id}`,
    type: "coder",
    started: task.createdAt,
    time: runningMs,
    tier,
    wave,
    ...rowUsage(ownUsage),
    context: task.context,
    status: task.interrupted ? "interrupted" : (task.state ?? "starting"),
    active: task.state === "running" && !task.interrupted,
    name: key,
    description: task.title,
  };
}

function scoutAgentRow({ view, context }: ScoutRead, tier: Tier, wave: string | null): AgentRow {
  const endedAt = view.endedAt ?? new Date().toISOString();
  return {
    id: `scout:${view.id}`,
    type: "scout",
    started: view.createdAt,
    time: view.runningSince === null ? 0 : Date.parse(endedAt) - Date.parse(view.runningSince),
    tier,
    wave,
    ...rowUsage(view.usage),
    context,
    status: view.interrupted ? "interrupted" : view.state,
    active: view.state === "running" && view.running,
    name: "scout",
    description: view.concern,
  };
}

/** The session file of the scout in `dir`, null before it started one. */
async function scoutSessionPath(dir: string): Promise<string | null> {
  const sessionDir = join(dir, "session");
  const name = (await readdir(sessionDir).catch(() => [] as string[])).find((entry) => entry.endsWith(".jsonl"));
  return name === undefined ? null : join(sessionDir, name);
}

/** A scout's view and the tokens its session holds now. */
type ScoutRead = { view: ScoutView; context: number | null };

/** The scouts started for `caller`, oldest first. */
async function readScouts(caller: ScoutCaller): Promise<ScoutRead[]> {
  const reads = (await scoutDirs(caller)).map(async (dir) => ({ view: await scoutView(dir), context: (await sessionSummary(await scoutSessionPath(dir))).context }));
  return (await Promise.all(reads)).sort((a, b) => a.view.createdAt.localeCompare(b.view.createdAt));
}

function scoutRow({ view, context }: ScoutRead): ScoutRow {
  return { id: view.id, concern: view.concern, state: view.interrupted ? "interrupted" : view.state, usage: view.usage, context };
}

/** One turn of the orchestrator's session: the prompt that began it, its tool calls, its last answer, its usage, when it began and last wrote. */
type OrchestratorTurn = { prompt: string; calls: { name: string; arguments: Record<string, unknown> }[]; answer: string; usage: Usage | null; began: string; last: string };

function orchestratorTurns(entries: Record<string, unknown>[]): OrchestratorTurn[] {
  const turns: OrchestratorTurn[] = [];
  for (const entry of entries) {
    if (entry.type !== "message" || !isRecord(entry.message)) continue;
    const message = entry.message;
    const at = String(entry.timestamp);
    if (message.role === "user") turns.push({ prompt: messageText(message), calls: [], answer: "", usage: null, began: at, last: at });
    const turn = turns.at(-1);
    if (turn === undefined || message.role !== "assistant") continue;
    turn.last = at;
    turn.usage = addUsage(turn.usage, piUsage(message.usage));
    const text = messageText(message).trim();
    if (text !== "") turn.answer = text;
    const parts = Array.isArray(message.content) ? message.content : [];
    for (const part of parts) if (isRecord(part) && part.type === "toolCall") turn.calls.push({ name: String(part.name), arguments: isRecord(part.arguments) ? part.arguments : {} });
  }
  return turns;
}

/** A wave's orchestrator session as read once per look: its turns, its summary, its running turn's subject, its tier. */
type WaveOrchestrator = { turns: OrchestratorTurn[]; summary: SessionSummary; subject: ReturnType<typeof turnSubject>; tier: Tier };

/** The orchestrator of `wave`, null before its first turn. */
async function readWaveOrchestrator(wave: WaveDeclaration): Promise<WaveOrchestrator | null> {
  const { dir, sessionId } = orchestratorHome(wave.id);
  const sessionPath = await reviewerSession(dir, sessionId);
  if (sessionPath === null) return null;
  const turns = orchestratorTurns(await sessionEntries(sessionPath));
  return { turns, summary: await sessionSummary(sessionPath), subject: await runningTurnSubject(dir, turns), tier: await orchestratorTier(wave) };
}

function turnsTime(turns: OrchestratorTurn[]): number {
  return turns.reduce((total, turn) => total + Date.parse(turn.last) - Date.parse(turn.began), 0);
}

/** The running turn's subject (`turnSubject`) of the orchestrator in `dir`, null while none runs; `turns`: its session's. */
async function runningTurnSubject(dir: string, turns: OrchestratorTurn[]): Promise<ReturnType<typeof turnSubject>> {
  if (!(await lockHeld(join(dir, ORCHESTRATOR_TURN_LOCK)))) return null;
  const turn = turns.at(-1);
  return turn === undefined ? null : turnSubject(turn.prompt);
}

/**
 * A wave's orchestrator as clients see it: a row under its wave's row, and as its detail what it wrote, in order of
 * writing. `context`: the tokens its session holds now.
 */
export interface OrchestratorView {
  /** The wave it orchestrates: id, tag, plan store. */
  wave: string;
  tag: string;
  plan: string;
  tier: Tier;
  /** `cost` in cents. */
  usage: Usage | null;
  context: number | null;
  /** Its turns' wall time in ms. */
  time: number;
  /** What its running turn does: orchestrating the wave, a ruling, relaying changes to its coders, or answering the coder of the task `task` (its key); null while no turn runs. */
  doing: "orchestrating" | "ruling" | "relaying" | { task: string } | null;
  contracts: { name: string; op: unknown }[];
  tasks: { key: string; title: string }[];
  questions: { task: string; question: string; answer: string }[];
}

/** The orchestrators of the waves `looks`, those before their first turn or without a plan left out. */
function orchestratorViews(looks: readonly WaveLook[]): OrchestratorView[] {
  return looks.flatMap(({ view, orchestrator }) => (orchestrator === null || view.plan === null ? [] : [orchestratorView(view, view.plan, orchestrator)]));
}

function orchestratorView({ id, tag }: WaveView, plan: string, { turns, summary, subject, tier }: WaveOrchestrator): OrchestratorView {
  const { usage, context } = summary;
  const calls = turns.flatMap((turn) => turn.calls);
  const questions = turns.flatMap((turn) => {
    const asked = turnSubject(turn.prompt);
    return asked !== null && typeof asked === "object" ? [{ task: asked.task, question: asked.question, answer: turn.answer }] : [];
  });
  return {
    wave: id,
    tag,
    plan,
    tier,
    usage: usage === null ? null : { ...usage, cost: cents(usage.cost) },
    context,
    time: turnsTime(turns),
    doing: subject !== null && typeof subject === "object" ? { task: subject.task } : subject,
    contracts: calls.filter((call) => call.name === "contract_write").map((call) => ({ name: String(call.arguments.name), op: call.arguments.op })),
    tasks: calls.filter((call) => call.name === "add_task").map((call) => ({ key: String(call.arguments.key), title: String(call.arguments.title) })),
    questions,
  };
}

/**
 * A plan's planner as clients see it: a row above the waves, read from its log and its turns' sessions.
 * `usage`: its turns' sessions and its scouts together, `cost` in cents; `context`: the tokens its latest turn's
 * session holds.
 */
export interface PlannerView {
  plan: string;
  tier: Tier;
  usage: Usage | null;
  context: number | null;
  /** Its turns' wall time in ms. */
  time: number;
  /** The cause kind of its running turn; null while none runs. */
  doing: PlannerCause["kind"] | null;
  /** Oldest first. */
  turns: PlannerTurnView[];
  /** The planner and its scouts (caller kind `plan`), by `started`. */
  agents: AgentRow[];
}

export type PlannerTurnView = {
  id: string;
  at: string;
  origin: string | null;
  cause: PlannerCause["kind"];
  state: PlannerTurnState;
  error: string | null;
  undeclared: { tag: string; error: string }[];
};

/** The Pi session file a planner's turn wrote in its directory, null before it wrote one. */
async function plannerTurnSession(store: string, turn: string): Promise<string | null> {
  const dir = join(plannerDir(store), turn);
  const name = (await readdir(dir).catch(() => [] as string[])).find((entry) => entry.endsWith(".jsonl"));
  return name === undefined ? null : join(dir, name);
}

/** The planner of `store`, null before its first turn. */
export async function plannerView(store: string): Promise<PlannerView | null> {
  const events = await readPlannerLog(store);
  const starts = events.flatMap((event) => (event.kind === "turn" ? [event] : []));
  if (starts.length === 0) return null;
  const isLockHeld = await lockHeld(plannerLockPath(plannerDir(store)));
  const turns: PlannerTurnView[] = [];
  let time = 0;
  for (const start of starts) {
    const end = events.find((event) => event.kind === "end" && event.id === start.id);
    const isLatest = start === starts.at(-1);
    const state: PlannerTurnState = end?.kind === "end" ? end.state : isLatest && isLockHeld ? "running" : "interrupted";
    const endedAt = end?.at ?? (state === "running" ? new Date().toISOString() : start.at);
    time += Date.parse(endedAt) - Date.parse(start.at);
    const error = end?.kind === "end" ? (end.error ?? null) : null;
    const undeclared = end?.kind === "end" ? (end.undeclared ?? []) : [];
    turns.push({ id: start.id, at: start.at, origin: start.origin, cause: start.cause.kind, state, error, undeclared });
  }
  const summaries = await Promise.all(starts.map(async (start) => sessionSummary(await plannerTurnSession(store, start.id))));
  const turnsUsage = summaries.reduce<Usage | null>((sum, summary) => addUsage(sum, summary.usage), null);
  const scouts = await readScouts({ kind: "plan", id: store });
  const usage = addUsage(turnsUsage, await scoutUsage({ kind: "plan", id: store }));
  const latest = turns.at(-1)!;
  const plan = await readPlan(store);
  const roles = resolveSettings(plan === undefined ? [] : [await loadSettings(plan.repo)], "").roles;
  const tier = roles.planner;
  const plannerRow: AgentRow = {
    id: `planner:${store}`,
    type: "planner",
    started: turns[0]!.at,
    time,
    tier,
    wave: null,
    ...rowUsage(turnsUsage),
    context: summaries.at(-1)!.context,
    status: latest.state,
    active: latest.state === "running",
    name: "planner",
    description: latest.state === "running" ? latest.cause : (latest.error ?? latest.state),
  };
  const agents = byStarted([plannerRow, ...scouts.map((scout) => scoutAgentRow(scout, roles.scout, null))]);
  return {
    plan: store,
    tier,
    usage: usage === null ? null : { ...usage, cost: cents(usage.cost) },
    context: summaries.at(-1)!.context,
    time,
    doing: latest.state === "running" ? latest.cause : null,
    turns,
    agents,
  };
}

/** Every planner with a turn. */
export async function plannerViews(): Promise<PlannerView[]> {
  const stores = (await readdir(plannersRoot(), { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory()).map((entry) => decodeURIComponent(entry.name));
  return (await Promise.all(stores.map(plannerView))).filter((view) => view !== null);
}

/** The entries of the plan's execution plan whose wave is not declared yet. */
async function plannedRows(store: string): Promise<PlannedRow[]> {
  const plan = await readExecutionPlan(store);
  if (plan === null) return [];
  const states = await plannedStates(store);
  return states.flatMap((entry) => (entry.state === "planned" ? [{ tag: entry.tag, title: entry.title, waits: entry.waits, at: plan.at }] : []));
}

/** Per plan, how many of its goals have a pending plan-file change. */
async function pendingPlans(plans: readonly string[]): Promise<PendingPlan[]> {
  return Promise.all(plans.map(async (plan) => ({ plan, goals: (await pendingChanges(plan)).length })));
}

/** The tier the orchestrator runs on for `wave`: its overrides over the repository's stored settings, as `waves.start` resolves them. */
async function orchestratorTier(wave: WaveDeclaration): Promise<Tier> {
  return resolveSettings([await loadSettings(wave.repo), wave.overrides], "").roles.orchestrator;
}

// A recorded verdict (held for a stacked task, or on its way to it) is no reviewer at work.
function isAwaitingReviewer(fold: WaveFold, task: TaskView): boolean {
  return task.state === "reviewing" && !fold.taskReviews.some((review) => review.taskId === task.id && review.round === task.round);
}

/** `WaveView.silentSince` of a wave whose runner lives; `tasks`: its tasks' views. */
async function reviewerSilentSince(fold: WaveFold, tasks: TaskView[]): Promise<string | null> {
  const reviewing = tasks.flatMap((task) => (isAwaitingReviewer(fold, task) && task.at !== null ? [Date.parse(task.at)] : []));
  const began = fold.stage === "reviewing" ? Date.parse(fold.spent.since) : fold.stage === "building" && reviewing.length > 0 ? Math.min(...reviewing) : null;
  if (began === null) return null;
  const written = await lastReviewerWrite(waveReviewsDir(fold.id));
  return written !== null && written > began ? new Date(written).toISOString() : null;
}

/**
 * The agents of the Pi session `origin` that belong to no wave, by `started`: per task it started outside a wave the
 * coder, the reviewer (once it reviewed) and the task's scouts; the scouts the session sent itself. Tiers from the
 * repository's stored settings, as their launches resolve them.
 */
export async function sessionAgents(origin: string): Promise<AgentRow[]> {
  const records = (await listTasks()).filter((record) => record.origin === origin && record.wave === null);
  const rolesOf = async (repo: string) => resolveSettings([await loadSettings(repo)], "").roles;
  const taskRows = records.map(async (record) => {
    const roles = await rolesOf(record.repo);
    const { view, ownUsage, reviews, spent } = await taskLook(record);
    const rows = [coderRow(record.tag, view, ownUsage, spent.running ?? 0, roles.coder.at(-1)!, null)];
    if (reviews !== null) rows.push(taskReviewerRow(view, reviews, roles.reviewer));
    const scouts = await readScouts({ kind: "task", id: record.id });
    return [...rows, ...scouts.map((scout) => scoutAgentRow(scout, roles.scout, null))];
  });
  const ownScouts = (await readScouts({ kind: "session", id: origin })).map(async (scout) => scoutAgentRow(scout, (await rolesOf(scout.view.repo)).scout, null));
  return byStarted([...(await Promise.all(taskRows)).flat(), ...(await Promise.all(ownScouts))]);
}

/** The reviewer of a task outside a wave: each review a session of its own, one row for all of them. */
function taskReviewerRow(task: TaskView, reviews: ReviewTotal, tier: Tier): AgentRow {
  const isReviewing = task.state === "reviewing";
  return {
    id: `reviewer:${task.id}`,
    type: "reviewer",
    started: new Date(reviews.began).toISOString(),
    time: reviews.wallMs,
    tier,
    wave: null,
    ...rowUsage(reviews.usage),
    context: null,
    status: isReviewing ? "reviewing" : task.state !== null && isFinal(task.state) ? "done" : "idle",
    active: isReviewing && task.running,
    name: "reviewer",
    description: task.title,
  };
}

/** What the factory spent for one Pi session, in dollars: each part and their sum (`sessions.cost`). */
export interface SessionCost {
  cost: number;
  /** The waves it declared: their tasks, reviewers, advisors and scouts. */
  waves: number;
  /** The tasks it started outside a wave, with their scouts. */
  tasks: number;
  /** The planners it gave a turn, whole: a planner serves one plan. */
  planners: number;
  /** The scouts it sent itself. */
  scouts: number;
}

/** What the factory spent for the Pi session `origin`: every wave, task, planner and scout it started. */
export async function sessionCost(origin: string): Promise<SessionCost> {
  const all = await listWaves();
  const files = all.filter((file) => file.declaration.origin === origin);
  const records = (await listTasks()).filter((record) => record.origin === origin && record.wave === null);
  const [waves, tasks, planners, scouts] = await Promise.all([
    Promise.all(files.map(async (file) => (await lookWave(file.declaration.id, all)).view.usage?.cost ?? 0)),
    Promise.all(records.map(async (record) => (await taskLook(record)).usage?.cost ?? 0)),
    plannerViews().then((views) => views.filter((planner) => planner.turns.some((turn) => turn.origin === origin)).map((planner) => planner.usage?.cost ?? 0)),
    scoutUsage({ kind: "session", id: origin }).then((usage) => [usage?.cost ?? 0]),
  ]);
  const sum = (costs: number[]) => cents(costs.reduce((total, cost) => total + cost, 0));
  const parts = { waves: sum(waves), tasks: sum(tasks), planners: sum(planners), scouts: sum(scouts) };
  return { cost: sum(Object.values(parts)), ...parts };
}

/**
 * What notifications (`notify.ts`) judge for the Pi session `origin`: the views of the tasks it started and of the
 * waves it declared, a wave with whether it builds stuck and its log. Only those records are read; the ids in `skip`
 * not even those (the notifier's finished, delivered ones). `peers`: the other sessions' work on the repositories of
 * its own, the tasks in `skip.peers` (final when read before) left out. `planners`: those with a turn of `origin`,
 * also before their plan has a wave. `planned`: the planned entries of the plans of its waves and planners.
 * `pending`: per plan of those, its goals with a pending plan-file change.
 * `others`: its agents outside its waves (`sessionAgents`).
 */
export async function noticeInputs(
  origin: string,
  skip: { tasks?: ReadonlySet<string>; waves?: ReadonlySet<string>; peers?: ReadonlySet<string> } = {},
): Promise<{ tasks: TaskView[]; waves: WaveLook[]; peers: { tasks: TaskView[]; waves: WaveFile[] }; planners: PlannerView[]; planned: PlannedRow[]; pending: PendingPlan[]; others: AgentRow[] }> {
  const allRecords = await listTasks();
  const all = await listWaves();
  const repos = new Set([...allRecords.filter((record) => record.origin === origin).map((record) => record.repo), ...all.filter((file) => file.declaration.origin === origin).map((file) => file.declaration.repo)]);
  const records = allRecords.filter((record) => record.origin === origin && !skip.tasks?.has(record.id));
  const files = all.filter((file) => file.declaration.origin === origin && !skip.waves?.has(file.declaration.id));
  const peerRecords = allRecords.filter((record) => record.origin !== origin && repos.has(record.repo) && !skip.peers?.has(record.id));
  const tasks = await Promise.all(records.map((record) => taskView(record)));
  const waves = await Promise.all(files.map((file) => lookWave(file.declaration.id, all)));
  const peers = { tasks: await Promise.all(peerRecords.map((record) => taskView(record))), waves: all.filter((file) => file.declaration.origin !== origin && repos.has(file.declaration.repo)) };
  const planners = (await plannerViews()).filter((planner) => planner.turns.some((turn) => turn.origin === origin));
  const ownPlans = all.flatMap((file) => (file.declaration.origin === origin && file.declaration.plan !== null ? [file.declaration.plan] : []));
  const plans = [...new Set([...ownPlans, ...planners.map((planner) => planner.plan)])];
  const planned = (await Promise.all(plans.map(plannedRows))).flat();
  return { tasks, waves, peers, planners, planned, pending: await pendingPlans(plans), others: await sessionAgents(origin) };
}

/**
 * The scheduler: starts every pending task of the wave whose stack (`stackOf`) has passed its review, through
 * `launchTask` with the wave's branch as target; a stacked task on a `stackCommit` of its stack's reviewed changes
 * (skipped this step when they conflict), the others on the branch's tip; its tag, plan and id, and records a `task` event for each. Only the wave's runner calls
 * it, holding the runner's lock: no task starts twice. A record of this wave no `task` event names (a runner died
 * between the launch and its event) is adopted for the first pending task of its title instead of a second launch.
 * Nothing starts unless the wave is `building`. The launches run together; resolves with the started keys, or, once all
 * ended, throws (`refused` or `failed`) naming every key whose launch failed, the others recorded.
 * `signal` (the runner stops): every launch in flight is undone (`launchTask`), and it resolves with the keys started.
 * A conflict task (`conflictTask`) starts on the wave's branch moved to the target's tip it
 * recorded, its worktree holding the wave's change merged onto that tip with the markers left.
 */
export async function startWaveTasks(id: string, env?: RunnerEnv, signal?: AbortSignal): Promise<string[]> {
  const { declaration, fold } = await readWave(id);
  if (!startsTasks(fold.stage)) return [];
  const { states } = await waveTaskViews(fold);
  // The wave's resolved models and roles: stored settings changed since never reach its tasks.
  const { models, roles, maxRounds, review } = declaration.overrides;
  // A wave's task always merges into the wave branch by itself; `merge` of the overrides is the wave's.
  const overrides: StoredSettings = { models, roles, maxRounds, review, merge: "auto", branch: fold.branch };
  const named = new Set(fold.tasks.map((task) => task.taskId));
  const orphans = (await listTasks()).filter((record) => record.wave === id && !named.has(record.id));
  // Prepared one after another (a conflict task's branch move must not race a worktree branching off it), then launched together.
  const launches: { key: string; launch: () => Promise<TaskRecord> }[] = [];
  const failures: { key: string; error: unknown }[] = [];
  for (const key of startableKeys(fold, states)) {
    if (signal?.aborted) break;
    const found = fold.tasks.find((candidate) => candidate.key === key);
    if (found === undefined) continue;
    const orphan = orphans.findIndex((record) => record.id === found.id);
    if (orphan >= 0) {
      // A runner that died after the launch: its record is adopted, no second launch.
      const [record] = orphans.splice(orphan, 1);
      launches.push({ key, launch: async () => record });
      continue;
    }
    // Launched with its spec as the log holds it now (`tasks.update` may have changed it since the fold above).
    const spec = await launchSpec(id, key, found.after);
    if (spec === null) continue;
    // A conflict task: the wave's branch on the target's tip, its worktree the wave's change merged onto it.
    const conflict = fold.conflicts.find((candidate) => candidate.key === key);
    const stack = stackOf(fold, key, states);
    let base: string | undefined;
    if (conflict === undefined && stack.length > 0) {
      // startableKeys vouches that every stacked task passed its review.
      const reviews = stack.map((stackedKey) => passedReview(fold, fold.tasks.find((task) => task.key === stackedKey)!, states)!);
      const stackTip = await stackCommit(runCommand, declaration.repo, fold.branch, reviews);
      // The reviewed changes conflict: a later step tries again, at the latest once the stack is merged.
      if (stackTip === null) continue;
      base = stackTip;
    }
    try {
      if (conflict !== undefined) await conflictBranch(fold, conflict);
    } catch (error) {
      failures.push({ key, error });
      continue;
    }
    const prepare = conflict === undefined ? {} : { beforeRecord: (_branch: string, worktree: string) => leaveMarkers(fold, worktree, conflict) };
    launches.push({ key, launch: () => launchTask({ repo: declaration.repo, title: spec.title, request: taskMarkdown(spec), overrides, tier: spec.model, id: spec.id, tag: declaration.tag, plan: declaration.plan, wave: id, origin: declaration.origin, env, signal, ...prepare, ...(base === undefined ? {} : { base }), ...("change" in spec ? { references: { contracts: spec.contracts, facts: spec.facts } } : {}), ...(fold.contracts === undefined ? {} : { contracts: fold.contracts }) }) });
  }
  const settled = await Promise.allSettled(
    launches.map(async ({ key, launch }) => {
      let record: TaskRecord;
      try {
        record = await launch();
      } catch (error) {
        failures.push({ key, error });
        return [];
      }
      await appendWaveEvent(id, { kind: "task", key, taskId: record.id, sessionId: record.sessionId });
      return [key];
    }),
  );
  for (const result of settled) if (result.status === "rejected") throw result.reason;
  if (failures.length > 0 && !signal?.aborted) {
    const why = `starting its task ${failures.map(({ key }) => key).join(", ")} failed: ${[...new Set(failures.map(({ error }) => oneLine(errorText(error))))].join("; ")}`;
    throw new FactoryError(failures.every(({ error }) => error instanceof FactoryError && error.code === "refused") ? "refused" : "failed", why);
  }
  return settled.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
}

/** The task waits because its merge gate failed on its base too (`BASE_RED`). */
export function isRedOnBase(task: TaskView): boolean {
  return task.state === "waiting_approve" && task.reason?.startsWith(BASE_RED) === true;
}

/** How many commit subjects of each side a conflict task's request names. */
const SUBJECTS_SHOWN = 20;

/**
 * The events that send a wave whose rebase onto its target conflicted back to building: a
 * `conflict` event (the branch's tip `head`, the target's tip `onto`, the conflicting files of their merge, else
 * `rebaseFiles`) and the task `conflict-<n>` that resolves it, its request naming the files and the subjects of both
 * sides' commits. Null once the wave had `CONFLICT_TASKS`: the conflict blocks it.
 */
export async function conflictTask(fold: WaveFold, phase: "review" | "merge", rebaseFiles: readonly string[]): Promise<{ key: string; events: NewWaveEvent[] } | null> {
  const count = fold.conflicts.length;
  if (count >= CONFLICT_TASKS) return null;
  const { repo, branch, target } = fold;
  const head = await git(runCommand, repo, ["rev-parse", `refs/heads/${branch}`]);
  const onto = await git(runCommand, repo, ["rev-parse", `refs/heads/${target}`]);
  const base = await taskBase(runCommand, repo, { mainBranch: target, baseSha: fold.base }, head);
  const merged = await mergeTrees(runCommand, repo, base, onto, head);
  const files = merged.conflicts.length > 0 ? merged.conflicts : [...rebaseFiles];
  const subjects = async (tip: string) => {
    const lines = (await git(runCommand, repo, ["log", "--no-merges", "--format=%s", `${base}..${tip}`, "--", ...files])).split("\n").filter(Boolean);
    const shown = lines.slice(0, SUBJECTS_SHOWN).map((subject) => `- ${subject}`);
    if (lines.length > SUBJECTS_SHOWN) shown.push(`- and ${lines.length - SUBJECTS_SHOWN} more`);
    return shown.length === 0 ? "- (none on these files)" : shown.join("\n");
  };
  let n = count + 1;
  while (fold.tasks.some((task) => task.key === `conflict-${n}`)) n++;
  const key = `conflict-${n}`;
  // A file one side deleted holds no markers: the merge keeps the other side's version.
  const has = async (rev: string, file: string) => (await runCommand(["git", "cat-file", "-e", `${rev}:${file}`], { cwd: repo })).exitCode === 0;
  const marked: string[] = [];
  const deleted: string[] = [];
  for (const file of files) {
    const [inOnto, inHead] = [await has(onto, file), await has(head, file)];
    if (inOnto && inHead) marked.push(`- ${file}`);
    else if (inHead) deleted.push(`- ${file}: ${target} deleted it, the wave changed it; your worktree holds the wave's version`);
    else if (inOnto) deleted.push(`- ${file}: the wave deleted it, ${target} changed it; your worktree holds ${target}'s version`);
    else marked.push(`- ${file}`);
  }
  const request = [
    `The wave's branch ${branch} conflicts with ${target}. Your worktree is on ${target}'s tip ${onto.slice(0, 12)} with the wave's whole change (${head.slice(0, 12)}) on it, uncommitted.`,
    ...(marked.length === 0 ? [] : [`These files hold both versions between conflict markers (<<<<<<< ${onto.slice(0, 12)}… is ${target}, >>>>>>> ${head.slice(0, 12)}… is the wave):\n${marked.join("\n")}`]),
    ...(deleted.length === 0 ? [] : [`One side deleted these files, the other changed them (no markers): keep, delete or move what the change meant:\n${deleted.join("\n")}`]),
    `Commits of ${target} on them since the wave branched off:\n${await subjects(onto)}`,
    `Commits of the wave on them:\n${await subjects(head)}`,
    "Resolve every conflict keeping what both sides meant, remove the markers, leave the rest of the wave's change as it is.",
  ].join("\n\n");
  const spec: WaveTaskEntry = { key, title: `fix: resolve the conflict of ${fold.tag} with ${target}`, request, after: [], id: crypto.randomUUID() };
  return { key, events: [{ kind: "conflict", phase, key, head, onto, files }, { kind: "tasks", tasks: [spec] }] };
}

/**
 * Puts the wave's branch on the target's tip the conflict recorded (from the tip it recorded; there already: nothing),
 * so its conflict task's commit lands on it. Any other tip, or the branch checked out somewhere: `failed`.
 */
async function conflictBranch(fold: WaveFold, conflict: WaveConflict): Promise<void> {
  const tip = await git(runCommand, fold.repo, ["rev-parse", `refs/heads/${fold.branch}`]);
  if (tip === conflict.onto) return;
  if (tip !== conflict.head) throw new FactoryError("failed", `its branch ${fold.branch} moved since the conflict of ${conflict.key} (${tip.slice(0, 12)}, not ${conflict.head.slice(0, 12)}): waves.cancel, or merge it by hand and waves.retry`);
  const worktrees = await git(runCommand, fold.repo, ["worktree", "list", "--porcelain"]);
  if (worktrees.split("\n").includes(`branch refs/heads/${fold.branch}`)) throw new FactoryError("failed", `its branch ${fold.branch} is checked out in a worktree: remove that worktree, then waves.retry`);
  await git(runCommand, fold.repo, ["update-ref", "-m", `factory: ${fold.branch} onto ${fold.target} for ${conflict.key}`, `refs/heads/${fold.branch}`, conflict.onto, conflict.head]);
}

/**
 * The latest conflict's task was cancelled or removed while the wave's branch sits on the target's tip `conflictBranch`
 * moved it to: the branch goes back to the tip the conflict recorded (`update-ref` from that tip only), so no review
 * sees an empty diff and records `merged` without the wave's change. The detail of the block, or null when nothing
 * is to undo.
 */
export async function undoConflictBranch(fold: WaveFold, states: TaskStates): Promise<string | null> {
  const conflict = fold.conflicts.at(-1);
  if (conflict === undefined) return null;
  const task = fold.tasks.find((candidate) => candidate.key === conflict.key);
  if (task !== undefined && waveTaskState(task, states) !== "cancelled") return null;
  const tip = await git(runCommand, fold.repo, ["rev-parse", `refs/heads/${fold.branch}`]);
  if (tip !== conflict.onto) return null;
  const why = `its conflict task ${conflict.key} was cancelled`;
  const worktrees = await git(runCommand, fold.repo, ["worktree", "list", "--porcelain"]);
  if (worktrees.split("\n").includes(`branch refs/heads/${fold.branch}`)) {
    return `${why} and its branch ${fold.branch} is still on ${fold.target}'s ${conflict.onto.slice(0, 12)}, checked out in a worktree: remove that worktree, put it back on ${conflict.head.slice(0, 12)}, then waves.retry`;
  }
  await git(runCommand, fold.repo, ["update-ref", "-m", `factory: ${fold.branch} back from ${fold.target}, ${conflict.key} cancelled`, `refs/heads/${fold.branch}`, conflict.head, conflict.onto]);
  return `${why}: its branch ${fold.branch} is back on ${conflict.head.slice(0, 12)}; waves.retry rebases it again, or waves.cancel`;
}

/**
 * The conflict task's new worktree (on the target's tip `onto`): the wave's change (`head`) merged onto it with the
 * conflict markers left, uncommitted. On the files the merge changes it
 * wins over what the `after_create` hooks left there; their changes to other files stay, as in any task's worktree.
 */
async function leaveMarkers(fold: WaveFold, worktree: string, conflict: WaveConflict): Promise<void> {
  const head = await git(runCommand, worktree, ["rev-parse", "HEAD"]);
  if (head !== conflict.onto) throw new Error(`the worktree of ${conflict.key} is on ${head.slice(0, 12)}, not on ${conflict.onto.slice(0, 12)}`);
  const base = await taskBase(runCommand, worktree, { mainBranch: fold.target, baseSha: fold.base }, conflict.head);
  const merged = await mergeTrees(runCommand, worktree, base, conflict.onto, conflict.head);
  await git(runCommand, worktree, ["read-tree", "--reset", "-u", "HEAD", merged.tree]);
  await git(runCommand, worktree, ["reset", "-q"]);
}

/**
 * The tasks the new `specs` replace (the orchestrator's `add_task` with `replaces`), by the old key the new one: each old
 * one a task of the wave not done, which `waves.add` cancels. Throws a `FactoryError` `refused`.
 */
function replacements(specs: unknown, fold: WaveFold, states: TaskStates): Map<string, string> {
  const replacing = new Map<string, string>();
  for (const spec of Array.isArray(specs) ? specs : []) {
    if (!isRecord(spec) || spec.replaces === undefined) continue;
    const old = String(spec.replaces);
    if (!fold.tasks.some((task) => task.key === old) || states.get(old) === "done") throw new FactoryError("refused", `task ${String(spec.key)} replaces ${old}, which is no task of the wave that is not done`);
    replacing.set(old, String(spec.key));
  }
  return replacing;
}

/** The new task takes each replaced one's place in every `after`. */
function retargetEvents(fold: WaveFold, replacing: ReadonlyMap<string, string>): NewWaveEvent[] {
  const waiting = fold.tasks.filter((task) => (task.after ?? []).some((key) => replacing.has(key)));
  return waiting.map((task) => ({ kind: "update", key: task.key, after: (task.after ?? []).map((key) => replacing.get(key) ?? key) }));
}

/** A `goals` param: goal ids, duplicates dropped, order kept; undefined when not given. */
export function goalIds(action: string, goals: unknown): string[] | undefined {
  if (goals === undefined) return undefined;
  if (!(Array.isArray(goals) && goals.every((id) => typeof id === "string"))) throw new FactoryError("invalid", `${action}: goals must be an array of goal ids`);
  return [...new Set(goals)];
}

export const WAVE_HANDLERS = {
  "waves.start": async (params, { cwd, env, origin }) => {
    const tag = tagParam("waves.start", params.tag);
    const title = nonEmpty(params.title);
    const request = nonEmpty(params.request);
    if (tag === undefined) throw new FactoryError("invalid", "waves.start needs a tag");
    if (title === undefined) throw new FactoryError("invalid", "waves.start needs a title that is not empty");
    requireConventionalTitle("waves.start: title", title);
    if (request === undefined) throw new FactoryError("invalid", "waves.start needs a request (the reviewer's instructions) that is not empty");
    if (params.plan !== undefined && nonEmpty(params.plan) === undefined) throw new FactoryError("invalid", "waves.start: plan must not be empty");
    const goal = nonEmpty(params.goal);
    if (goal === undefined && params.tasks === undefined) throw new FactoryError("invalid", "waves.start needs tasks, a goal (its orchestrator writes the tasks) or both");
    if (goal !== undefined && params.plan === undefined) throw new FactoryError("invalid", "waves.start: a wave with a goal needs a plan");
    const goals = goalIds("waves.start", params.goals);
    if (goals !== undefined && params.plan === undefined) throw new FactoryError("invalid", "waves.start: goals need a plan");
    if (params.thinking !== undefined && !isThinkingLevel(params.thinking)) throw new FactoryError("invalid", "waves.start: thinking must be one of low, medium, high");
    const specs = params.tasks === undefined ? [] : validateTaskSpecs(params.tasks);
    if (goals !== undefined && goals.length > 0) await requireGoals("waves.start", params.plan as string, goals);
    const contracts = await waveContracts(params.plan as string | undefined, params.contracts as string[] | undefined);
    const given = checkSettings(params.overrides, "wave", "waves.start: overrides.");
    const repo = await primaryOf(params.repo as string, cwd);
    if (!(await registeredRepos()).includes(repo)) throw new FactoryError("not_found", `${repo} is not registered, add it with repos.add first`);
    const stored = await loadSettings(repo);
    // Resolved once, here: the wave's tasks, review and merge read only the declaration.
    const { merge, maxRounds, review, models, roles, squash } = resolveSettings([stored, given], "");
    // `squash` stored only when on: a wave that does not squash keeps the declaration it had, byte for byte.
    const overrides: WaveOverrides = { merge, maxRounds, review, models, roles, ...(squash ? { squash } : {}) };
    const tiers = { models, roles };
    await requireModels({ reviewer: roleModel(tiers, "reviewer"), ...coderModels(tiers, specs), ...(goal === undefined ? {} : { orchestrator: roleModel(tiers, "orchestrator") }) });
    const centralBranch = params.plan === undefined || given.branch !== undefined ? undefined : await planBranch(params.plan as string);
    const target = await targetOf(repo, given.branch ?? centralBranch ?? stored.branch);
    const branch = waveBranchName(target, tag);
    if ((await runCommand(["git", "check-ref-format", "--branch", branch], { cwd: repo })).exitCode !== 0) {
      throw new FactoryError("invalid", `waves.start: ${branch} (target and tag) is no valid branch name`);
    }
    const after = resolveAfter(params.after as string[] | undefined, await listWaves(repo), { id: "", tag, target }, "waves.start");
    checkFileOverlaps(specs, unorderedOpenWaves(await listWaves(repo), { id: "", repo, target, after }));
    // Last of the checks: freeing changes git state, so a refused start leaves it as it was.
    if (await localBranchExists(repo, branch)) await freeCancelledWavesBranch(repo, branch, target, tag);
    // A queued wave's branch moves to the target's tip when it starts (`startQueuedWave`).
    const base = await git(runCommand, repo, ["rev-parse", "--verify", `refs/heads/${target}^{commit}`]);
    // A wave after others starts on a tip their merge produced: known green.
    const proof = after.length > 0 ? null : await baseProof(repo, target, base, origin ?? null, env ?? process.env);
    await git(runCommand, repo, ["branch", branch, base]);
    const declaration: WaveDeclaration = {
      id: crypto.randomUUID(),
      repo,
      tag,
      plan: (params.plan as string | undefined) ?? null,
      title,
      request,
      ...(goal === undefined ? {} : { goal }),
      ...(goals === undefined || goals.length === 0 ? {} : { goals }),
      ...(params.thinking === undefined ? {} : { thinking: params.thinking }),
      branch,
      target,
      base,
      ...(after.length > 0 ? { after } : {}),
      ...(proof === null ? {} : { proof }),
      ...(contracts === undefined ? {} : { contracts }),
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
    return { wave: (await lookWave(declaration.id)).view };
  },

  "waves.add": async (params, { env }) => {
    const file = await findWave(params.id);
    const { id } = file.declaration;
    // Task states only move on: pending tasks that can never start now never will (a cancel is final).
    const current = file.fold;
    const { states } = await waveTaskViews(current);
    // The models list is read before the log lock; the specs are checked again under it. `waves.start` checked the
    // default coder tier; only a task naming its tier can bring a model the wave has not checked.
    const tieredSpecs = validateTaskSpecs(params.tasks, current.tasks).filter((spec) => spec.model !== undefined);
    if (tieredSpecs.length > 0) await requireModels(coderModels(resolveSettings([file.declaration.overrides], ""), tieredSpecs));
    const others = unorderedOpenWaves(await listWaves(file.declaration.repo), current);
    let replaced: string[] = [];
    // Checked and appended under the log lock: a runner's stage change after it loses, never the added tasks.
    await appendWaveEvents(id, (fold) => {
      if (waveClosed(fold.stage)) throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage}, it takes no more tasks`);
      const tasks = validateTaskSpecs(params.tasks, fold.tasks);
      const replacing = replacements(params.tasks, fold, states);
      // Done and cancelled tasks change no file any more; a replaced one is cancelled below.
      const isOpen = (task: WaveFold["tasks"][number]) => !replacing.has(task.key) && !task.dropped && states.get(task.key) !== "done" && states.get(task.key) !== "cancelled";
      checkFileOverlaps([...fold.tasks.filter(isOpen), ...tasks], others);
      // The supervisor acts on a wave whose pending tasks can never start: they leave it (count as cancelled).
      // A replaced task that never started is dropped with them; one that started is cancelled after the append.
      replaced = [...replacing.keys()];
      const replacedPending = fold.tasks.filter((task) => replacing.has(task.key) && task.taskId === null).map((task) => task.key);
      const dropped = [...unreachableKeys(fold, states), ...replacedPending];
      const events: NewWaveEvent[] = [{ kind: "tasks", tasks, ...(dropped.length > 0 ? { dropped } : {}) }, ...retargetEvents(fold, replacing)];
      // A wave that never started (queued, or blocked at its start) waits for its waves again.
      const builds: WaveStage = fold.started ? "building" : "queued";
      // The orchestrator's `add_task` leaves the wave orchestrating: it builds once the orchestrator is done.
      if (fold.stage !== builds && fold.stage !== "orchestrating") events.push({ kind: "stage", stage: builds, reason: null });
      return events;
    });
    // After the append: the new task stands before the old one goes, so a failed cancel leaves no gap.
    const startedReplaced = (await readWave(id)).fold.tasks.filter((task) => replaced.includes(task.key) && task.taskId !== null);
    for (const task of startedReplaced) {
      const record = await findTask(task.taskId);
      if ((await taskView(record)).state === "cancelled") continue;
      await cancelTask(record, env);
    }
    await pokeWaveRunner(id, env);
    return { wave: (await lookWave(id)).view };
  },

  /** Answers `contracts`, and `request` and `files` of each task: only this action does. */
  "waves.get": async (params) => {
    const file = await findWave(params.id);
    const { view } = await lookWave(file.declaration.id);
    const { fold } = await readWave(view.id);
    const taskReviews = fold.taskReviews.map((review) => ({ ...review, usage: { ...review.usage, cost: cents(review.usage.cost) } }));
    const tasks = view.tasks.map((task) => {
      const folded = fold.tasks.find((candidate) => candidate.key === task.key)!;
      const { files } = folded;
      return { ...task, request: taskMarkdown(folded), ...(files === undefined ? {} : { files }) };
    });
    return { wave: { ...view, tasks, taskReviews, contracts: fold.contracts ?? [], feedback: await waveFeedback(file.declaration.plan, view.id) } };
  },

  "sessions.cost": async (params, { origin }) => {
    const session = nonEmpty(params.origin) ?? origin;
    if (session === undefined) throw new FactoryError("invalid", "sessions.cost needs origin, the session's id, outside a Pi session");
    return sessionCost(session);
  },
  "waves.list": async (params, { cwd }) => {
    const tag = tagParam("waves.list", params.tag);
    const repo = params.repo === undefined ? undefined : await primaryOf(params.repo as string, cwd);
    const origin = params.origin === undefined ? undefined : nonEmpty(params.origin)?.trim();
    if (params.origin !== undefined && origin === undefined) throw new FactoryError("invalid", "waves.list: origin must be a non-empty session id");
    const all = await listWaves();
    const files = all.filter(
      (file) =>
        (repo === undefined || file.declaration.repo === repo) &&
        (tag === undefined || tagInGroup(file.declaration.tag, tag)) &&
        (origin === undefined || file.declaration.origin === origin) &&
        (params.open !== true || !waveFinal(file.fold.stage)),
    );
    // One read of the task records for every wave, not one per wave and task.
    const read: ListingReads = { records: await tasksById() };
    // A wave removed since the listing is left out.
    const looks = await Promise.all(files.map((file) => lookWave(file.declaration.id, all, read).catch((error: unknown) => (error instanceof FactoryError && error.code === "not_found" ? null : Promise.reject(error)))));
    const found = looks.filter((look) => look !== null);
    const listed = found.map((look) => look.view);
    const wavePlans = listed.flatMap((view) => (view.plan === null ? [] : [view.plan]));
    const sessionPlanners = origin === undefined ? [] : (await plannerViews()).filter((planner) => planner.turns.some((turn) => turn.origin === origin));
    const sessionPlans = new Set(sessionPlanners.map((planner) => planner.plan));
    const wavePlanners = await Promise.all([...new Set(wavePlans)].filter((plan) => !sessionPlans.has(plan)).map(plannerView));
    const planners = [...wavePlanners.filter((planner) => planner !== null), ...sessionPlanners];
    const plans = [...new Set([...wavePlans, ...sessionPlans])];
    const planned = (await Promise.all(plans.map(plannedRows))).flat().filter((entry) => tag === undefined || tagInGroup(entry.tag, tag));
    const others = origin === undefined ? [] : await sessionAgents(origin);
    const tree = factoryTree({ waves: found, planners, planned, others, pending: await pendingPlans(plans) }, new Date().toISOString());
    return { waves: listed, orchestrators: orchestratorViews(found), planners, tree, agents: agentTable(found, planners, others) };
  },

  "waves.retry": async (params, { env }) => {
    const file = await findWave(params.id);
    const { view } = await lookWave(file.declaration.id);
    const { id } = view;
    if (!view.actions.includes("waves.retry")) throw new FactoryError("refused", `wave ${short(id)} is ${waveStageText(view)}, retry needs blocked or interrupted`);
    // Blocked with tasks not started or not finished (a launch failed): build again, the runner starts them. Blocked
    // otherwise: review and merge again from the rebase. Interrupted: the runner resumes the stage the log holds.
    if (view.stage === "blocked") {
      // Blocked at its start: queued again, it starts once its branch can.
      const unfinished = view.tasks.some((task) => task.state !== "done" && task.state !== "cancelled");
      let to: WaveStage = unfinished || file.fold.heldBy.length > 0 ? "building" : "reviewing";
      // An orchestrator that ended without orchestration or without a task: its turn runs again.
      if (file.fold.goal !== undefined && file.fold.orchestration === null) to = "orchestrating";
      if (!file.fold.started) to = "queued";
      await moveWave(id, "blocked", to, "retry needs blocked or interrupted");
    }
    // Its tasks a dead runner left running (`interrupted`) run again through `tasks.retry`'s internals, those waiting
    // on a red base (`BASE_RED`) merge again through `tasks.approve`'s; a refusal is named in the answer and keeps no
    // other from its retry.
    const records = await tasksById();
    const { views } = await waveTaskViews(file.fold, { records });
    const outcomes = await Promise.all(
      [...views.values()]
        .filter((task) => task.interrupted || isRedOnBase(task))
        .map(async (task) => {
          try {
            const record = records.get(task.id) as TaskRecord;
            await (task.interrupted ? retryRestingTask(record, env) : approveRestingTask(record, env));
            return { id: task.id, why: null };
          } catch (error) {
            return { id: task.id, why: oneLine(errorText(error)) };
          }
        }),
    );
    const retried = outcomes.filter((outcome) => outcome.why === null).map((outcome) => outcome.id);
    const refused = outcomes.flatMap((outcome) => (outcome.why === null ? [] : [{ id: outcome.id, why: outcome.why }]));
    await pokeWaveRunner(id, env);
    return { wave: (await lookWave(id)).view, retried, refused };
  },

  "waves.approve": async (params, { env }) => {
    const { id } = (await findWave(params.id)).declaration;
    await moveWave(id, "waiting_approve", "merging", "approve needs waiting_approve");
    await pokeWaveRunner(id, env);
    return { wave: (await lookWave(id)).view };
  },

  "waves.cancel": async (params, { env }) => {
    const { id } = (await findWave(params.id)).declaration;
    // The stage first: a runner (or a poke from a task's runner) that looks now sees the wave rest and starts nothing.
    await appendWaveEvents(id, (fold) => {
      if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage} already`);
      return [{ kind: "stage", stage: "cancelled", reason: null }];
    });
    await stopWaveRunners(id);
    // The waves not started that wait for it can never start: each records why (once). A started one is stacked on
    // it: a poke lets its runner see that.
    for (const fold of wavesAfter(id, await listWaves())) {
      if (fold.started) await pokeWave(fold.id, env).catch(() => undefined);
      else await recordNeverStart(fold).catch(() => undefined);
    }
    const failures = await cancelWaveWork(id, env);
    if (failures.length > 0) throw new FactoryError("failed", `wave ${short(id)} is cancelled, but cleaning up after it failed (${failures.join("; ")}); cancel its tasks with tasks.cancel, put its branch back by hand`);
    return { wave: (await lookWave(id)).view };
  },

  "waves.remove": async (params) => {
    const { declaration } = await findWave(params.id);
    const { id, repo } = declaration;
    const shown = short(id);
    // The runner's lock for the whole removal: no poke starts a runner meanwhile.
    try {
      await lockWave(id);
    } catch (error) {
      if (isBusy(error)) throw new FactoryError("refused", `wave ${shown} has a runner, cancel it first`);
      throw error;
    }
    try {
      if ((await liveWaveRunners(id)).length > 0) throw new FactoryError("refused", `wave ${shown} has a runner, cancel it first`);
      const removed = (await readWave(id)).fold;
      const { stage, branch, started, target } = removed;
      const blockers = removalBlockers(removed, await listWaves());
      if (blockers.length > 0) {
        const names = blockers.map((fold) => `${fold.tag} (${short(fold.id)}, ${fold.stage}, ${fold.started ? "started on its change" : "not started"})`).join(", ");
        const one = blockers.length === 1;
        throw new FactoryError("refused", `wave ${shown}: the ${one ? "wave" : "waves"} ${names} ${one ? "comes" : "come"} after it, cancel or remove ${one ? "that" : "those"} first`);
      }
      const records = await waveRecords(id);
      // Every refusal before anything is deleted.
      for (const record of records) {
        try {
          const view = await taskView(record);
          requireRemovable(view);
          await droppedWork(record, params.force === true, stage === "merged" && view.state === "done");
        } catch (error) {
          if (error instanceof FactoryError) throw new FactoryError(error.code, `wave ${shown}: ${error.message}`, error.detail);
          throw error;
        }
      }
      // A review worktree a block left behind: removed with the wave, unless it holds somebody's work (without force).
      const review = waveReviewWorktree(declaration);
      const hasReview = existsSync(review);
      if (hasReview && params.force !== true && (await worktreeChanges(runCommand, review, true))) {
        throw new FactoryError("refused", `wave ${shown}: its review worktree ${review} holds uncommitted changes, commit or remove them there, or give force: true to remove it anyway`, {
          force: true,
        });
      }
      for (const record of records) {
        await withTaskLock(
          record,
          async (view) => requireRemovable(view),
          async (view) => {
            await droppedWork(record, params.force === true, stage === "merged" && view.state === "done");
            await deleteTask(record);
          },
        );
      }
      // Before the branch: `git branch -D` refuses a branch a worktree has checked out.
      if (hasReview) {
        await dropPackageSnapshots(runCommand, review);
        const removed = await runCommand(["git", "worktree", "remove", ...(params.force === true ? ["--force"] : []), review], { cwd: repo });
        if (removed.exitCode !== 0) throw new FactoryError("failed", `wave ${shown}: removing its review worktree ${review} failed: ${oneLine(removed.output)}`);
      }
      // Only a branch the target has all of: a merged wave's (a `squash` wave's runner deleted it already, its commits
      // stay under their ref, which the factory never deletes), or an empty one of a wave that never started. Any other
      // branch may hold work nobody merged.
      const empty = async () => (await runCommand(["git", "merge-base", "--is-ancestor", branch, target], { cwd: repo })).exitCode === 0;
      const isHeldByOpenWave = (await listWaves(repo)).some(({ fold }) => fold.id !== id && fold.branch === branch && fold.stage !== "merged" && fold.stage !== "cancelled");
      if (!isHeldByOpenWave && (await localBranchExists(repo, branch)) && (stage === "merged" || (!started && (await empty())))) {
        const deleted = await runCommand(["git", "branch", "-D", branch], { cwd: repo });
        if (deleted.exitCode !== 0) throw new FactoryError("failed", `wave ${shown}: deleting its branch ${branch} failed: ${oneLine(deleted.output)}`);
      }
      await removeWave(id);
      return { removed: id };
    } finally {
      await unlockFile(waveLockPath(id)).catch(() => undefined);
    }
  },
} satisfies Record<string, Handler>;

/** How many `fix:` tasks a wave's reviewer may start (`startReviewerFix`); more go to the supervisor. */
export const REVIEWER_FIX_CAP = 3;

/**
 * The events of a reviewer's `fix:` task: a pending task `fix-<n>` titled `fix: ...` (a `tasks` event
 * `by: "reviewer"`); null once the wave has its `REVIEWER_FIX_CAP` of them. `fold` is the wave under its log lock.
 */
export function reviewerFixEvents(fold: WaveFold, fix: { title: string; request: string; model?: Tier }): { key: string; events: NewWaveEvent[] } | null {
  const bare = fix.title.trim().replace(/^fix:\s*/i, "");
  const started = fold.fixes;
  if (started >= REVIEWER_FIX_CAP) return null;
  const keys = new Set(fold.tasks.map((task) => task.key));
  let n = started + 1;
  while (keys.has(`fix-${n}`)) n++;
  const key = `fix-${n}`;
  const tasks = validateTaskSpecs([{ key, title: `fix: ${bare}`, request: fix.request, model: fix.model ?? "small" }], fold.tasks);
  return { key, events: [{ kind: "tasks", tasks, by: "reviewer" }] };
}

/**
 * The reviewer's `start_fix`: adds the task of `reviewerFixEvents` to the wave and pokes its runner. Refused past
 * `REVIEWER_FIX_CAP` (checked under the log lock) and in the stages `waves.add` refuses. Resolves with the task's key.
 */
export async function startReviewerFix(waveId: string, fix: { title: string; request: string; model?: Tier }, env?: RunnerEnv): Promise<string> {
  const bare = fix.title.trim().replace(/^fix:\s*/i, "");
  if (bare === "") throw new FactoryError("invalid", "start_fix needs a title");
  let key = "";
  await appendWaveEvents(waveId, (fold) => {
    const shown = short(waveId);
    if (waveClosed(fold.stage)) throw new FactoryError("refused", `wave ${shown} is ${fold.stage}, it takes no more tasks`);
    const added = reviewerFixEvents(fold, fix);
    if (added === null) throw new FactoryError("refused", `wave ${shown} has its ${REVIEWER_FIX_CAP} fix tasks already: tell the supervisor with notify_supervisor`);
    key = added.key;
    return added.events;
  });
  await pokeWaveRunner(waveId, env);
  return key;
}

/** The reviewer's `notify_supervisor`: one `note` event, which `notify.ts` turns into one notice to the wave's origin. */
export async function noteToSupervisor(waveId: string, text: string, taskId: string | null, by?: "orchestrator" | "plan" | "plan_failed"): Promise<void> {
  await appendWaveEvents(waveId, [{ kind: "note", text, taskId, ...(by === undefined ? {} : { by }) }]);
}

/** The wave's stage, `interrupted (<stage> ...)` when no runner drives it. */
function waveStageText(view: WaveView): string {
  return view.interrupted ? `interrupted (${view.stage}, no runner)` : view.stage;
}

/** Appends the stage `to` when the wave is at `from` (compare-and-append), else `refused` naming `what`. */
async function moveWave(id: string, from: WaveStage, to: WaveStage, what: string): Promise<void> {
  await appendWaveEvents(id, (fold) => {
    if (fold.stage !== from) throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage}, ${what}`);
    return [{ kind: "stage", stage: to, reason: null }];
  });
}

/** The records of the wave's tasks (those it started and that were not removed). */
async function waveRecords(id: string): Promise<TaskRecord[]> {
  return (await listTasks()).filter((record) => record.wave === id);
}

/** Undoes a `waves.start` that failed midway: its runner, any task it started, its home, its record and its branch. */
async function undoWaveStart(declaration: WaveDeclaration): Promise<void> {
  await stopWaveRunners(declaration.id).catch(() => undefined);
  for (const record of await waveRecords(declaration.id)) await deleteTask(record).catch(() => undefined);
  await rm(await realpath(waveDir(declaration.id)), { recursive: true, force: true }).catch(() => undefined);
  await removeWave(declaration.id);
  await runCommand(["git", "branch", "-D", declaration.branch], { cwd: declaration.repo });
}

/** The open waves of the wave's repository and target that neither wait for it nor it for them, transitively. */
export function unorderedOpenWaves(waves: readonly WaveFile[], wave: { id: string; repo: string; target: string; after: readonly string[] }): WaveFold[] {
  const open = waves.map((file) => file.fold).filter((fold) => fold.repo === wave.repo && fold.target === wave.target && !waveFinal(fold.stage));
  const afterOf = (id: string) => (id === wave.id ? wave.after : (open.find((fold) => fold.id === id)?.after ?? []));
  const waitsFor = (id: string, other: string): boolean => afterOf(id).some((name) => name === other || waitsFor(name, other));
  return open.filter((fold) => fold.id !== wave.id && !waitsFor(wave.id, fold.id) && !waitsFor(fold.id, wave.id));
}

/** The open waves not ordered with the wave `id` whose tasks hold a path of `files`. */
export async function wavesHolding(id: string, files: readonly string[]): Promise<{ id: string; tag: string }[]> {
  const { fold } = await readWave(id);
  const others = unorderedOpenWaves(await listWaves(fold.repo), fold);
  const holders = new Set(fileHolders(files, others));
  return others.filter((other) => holders.has(other.id)).map((other) => ({ id: other.id, tag: other.tag }));
}

/**
 * The ids of the waves `after` names among `waves` (the repository's) on `wave.target`: an id or a unique prefix of
 * one, or a tag (the newest wave carrying it that is not cancelled). `wave`: the wave that waits (`id: ""` for one
 * being declared). The wave itself, a wave waiting for it (a cycle), a name no wave of the target carries, a
 * cancelled wave: `invalid`, the text starting with `action`.
 */
export function resolveAfter(raw: string[] | undefined, waves: readonly WaveFile[], wave: { id: string; tag: string; target: string }, action: string): string[] {
  if (raw === undefined) return [];
  const folds = waves.map((file) => file.fold).filter((fold) => fold.target === wave.target);
  const afterOf = (id: string) => folds.find((fold) => fold.id === id)?.after ?? [];
  const waitsForWave = (id: string, seen: Set<string>): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    return afterOf(id).some((name) => name === wave.id || waitsForWave(name, seen));
  };
  const ids: string[] = [];
  for (const item of raw) {
    const name = item.trim();
    if (name === "") throw new FactoryError("invalid", `${action}: after must name waves by tag or id, not by an empty string`);
    if (name === wave.tag) throw new FactoryError("invalid", `${action}: after names ${name}, the wave itself`);
    let found = folds.find((fold) => fold.id === name);
    if (found === undefined) found = folds.filter((fold) => fold.tag === name && fold.stage !== "cancelled").at(-1);
    if (found === undefined) {
      const matches = folds.filter((fold) => fold.id.startsWith(name));
      if (matches.length > 1) throw new FactoryError("invalid", `${action}: after names "${name}", which matches ${matches.length} waves, give more of the id`);
      found = matches[0];
    }
    if (found === undefined) throw new FactoryError("invalid", `${action}: after names "${name}", no wave of this repository on ${wave.target}`);
    if (found.id === wave.id) throw new FactoryError("invalid", `${action}: after names ${name}, the wave itself`);
    if (found.stage === "cancelled") throw new FactoryError("invalid", `${action}: after names wave ${found.tag} (${short(found.id)}), which is cancelled: the wave could never start`);
    const isCycle = wave.id !== "" && waitsForWave(found.id, new Set());
    if (isCycle) throw new FactoryError("invalid", `${action}: after names wave ${found.tag} (${short(found.id)}), which waits for this wave: they would wait for each other`);
    if (!ids.includes(found.id)) ids.push(found.id);
  }
  return ids;
}
