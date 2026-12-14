/**
 * The wave as clients see it: its look (`lookWave`), its tasks' views (`taskView`, `waveTaskViews`), its agents' rows
 * (`agentRow`, the one row builder) and the checks of rest and attention the runner, the plugin and the notifier ask.
 * - A listing reads the task records once for all its waves (`ListingReads`), not once per wave and task
 * - Every agent row comes from `agentRow`; an agent's sessions only from its caller's agent records (`agent-runs.ts`),
 *   every other field from the caller's state
 * - Imports nothing above wave/: the answers joining plans, the brainstorm and the tree live in `src/views/`
 */
import type { AgentRow, AgentRun, MinorFinding, ScoutRow, State, Unknown, Usage, WaveDeclaration, WaveView } from "../answers.ts";
import { readScouts, refusal, scoutLastFacts, sessionSummary, taskLastFacts, taskLook, type ScoutRead, type SessionSummary, type TaskLook, type TaskView, type TaskWave } from "../task/task-views.ts";
import { minorFindings, type Spent } from "../task/state.ts";
import { tasksById, type TaskRecord } from "../task/tasks.ts";
import { cacheHitRate, FactoryError, NO_USAGE } from "../base/util.ts";
import { awaitsOrchestratorAnswer, waveRests, waveAttention, waveFinal, waveClosed, waveSpentUntil, activeStages, type WaveEvent, type WaveFile, type WaveFold } from "./wave-record.ts";
import { listWaves, readWave, liveWaveRunners, waveLockPath, waveReviewsDir } from "./wave-store.ts";
import { stackOf, stuckKeys, waveTaskState, type TaskStates } from "./wave-tasks.ts";
import { lastReviewerWrite } from "../task/reviewer.ts";
import { lockHeld } from "../base/lock.ts";
import { agentSessionIds, latestSessionFile, readAgentRecords, type AgentRecord } from "../agents/agent-runs.ts";
import { runsUsage, taskCount, unknownRuns, waveTime } from "../agents/metrics.ts";
import { slotWaitingFor } from "../pool/test-slots.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { afterLook, queueStalled } from "./wave-queue.ts";
import { readWaveOrchestrator, turnsTime, type WaveOrchestrator } from "./orchestrator-session.ts";

/**
 * What the task's view reads of its wave (`TaskWave`): null outside one, `removed` when its wave is gone. `known`: the
 * fold the caller read already (`waveTaskViews`).
 */
export async function taskWave(record: TaskRecord, known?: WaveFold): Promise<TaskWave> {
  if (record.wave === null) return null;
  let fold = known;
  try {
    fold ??= (await readWave(record.wave)).fold;
  } catch (error) {
    if (error instanceof FactoryError && error.code === "not_found") return "removed";
    throw error;
  }
  return { stage: fold.stage, isFinal: waveFinal(fold.stage), taskReviews: fold.taskReviews };
}

export async function taskView(record: TaskRecord): Promise<TaskView> {
  return (await taskLook(record, await taskWave(record))).view;
}

/** The wave actions whose allowance `WaveView.actions` lists. */
type WaveActionName = "waves.add" | "waves.retry" | "waves.cancel" | "waves.remove";

/** What a listing reads once for all its waves: every task record by id. */
export type ListingReads = { records?: ReadonlyMap<string, TaskRecord> };

/**
 * The looks of the wave's started tasks by key (`taskLook`), with their views and wall time by state as maps of their
 * own. A started task whose record is gone (removed) counts as `cancelled`, it never finishes, and is listed in
 * `missing`: its agent's usage is unknown.
 */
export async function waveTaskViews(
  fold: WaveFold,
  read: ListingReads = {},
): Promise<{ states: TaskStates; looks: Map<string, TaskLook>; views: Map<string, TaskView>; spents: Map<string, Spent<State | "gates">["ms"]>; missing: WaveFold["tasks"] }> {
  const records = read.records ?? await tasksById();
  const states = new Map<string, State | null>();
  const looks = new Map<string, TaskLook>();
  const missing: WaveFold["tasks"] = [];
  await Promise.all(
    fold.tasks.map(async (task) => {
      if (!task.started) return;
      const record = records.get(task.id);
      if (record === undefined) {
        states.set(task.key, "cancelled");
        missing.push(task);
        return;
      }
      const look = await taskLook(record, await taskWave(record, fold));
      looks.set(task.key, look);
      states.set(task.key, look.view.state);
    }),
  );
  const ofLooks = <T>(field: (look: TaskLook) => T) => new Map([...looks].map(([key, look]) => [key, field(look)]));
  return { states, looks, views: ofLooks((look) => look.view), spents: ofLooks((look) => look.spent), missing };
}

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
 * No runner lives and nothing moves the wave on by itself: its stage is a resting one, it is interrupted, or it is
 * stuck (`stuckKeys`: tasks that can never start and nothing else running, where its runner rests too; or queued after
 * a cancelled wave). A queued wave that can still start does not rest: a merge of the waves it waits for starts it.
 */
export function waveLookRests({ view }: { view: WaveView }): boolean {
  return view.interrupted || (!view.running && (view.stuck || (view.stage !== "queued" && waveRests(view.stage))));
}

/**
 * It waits for the supervisor (invariant 8): resting `blocked` or interrupted, or stuck
 * (building, whether or not its runner has rested yet, or queued after a cancelled wave).
 */
export function waveNeedsAttention(look: { view: WaveView }): boolean {
  return look.view.stuck || (waveLookRests(look) && look.view.attention);
}

/**
 * A wave's view and the log it was folded from (a notice keys on it), its agents, when it left the queue and when it
 * reached its final stage. `orchestrator`: its session read once for the look, null before its first turn. `runs`: its
 * agents' runs and the unknown runs of tasks whose record is gone; `unknown`: the runs of unknown usage. `taskLooks`:
 * its started tasks' looks by key. `lastFacts`: the time of the last fact its records hold of each agent's run, by
 * handle (`waveLastFacts`); an agent without one is absent.
 */
export type WaveLook = { view: WaveView; events: WaveEvent[]; orchestratorUsage: Usage | null; orchestrator: WaveOrchestrator | null; agents: AgentRow[]; runs: AgentRun[]; unknown: Unknown[]; began: string | null; ended: string | null; taskLooks: ReadonlyMap<string, TaskLook>; lastFacts: ReadonlyMap<string, string> };

/** What a row takes from its agent's sessions (or the records of their spending): `usage` its own calls, null: unknown. */
type SessionPart = Pick<AgentRow, "usage" | "context" | "firstTurn" | "sessionIds">;
/** What a row takes from its caller's state, its run's place among it. */
type CallerPart = Omit<AgentRow, "id" | "type" | "usage" | "cacheHit" | "context" | "firstTurn" | "sessionIds">;

/**
 * The one row builder of every agent, its run (`AgentRun`, contract `metrics`) included: `handle` (`<type>:<id>`, the
 * handle of its agent records) names it and its type; `cacheHit` from its usage.
 */
export function agentRow(handle: string, caller: CallerPart, sessions: SessionPart): AgentRow {
  const type = handle.slice(0, handle.indexOf(":")) as AgentRow["type"];
  const { usage, context, firstTurn, sessionIds } = sessions;
  return { id: handle, type, ...caller, usage, cacheHit: cacheHitRate(usage), context, firstTurn, sessionIds };
}

/** What a row takes from a session file it has: its own calls, a session without a call has zero usage. */
export const sessionPart = (summary: SessionSummary): Omit<SessionPart, "sessionIds"> => ({ usage: summary.ownUsage ?? { ...NO_USAGE }, context: summary.context, firstTurn: summary.firstTurnUsage });

/** Where a run belongs (contract wave-metrics-specification-39/runs). */
export type RunPlace = Pick<AgentRun, "origin" | "plan" | "wave" | "task">;

/** The place of the wave's own agents (`task` null) and of its task `task`'s. */
function wavePlace(fold: WaveDeclaration, task: string | null): RunPlace {
  return { origin: fold.origin, plan: fold.plan, wave: fold.id, task };
}

export function byStarted<Row extends AgentRow>(rows: Row[]): Row[] {
  return rows.sort((a, b) => a.started.localeCompare(b.started));
}

/**
 * The wave `id` as clients see it: its fold, its tasks' states and usage, whether its runner lives, its agents and
 * runs. `all`: every wave, read already (else they are read); `read`: a listing's shared reads.
 */
export async function lookWave(id: string, all?: readonly WaveFile[], read: ListingReads = {}): Promise<WaveLook> {
  // Liveness before the log: a runner writes its last stage before it exits, so the log read after a dead runner is its
  // last one. A copy read before, by a runner that wrote `merged` and exited since, would look interrupted.
  const runners = await liveWaveRunners(id);
  // A poke's lock before its runner has it counts too: the wave is starting, not interrupted.
  const held = runners.length > 0 || (await lockHeld(waveLockPath(id)));
  const file = await readWave(id);
  const full = file.fold;
  const { overrides: _overrides, base: _base, contracts: _contracts, conflicts: _conflicts, taskReviews: _taskReviews, fixes: _fixes, reviewBegan: _began, gatedCommit: _gated, started: _started, spent: _spent, kept: _kept, ...fold } = full;
  const { states, looks, views, spents, missing } = await waveTaskViews(full, read);
  const running = runners.length > 0;
  const isWaitingForPiSlot = (await lookPiSlots()).waiting.some((owner) => owner.kind === "wave" && owner.id === id);
  const waitingForSlot = (await slotWaitingFor(runners)) ?? (isWaitingForPiSlot ? "pi-slot" : null);
  const waves = all ?? (await listWaves());
  const look = full.started || fold.stage === "queued" ? await afterLook(full, waves) : null;
  const stackedOn = full.started && !waveFinal(fold.stage) ? (look?.stackedOn ?? []) : [];
  const queue = fold.stage === "queued" ? look : null;
  const stuck = (fold.stage === "building" && stuckKeys(full, states).length > 0) || (queue !== null && queue.never !== null);
  const isWaitingForAnswer = awaitsOrchestratorAnswer(fold, file.events);
  const interrupted = (!waveRests(fold.stage) && !held && !stuck && !isWaitingForAnswer) || (queue !== null && (await queueStalled(full, queue, running)));
  const tasks = fold.tasks.map((task) => {
    const state = waveTaskState(task, states);
    const isStacked = task.started && state !== "done" && state !== "cancelled";
    const taskView = views.get(task.key);
    const time = Object.values(spents.get(task.key) ?? {}).reduce((total, ms) => total + ms, 0);
    return { key: task.key, title: task.title, after: task.after, stackedOn: isStacked ? stackOf(full, task.key, states) : [], model: task.model, role: task.role ?? "coder", taskId: task.started ? task.id : null, sessionId: task.sessionId, state, interrupted: taskView?.interrupted ?? false, usage: taskView?.usage ?? null, context: taskView?.context ?? null, time, id: task.id, merged: taskView?.merged ?? null };
  });
  const minors: MinorFinding[] = [
    ...fold.tasks.flatMap((task) => (views.get(task.key)?.minors ?? []).map((minor) => ({ ...minor, task: task.key }))),
    ...fold.reviews.flatMap((review) => minorFindings(review.round, review.findings)),
  ];
  const notes = fold.tasks.flatMap((task) => (views.get(task.key)?.notes ?? []).map((note) => ({ ...note, task: task.key })));
  const waveRecords = await readAgentRecords({ kind: "wave", id });
  const orchestrator = await readWaveOrchestrator(full, file.events, waveRecords);
  const waveScoutReads = await readScouts({ kind: "wave", id: fold.id });
  const scouts = waveScoutReads.map(scoutRow);
  const scouting = scouts.some((scout) => scout.state === "running");
  const orchestrating = fold.stage === "orchestrating" && orchestrator?.subject === "orchestrating";
  const stages = activeStages({ stage: fold.stage, tasks: tasks.map((task) => task.state), scouting, orchestrating });
  // The predicates of the wave actions' own checks, as one list for clients.
  const allowed: Record<WaveActionName, boolean> = {
    "waves.add": !waveClosed(fold.stage),
    "waves.retry": (fold.stage === "blocked" && fold.reason !== "rejected") || interrupted,
    "waves.cancel": !waveFinal(fold.stage),
    // `tasks.remove` of a task maybe only with force, as for the task itself; its done tasks go with the wave. Not
    // while a wave after it has not started, or is stacked on it unmerged.
    "waves.remove": !running && [...views.values()].every((view) => refusal(view, "tasks.remove", null) === null) && removalBlockers(full, waves).length === 0,
  };
  const actions = (Object.keys(allowed) as WaveActionName[]).filter((name) => allowed[name]);
  const attention = interrupted || stuck || waveAttention(fold.stage);
  const time = waveTime({ stages: waveSpentUntil(full, interrupted, new Date().toISOString()), gates: full.gates, reviews: full.reviews }, [...spents.values()]);
  const silentSince = running ? await reviewerSilentSince(full, [...views.values()]) : null;
  const isReviewerWorking = running && isReviewerLaunched(full, [...views.values()]);
  const agents = await waveAgents(full, isReviewerWorking, looks, orchestrator, waveScoutReads, waveRecords);
  const runs = [...agents, ...missing.map((task) => missingTaskRun(full, task))];
  const view: WaveView = { ...fold, stackedOn, stages, scouts: scouting || fold.stage === "orchestrating" ? scouts : [], minors, notes, running, interrupted, stuck, attention, tasks, counts: taskCount(tasks), usage: runsUsage(runs), time, silentSince, actions, ...(waitingForSlot ? { waitingForSlot } : {}) };
  const began = full.started ? (file.events.find((event) => event.kind === "start")?.at ?? full.createdAt) : null;
  const ended = waveFinal(full.stage) ? full.spent.since : null;
  const lastFacts = waveLastFacts(full, orchestrator, waveScoutReads, looks);
  return { view, events: file.events, orchestratorUsage: orchestrator?.summary.ownUsage ?? null, orchestrator, agents, runs, unknown: unknownRuns(runs), began, ended, taskLooks: looks, lastFacts };
}

/** The last fact of each agent's run: the orchestrator's last write, the reviewer's latest pass, each scout's end, each task's (`taskLastFacts`). */
function waveLastFacts(fold: WaveFold, orchestrator: WaveOrchestrator | null, waveScoutReads: ScoutRead[], looks: Map<string, TaskLook>): Map<string, string> {
  const orchestratorLast = orchestrator?.turns.at(-1)?.last;
  const latestPass = [...fold.taskReviews, ...fold.reviews].map((pass) => pass.at).sort().at(-1);
  const facts = new Map(scoutLastFacts(waveScoutReads));
  if (orchestratorLast !== undefined) facts.set(`orchestrator:${fold.id}`, orchestratorLast);
  if (latestPass !== undefined) facts.set(`reviewer:${fold.id}`, latestPass);
  for (const look of looks.values()) for (const [handle, at] of taskLastFacts(look)) facts.set(handle, at);
  return facts;
}

/** The run of a started task whose record is gone: its usage unknown. */
function missingTaskRun(fold: WaveFold, task: WaveFold["tasks"][number]): AgentRun {
  const role = task.role ?? "coder";
  return { id: `${role}:${task.id}`, type: role, ...wavePlace(fold, task.id), started: fold.createdAt, time: null, usage: null, firstTurn: null, active: false };
}

/** The agents of a wave by `started`: its orchestrator, its reviewer, the agent of each started task, every scout of the wave and its tasks. `isReviewerWorking`: a review is under way. */
async function waveAgents(
  fold: WaveFold,
  isReviewerWorking: boolean,
  looks: Map<string, TaskLook>,
  orchestrator: WaveOrchestrator | null,
  waveScoutReads: ScoutRead[],
  waveRecords: readonly AgentRecord[],
): Promise<AgentRow[]> {
  const rows: AgentRow[] = [];
  if (orchestrator !== null) rows.push(orchestratorRow(fold, orchestrator, agentSessionIds(waveRecords, `orchestrator:${fold.id}`)));
  const reviewerSessionPath = await latestSessionFile(waveRecords, `reviewer:${fold.id}`);
  if (reviewerSessionPath !== null) rows.push(reviewerRow(fold, isReviewerWorking, looks, await sessionSummary(reviewerSessionPath), agentSessionIds(waveRecords, `reviewer:${fold.id}`)));
  rows.push(...waveScoutReads.map((scout) => scoutAgentRow(scout, wavePlace(fold, null), fold.tag)));
  for (const task of fold.tasks) {
    const look = looks.get(task.key);
    if (look === undefined) continue;
    const place = wavePlace(fold, look.view.id);
    rows.push(coderRow(task.key, look, place, fold.tag));
    rows.push(...look.scouts.map((scout) => scoutAgentRow(scout, place, fold.tag)));
  }
  return byStarted(rows);
}

function orchestratorRow(fold: WaveFold, orchestrator: WaveOrchestrator, sessionIds: string[]): AgentRow {
  const { turns, summary, subject, agent } = orchestrator;
  const idle = waveFinal(fold.stage) ? "done" : "idle";
  const status = subject === null ? idle : typeof subject === "object" ? "answering" : subject;
  const description = subject === null ? "idle" : typeof subject === "object" ? `answering ${subject.task}` : subject;
  const started = turns[0]?.began ?? summary.started ?? fold.createdAt;
  const caller = { ...wavePlace(fold, null), started, time: turnsTime(turns), agent, tag: fold.tag, status, active: subject !== null, name: "orchestrator", description };
  return agentRow(`orchestrator:${fold.id}`, caller, { ...sessionPart(summary), sessionIds });
}

/** The wave's reviewer: one session for its task reviews and its fit passes; its time the `wallMs` of each, its launch the latest pass's. */
function reviewerRow(fold: WaveFold, active: boolean, looks: Map<string, TaskLook>, summary: SessionSummary, sessionIds: string[]): AgentRow {
  const reviewedTask = fold.tasks.find((task) => {
    const look = looks.get(task.key);
    return look !== undefined && isAwaitingReviewer(fold, look.view);
  });
  const description = reviewedTask !== undefined ? `reviewing ${reviewedTask.key}` : fold.stage === "reviewing" ? "reviewing the wave" : "idle";
  const passes = [...fold.taskReviews, ...fold.reviews];
  const latestPass = passes.toSorted((a, b) => a.at.localeCompare(b.at)).at(-1);
  const status = active ? "reviewing" : waveFinal(fold.stage) ? "done" : "idle";
  const time = passes.reduce((total, pass) => total + pass.wallMs, 0);
  const caller = { ...wavePlace(fold, null), started: summary.started ?? fold.createdAt, time, agent: latestPass?.agent ?? null, tag: fold.tag, status, active, name: "reviewer", description };
  return agentRow(`reviewer:${fold.id}`, caller, { ...sessionPart(summary), sessionIds });
}

/** A started task's agent (coder or documenter), named by its key: its own usage and its time in state `running`. */
export function coderRow(key: string, { view, ownUsage, firstTurnUsage, spent }: TaskLook, place: RunPlace, tag: string | null): AgentRow {
  const status = view.interrupted ? "interrupted" : (view.state ?? "starting");
  const caller = { ...place, started: view.createdAt, time: spent.running ?? 0, agent: view.agents?.coder ?? null, tag, status, active: view.state === "running" && !view.interrupted, name: key, description: view.title };
  return agentRow(`${view.role}:${view.id}`, caller, { usage: ownUsage, context: view.context, firstTurn: firstTurnUsage, sessionIds: [view.sessionId] });
}

export function scoutAgentRow({ view, usage, context, firstTurn, sessionIds }: ScoutRead, place: RunPlace, tag: string | null): AgentRow {
  const endedAt = view.endedAt ?? new Date().toISOString();
  const time = view.runningSince === null ? 0 : Date.parse(endedAt) - Date.parse(view.runningSince);
  const status = view.interrupted ? "interrupted" : view.state;
  const caller = { ...place, started: view.createdAt, time, agent: view.agent, tag, status, active: view.state === "running" && view.running, name: "scout", description: view.concern };
  return agentRow(`scout:${view.id}`, caller, { usage, context, firstTurn, sessionIds });
}

function scoutRow({ view, usage, context }: ScoutRead): ScoutRow {
  return { id: view.id, concern: view.concern, state: view.interrupted ? "interrupted" : view.state, usage, context };
}

// A recorded verdict (held for a stacked task, or on its way to it) is no reviewer at work.
function isAwaitingReviewer(fold: WaveFold, task: TaskView): boolean {
  return task.state === "reviewing" && !fold.taskReviews.some((review) => review.taskId === task.id && review.round === task.round);
}

/** A review is under way: the wave reviews, or builds with a task awaiting its reviewer. */
function isReviewerLaunched(fold: WaveFold, tasks: TaskView[]): boolean {
  return fold.stage === "reviewing" || (fold.stage === "building" && tasks.some((task) => isAwaitingReviewer(fold, task)));
}

/** `WaveView.silentSince` of a wave whose runner lives; `tasks`: its tasks' views. */
async function reviewerSilentSince(fold: WaveFold, tasks: TaskView[]): Promise<string | null> {
  const reviewing = tasks.flatMap((task) => (isAwaitingReviewer(fold, task) && task.at !== null ? [Date.parse(task.at)] : []));
  const began = fold.stage === "reviewing" ? Date.parse(fold.spent.since) : fold.stage === "building" && reviewing.length > 0 ? Math.min(...reviewing) : null;
  if (began === null) return null;
  const written = await lastReviewerWrite(waveReviewsDir(fold.id));
  return written !== null && written > began ? new Date(written).toISOString() : null;
}
