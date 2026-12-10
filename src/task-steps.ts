/**
 * The steps of a task other modules call: the one lookup of a task (an id or a unique prefix, or a wave and key), the
 * task lock, and the checked steps approve, retry, cancel, message and remove take.
 * - Each step throws the task's `refusal` (`task-views.ts`) for its action before it acts
 * - `cancelTask` stops a live runner first: two Pi processes never share a session; a wave's pending task is dropped
 *   in its wave's log instead (`cancelPendingWaveTask`)
 * - A task outside a wave never targets an open wave's branch (invariant 13)
 * - `sessionWave` and `retitleSessionTask` serve the task's Pi session (`pi/index.ts`)
 * - `messageTask` is the checked step; `launch.ts`' `messageTask` (imported as `deliverMessage`) only delivers
 */
import { byId, nonEmpty } from "./action.ts";
import type { WaveView } from "./answers.ts";
import { brainstormSession, findBrainstorm } from "./brainstorm.ts";
import { withContractsLock } from "./contracts.ts";
import { messageTask as deliverMessage, requireRunnerStarted, sendCommand, stopRunners, liveRunners, unmergedWork, type RunnerEnv, type UnmergedWork } from "./launch.ts";
import { unlockFile } from "./lock.ts";
import { readFactoryStates, taskMainBranch } from "./runner.ts";
import { cancelScouts } from "./scouts.ts";
import { refusal, taskView, taskWaveStage, type TaskActionName, type TaskView } from "./task-views.ts";
import { listTasks, lockTask, sessionTask, taskLockPath, writeTask, type TaskRecord } from "./tasks.ts";
import { testFiles } from "./task-shape.ts";
import { FactoryError, plural, short } from "./util.ts";
import { waveFinal, type NewWaveEvent, type WaveFile } from "./wave-record.ts";
import { appendWaveEvents, findWave, listWaves, pokeWave, readWave } from "./wave-store.ts";
import { lookWave } from "./wave-views.ts";

/** A wave's task that has not started: its id, its key and its wave. */
export type PendingWaveTask = { id: string; key: string; wave: string };

/** The task whose id is `id` or starts with it: its record, else the first such pending task of the waves. */
export async function findTaskOrPending(id: unknown): Promise<TaskRecord | PendingWaveTask> {
  try {
    return byId(await listTasks(), (task) => task.id, id, "task");
  } catch (error) {
    const wanted = nonEmpty(id)?.trim();
    if (!(error instanceof FactoryError) || error.code !== "not_found" || wanted === undefined) throw error;
    for (const file of await listWaves()) {
      const pending = file.fold.tasks.find((task) => !task.started && task.id.startsWith(wanted));
      if (pending !== undefined) return { id: pending.id, key: pending.key, wave: file.declaration.id };
    }
    throw error;
  }
}

export const isPending = (found: TaskRecord | PendingWaveTask): found is PendingWaveTask => "key" in found;

/** The task whose id is `id` or starts with it; a wave's pending task is refused. */
export async function findTask(id: unknown): Promise<TaskRecord> {
  const found = await findTaskOrPending(id);
  if (!isPending(found)) return found;
  throw new FactoryError("refused", `task ${short(found.id)} (${found.key} of wave ${short(found.wave)}) has not started yet: tasks.update changes it, tasks.cancel drops it, waves.get shows it`);
}

/** What `tasks.cancel` answers for a wave's pending task. */
export interface PendingCancel {
  wave: WaveView;
  key: string;
}

/**
 * Drops a wave's pending task in one compare-and-append: a `tasks` event with it `dropped`, and an `update` per task
 * whose `after` names it, without that key, so they can start instead of being stranded. Then pokes the wave.
 */
export async function cancelPendingWaveTask({ key, wave }: PendingWaveTask, env: RunnerEnv | undefined): Promise<PendingCancel> {
  const shown = short(wave);
  await appendWaveEvents(wave, (fold) => {
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${shown} is ${fold.stage}, its tasks cannot be cancelled`);
    // Found pending by `findTaskOrPending`, and a fold never loses a task.
    const task = fold.tasks.find((candidate) => candidate.key === key)!;
    if (task.dropped) throw new FactoryError("refused", `task ${key} of wave ${shown} is cancelled already`);
    if (task.started || task.launching) throw new FactoryError("refused", `task ${key} of wave ${shown} has started meanwhile: cancel it by its task id (waves.get shows it) once it runs`);
    const waiting = fold.tasks.filter((other) => other.after.includes(key));
    const unblocked: NewWaveEvent[] = waiting.map((other) => ({ kind: "update", key: other.key, after: other.after.filter((name) => name !== key) }));
    return [{ kind: "tasks", tasks: [], dropped: [key] }, ...unblocked];
  });
  // Best effort, as `pokeWaveOf`: the drop is written already.
  await pokeWave(wave, env).catch(() => undefined);
  return { wave: (await lookWave(wave)).view, key };
}

/** A task as an action names it: by `id`, or by `wave` and `key`. */
export interface TaskName {
  id?: string;
  wave?: string;
  key?: string;
}

/** The id of the task `name` names, exactly one way; a key its wave lacks is `not_found`. */
export async function namedTaskId(name: TaskName, action: string): Promise<string> {
  const isNamedById = name.id !== undefined && name.wave === undefined && name.key === undefined;
  const isNamedByKey = name.id === undefined && name.wave !== undefined && name.key !== undefined;
  if (isNamedById) return name.id as string;
  if (!isNamedByKey) throw new FactoryError("invalid", `${action} names its task either by id or by wave and key`);
  const file = await findWave(name.wave);
  const task = file.fold.tasks.find((candidate) => candidate.key === name.key);
  if (task === undefined) throw new FactoryError("not_found", `wave ${short(file.declaration.id)} has no task ${name.key}`);
  return task.id;
}


/** Throws the task's refusal of `action`. */
export async function requireAction(record: TaskRecord, view: TaskView, action: TaskActionName): Promise<void> {
  const refused = refusal(view, action, await taskWaveStage(record));
  if (refused !== null) throw refused;
}

/**
 * Runs `act` holding the task lock; a lock `act` handed to a runner stays with it. `check` runs first without the lock
 * (a refusal names the state, not the lock) and again under it.
 */
export async function withTaskLock<T>(record: TaskRecord, check: (view: TaskView) => Promise<void>, act: (view: TaskView) => Promise<T>): Promise<T> {
  await check(await taskView(record));
  await lockTask(record.id);
  try {
    const view = await taskView(record);
    await check(view);
    return await act(view);
  } finally {
    await unlockFile(taskLockPath(record.id));
  }
}

async function requireNoRunner(record: TaskRecord): Promise<void> {
  if ((await liveRunners(record)).length > 0) throw new FactoryError("busy", `the runner of task ${short(record.id)} is still ending, try again in a few seconds`);
}

/** A command for a task at rest goes through a new runner; the last one must have ended first. */
async function sendToRestingTask(record: TaskRecord, message: string, env: RunnerEnv | undefined): Promise<void> {
  await requireNoRunner(record);
  await sendCommand(record, message, env);
}

/** `1 unmerged commit (not on main)`, the count always named. */
function unmergedText(work: UnmergedWork, target: string | undefined): string {
  return `${plural(work.commits, "unmerged commit")} (not on ${target ?? "any other branch"})`;
}

/**
 * Cancels a task (`tasks.cancel` after its state check): the runner holds the task lock until it exits, so stop it,
 * then take the lock and send `/factory cancel`.
 */
export async function cancelTask(record: TaskRecord, env: RunnerEnv | undefined): Promise<void> {
  await cancelScouts({ kind: "task", id: record.id });
  await stopRunners(record);
  const sent = await withTaskLock(
    record,
    async () => undefined,
    async (view) => {
      // A runner stopped before the task was recorded leaves nothing to cancel in the session.
      if (view.state === null) return undefined;
      const statesBefore = (await readFactoryStates(record.sessionDir, record.sessionId)).count;
      await sendCommand(record, "/factory cancel", env);
      return { interrupted: view.interrupted, statesBefore };
    },
  );
  if (sent?.interrupted) await requireRunnerStarted(record, sent.statesBefore);
}

/**
 * What removing the task would drop; refused (detail `force`) without `force` when that is anything. `landed`: its
 * commits are merged whatever its branch holds (a done task of a merged wave: squashed or rebased, they are copies there).
 */
export async function droppedWork(record: TaskRecord, force: boolean, landed = false): Promise<string | null> {
  const target = await taskMainBranch(record.sessionDir, record.sessionId);
  const work = await unmergedWork(record, target);
  if (landed) work.commits = 0;
  const dropsWork = work.commits > 0;
  if (dropsWork && !force) {
    throw new FactoryError("refused", `task ${short(record.id)} has ${unmergedText(work, target)}, give force: true to remove it anyway`, { force: true });
  }
  return dropsWork ? unmergedText(work, target) : null;
}

/**
 * Refuses a task outside a wave whose target is the branch of a wave not merged or cancelled (invariant 13): the wave
 * would neither wait for it nor watch it, and its gates and reviewer would see a change none of its tasks made.
 */
export async function requireNoOpenWaveBranch(repo: string, target: string): Promise<void> {
  for (const file of await listWaves({ repo, scope: "open" })) {
    const { stage, id, branch } = file.fold;
    if (branch !== target) continue;
    if (waveFinal(stage)) continue;
    throw new FactoryError(
      "refused",
      `${target} is the branch of wave ${short(id)}, which is ${stage}: only the wave's own tasks reach it; give the work to the wave with waves.add`,
    );
  }
}

/**
 * `tasks.approve` but the poke of its wave: the checks, `/factory approve` to its session and the wait until its
 * runner wrote `merging`, so a wait right after it does not see the task resting still.
 */
export async function approveRestingTask(record: TaskRecord, env?: RunnerEnv): Promise<void> {
  const statesBefore = await withTaskLock(record, (view) => requireAction(record, view, "tasks.approve"), async () => {
    const { count } = await readFactoryStates(record.sessionDir, record.sessionId);
    await sendToRestingTask(record, "/factory approve", env);
    return count;
  });
  await requireRunnerStarted(record, statesBefore);
}

/**
 * After a task of a wave runs again (`tasks.retry`, `tasks.message`, `tasks.approve`): a runner that rested sees it run,
 * so a stuck wave is not taken for interrupted meanwhile. Best effort: the task's action has happened already, and a
 * failed poke leaves only what `waves.retry` sets right.
 */
export async function pokeWaveOf(record: TaskRecord, env?: RunnerEnv): Promise<void> {
  if (record.wave) await pokeWave(record.wave, env).catch(() => undefined);
}

/**
 * `tasks.retry` but the poke of its wave: the checks (blocked, cancelled or interrupted, continuable),
 * `/factory retry` to its session, and for an interrupted task the wait until its runner started. Throws the refusal
 * as a `FactoryError`. `waves.retry` retries its interrupted tasks through it and pokes the wave once.
 */
export async function retryRestingTask(record: TaskRecord, env?: RunnerEnv): Promise<void> {
  // An interrupted task is set right by the session's start (`resumeTask`) before the retry runs; one without a state
  // never started: it gets its start command again.
  const sent = await withTaskLock(record, (view) => requireAction(record, view, "tasks.retry"), async (view) => {
    const statesBefore = (await readFactoryStates(record.sessionDir, record.sessionId)).count;
    await sendToRestingTask(record, view.state === null ? record.start : "/factory retry", env);
    return { interrupted: view.interrupted, statesBefore };
  });
  if (sent.interrupted) await requireRunnerStarted(record, sent.statesBefore);
}

/** The checked `from` ids: each a live idea or decision of the brainstorm the caller's session has open (else the task repo's); undefined when absent or empty. */
export async function fromParam(repo: string, value: string[] | undefined, origin: string | null): Promise<string[] | undefined> {
  if (value === undefined || value.length === 0) return undefined;
  if (value.some((id) => id === "")) throw new FactoryError("invalid", "from must be an array of non-empty strings");
  const brainstormRepo = (origin === null ? null : brainstormSession(origin)?.repo) ?? repo;
  const brainstorm = findBrainstorm(brainstormRepo);
  const known = new Set<string>();
  for (const name of ["idea", "decision"] as const) {
    for (const item of brainstorm === null ? [] : await brainstorm.logs[name].state()) known.add(item.id);
  }
  const unknown = value.filter((id) => !known.has(id));
  if (unknown.length > 0) throw new FactoryError("invalid", `from names no idea or decision of the brainstorm of ${brainstormRepo}: ${unknown.join(", ")}`);
  return value;
}

/**
 * `tasks.message`: the checks, then the text delivered (a resting task: through a new runner that takes the task lock;
 * a live runner: handed to it and seen delivered), then its wave poked.
 */
export async function messageTask(record: TaskRecord, text: string, env: RunnerEnv | undefined): Promise<void> {
  await requireAction(record, await taskView(record), "tasks.message");
  await deliverMessage(record, text, env);
  await pokeWaveOf(record, env);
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
  const waveTask = tasks.find((task) => task.id === record.id);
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
    const task = fold.tasks.find((candidate) => candidate.id === record.id);
    return task === undefined ? null : [{ kind: "update", key: task.key, title }];
  });
}
