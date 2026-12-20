/**
 * The steps of a task that read or change its wave: the one lookup of a task (an id or a unique prefix, or a wave and
 * the task's key or id in it), the task lock, and the checked steps start, retry, cancel, remove and message take.
 * - A message to a wave's pending task is queued in its wave's log (`queueMessage`); `startWaveTasks` delivers it
 * - Each step throws the task's `refusal` (`task-views.ts`) for its action before it acts
 * - `cancelTask` stops a live runner first: two Pi processes never share a session; a wave's pending task is dropped
 *   in its wave's log instead (`cancelPendingWaveTask`)
 * - A task outside a wave never targets an open wave's branch (invariant 13, `startLoneTask`)
 * - `messageTask` is the checked step; `launch.ts`' `messageTask` (imported as `deliverMessage`) only delivers
 * - A message of a sender opens with its sender line; a supervisor's message to a task of an orchestrated wave is also
 *   a `message` event of the wave, so its orchestrator is told it. The factory's own deliveries carry no sender
 */
import type { StoredSettings, WaveView } from "../answers.ts";
import { deleteTask, messageTask as deliverMessage, launchTask, requireRunnerStarted, sendCommand, stopRunners, type LaunchInput, type RunnerEnv } from "../task/launch.ts";
import { unlockFile } from "../base/lock.ts";
import { checkedOutBranch } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import { requireModels } from "../base/models.ts";
import { loadSettings, resolveSettings, taskCoderTier } from "../base/settings.ts";
import { readFactoryStates } from "../task/session-inbox.ts";
import { cancelScouts } from "../agents/scouts.ts";
import { droppedWork, sendToRestingTask } from "../task/task-steps.ts";
import { refusal, type TaskActionName, type TaskView } from "../task/task-views.ts";
import { listTasks, lockTask, taskLockPath, type TaskRecord } from "../task/tasks.ts";
import { byId, FactoryError, nonEmpty, short } from "../base/util.ts";
import { waveFinal, type FoldedTask, type NewWaveEvent } from "./wave-record.ts";
import { appendWaveEvents, findWave, listWaves, pokeWave } from "./wave-store.ts";
import { lookWave, taskView, taskWave } from "./wave-views.ts";

/** A wave's task that has not started: its id, its key and its wave. */
export type PendingWaveTask = { id: string; key: string; wave: string };

/** The task whose id is `id` or starts with it: its record, else the first such pending task of the waves. */
export async function findTaskOrPending(id: string): Promise<TaskRecord | PendingWaveTask> {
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
export async function findTask(id: string): Promise<TaskRecord> {
  const found = await findTaskOrPending(id);
  if (!isPending(found)) return found;
  throw new FactoryError("refused", `task ${short(found.id)} (${found.key} of wave ${short(found.wave)}) has not started yet: tasks.update changes it, tasks.cancel drops it, tasks.message queues a message for it, waves.get shows it`);
}

/** What `tasks.cancel` answers for a wave's pending task. */
export interface PendingCancel {
  wave: WaveView;
  key: string;
  /** The keys of the tasks whose `after` named it and lost it. */
  waited: string[];
}

/**
 * Drops a wave's pending task in one compare-and-append: a `tasks` event with it `dropped`, and an `update` per task
 * whose `after` names it, without that key, so they can start instead of being stranded. Then pokes the wave.
 */
export async function cancelPendingWaveTask({ key, wave }: PendingWaveTask, env: RunnerEnv | undefined): Promise<PendingCancel> {
  const shown = short(wave);
  let waited: string[] = [];
  await appendWaveEvents(wave, (fold) => {
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${shown} is ${fold.stage}, its tasks cannot be cancelled`);
    // Found pending by `findTaskOrPending`, and a fold never loses a task.
    const task = fold.tasks.find((candidate) => candidate.key === key)!;
    if (task.dropped) throw new FactoryError("refused", `task ${key} of wave ${shown} is cancelled already`);
    if (task.started || task.launching) throw new FactoryError("refused", `task ${key} of wave ${shown} has started meanwhile: cancel it again once it runs`);
    const waiting = fold.tasks.filter((other) => other.after.includes(key));
    waited = waiting.map((other) => other.key);
    const unblocked: NewWaveEvent[] = waiting.map((other) => ({ kind: "update", key: other.key, after: other.after.filter((name) => name !== key) }));
    return [{ kind: "tasks", tasks: [], dropped: [key] }, ...unblocked];
  });
  // Best effort, as `pokeWaveOf`: the drop is written already.
  await pokeWave(wave, env).catch(() => undefined);
  return { wave: (await lookWave(wave)).view, key, waited };
}

/** A task as an action names it: by `id`, or by `wave` and its `key` or `id` in that wave (an orchestrator's call). */
export interface TaskName {
  id?: string;
  wave?: string;
  key?: string;
}

/** The task of `wave` whose key is `name`, else whose id is or starts with it; `not_found` when the wave has none. */
export async function findWaveTask(wave: string, name: string): Promise<{ waveId: string; task: FoldedTask }> {
  const { declaration, fold } = await findWave(wave);
  const waveId = declaration.id;
  const task = fold.tasks.find((candidate) => candidate.key === name) ?? byId(fold.tasks, (candidate) => candidate.id, name, `task of wave ${short(waveId)}`);
  return { waveId, task };
}

/** The id of the task `name` names, exactly one way; a name its wave lacks is `not_found`. */
export async function namedTaskId({ id, wave, key }: TaskName, action: string): Promise<string> {
  const isNamedById = id !== undefined && wave === undefined && key === undefined;
  if (isNamedById) return id;
  const nameInWave = id === undefined ? key : key === undefined ? id : undefined;
  if (wave === undefined || nameInWave === undefined) throw new FactoryError("invalid", `${action} names its task either by id, or by wave and its key or id`);
  return (await findWaveTask(wave, nameInWave)).task.id;
}

/** Throws the task's refusal of `action`. */
export async function requireAction(record: TaskRecord, view: TaskView, action: TaskActionName): Promise<void> {
  const refused = refusal(view, action, await taskWave(record));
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
 * After a task of a wave runs again (`tasks.retry`, `tasks.message`): a runner that rested sees it run,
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

/** Who sent a task a message: the orchestrator through its `factory` tool, the supervisor through any other call. */
export type MessageSender = "supervisor" | "orchestrator";

const SENDER_LINES: Record<MessageSender, string> = { supervisor: "From the supervisor:", orchestrator: "From your orchestrator:" };

/**
 * `tasks.message`: the checks, then the text delivered (a resting task: through a new runner that takes the task lock;
 * a live runner: handed to it and seen delivered), then its wave poked. `sender` absent: the factory's own delivery.
 */
export async function messageTask(record: TaskRecord, text: string, env: RunnerEnv | undefined, sender?: MessageSender): Promise<void> {
  await requireAction(record, await taskView(record), "tasks.message");
  await deliverMessage(record, sender === undefined ? text : fromSender(text, sender), env);
  if (sender === "supervisor") await tellOrchestrator(record, text);
  await pokeWaveOf(record, env);
}

const fromSender = (text: string, sender: MessageSender): string => `${SENDER_LINES[sender]}\n${text}`;

/** What `tasks.message` answers for a wave's pending task: its message is queued until the task starts. */
export interface QueuedMessage {
  wave: WaveView;
  key: string;
  queued: true;
}

/**
 * `tasks.message` to a wave's pending task: an `update` event holding the message with its sender line, which
 * `startWaveTasks` delivers once the task started; a supervisor's is also a wave `message` its orchestrator is told.
 */
export async function queueMessage({ key, wave }: PendingWaveTask, text: string, env: RunnerEnv | undefined, sender: MessageSender): Promise<QueuedMessage> {
  const shown = short(wave);
  await appendWaveEvents(wave, (fold) => {
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${shown} is ${fold.stage}, its tasks take no messages`);
    // Found pending by `findTaskOrPending`, and a fold never loses a task.
    const task = fold.tasks.find((candidate) => candidate.key === key)!;
    if (task.dropped) throw new FactoryError("refused", `task ${key} of wave ${shown} is cancelled`);
    // A launch in flight still delivers it: `startWaveTasks` reads the queue after the task's `task` event.
    if (task.started) throw new FactoryError("refused", `task ${key} of wave ${shown} has started meanwhile: send the message again`);
    const queued: NewWaveEvent = { kind: "update", key, message: fromSender(text, sender) };
    if (sender !== "supervisor" || fold.goal === undefined) return [queued];
    return [queued, { kind: "message", text: `The supervisor sent task ${key} this message, queued until it starts:\n${text}` }];
  });
  await pokeWave(wave, env).catch(() => undefined);
  return { wave: (await lookWave(wave)).view, key, queued: true };
}

/** A supervisor's message to a task of an orchestrated wave, appended as a wave `message` its orchestrator is told. */
async function tellOrchestrator(record: TaskRecord, text: string): Promise<void> {
  if (record.wave === null) return;
  await appendWaveEvents(record.wave, (fold) => {
    const key = fold.tasks.find((task) => task.id === record.id)?.key;
    if (fold.goal === undefined || key === undefined) return null;
    return [{ kind: "message", text: `The supervisor sent task ${key} this message, delivered to it already:\n${text}` }];
  });
}

/** `tasks.retry`: the checked retry, then `message` sent as `tasks.message` sends it, else its wave poked. */
export async function retryTask(record: TaskRecord, message: string | undefined, env: RunnerEnv | undefined, sender: MessageSender): Promise<void> {
  await retryRestingTask(record, env);
  if (message === undefined) await pokeWaveOf(record, env);
  else await messageTask(record, message, env, sender);
}

/** `tasks.cancel` of a started task: its refusal, else cancelled. */
export async function cancelCheckedTask(record: TaskRecord, env: RunnerEnv | undefined): Promise<void> {
  await requireAction(record, await taskView(record), "tasks.cancel");
  await cancelTask(record, env);
}

/** `tasks.remove`: its branch and record deleted under the task lock; `dropped` what `force` dropped, or null. */
export async function removeTask(record: TaskRecord, force: boolean): Promise<{ removed: string; dropped: string | null }> {
  return withTaskLock(
    record,
    (view) => requireAction(record, view, "tasks.remove"),
    async () => {
      const dropped = await droppedWork(record, force);
      await deleteTask(record);
      return { removed: record.id, dropped };
    },
  );
}

/**
 * `tasks.start`: a task outside a wave launched on the branch checked out in `cwd`, once its models are available;
 * answers its view.
 */
export async function startLoneTask({ cwd, ...input }: Omit<LaunchInput, "target" | "beforeRecord"> & { overrides: StoredSettings; cwd: string | undefined }): Promise<TaskView> {
  const { repo, role, tier } = input;
  const resolved = resolveSettings([await loadSettings(repo), input.overrides]);
  // DECISION GATE: Task coder model: factory, from the resolved settings' coder tiers; the supervisor's per-call tier and thinking level
  await requireModels({ coder: resolved.models[taskCoderTier(resolved, role ?? "coder", tier)] });
  const target = await checkedOutBranch(runCommand, cwd);
  await requireNoOpenWaveBranch(repo, target);
  // Again once the branch exists: a wave declared on the branch meanwhile (a racing `waves.start`) wins.
  const beforeRecord = (branch: string) => requireNoOpenWaveBranch(repo, branch);
  return taskView(await launchTask({ ...input, target, beforeRecord }));
}
