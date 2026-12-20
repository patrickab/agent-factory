/**
 * A declared wave adjusted: `updateTask` (`tasks.update`) and `updateWave` (`waves.update`), a coder's handover
 * (`handOver`), and the wave runner's side of a task's launch (`launchSpec`).
 * - Every change is an `update` event in the wave's log, checked and appended under its log lock
 * - A changed goal returns a started orchestrated wave to `orchestrating`: its orchestrator takes a turn before it reviews
 * - A changed `after` queues a wave none of whose tasks started after other waves
 * - A pending task changes whole; a started one only its body, while its wave is orchestrating or building and the task
 *   is neither done, cancelled nor merging: its coder is sent the changed parts of its rendering first, then the body is stored
 * - A wave's specifications are checked against its plan by the caller's plan step (`WavePlanSteps`): plan/ lies above wave
 */
import { findTask, findTaskOrPending, findWaveTask, isPending, messageTask, type TaskName } from "./wave-task-steps.ts";
import { resolveAfter } from "./wave-queue.ts";
import { specificationIds, type WavePlanSteps } from "./wave-declare.ts";
import { lookWave, taskView } from "./wave-views.ts";
import { requireModels } from "../base/models.ts";
import type { Tier, WaveView } from "../answers.ts";
import { resolveSettings, roleModel } from "../base/settings.ts";
import { readTask } from "../task/tasks.ts";
import { requireConventionalTitle } from "../task/commitmsg.ts";
import { FactoryError, nonEmpty, short } from "../base/util.ts";
import { checkTaskBody, taskMarkdown, type StructuredBody, type TextBody } from "../task/task-shape.ts";
import { changesNote, contractChanges } from "./contracts.ts";
import { messageTask as deliverMessage, type RunnerEnv } from "../task/launch.ts";
import type { TaskRecord } from "../task/tasks.ts";
import { waveClosed, waveFinal, type FoldedTask, type NewWaveEvent } from "./wave-record.ts";
import { liveWaveRunners, pokeWave, appendWaveEvents, listWaves, readWave, findWave } from "./wave-store.ts";
import { checkTaskGraph, startsTasks } from "./wave-tasks.ts";

/**
 * The runner is about to launch the pending task `key`: records a `launch` event and resolves with its spec as folded
 * under the log lock (the latest update in), null when it is no longer pending, the wave no longer builds or its `after`
 * is no longer the one (`after`) the scheduler found done.
 */
export async function launchSpec(id: string, key: string, after: readonly string[]): Promise<FoldedTask | null> {
  let spec = null as FoldedTask | null;
  await appendWaveEvents(id, (fold) => {
    const task = fold.tasks.find((candidate) => candidate.key === key);
    if (!startsTasks(fold.stage) || task === undefined || task.started || task.dropped) return null;
    // Its `after` changed since the scheduler judged it startable: the next look judges it again.
    if (task.after.length !== after.length || task.after.some((name) => !after.includes(name))) return null;
    spec = { ...task, after: [...task.after] };
    return [{ kind: "launch", key }];
  });
  return spec;
}

/** A given text, `invalid` when empty; a title must be a conventional one. */
function textParam(action: string, key: "title" | "request" | "goal", given: string | undefined): string | undefined {
  if (given === undefined) return undefined;
  const value = nonEmpty(given);
  if (value === undefined) throw new FactoryError("invalid", `${action}: ${key} must not be empty`);
  if (key === "title") requireConventionalTitle(`${action}: title`, value);
  return value;
}

const started = (key: string, wave: string, done = false) =>
  new FactoryError("refused", `task ${key} of wave ${short(wave)} has started: ${done ? "" : "only its body can change, "}add a task with waves.add`);

/** A task's change: the task by `id` or by `wave` and `key`, the fields that replace its own whole. */
export type TaskUpdate = TaskName & BodyFields & { title?: string; after?: string[]; model?: Tier };

/** What `tasks.update` answers: `told` when a coder was sent the change, `request` the task's markdown after a body change. */
export interface TaskUpdated {
  wave: WaveView;
  key: string;
  changed: boolean;
  told: boolean;
  request?: string;
}

/** `tasks.update`: a pending task's change appended as one `update` event, a started task's body sent to its coder and stored. */
export async function updateTask(update: TaskUpdate, env?: RunnerEnv): Promise<TaskUpdated> {
  const wanted = nonEmpty(update.id)?.trim() || undefined;
  const waveWanted = nonEmpty(update.wave)?.trim() || undefined;
  const keyWanted = nonEmpty(update.key)?.trim() || undefined;
  const isNamedById = wanted !== undefined && update.wave === undefined && update.key === undefined;
  const nameInWave = update.id === undefined ? keyWanted : update.key === undefined ? wanted : undefined;
  if (!isNamedById && (waveWanted === undefined || nameInWave === undefined)) {
    throw new FactoryError("invalid", "tasks.update names its task either by id (waves.get shows it), or by wave and its key or id");
  }
  const title = textParam("tasks.update", "title", update.title);
  const request = textParam("tasks.update", "request", update.request);
  const givenBody: BodyFields = Object.fromEntries(STRUCTURED_FIELDS.filter((field) => update[field] !== undefined).map((field) => [field, update[field]]));
  if (request !== undefined) givenBody.request = request;
  const isBodyGiven = Object.keys(givenBody).length > 0;
  const after = update.after === undefined ? undefined : [...new Set(update.after)];
  const model = update.model;
  if (title === undefined && !isBodyGiven && after === undefined && model === undefined) throw new FactoryError("invalid", "tasks.update needs title, after, model or a body field (request, change, contracts, tests)");

  // A pending task lives only in its wave's log; a started one has its record.
  const named = !isNamedById && waveWanted !== undefined && nameInWave !== undefined ? await findWaveTask(waveWanted, nameInWave) : undefined;
  const found = named === undefined ? await findTaskOrPending(wanted!) : named.task.started ? await findTask(named.task.id) : undefined;
  if (found !== undefined && !isPending(found)) {
    const record = found;
    if (record.wave === null) throw new FactoryError("refused", `task ${short(record.id)} belongs to no wave; send it a message with tasks.message`);
    const isOnlyBody = isBodyGiven && title === undefined && after === undefined && model === undefined;
    if (!isOnlyBody) {
      const key = (await readWave(record.wave)).fold.tasks.find((task) => task.id === record.id)?.key ?? short(record.id);
      throw started(key, record.wave, (await taskView(record)).state === "done");
    }
    return changeStartedBody(record, record.wave, givenBody, env);
  }
  const { wave: waveId, key } = found ?? { wave: named!.waveId, key: named!.task.key };
  const shown = short(waveId);
  // DECISION GATE: Task tier change: the supervisor via tasks.update `model`, checked against the wave's overrides
  if (model !== undefined) await requireModels({ coder: roleModel(resolveSettings([(await readWave(waveId)).declaration.overrides]), "coder", model) });

  let changedRequest: string | undefined;
  const appended = await appendWaveEvents(waveId, async (fold) => {
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${shown} is ${fold.stage}, its tasks cannot change`);
    const task = fold.tasks.find((candidate) => candidate.key === key);
    if (task === undefined) throw new FactoryError("not_found", `wave ${shown} has no task ${key}`);
    if (task.dropped) throw new FactoryError("refused", `task ${key} of wave ${shown} was dropped (it could never start): add a task with waves.add`);
    // Read under the log lock, so no launch slips in between. A record under its id: `launchTask` wrote it
    // (a runner that died before its `task` event; the next one adopts it). A `launch` event without a live runner and
    // without a record is a launch that died with it: the task is pending.
    if (await isTaskStarted(waveId, task)) throw started(key, waveId);
    // The changed task first: a cycle through it is named from it.
    if (after !== undefined) checkTaskGraph([{ key, after }, ...fold.tasks.filter((other) => other.key !== key)]);
    const event: NewWaveEvent = { kind: "update", key };
    if (title !== undefined && title !== task.title) event.title = title;
    const bodyChanges = changedBody(task, givenBody);
    Object.assign(event, bodyChanges);
    if (Object.keys(bodyChanges).length > 0) changedRequest = taskMarkdown({ ...task, ...bodyChanges });
    if (after !== undefined && after.join("\0") !== task.after.join("\0")) event.after = after;
    if (model !== undefined && model !== task.model) event.model = model;
    return Object.keys(event).length > 2 ? [event] : null;
  });
  // A new `after` may let it start now; a failed poke is left to the next one.
  if (appended !== null) await pokeWave(waveId, env).catch(() => undefined);
  return { wave: (await lookWave(waveId)).view, key, changed: appended !== null, told: false, ...(changedRequest === undefined ? {} : { request: changedRequest }) };
}

/** The body fields `tasks.update` takes, as given: `request` for a text task, the others for a structured one. */
type BodyFields = Partial<TextBody & StructuredBody>;
const TEXT_FIELDS = ["request"] as const;
const STRUCTURED_FIELDS = ["change", "contracts", "tests"] as const;

/** The fields of `given` that change `task`'s body, checked whole by `checkTaskBody`; a field of the other kind is `invalid`. */
function changedBody(task: FoldedTask, given: BodyFields): BodyFields {
  const fields: readonly string[] = "change" in task ? STRUCTURED_FIELDS : TEXT_FIELDS;
  const foreign = Object.keys(given).filter((field) => !fields.includes(field));
  if (foreign.length > 0) throw new FactoryError("invalid", `task ${task.key} takes ${fields.join(", ")} as its body, not ${foreign.join(", ")}`);
  const stored = task as Record<string, unknown>;
  const current = Object.fromEntries(fields.map((field) => [field, stored[field]]));
  const body: Record<string, unknown> = checkTaskBody({ ...current, ...given }, `task ${task.key}`);
  return Object.fromEntries(Object.entries(body).filter(([field, value]) => !Bun.deepEquals(value, stored[field])));
}

/** Waves whose started tasks can still act on a changed request. */
const TAKES_CHANGED_REQUEST = new Set(["orchestrating", "building"]);
const TASK_STATES_PAST_CHANGE = new Set(["done", "cancelled", "merging"]);

/**
 * A started task's new body: its coder is sent the changed parts of its rendering, then the `update` event stores it.
 * Told implies stored: every refusal comes before the message, so a refused update told the coder nothing.
 */
async function changeStartedBody(record: TaskRecord, waveId: string, given: BodyFields, env?: RunnerEnv): Promise<TaskUpdated> {
  const { fold } = await readWave(waveId);
  const task = fold.tasks.find((candidate) => candidate.id === record.id);
  const key = task?.key ?? short(record.id);
  const { state } = await taskView(record);
  const isActionable = TAKES_CHANGED_REQUEST.has(fold.stage) && !(state !== null && TASK_STATES_PAST_CHANGE.has(state));
  if (task === undefined || !isActionable) {
    throw new FactoryError("refused", `task ${key} of wave ${short(waveId)} is ${state ?? "starting"} in a wave that is ${fold.stage}: its request cannot change any more; add a task with waves.add`);
  }
  const bodyChanges = changedBody(task, given);
  const before = taskMarkdown(task);
  const request = taskMarkdown({ ...task, ...bodyChanges });
  const changes = contractChanges(new Map([["request", before]]), new Map([["request", request]]));
  if (changes.length === 0) return { wave: (await lookWave(waveId)).view, key, changed: false, told: false };
  await deliverMessage(record, changesNote("Your task's request changed, follow the new text of the parts below (the rest of it holds):", changes), env);
  // Computed under the lock from the task as the log holds it now: once the coder was told, the store never refuses.
  await appendWaveEvents(waveId, (current) => {
    const currentTask = current.tasks.find((candidate) => candidate.key === key)!;
    const fields = changedBody(currentTask, given);
    return Object.keys(fields).length > 0 ? [{ kind: "update", key, ...fields }] : null;
  });
  return { wave: (await lookWave(waveId)).view, key, changed: true, told: true, request };
}

/** A wave's change: `after` names waves by tag or id, `specifications` replaces the ids it serves. */
export interface WaveUpdate {
  id: string;
  title?: string;
  request?: string;
  goal?: string;
  specifications?: string[];
  after?: string[];
}

/** `waves.update`: title, request, goal and `after` checked and appended under the log lock as one `update` event. */
export async function updateWave(update: WaveUpdate, env: RunnerEnv | undefined, planSteps: Pick<WavePlanSteps, "requireSpecifications">): Promise<{ wave: WaveView; changed: boolean }> {
  const title = textParam("waves.update", "title", update.title);
  const request = textParam("waves.update", "request", update.request);
  const goal = textParam("waves.update", "goal", update.goal);
  const names = update.after;
  const specifications = specificationIds("waves.update", update.specifications);
  if (title === undefined && request === undefined && goal === undefined && names === undefined && specifications === undefined) throw new FactoryError("invalid", "waves.update needs title, request, goal, specifications or after");
  const file = await findWave(update.id);
  if (specifications !== undefined) {
    const { plan } = file.declaration;
    if (plan === null) throw new FactoryError("refused", `wave ${short(file.declaration.id)} has no plan, it serves no specifications`);
    if (specifications.length > 0) await planSteps.requireSpecifications("waves.update", plan, specifications);
  }
  const { id, tag, target, repo } = file.declaration;
  const waves = names === undefined ? [] : await listWaves({ repo });
  const after = names === undefined ? undefined : resolveAfter(names, waves, { id, tag, target }, "waves.update");
  let poke = false;
  const appended = await appendWaveEvents(id, async (fold) => {
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage}, it cannot change`);
    if (goal !== undefined && fold.goal === undefined) throw new FactoryError("refused", `wave ${short(id)} was declared with tasks and has no orchestrator: add tasks with waves.add`);
    if (goal !== undefined && (waveClosed(fold.stage) || fold.stage === "reviewing")) {
      throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage}, its goal cannot change: declare a new wave for the requirement (waves.start with a goal)`);
    }
    if (after !== undefined) {
      const startedKeys = await startedTaskKeys(id, fold.tasks);
      if (startedKeys.length > 0) throw new FactoryError("refused", `wave ${short(id)} has started tasks (${startedKeys.join(", ")}): its order cannot change any more`);
    }
    const event: NewWaveEvent = { kind: "update" };
    if (title !== undefined && title !== fold.title) event.title = title;
    if (request !== undefined && request !== fold.request) event.request = request;
    if (goal !== undefined && goal !== fold.goal) event.goal = goal;
    if (specifications !== undefined && !Bun.deepEquals(specifications, fold.specifications ?? [])) event.specifications = specifications;
    const isOrderChanged = after !== undefined && (after.length !== fold.after.length || after.some((other) => !fold.after.includes(other)));
    if (isOrderChanged) event.after = after;
    if (Object.keys(event).length === 1) return null;
    poke = event.goal !== undefined || isOrderChanged;
    // A reordered wave is queued: its first turn after its start gets the goal.
    const returnsToOrchestrator = event.goal !== undefined && !isOrderChanged && fold.started && fold.stage !== "orchestrating";
    return returnsToOrchestrator ? [event, { kind: "stage", stage: "orchestrating", reason: null }] : [event];
  });
  // A wave that rested has no runner: the poke starts the orchestrator's turn or the queued wave; a failed poke is left to the next one.
  if (poke) await pokeWave(id, env).catch(() => undefined);
  return { wave: (await lookWave(id)).view, changed: appended !== null };
}

/** Whether the task started, has a record, or is being launched by a live runner; read under the wave's log lock. */
async function isTaskStarted(waveId: string, task: FoldedTask): Promise<boolean> {
  const recorded = await readTask(task.id).then(() => true, () => false);
  return task.started || recorded || (task.launching === true && (await liveWaveRunners(waveId)).length > 0);
}

/** The keys of the wave's tasks that started, are being launched or have a record; read under its log lock. */
async function startedTaskKeys(waveId: string, tasks: readonly FoldedTask[]): Promise<string[]> {
  const keys: string[] = [];
  for (const task of tasks) if (await isTaskStarted(waveId, task)) keys.push(task.key);
  return keys;
}

/**
 * A coder's handover (`factory_note`) from its task `fromTaskId` to the task `key` of the same wave: appended to its
 * `change` (a structured task) or `request` (a text task) while pending, sent as a message while it lives, told to the supervisor (a `note` event) once it ended.
 */
export async function handOver(waveId: string, fromTaskId: string, key: string, text: string): Promise<string> {
  const read = async () => (await readWave(waveId)).fold.tasks;
  const tasks = await read();
  const from = tasks.find((task) => task.id === fromTaskId)?.key ?? short(fromTaskId);
  const target = tasks.find((task) => task.key === key && key !== from);
  if (target === undefined) throw new FactoryError("invalid", `wave ${short(waveId)} has no other task ${key}: name one of ${tasks.map((task) => task.key).filter((other) => other !== from).join(", ")}`);
  const handover = `Handover from task ${from}: ${text}`;
  if (!target.started) {
    try {
      const appended = "change" in target ? { change: `${target.change}\n\n${handover}` } : { request: `${target.request}\n\n${handover}` };
      await updateTask({ id: target.id, ...appended });
      return `appended to the pending task ${key}`;
    } catch (error) {
      // Refused because it started meanwhile: it gets the handover as a started task.
      if (!(await read()).some((task) => task.key === key && task.started)) throw error;
    }
  }
  const record = await findTask(target.id);
  const { state } = await taskView(record);
  if (state === "done" || state === "cancelled") {
    await appendWaveEvents(waveId, [{ kind: "note", text: handover, taskId: fromTaskId, to: key }]);
    return `task ${key} is ${state}: told the supervisor`;
  }
  await messageTask(record, handover, undefined);
  return `sent to task ${key} as a message`;
}
