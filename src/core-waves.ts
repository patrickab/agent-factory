/**
 * The core's wave actions besides starting and viewing (`waves.retry`, `.approve`, `.cancel`, `.remove`), and what
 * every wave module shares.
 * - A stage change is a compare-and-append on the log (`waves.ts`), then a poke; `WaveView.actions` holds the same
 *   predicates
 * - `waves.retry` of a plan's wave syncs the plan's target into its central branch (`syncPlanBranch`) before anything
 *   else: a conflict blocks the wave and the retry does nothing more
 */
import { readdir, realpath } from "node:fs/promises";
import type { FactoryCard } from "./cards.ts";
import { withContractsLock } from "./contracts.ts";
import { byId, type Handler } from "./core-shared.ts";
import { approveRestingTask, cancelTask, droppedWork, refusal, retryRestingTask, taskLook, taskView, withTaskLock, type TaskView } from "./core-tasks.ts";
import { git } from "./git.ts";
import { syncConflictText, syncPlanBranch } from "./feature-plans.ts";
import { readPlanState } from "./plan-state.ts";
import { deleteTask, localBranchExists, type RunnerEnv } from "./launch.ts";
import { lookPiSlots } from "./pi-slots.ts";
import { runCommand } from "./run.ts";
import { BASE_RED } from "./pipeline.ts";
import type { State, Usage, WaveDeclaration, WaveStage, WaveView } from "./answers.ts";
import { isFinal, type Spent } from "./state.ts";
import { listTasks, sessionTask, tasksById, writeTask, type TaskRecord } from "./tasks.ts";
import { testFiles } from "./task-shape.ts";
import { errorText, FactoryError, ifMissing, isBusy, oneLine, short } from "./util.ts";
import { appendWaveEvents, listWaves, readWave, removeWave, waveFinal, type NewWaveEvent, type WaveFile, type WaveFold } from "./waves.ts";
import { type TaskStates } from "./wave-tasks.ts";
import { isWaveId, liveWaveRunners, lockWave, pokeWave, stopWaveRunners, waveLockPath, wavesDir } from "./wave-poke.ts";
import { unlockFile } from "./lock.ts";
import { cancelScouts } from "./scouts.ts";
import { recordNeverStart, reproveWave } from "./wave-start.ts";
import { lookWave, recordWaveTotals } from "./wave-views.ts";
import { undoConflictBranch } from "./wave-fixes.ts";

export type WaveActionName = "waves.add" | "waves.retry" | "waves.cancel" | "waves.remove";

/** `waves.remove` removes a done task with its wave: it refuses only a running task or one waiting for its answer. */
function requireRemovable(view: TaskView): void {
  const refused = refusal(view, "tasks.remove", null);
  if (refused !== null) throw refused;
}

/** A slot folder that is gone (half removed) matches nothing. */
function missingFolderAsNull(error: NodeJS.ErrnoException): null {
  if (error.code !== "ENOENT") throw error;
  return null;
}

/**
 * Detaches HEAD in the pi-slot folder that has `branch` checked out while no live process holds its lease (a wave
 * runner died holding its review folder), so `git branch -D` may delete the branch.
 */
export async function detachOrphanedBranch(repo: string, branch: string): Promise<void> {
  const list = await git(runCommand, repo, ["worktree", "list", "--porcelain"]);
  const holder = list.split("\n\n").find((block) => block.split("\n").includes(`branch refs/heads/${branch}`));
  if (holder === undefined) return;
  const folder = holder.split("\n")[0].replace(/^worktree /, "");
  const { slots } = await lookPiSlots();
  const resolvedFolder = await realpath(folder);
  const isOrphanedSlot = (
    await Promise.all(
      slots.map(async ({ slot, owner }) => owner === null && (await realpath(slot.dir).catch(missingFolderAsNull)) === resolvedFolder),
    )
  ).some(Boolean);
  if (!isOrphanedSlot) return;
  await git(runCommand, folder, ["checkout", "--quiet", "--detach"]);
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
  const linkedIds = (await ifMissing(readdir(wavesDir()), [])).filter(isWaveId);
  return readWave(byId(linkedIds, (linkedId) => linkedId, id, "wave"));
}

/** Pokes the wave's runner (`wave-poke.ts`); a runner that cannot start is `failed`. */
export async function pokeWaveRunner(id: string, env?: RunnerEnv): Promise<void> {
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
): Promise<{ states: TaskStates; views: Map<string, TaskView>; usages: Map<string, Usage | null>; ownUsages: Map<string, Usage | null>; firstTurns: Map<string, Usage | null>; spents: Map<string, Spent<State | "gates">["ms"]> }> {
  const records = read.records ?? await tasksById();
  const states = new Map<string, State | null>();
  const views = new Map<string, TaskView>();
  const usages = new Map<string, Usage | null>();
  const ownUsages = new Map<string, Usage | null>();
  const firstTurns = new Map<string, Usage | null>();
  const spents = new Map<string, Spent<State | "gates">["ms"]>();
  await Promise.all(
    fold.tasks.map(async (task) => {
      if (task.taskId === null) return;
      const record = records.get(task.taskId);
      if (record === undefined) {
        states.set(task.key, "cancelled");
        return;
      }
      const { view, usage, ownUsage, firstTurnUsage, spent } = await taskLook(record, fold.stage);
      views.set(task.key, view);
      usages.set(task.key, usage);
      ownUsages.set(task.key, ownUsage);
      firstTurns.set(task.key, firstTurnUsage);
      spents.set(task.key, spent);
      states.set(task.key, view.state);
    }),
  );
  return { states, views, usages, ownUsages, firstTurns, spents };
}

/** What a listing reads once for all its waves: every task record by id. */
export type ListingReads = { records?: ReadonlyMap<string, TaskRecord> };

/**
 * The waves among `files` not final that name the wave `id` in `after`, started or not: a merge or a passed review
 * pokes them, a cancel makes those not started never start, and the wave is not removed under them.
 */
export function wavesAfter(id: string, files: readonly WaveFile[]): WaveFold[] {
  return files.map((file) => file.fold).filter((fold) => !waveFinal(fold.stage) && fold.after.includes(id));
}

/** The waves after `fold` that keep it from being removed: those not started, and every one while it is not merged. */
export function removalBlockers(fold: WaveFold, files: readonly WaveFile[]): WaveFold[] {
  return wavesAfter(fold.id, files).filter((after) => !after.started || fold.stage !== "merged");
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

/** The task waits because its merge gate failed on its base too (`BASE_RED`). */
export function isRedOnBase(task: TaskView): boolean {
  return task.state === "waiting_approve" && task.reason?.startsWith(BASE_RED) === true;
}

/** The tip of the wave's target a retry works from: a plan's central branch synced first, `conflict` when that sync conflicts. */
async function retryBase(declaration: WaveDeclaration): Promise<{ commit: string; conflict: string | null }> {
  const plan = declaration.plan === null ? null : await readPlanState(declaration.plan);
  if (plan === null) return { commit: await git(runCommand, declaration.repo, ["rev-parse", "--verify", `refs/heads/${declaration.target}^{commit}`]), conflict: null };
  const { tip, conflicts } = await syncPlanBranch(plan);
  return { commit: tip, conflict: conflicts.length === 0 ? null : syncConflictText(plan, conflicts) };
}

export const WAVE_HANDLERS = {
  "waves.retry": async (params, { env }) => {
    const file = await findWave(params.id);
    const { view } = await lookWave(file.declaration.id);
    const { id } = view;
    if (!view.actions.includes("waves.retry")) throw new FactoryError("refused", `wave ${short(id)} is ${waveStageText(view)}, retry needs blocked (not rejected: rule on it with waves.add or a ruling) or interrupted`);
    const { commit, conflict } = await retryBase(file.declaration);
    if (conflict !== null) {
      const detail = `${conflict}; waves.retry tries again after that merge`;
      await appendWaveEvents(id, (fold) => (waveFinal(fold.stage) ? null : [{ kind: "stage", stage: "blocked", reason: "conflict", detail }]));
      return { wave: (await lookWave(id)).view, commit, retried: [], refused: [] };
    }
    // Blocked with tasks not started or not finished (a launch failed): build again, the runner starts them. Blocked
    // otherwise: review and merge again from the rebase. Interrupted: the runner resumes the stage the log holds.
    if (view.stage === "blocked") {
      // Blocked at its start: queued again, it starts once its branch can.
      const unfinished = view.tasks.some((task) => task.state !== "done" && task.state !== "cancelled");
      let to: WaveStage = unfinished || view.stackedOn.length > 0 ? "building" : "reviewing";
      // An orchestrator that ended without orchestration or without a task: its turn runs again.
      if (file.fold.goal !== undefined && file.fold.orchestration === null) to = "orchestrating";
      if (!file.fold.started) to = "queued";
      // Blocked by a failed gate proof: the target's tip is proven again.
      const reproved = await reproveWave(file.fold, env ?? process.env);
      await moveWave(id, "blocked", to, "retry needs blocked or interrupted", reproved === null ? [] : [reproved]);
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
    return { wave: (await lookWave(id)).view, commit, retried, refused };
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
    for (const fold of wavesAfter(id, await listWaves({ scope: "open" }))) {
      if (fold.started) await pokeWave(fold.id, env).catch(() => undefined);
      else await recordNeverStart(fold).catch(() => undefined);
    }
    const failures = await cancelWaveWork(id, env);
    await recordWaveTotals(id);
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
      const blockers = removalBlockers(removed, await listWaves({ scope: "open" }));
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
      await detachOrphanedBranch(repo, declaration.branch);
      // Only a branch the target has all of: a merged wave's (a `squash` wave's runner deleted it already, its commits
      // stay under their ref, which the factory never deletes), or an empty one of a wave that never started. Any other
      // branch may hold work nobody merged.
      const empty = async () => (await runCommand(["git", "merge-base", "--is-ancestor", branch, target], { cwd: repo })).exitCode === 0;
      const isHeldByOpenWave = (await listWaves({ repo, scope: "open" })).some(({ fold }) => fold.id !== id && fold.branch === branch && fold.stage !== "merged" && fold.stage !== "cancelled");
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

/** The reviewer's `notify_supervisor`: one `note` event, which `notify.ts` turns into one notice to the wave's origin. */
export async function noteToSupervisor(waveId: string, text: string, taskId: string | null, by?: "orchestrator" | "plan" | "plan_failed", card?: FactoryCard): Promise<void> {
  await appendWaveEvents(waveId, [{ kind: "note", text, taskId, ...(by === undefined ? {} : { by }), ...(card === undefined ? {} : { card }) }]);
}

/** The wave's stage, `interrupted (<stage> ...)` when no runner drives it. */
function waveStageText(view: WaveView): string {
  return view.interrupted ? `interrupted (${view.stage}, no runner)` : view.stage;
}

/** Appends `ahead` and the stage `to` when the wave is at `from` (compare-and-append), else `refused` naming `what`. */
async function moveWave(id: string, from: WaveStage, to: WaveStage, what: string, ahead: NewWaveEvent[] = []): Promise<void> {
  await appendWaveEvents(id, (fold) => {
    if (fold.stage !== from) throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage}, ${what}`);
    return [...ahead, { kind: "stage", stage: to, reason: null }];
  });
}

/** The records of the wave's tasks (those it started and that were not removed). */
export async function waveRecords(id: string): Promise<TaskRecord[]> {
  return (await listTasks()).filter((record) => record.wave === id);
}
