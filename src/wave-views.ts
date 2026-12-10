/**
 * The wave as clients see it (`waves.get`, `waves.list`, `sessions.cost`), and what the wave's runner, the plugin and
 * the notifier ask of the core about waves.
 * - A listing reads the task records once for all its waves (`ListingReads`), not once per wave and task
 * - Every agent row comes from `agentRow`; an agent's sessions only from its caller's agent records (`agent-runs.ts`),
 *   every other field from the caller's state
 */
import type { AgentLaunch, AgentRow, BrainstormAnswer, BrainstormLook, MinorFinding, OrchestratorView, PlanView, ScoutRow, State, Usage, WaveDeclaration, WavesListAnswer, WaveView } from "./answers.ts";
import { sessionBrainstormLook } from "./brainstorm.ts";
import { brainstormGraph, type GraphAgentInput, type GraphPlanInput, type GraphWaveInput, type PlanStatus } from "./brainstorm-graph.ts";
import { isPlanLanded, servedSpecifications } from "./plan-store.ts";
import { agentTable, agentTotals, doneWaveTasks, factoryTree, type TreeInput } from "./view-rows.ts";
import { readMapReport, type MapReport } from "./map-use.ts";
import { join } from "node:path";
import { ORCHESTRATOR_TURN_LOCK, orchestratorHome, turnSubject } from "./orchestrator.ts";
import { sessionEntries } from "./runner.ts";
import { BASE_RED } from "./pipeline.ts";
import { refusal, sessionSummary, taskLook, taskView, type ReviewTotal, type SessionSummary, type TaskView } from "./task-views.ts";
import { isFinal, messageText, minorFindings, type Spent } from "./state.ts";
import { listTasks, tagInGroup, tasksById, type TaskRecord } from "./tasks.ts";
import { taskMarkdown } from "./task-shape.ts";
import { addUsage, cacheHitRate, FactoryError, isRecord, piUsage, roundDollars } from "./util.ts";
import { awaitsOrchestratorAnswer, waveRests, waveAttention, waveFinal, waveClosed, waveTime, activeStages, type WaveEvent, type EndedFold, type WaveFile, type WaveFold } from "./wave-record.ts";
import { appendWaveEvent, findWave, listWaves, readWave, readWaveFolds, liveWaveRunners, waveLockPath, waveReviewsDir } from "./wave-store.ts";
import { stackOf, stuckKeys, waveCounts, waveTaskState, type TaskStates } from "./wave-tasks.ts";
import { lastReviewerWrite } from "./review.ts";
import { lockHeld } from "./lock.ts";
import { scoutDirs, scoutUsage, scoutView, type ScoutView } from "./scouts.ts";
import { agentSessions, readAgentRecords, sessionFile, type AgentCaller, type AgentRecord } from "./agent-runs.ts";
import { waveFeedback } from "./feedback.ts";
import { slotWaitingFor } from "./test-slots.ts";
import { lookPiSlots } from "./pi-slots.ts";
import { afterLook, queueStalled } from "./wave-start.ts";
import { planView, sessionPlanViews } from "./plan-views.ts";

/** The wave actions whose allowance `WaveView.actions` lists. */
type WaveActionName = "waves.add" | "waves.retry" | "waves.cancel" | "waves.remove";

/** What a listing reads once for all its waves: every task record by id. */
export type ListingReads = { records?: ReadonlyMap<string, TaskRecord> };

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
      if (!task.started) return;
      const record = records.get(task.id);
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

/** The task waits because its merge gate failed on its base too (`BASE_RED`). */
export function isRedOnBase(task: TaskView): boolean {
  return task.state === "waiting_approve" && task.reason?.startsWith(BASE_RED) === true;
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
 * reached its final stage. `orchestrator`: its session read once for the look, null before its first turn.
 */
export type WaveLook = { view: WaveView; events: WaveEvent[]; orchestratorUsage: Usage | null; orchestrator: WaveOrchestrator | null; agents: AgentRow[]; began: string | null; ended: string | null };

/** What a row takes from its agent's sessions (or what records their spending); `usage` unrounded. */
type SessionPart = { usage: Usage | null; context: number | null; firstTurn: Usage | null };
/** What a row takes from its caller's state. */
type CallerPart = Omit<AgentRow, "id" | "type" | "usage" | "cacheHit" | "context" | "firstTurn">;

/** The one row builder of every agent: `handle` (`<type>:<id>`) names it and its type; `cost` rounded to cents, `cacheHit` from the unrounded usage. */
export function agentRow(handle: string, caller: CallerPart, sessions: SessionPart): AgentRow {
  const type = handle.slice(0, handle.indexOf(":")) as AgentRow["type"];
  const { started, time, agent, wave, status, active, name, description } = caller;
  const { usage, context, firstTurn } = sessions;
  const rounded = usage === null ? null : { ...usage, cost: roundDollars(usage.cost) };
  return { id: handle, type, started, time, agent, wave, usage: rounded, cacheHit: cacheHitRate(usage), context, firstTurn, status, active, name, description };
}

const sessionPart = (summary: SessionSummary): SessionPart => ({ usage: summary.usage, context: summary.context, firstTurn: summary.firstTurnUsage });

/** The file of the latest session the records of `handle` name, null before its launch. */
async function latestSessionFile(records: readonly AgentRecord[], handle: string): Promise<string | null> {
  const session = agentSessions(records, handle).at(-1);
  return session === undefined ? null : sessionFile(session);
}

export function byStarted(rows: AgentRow[]): AgentRow[] {
  return rows.sort((a, b) => a.started.localeCompare(b.started));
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
  const { overrides: _overrides, base: _base, contracts: _contracts, conflicts: _conflicts, taskReviews: _taskReviews, fixes: _fixes, reviewBegan: _began, gatedCommit: _gated, started: _started, spent: _spent, totals: _totals, ...fold } = full;
  const { states, views, usages, ownUsages, firstTurns, spents } = await waveTaskViews(full, read);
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
  let usage: Usage | null = null;
  const tasks = fold.tasks.map((task) => {
    usage = addUsage(usage, usages.get(task.key) ?? null);
    const state = waveTaskState(task, states);
    const isStacked = task.started && state !== "done" && state !== "cancelled";
    return { key: task.key, title: task.title, after: task.after, stackedOn: isStacked ? stackOf(full, task.key, states) : [], model: task.model, role: task.role ?? "coder", taskId: task.started ? task.id : null, sessionId: task.sessionId, state, interrupted: views.get(task.key)?.interrupted ?? false, usage: views.get(task.key)?.usage ?? null, context: views.get(task.key)?.context ?? null, time: Object.values(spents.get(task.key) ?? {}).reduce((total, ms) => total + ms, 0), id: task.id, merged: views.get(task.key)?.merged ?? null };
  });
  for (const review of fold.reviews) usage = addUsage(usage, review.usage);
  const minors: MinorFinding[] = [
    ...fold.tasks.flatMap((task) => (views.get(task.key)?.minors ?? []).map((minor) => ({ ...minor, task: task.key }))),
    ...fold.reviews.flatMap((review) => minorFindings(review.round, review.findings)),
  ];
  const notes = fold.tasks.flatMap((task) => (views.get(task.key)?.notes ?? []).map((note) => ({ ...note, task: task.key })));
  // The wave's own scouts (its reviewer's), then its tasks' (in their usage already).
  usage = addUsage(usage, await scoutUsage({ kind: "wave", id: fold.id }));
  const waveRecords = await readAgentRecords({ kind: "wave", id });
  const orchestrator = await readWaveOrchestrator(full, file.events, waveRecords);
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
    "waves.retry": (fold.stage === "blocked" && fold.reason !== "rejected") || interrupted,
    "waves.cancel": !waveFinal(fold.stage),
    // `tasks.remove` of a task maybe only with force, as for the task itself; its done tasks go with the wave. Not
    // while a wave after it has not started, or is stacked on it unmerged.
    "waves.remove": !running && [...views.values()].every((view) => refusal(view, "tasks.remove", null) === null) && removalBlockers(full, waves).length === 0,
  };
  const actions = (Object.keys(allowed) as WaveActionName[]).filter((name) => allowed[name]);
  const reviews = fold.reviews.map((review) => ({ ...review, usage: { ...review.usage, cost: roundDollars(review.usage.cost) } }));
  const total = usage === null ? null : { ...usage, cost: roundDollars(usage.cost) };
  const attention = interrupted || stuck || waveAttention(fold.stage);
  const time = waveTime(full, [...spents.values()], interrupted, new Date().toISOString());
  const silentSince = running ? await reviewerSilentSince(full, [...views.values()]) : null;
  const view: WaveView = { ...fold, stackedOn, stages, scouts: scouting || fold.stage === "orchestrating" ? scouts : [], reviews, minors, notes, running, interrupted, stuck, attention, tasks, counts: waveCounts(full, states), usage: total, time, silentSince, actions, ...(waitingForSlot ? { waitingForSlot } : {}) };
  const agents = await waveAgents(full, view, { views, ownUsages, firstTurns, spents }, orchestrator, waveScoutReads, waveRecords);
  const began = full.started ? (file.events.find((event) => event.kind === "start")?.at ?? full.createdAt) : null;
  const ended = waveFinal(full.stage) ? full.spent.since : null;
  return { view, events: file.events, orchestratorUsage, orchestrator, agents, began, ended };
}

/** Records what the ended wave `id` spent and finished (a `totals` event), so the factory's totals read its fold alone. */
export async function recordWaveTotals(id: string): Promise<void> {
  const { view, agents, began, ended } = await lookWave(id);
  if (ended === null) throw new FactoryError("refused", `wave ${id} has no totals before its final stage, it is ${view.stage}`);
  const doneTasks = doneWaveTasks(view);
  const doneTaskTime = doneTasks.reduce((sum, task) => sum + task.time, 0);
  const doneTaskCost = doneTasks.reduce((sum, task) => sum + task.cost, 0);
  await appendWaveEvent(id, { kind: "totals", cost: view.usage?.cost ?? 0, tasks: view.counts.done, doneTaskTime, doneTaskCost, agents: agentTotals(agents), began: began ?? view.createdAt, ended });
}

/** The agents of a wave by `started`: its orchestrator, its reviewer, the coder of each started task, every scout of the wave and its tasks. */
async function waveAgents(
  fold: WaveFold,
  view: WaveView,
  tasks: Pick<Awaited<ReturnType<typeof waveTaskViews>>, "views" | "ownUsages" | "firstTurns" | "spents">,
  orchestrator: WaveOrchestrator | null,
  waveScoutReads: ScoutRead[],
  waveRecords: readonly AgentRecord[],
): Promise<AgentRow[]> {
  const rows: AgentRow[] = [];
  if (orchestrator !== null) rows.push(orchestratorRow(view, orchestrator));
  const reviewerSessionPath = await latestSessionFile(waveRecords, `reviewer:${fold.id}`);
  if (reviewerSessionPath !== null) rows.push(reviewerRow(fold, view, tasks.views, await sessionSummary(reviewerSessionPath)));
  const scoutReads = [...waveScoutReads];
  for (const task of fold.tasks) {
    const taskView = tasks.views.get(task.key);
    if (taskView === undefined) continue;
    rows.push(coderRow(task.key, taskView, tasks.ownUsages.get(task.key) ?? null, tasks.firstTurns.get(task.key) ?? null, tasks.spents.get(task.key)?.running ?? 0, fold.tag));
    scoutReads.push(...(await readScouts({ kind: "task", id: taskView.id })));
  }
  rows.push(...scoutReads.map((scout) => scoutAgentRow(scout, fold.tag)));
  return byStarted(rows);
}

function orchestratorRow(view: WaveView, orchestrator: WaveOrchestrator): AgentRow {
  const { turns, summary, subject, agent } = orchestrator;
  const idle = waveFinal(view.stage) ? "done" : "idle";
  const status = subject === null ? idle : typeof subject === "object" ? "answering" : subject;
  const description = subject === null ? "idle" : typeof subject === "object" ? `answering ${subject.task}` : subject;
  const started = turns[0]?.began ?? summary.started ?? view.createdAt;
  const caller = { started, time: turnsTime(turns), agent, wave: view.tag, status, active: subject !== null, name: "orchestrator", description };
  return agentRow(`orchestrator:${view.id}`, caller, sessionPart(summary));
}

/** The wave's reviewer: one session for its task reviews and its fit passes; its time the `wallMs` of each, its launch the latest pass's. */
function reviewerRow(fold: WaveFold, view: WaveView, taskViews: Map<string, TaskView>, summary: SessionSummary): AgentRow {
  const active = view.silentSince !== null;
  const reviewedTask = fold.tasks.find((task) => {
    const taskView = taskViews.get(task.key);
    return taskView !== undefined && isAwaitingReviewer(fold, taskView);
  });
  const description = reviewedTask !== undefined ? `reviewing ${reviewedTask.key}` : fold.stage === "reviewing" ? "reviewing the wave" : "idle";
  const passes = [...fold.taskReviews, ...fold.reviews];
  const latestPass = passes.toSorted((a, b) => a.at.localeCompare(b.at)).at(-1);
  const status = active ? "reviewing" : waveFinal(fold.stage) ? "done" : "idle";
  const time = passes.reduce((total, pass) => total + pass.wallMs, 0);
  const caller = { started: summary.started ?? fold.createdAt, time, agent: latestPass?.agent ?? null, wave: fold.tag, status, active, name: "reviewer", description };
  return agentRow(`reviewer:${fold.id}`, caller, sessionPart(summary));
}

/** A started task's agent (coder or documenter), named by its key: its own usage (`ownUsage`) and its time in state `running` (`runningMs`). */
function coderRow(key: string, task: TaskView, ownUsage: Usage | null, firstTurn: Usage | null, runningMs: number, wave: string | null): AgentRow {
  const status = task.interrupted ? "interrupted" : (task.state ?? "starting");
  const caller = { started: task.createdAt, time: runningMs, agent: task.agents?.coder ?? null, wave, status, active: task.state === "running" && !task.interrupted, name: key, description: task.title };
  return agentRow(`${task.role}:${task.id}`, caller, { usage: ownUsage, context: task.context, firstTurn });
}

export function scoutAgentRow({ view, context, firstTurn }: ScoutRead, wave: string | null): AgentRow {
  const endedAt = view.endedAt ?? new Date().toISOString();
  const time = view.runningSince === null ? 0 : Date.parse(endedAt) - Date.parse(view.runningSince);
  const status = view.interrupted ? "interrupted" : view.state;
  const caller = { started: view.createdAt, time, agent: view.agent, wave, status, active: view.state === "running" && view.running, name: "scout", description: view.concern };
  return agentRow(`scout:${view.id}`, caller, { usage: view.usage, context, firstTurn });
}

/** A scout's view, the tokens its session holds now and its first turn's usage. */
type ScoutRead = { view: ScoutView; context: number | null; firstTurn: Usage | null };

/** The scouts started for `caller`, oldest first; their sessions from the caller's agent records. */
export async function readScouts(caller: AgentCaller): Promise<ScoutRead[]> {
  const records = await readAgentRecords(caller);
  const reads = (await scoutDirs(caller)).map(async (dir) => {
    const view = await scoutView(dir);
    const { context, firstTurnUsage } = await sessionSummary(await latestSessionFile(records, `scout:${view.id}`));
    return { view, context, firstTurn: firstTurnUsage };
  });
  return (await Promise.all(reads)).sort((a, b) => a.view.createdAt.localeCompare(b.view.createdAt));
}

function scoutRow({ view, context }: ScoutRead): ScoutRow {
  return { id: view.id, concern: view.concern, state: view.interrupted ? "interrupted" : view.state, usage: view.usage, context };
}

type OrchestratorCall = OrchestratorTurn["calls"][number];

/** An orchestrator's `factory` call adding tasks to its wave (`waves.add`). */
export const isWavesAddCall = (call: OrchestratorCall): boolean => call.name === "factory" && call.arguments.action === "waves.add" && Array.isArray(call.arguments.tasks);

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

/** A wave's orchestrator session as read once per look: its turns, its summary, its running turn's subject, its last recorded launch. */
type WaveOrchestrator = { turns: OrchestratorTurn[]; summary: SessionSummary; subject: ReturnType<typeof turnSubject>; agent: AgentLaunch | null };

/** The orchestrator of `wave`, null before its first turn; `events`: the wave's log, `waveRecords`: its agent records. */
async function readWaveOrchestrator(wave: WaveDeclaration, events: WaveEvent[], waveRecords: readonly AgentRecord[]): Promise<WaveOrchestrator | null> {
  const sessionPath = await latestSessionFile(waveRecords, `orchestrator:${wave.id}`);
  if (sessionPath === null) return null;
  const { dir } = orchestratorHome(wave.id);
  const turns = orchestratorTurns(await sessionEntries(sessionPath));
  const launch = events.findLast((event) => event.kind === "orchestrator_launch");
  return { turns, summary: await sessionSummary(sessionPath), subject: await runningTurnSubject(dir, turns), agent: launch?.agent ?? null };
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

/** The orchestrators of the waves `looks`, those before their first turn or without a plan left out. */
function orchestratorViews(looks: readonly WaveLook[]): OrchestratorView[] {
  return looks.flatMap(({ view, orchestrator }) => (orchestrator === null || view.plan === null ? [] : [orchestratorView(view, view.plan, orchestrator)]));
}

function orchestratorView({ id, tag }: WaveView, plan: string, { turns, summary, subject, agent }: WaveOrchestrator): OrchestratorView {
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
    agent,
    usage: usage === null ? null : { ...usage, cost: roundDollars(usage.cost) },
    context,
    time: turnsTime(turns),
    doing: subject !== null && typeof subject === "object" ? { task: subject.task } : subject,
    contracts: calls.filter((call) => call.name === "contract_write").map((call) => ({ name: String(call.arguments.name), op: call.arguments.op })),
    tasks: calls.filter(isWavesAddCall).flatMap((call) => (call.arguments.tasks as Record<string, unknown>[]).map((task) => ({ key: String(task.key), title: String(task.title) }))),
    questions,
  };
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
 * coder, the reviewer (once it reviewed) and the task's scouts; the scouts the session sent itself.
 */
export async function sessionAgents(origin: string): Promise<AgentRow[]> {
  const records = (await listTasks()).filter((record) => record.origin === origin && record.wave === null);
  const tasks = await Promise.all(records.map(taskAgents));
  const ownScouts = (await readScouts({ kind: "session", id: origin })).map((scout) => scoutAgentRow(scout, null));
  return byStarted([...tasks.flat(), ...ownScouts]);
}

/** The agents of a task outside a wave: its coder, its reviewer once it reviewed, its scouts. */
async function taskAgents(record: TaskRecord): Promise<AgentRow[]> {
  const { view, ownUsage, firstTurnUsage, reviews, spent } = await taskLook(record);
  const rows = [coderRow(record.tag, view, ownUsage, firstTurnUsage, spent.running ?? 0, null)];
  if (reviews !== null) rows.push(taskReviewerRow(view, reviews));
  const scouts = await readScouts({ kind: "task", id: record.id });
  return [...rows, ...scouts.map((scout) => scoutAgentRow(scout, null))];
}

/** The reviewer of a task outside a wave: each review a session of its own, one row for all of them. */
function taskReviewerRow(task: TaskView, reviews: ReviewTotal): AgentRow {
  const isReviewing = task.state === "reviewing";
  const status = isReviewing ? "reviewing" : task.state !== null && isFinal(task.state) ? "done" : "idle";
  const caller = { started: new Date(reviews.began).toISOString(), time: reviews.wallMs, agent: task.agents?.reviewer ?? null, wave: null, status, active: isReviewing && task.running, name: "reviewer", description: task.title };
  return agentRow(`reviewer:${task.id}`, caller, { usage: reviews.usage, context: null, firstTurn: null });
}

/** What the factory spent for one Pi session, in dollars: each part and their sum (`sessions.cost`). */
export interface SessionCost {
  cost: number;
  /** The waves it declared: their tasks, reviewers, orchestrators and scouts. */
  waves: number;
  /** The tasks it started outside a wave, with their scouts. */
  tasks: number;
  /** The plans whose architect it gave a turn, whole: the architect and the plan's scouts. */
  plans: number;
  /** The scouts it sent itself. */
  scouts: number;
}

/** What the factory spent for the Pi session `origin`: every wave, task, plan and scout it started. */
export async function sessionCost(origin: string): Promise<SessionCost> {
  const all = await listWaves({ scope: "all" });
  const files = all.filter((file) => file.declaration.origin === origin);
  const records = (await listTasks()).filter((record) => record.origin === origin && record.wave === null);
  const [waves, tasks, plans, scouts] = await Promise.all([
    Promise.all(files.map(async (file) => (await lookWave(file.declaration.id, all)).view.usage?.cost ?? 0)),
    Promise.all(records.map(async (record) => (await taskLook(record)).usage?.cost ?? 0)),
    sessionPlanViews(origin).then((views) => views.map((view) => view.usage.cost)),
    scoutUsage({ kind: "session", id: origin }).then((usage) => [usage?.cost ?? 0]),
  ]);
  const sum = (costs: number[]) => roundDollars(costs.reduce((total, cost) => total + cost, 0));
  const parts = { waves: sum(waves), tasks: sum(tasks), plans: sum(plans), scouts: sum(scouts) };
  return { cost: sum(Object.values(parts)), ...parts };
}

/** Whether the wave reports to the session `origin` of the repository `repo`: its own, or a plan's declared without origin in `repo` (contract supervisor-notice-routing). */
function reportsTo(declaration: WaveDeclaration, origin: string, repo: string | null): boolean {
  if (declaration.origin === origin) return true;
  return declaration.origin === null && declaration.plan !== null && declaration.repo === repo;
}

/**
 * What notifications (`notify.ts`) judge for the Pi session `origin` of the repository `repo` (null: none): the views
 * of the tasks it started and of the waves it declared, and of the origin-less plan waves of `repo` with their tasks
 * (`reportsTo`), a wave with whether it builds stuck and its log. Only those records are read; the ids in `skip`
 * not even those (the notifier's finished, delivered ones). `peers`: the other sessions' work on the repositories of
 * its own, the tasks in `skip.peers` (final when read before) left out.
 * `others`: its agents outside its waves (`sessionAgents`). `ended`: the folds of its ended waves outside `waves` and `skip.waves`.
 * `plans`: as `treePlanViews` reads them for its waves (`skip.waves` too) and ended waves.
 * `maps`: the map reports of the plan stores of its waves (`skip.waves` too), ended waves and plans.
 */
export async function noticeInputs(
  origin: string,
  skip: { tasks?: ReadonlySet<string>; waves?: ReadonlySet<string>; peers?: ReadonlySet<string> } = {},
  repo: string | null = null,
): Promise<{ tasks: TaskView[]; waves: WaveLook[]; ended: EndedFold[]; maps: TreeInput["maps"]; peers: { tasks: TaskView[]; waves: WaveFile[] }; plans: PlanView[]; others: AgentRow[]; brainstorm: BrainstormLook | null }> {
  const allRecords = await listTasks();
  const all = await listWaves();
  const ownFiles = all.filter((file) => reportsTo(file.declaration, origin, repo)).map((file) => file.declaration);
  const ownWaveIds = new Set(ownFiles.map((declaration) => declaration.id));
  const isOwnRecord = (record: TaskRecord) => record.origin === origin || (record.origin === null && record.wave !== null && ownWaveIds.has(record.wave));
  const repos = new Set([...allRecords.filter((record) => record.origin === origin).map((record) => record.repo), ...all.filter((file) => file.declaration.origin === origin).map((file) => file.declaration.repo)]);
  const records = allRecords.filter((record) => isOwnRecord(record) && !skip.tasks?.has(record.id));
  const files = all.filter((file) => ownWaveIds.has(file.declaration.id) && !skip.waves?.has(file.declaration.id));
  const peerRecords = allRecords.filter((record) => !isOwnRecord(record) && repos.has(record.repo) && !skip.peers?.has(record.id));
  const tasks = await Promise.all(records.map((record) => taskView(record)));
  const waves = await Promise.all(files.map((file) => lookWave(file.declaration.id, all)));
  const peers = { tasks: await Promise.all(peerRecords.map((record) => taskView(record))), waves: all.filter((file) => !ownWaveIds.has(file.declaration.id) && repos.has(file.declaration.repo)) };
  const shownIds = new Set([...all.map((file) => file.declaration.id), ...(skip.waves ?? [])]);
  const ended = await sessionEndedFolds(origin, shownIds, {});
  const plans = await treePlanViews(origin, [...ownFiles, ...ended]);
  const maps = await mapReports([...ownFiles, ...ended, ...plans.map((view) => ({ plan: view.plan }))]);
  const others = await sessionAgents(origin);
  return { tasks, waves, ended, maps, peers, plans, others, brainstorm: await sessionBrainstormLook(origin) };
}

/** `waves.get`'s answer: the wave's view with its contracts, feedback, rounded task reviews and each task's request and files. */
export async function waveDetail(id: unknown) {
  const file = await findWave(id);
  const { view, agents } = await lookWave(file.declaration.id);
  const { fold } = await readWave(view.id);
  const taskReviews = fold.taskReviews.map((review) => ({ ...review, usage: { ...review.usage, cost: roundDollars(review.usage.cost) } }));
  const tasks = view.tasks.map((task) => {
    const folded = fold.tasks.find((candidate) => candidate.key === task.key)!;
    const { files } = folded;
    return { ...task, request: taskMarkdown(folded), ...(files === undefined ? {} : { files }) };
  });
  return { wave: { ...view, tasks, taskReviews, contracts: fold.contracts ?? [], feedback: await waveFeedback(file.declaration.plan, view.id) }, agents };
}

/** What `waves.list` narrows its listing by; `repo` a primary checkout. */
export interface WaveListing {
  repo?: string;
  tag?: string;
  origin?: string;
  open?: boolean;
  id?: string;
  plan?: string;
  all?: boolean;
}

/** `waves.list`'s answer. */
export async function listWaveAnswer(listing: WaveListing): Promise<WavesListAnswer> {
  const { repo, tag, origin, plan } = listing;
  const scope = listing.all === true ? "all" : listing.open === true ? "open" : "recent";
  const chosen = listing.id !== undefined ? [await findWave(listing.id)] : await listWaves({ repo, tag, plan, scope });
  const files = chosen.filter((file) => (origin === undefined || file.declaration.origin === origin) && (listing.open !== true || !waveFinal(file.fold.stage)));
  // Every open wave, for the waves after each listed one (`removalBlockers`, `afterLook`): a targeted or tag-narrowed answer misses them.
  const isNarrowed = listing.id !== undefined || plan !== undefined || tag !== undefined;
  const all = isNarrowed ? await listWaves() : chosen;
  // One read of the task records for every wave, not one per wave and task.
  const read: ListingReads = { records: await tasksById() };
  // A wave removed since the listing is left out.
  const looks = await Promise.all(files.map((file) => lookWave(file.declaration.id, all, read).catch((error: unknown) => (error instanceof FactoryError && error.code === "not_found" ? null : Promise.reject(error)))));
  const found = looks.filter((look) => look !== null);
  const listed = found.map((look) => look.view);
  const others = origin === undefined ? [] : await sessionAgents(origin);
  const brainstorm = origin === undefined ? null : await sessionBrainstormLook(origin);
  // A session's tree holds every wave it ever declared: those outside the listing from their folds.
  const isSessionTotal = origin !== undefined && listing.id === undefined && plan === undefined;
  const ended = isSessionTotal ? await sessionEndedFolds(origin, new Set(files.map((file) => file.declaration.id)), { repo, tag }) : [];
  const plans = await treePlanViews(origin, [...listed, ...ended]);
  const maps = await mapReports([...listed, ...ended, ...plans.map((view) => ({ plan: view.plan }))]);
  const tree = factoryTree({ waves: found, ended, plans, maps, others, brainstorm }, new Date().toISOString());
  return { waves: listed, orchestrators: orchestratorViews(found), plans, tree, agents: agentTable(found, plans, others, ended), brainstorm: brainstorm === null ? null : await brainstormAnswer(brainstorm) };
}

/** The folds of the ended waves (those with kept totals) the Pi session `origin` declared, narrowed by `filter`, but those in `shownIds`. */
async function sessionEndedFolds(origin: string, shownIds: ReadonlySet<string>, filter: { repo?: string; tag?: string }): Promise<EndedFold[]> {
  const isChosen = (fold: WaveFold): fold is EndedFold =>
    fold.totals !== undefined &&
    fold.origin === origin &&
    !shownIds.has(fold.id) &&
    (filter.repo === undefined || fold.repo === filter.repo) &&
    (filter.tag === undefined || tagInGroup(fold.tag, filter.tag));
  return (await readWaveFolds()).filter(isChosen);
}

/** The tree's plans: the view of every plan store of `waves`, and with `origin` the plans whose architect it gave a turn. */
async function treePlanViews(origin: string | undefined, waves: readonly { plan: string | null }[]): Promise<PlanView[]> {
  const sessionPlans = origin === undefined ? [] : await sessionPlanViews(origin);
  const sessionStores = new Set(sessionPlans.map((view) => view.plan));
  const waveStores = new Set(waves.flatMap((wave) => (wave.plan === null ? [] : [wave.plan])));
  const wavePlanViews = await Promise.all([...waveStores].filter((store) => !sessionStores.has(store)).map(planView));
  return [...wavePlanViews.filter((view) => view !== null), ...sessionPlans];
}

/** The map reports of the plan stores `of` names, by store; a store without one is left out. */
async function mapReports(of: readonly { plan: string | null }[]): Promise<Record<string, MapReport>> {
  const stores = [...new Set(of.flatMap((item) => (item.plan === null ? [] : [item.plan])))];
  const reports = await Promise.all(stores.map(async (store) => [store, await readMapReport(store)] as const));
  return Object.fromEntries(reports.flatMap(([store, report]) => (report === null ? [] : [[store, report]])));
}

/** The plan stores of each brainstorm plan name: the union of `factory_plans` its plan records name (the approval records each); a store named under several plan names belongs to the first. */
function factoryStoresByPlanName(look: BrainstormLook, planNames: string[]): Map<string, string[]> {
  const stores = new Map(planNames.map((planName) => [planName, [] as string[]]));
  const claimedStores = new Set<string>();
  for (const item of look.logs.plan.items) {
    const unclaimed = (item.factory_plans as string[]).filter((store) => !claimedStores.has(store));
    unclaimed.forEach((store) => claimedStores.add(store));
    stores.get(String(item.plan_name))?.push(...unclaimed);
  }
  return new Map([...stores].map(([planName, planStores]) => [planName, [...new Set(planStores)]]));
}

async function planStatusOf(stores: readonly string[]): Promise<PlanStatus> {
  if (stores.length === 0) return "planned";
  const isEveryStoreLanded = (await Promise.all(stores.map(isPlanLanded))).every(Boolean);
  return isEveryStoreLanded ? "landed" : "building";
}

/** The brainstorm answer of `waves.list` and `brainstorm.get`: its logs and the relation graph over its plans' waves and tasks. */
export async function brainstormAnswer(look: BrainstormLook): Promise<BrainstormAnswer> {
  const planItems = [...look.logs.plan.items, ...look.logs.specification.items];
  const planNames = [...new Set(planItems.map((item) => String(item.plan_name)))];
  const storesOf = factoryStoresByPlanName(look, planNames);
  const specificationsOf = (planName: string) => look.logs.specification.items.filter((item) => item.plan_name === planName);
  // Every wave of every store, whatever its age or stage; looked at in parallel over one read of the task records.
  const planWaveFiles = await Promise.all([...storesOf].flatMap(([planName, stores]) => stores.map(async (store) => (await listWaves({ plan: store })).map((file) => ({ planName, file })))));
  const waveFiles = planWaveFiles.flat().sort((a, b) => a.file.declaration.createdAt.localeCompare(b.file.declaration.createdAt));
  const openWaves = await listWaves();
  const records = await tasksById();
  const read: ListingReads = { records };
  const waveLooks = await Promise.all(waveFiles.map(async ({ planName, file }) => {
    const { view, agents: waveRows } = await lookWave(file.declaration.id, openWaves, read);
    const scoutCallers = [{ kind: "wave" as const, id: view.id }, ...view.tasks.flatMap((task) => (task.taskId === null ? [] : [{ kind: "task" as const, id: task.taskId }]))];
    const scoutsByCaller = await Promise.all(scoutCallers.map(async (caller) => ({ caller, scouts: await readScouts(caller) })));
    // A wave's reviewer, orchestrator and coders carry their parent in their handle; scouts are read by caller.
    const waveAgents: GraphAgentInput[] = waveRows.filter((waveRow) => waveRow.type !== "scout").map((row) => ({ row, parentId: row.id.slice(row.id.indexOf(":") + 1) }));
    const scoutAgents: GraphAgentInput[] = scoutsByCaller.flatMap(({ caller, scouts }) => scouts.map((scout) => ({ row: scoutAgentRow(scout, view.tag), parentId: caller.id })));
    const tasks = view.tasks.map((task) => ({ id: task.id, title: task.title, state: task.state }));
    const specifications = servedSpecifications(file.declaration.specifications, specificationsOf(planName));
    const wave: GraphWaveInput = { id: view.id, tag: view.tag, title: view.title, planName, stage: view.stage, specifications, tasks };
    return { wave, agents: [...waveAgents, ...scoutAgents] };
  }));
  const waves = waveLooks.map(({ wave }) => wave);
  const agents = waveLooks.flatMap((waveLook) => waveLook.agents);
  const plans: GraphPlanInput[] = await Promise.all([...storesOf].map(async ([planName, stores]) => ({ planName, status: await planStatusOf(stores) })));
  const standalone = [...records.values()].filter((record) => record.repo === look.repo && record.wave === null && (record.from?.length ?? 0) > 0);
  const tasks = await Promise.all(standalone.map(async (record) => {
    const { view } = await taskLook(record);
    return { id: record.id, title: record.title, state: view.state ?? ("pending" as const), from: record.from ?? [] };
  }));
  for (const record of standalone) for (const row of await taskAgents(record)) agents.push({ row, parentId: record.id });
  for (const [planName, stores] of storesOf) {
    for (const store of stores) for (const row of (await planView(store))?.agents ?? []) agents.push({ row, planName });
  }
  return { ...look, graph: brainstormGraph({ logs: look.logs, plans, waves, tasks, agents }) };
}
