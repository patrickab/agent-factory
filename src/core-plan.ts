/**
 * An adjustable plan: `tasks.update` and `waves.update`, and the wave runner's side of a task's launch (`launchSpec`).
 * - Every change is an `update` event in the wave's log, checked and appended under its log lock
 * - A changed goal returns a started advised wave to `advising`: its advisor takes a turn before it reviews
 * - Only a pending task changes; a started one (or one being launched) gets its change with `tasks.message`
 */
import { nonEmpty, type Handler, type Params } from "./core-shared.ts";
import { findTask, pendingWaveTask, TASK_HANDLERS, taskView } from "./core-tasks.ts";
import { findWave, lookWave, writeWaveDescription } from "./core-waves.ts";
import type { RunnerEnv } from "./launch.ts";
import { requireModels } from "./models.ts";
import { resolveSettings, roleModel, type Tier } from "./settings.ts";
import { readTask } from "./tasks.ts";
import { requireConventionalTitle } from "./commitmsg.ts";
import { FactoryError, short } from "./util.ts";
import { liveWaveRunners, pokeWave } from "./wave-poke.ts";
import { appendWaveEvents, checkTaskGraph, readWave, startsTasks, waveClosed, waveFinal, type FoldedTask, type NewWaveEvent } from "./waves.ts";

/**
 * The runner is about to launch the pending task `key`: records a `launch` event and resolves with its spec as folded
 * under the log lock (the latest update in), null when it is no longer pending, the wave no longer builds or its `after`
 * is no longer the one (`after`) the scheduler found done.
 */
export async function launchSpec(id: string, key: string, after: readonly string[]): Promise<FoldedTask | null> {
  let spec = null as FoldedTask | null;
  await appendWaveEvents(id, (fold) => {
    const task = fold.tasks.find((candidate) => candidate.key === key);
    if (!startsTasks(fold.stage) || task === undefined || task.taskId !== null || task.dropped) return null;
    // Its `after` changed since the scheduler judged it startable: the next look judges it again.
    if (task.after.length !== after.length || task.after.some((name) => !after.includes(name))) return null;
    spec = { ...task, after: [...task.after] };
    return [{ kind: "launch", key }];
  });
  return spec;
}

function textParam(action: string, params: Params, key: "title" | "request" | "goal"): string | undefined {
  if (params[key] === undefined) return undefined;
  const value = nonEmpty(params[key]);
  if (value === undefined || value.trim() === "") throw new FactoryError("invalid", `${action}: ${key} must not be empty`);
  if (key === "title") requireConventionalTitle(`${action}: title`, value);
  return value;
}

const started = (key: string, wave: string, done = false) =>
  new FactoryError("refused", `task ${key} of wave ${short(wave)} has started: ${done ? "" : "send it the change with tasks.message, or "}add a task with waves.add`);

async function updateTask(params: Params, env?: RunnerEnv): Promise<unknown> {
  const wanted = nonEmpty(params.id)?.trim() || undefined;
  const waveWanted = nonEmpty(params.wave)?.trim() || undefined;
  const keyWanted = nonEmpty(params.key)?.trim() || undefined;
  const isNamedById = wanted !== undefined && params.wave === undefined && params.key === undefined;
  const isNamedByKey = params.id === undefined && waveWanted !== undefined && keyWanted !== undefined;
  if (!isNamedById && !isNamedByKey) throw new FactoryError("invalid", "tasks.update names its task either by id (waves.get shows it) or by wave and key");
  const title = textParam("tasks.update", params, "title");
  const request = textParam("tasks.update", params, "request");
  const after = params.after === undefined ? undefined : [...new Set(params.after as string[])];
  const model = params.model as Tier | undefined;
  if (title === undefined && request === undefined && after === undefined && model === undefined) throw new FactoryError("invalid", "tasks.update needs title, request, after or model");

  // A pending task has only its declared id in its wave's log; a started one has its record.
  const pending = isNamedByKey ? { wave: (await findWave(waveWanted)).declaration.id, key: keyWanted! } : await pendingWaveTask(wanted!);
  if (pending === undefined) {
    const record = await findTask(wanted!);
    const { id, wave } = record;
    if (wave === null) throw new FactoryError("refused", `task ${short(id)} belongs to no wave; send it a message with tasks.message`);
    throw started((await readWave(wave)).fold.tasks.find((task) => task.taskId === id)?.key ?? short(id), wave, (await taskView(record)).state === "done");
  }
  const { wave: waveId, key } = pending;
  const shown = short(waveId);
  if (model !== undefined) await requireModels({ coder: roleModel(resolveSettings([(await readWave(waveId)).declaration.overrides], ""), "coder", model) });

  const appended = await appendWaveEvents(waveId, async (fold) => {
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${shown} is ${fold.stage}, its tasks cannot change`);
    const task = fold.tasks.find((candidate) => candidate.key === key);
    if (task === undefined) throw new FactoryError("not_found", `wave ${shown} has no task ${key}`);
    if (task.dropped) throw new FactoryError("refused", `task ${key} of wave ${shown} was dropped (it could never start): add a task with waves.add`);
    // Read under the log lock, so no launch slips in between. A record under its declared id: `launchTask` wrote it
    // (a runner that died before its `task` event; the next one adopts it). A `launch` event without a live runner and
    // without a record is a launch that died with it: the task is pending.
    const recorded = await readTask(task.id).then(() => true, () => false);
    if (task.taskId !== null || recorded || (task.launching === true && (await liveWaveRunners(waveId)).length > 0)) throw started(key, waveId);
    // The changed task first: a cycle through it is named from it.
    if (after !== undefined) checkTaskGraph([{ key, after }, ...fold.tasks.filter((other) => other.key !== key)]);
    const event: NewWaveEvent = { kind: "update", key };
    if (title !== undefined && title !== task.title) event.title = title;
    if (request !== undefined && request !== task.request) event.request = request;
    if (after !== undefined && after.join("\0") !== task.after.join("\0")) event.after = after;
    if (model !== undefined && model !== task.model) event.model = model;
    return Object.keys(event).length > 2 ? [event] : null;
  });
  // A new `after` may let it start now; a failed poke is left to the next one.
  if (appended !== null) await writeWaveDescription(waveId);
  if (appended !== null) await pokeWave(waveId, env).catch(() => undefined);
  return { wave: (await lookWave(waveId)).view, key, changed: appended !== null };
}

async function updateWave(params: Params, env?: RunnerEnv): Promise<unknown> {
  const title = textParam("waves.update", params, "title");
  const request = textParam("waves.update", params, "request");
  const goal = textParam("waves.update", params, "goal");
  if (title === undefined && request === undefined && goal === undefined) throw new FactoryError("invalid", "waves.update needs title, request or goal");
  const { id } = (await findWave(params.id)).declaration;
  let goalChanged = false;
  const appended = await appendWaveEvents(id, (fold) => {
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage}, it cannot change`);
    if (goal !== undefined && fold.goal === undefined) throw new FactoryError("refused", `wave ${short(id)} was declared with tasks and has no advisor: add tasks with waves.add`);
    if (goal !== undefined && (waveClosed(fold.stage) || fold.stage === "reviewing")) {
      throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage}, its goal cannot change: declare a new wave for the requirement (waves.start with a goal)`);
    }
    const event: NewWaveEvent = { kind: "update" };
    if (title !== undefined && title !== fold.title) event.title = title;
    if (request !== undefined && request !== fold.request) event.request = request;
    if (goal !== undefined && goal !== fold.goal) event.goal = goal;
    if (Object.keys(event).length === 1) return null;
    goalChanged = event.goal !== undefined;
    const returnsToAdvisor = goalChanged && fold.started && fold.stage !== "advising";
    return returnsToAdvisor ? [event, { kind: "stage", stage: "advising", reason: null }] : [event];
  });
  if (appended !== null) await writeWaveDescription(id);
  // A wave that rested has no runner: the poke starts the advisor's turn; a failed poke is left to the next one.
  if (goalChanged) await pokeWave(id, env).catch(() => undefined);
  return { wave: (await lookWave(id)).view, changed: appended !== null };
}

/**
 * A coder's handover (`factory_note`) from its task `fromTaskId` to the task `key` of the same wave: appended to its
 * request while pending, sent as a message while it lives, told to the supervisor (a `note` event) once it ended.
 */
export async function handOver(waveId: string, fromTaskId: string, key: string, text: string): Promise<string> {
  const read = async () => (await readWave(waveId)).fold.tasks;
  const tasks = await read();
  const from = tasks.find((task) => task.taskId === fromTaskId)?.key ?? short(fromTaskId);
  const target = tasks.find((task) => task.key === key && key !== from);
  if (target === undefined) throw new FactoryError("invalid", `wave ${short(waveId)} has no other task ${key}: name one of ${tasks.map((task) => task.key).filter((other) => other !== from).join(", ")}`);
  const handover = `Handover from task ${from}: ${text}`;
  let taskId = target.taskId;
  if (taskId === null) {
    try {
      await updateTask({ id: target.id, request: `${target.request}\n\n${handover}` });
      return `appended to the request of the pending task ${key}`;
    } catch (error) {
      // Refused because it started meanwhile: it gets the handover as a started task.
      taskId = (await read()).find((task) => task.key === key)?.taskId ?? null;
      if (taskId === null) throw error;
    }
  }
  const { state } = await taskView(await findTask(taskId));
  if (state === "done" || state === "cancelled") {
    await appendWaveEvents(waveId, [{ kind: "note", text: handover, taskId: fromTaskId, to: key }]);
    return `task ${key} is ${state}: told the supervisor`;
  }
  await TASK_HANDLERS["tasks.message"]({ id: taskId, text: handover }, { cwd: undefined, signal: undefined, env: undefined, origin: undefined });
  return `sent to task ${key} as a message`;
}

export const PLAN_HANDLERS = {
  "tasks.update": (params, { env }) => updateTask(params, env),
  "waves.update": (params, { env }) => updateWave(params, env),
} satisfies Record<string, Handler>;
