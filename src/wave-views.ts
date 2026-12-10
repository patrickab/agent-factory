/**
 * The wave as clients see it (`waves.get`, `waves.list`, `sessions.cost`), and what the wave's runner, the plugin and
 * the notifier ask of the core about waves.
 */
import { sessionBrainstormLook, type BrainstormLook } from "./brainstorm.ts";
import { brainstormGraph, type BrainstormGraph, type GraphAgentInput, type GraphPlanInput, type GraphWaveInput, type PlanStatus } from "./brainstorm-graph.ts";
import { isPlanLanded, servedSpecifications } from "./feature-plans.ts";
import { agentTable, factoryTree, type TreeInput } from "./view-rows.ts";
import { readMapReport, type MapReport } from "./map-use.ts";
import { join } from "node:path";
import { ORCHESTRATOR_TURN_LOCK, orchestratorHome, turnSubject } from "./orchestrator.ts";
import { sessionEntries } from "./runner.ts";
import { nonEmpty, oneLine, primaryOf, tagParam, type Handler } from "./core-shared.ts";
import { readScouts, refusal, sessionSummary, taskLook, taskView, type ReviewTotal, type ScoutRead, type SessionSummary, type TaskLook, type TaskView } from "./core-tasks.ts";
import { type AgentLaunch, isFinal, messageText, minorFindings, type MinorFinding } from "./state.ts";
import { listTasks, tagInGroup, tasksById, type TaskRecord } from "./tasks.ts";
import { taskMarkdown } from "./task-shape.ts";
import { addUsage, cacheHitRate, errorText, FactoryError, isRecord, NO_USAGE, type Usage } from "./util.ts";
import { appendWaveEvent, listWaves, readWave, readWaveFolds, waveRests, waveAttention, waveFinal, waveClosed, activeStages, type ScoutRow, type WaveEvent, type EndedFold, type WaveDeclaration, type WaveFile, type WaveFold, type WaveView } from "./waves.ts";
import { stackOf, stuckKeys, waveTaskState } from "./wave-tasks.ts";
import { liveWaveRunners, waveLockPath, waveReviewsDir } from "./wave-poke.ts";
import { lastReviewerWrite, reviewerSession } from "./review.ts";
import { lockHeld } from "./lock.ts";
import { callUsage, cost, runsUsage, taskCount, unknownRuns, waveTime, type AgentRun, type Kept, type Unknown } from "./metrics.ts";
import { cancelScouts } from "./scouts.ts";
import { waveFeedback } from "./feedback.ts";
import { slotWaitingFor } from "./test-slots.ts";
import { lookPiSlots } from "./pi-slots.ts";
import { type ListingReads, type WaveActionName, findWave, removalBlockers, waveTaskViews } from "./core-waves.ts";
import { afterLook, queueStalled } from "./wave-start.ts";
import { type PlanView, planView, sessionPlanViews } from "./plan-views.ts";

/**
 * A wave's view and the log it was folded from (a notice keys on it), its agents, when it left the queue and when it
 * reached its final stage. `orchestrator`: its session read once for the look, null before its first turn. `runs`: its
 * agents' runs and the unknown runs of tasks whose record is gone; `unknown`: the runs of unknown usage.
 */
export type WaveLook = { view: WaveView; events: WaveEvent[]; orchestratorUsage: Usage | null; orchestrator: WaveOrchestrator | null; agents: AgentRow[]; runs: AgentRun[]; unknown: Unknown[]; began: string | null; ended: string | null };

/** One agent of a wave or a plan as one row (contract views-data/agent-row): its run and what the views show of it. */
export interface AgentRow extends AgentRun {
  /** Its latest recorded launch; null while none is recorded (a wave reviewer before its first review). */
  agent: AgentLaunch | null;
  /** Its wave's tag for display; null outside a wave. */
  tag: string | null;
  /** The tokens its session holds now; null before a request. */
  context: number | null;
  /** `cacheHitRate(usage)`: cache reads over all input tokens, 0..1; null without input tokens. */
  cacheHit: number | null;
  /** Its state in its type's own words. */
  status: string;
  name: string;
  /** What it does now, or what it is for. One line. */
  description: string;
}

/** Where a run belongs (contract wave-metrics-specification-39/runs). */
type RunPlace = Pick<AgentRun, "origin" | "plan" | "wave" | "task">;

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
  const interrupted = (!waveRests(fold.stage) && !held && !stuck) || (queue !== null && (await queueStalled(full, queue, running)));
  const tasks = fold.tasks.map((task) => {
    const state = waveTaskState(task, states);
    const isStacked = task.taskId !== null && state !== "done" && state !== "cancelled";
    const taskView = views.get(task.key);
    const time = Object.values(spents.get(task.key) ?? {}).reduce((total, ms) => total + ms, 0);
    return { key: task.key, title: task.title, after: task.after, stackedOn: isStacked ? stackOf(full, task.key, states) : [], model: task.model, role: task.role ?? "coder", taskId: task.taskId, sessionId: task.sessionId, state, interrupted: taskView?.interrupted ?? false, usage: taskView?.usage ?? null, context: taskView?.context ?? null, time, id: task.taskId ?? task.id, merged: taskView?.merged ?? null };
  });
  const minors: MinorFinding[] = [
    ...fold.tasks.flatMap((task) => (views.get(task.key)?.minors ?? []).map((minor) => ({ ...minor, task: task.key }))),
    ...fold.reviews.flatMap((review) => minorFindings(review.round, review.findings)),
  ];
  const notes = fold.tasks.flatMap((task) => (views.get(task.key)?.notes ?? []).map((note) => ({ ...note, task: task.key })));
  const orchestrator = await readWaveOrchestrator(full, file.events);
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
  const time = waveTime(full, [...spents.values()], interrupted, new Date().toISOString());
  const silentSince = running ? await reviewerSilentSince(full, [...views.values()]) : null;
  const agents = await waveAgents(full, silentSince, looks, orchestrator, waveScoutReads);
  const runs = [...agents, ...missing.map((task) => missingTaskRun(full, task))];
  const view: WaveView = { ...fold, stackedOn, stages, scouts: scouting || fold.stage === "orchestrating" ? scouts : [], minors, notes, running, interrupted, stuck, attention, tasks, counts: taskCount(tasks), usage: runsUsage(runs), time, silentSince, actions, ...(waitingForSlot ? { waitingForSlot } : {}) };
  const began = full.started ? (file.events.find((event) => event.kind === "start")?.at ?? full.createdAt) : null;
  const ended = waveFinal(full.stage) ? full.spent.since : null;
  return { view, events: file.events, orchestratorUsage: orchestrator?.summary.usage ?? null, orchestrator, agents, runs, unknown: unknownRuns(runs), began, ended };
}

/** The run of a started task whose record is gone: its usage unknown. */
function missingTaskRun(fold: WaveFold, task: WaveFold["tasks"][number]): AgentRun {
  const role = task.role ?? "coder";
  return { id: `${role}:${task.taskId}`, type: role, ...wavePlace(fold, task.taskId), started: fold.createdAt, time: null, usage: null, firstTurn: null, active: false };
}

/** The kept record of a final wave from its look: its runs and its tasks' facts, exactly what the look computed. */
function keptOf({ view, runs, began, ended }: WaveLook): Kept {
  if (ended === null) throw new FactoryError("refused", `wave ${view.id} has no kept record before its final stage, it is ${view.stage}`);
  const tasks = view.tasks.map(({ key, id, role, state, time }) => ({ key, id, role, state, time }));
  return { runs: runs.map(agentRun), tasks, began: began ?? view.createdAt, ended };
}

/** A run without the view fields of its row. */
function agentRun({ id, type, origin, plan, wave, task, started, time, usage, firstTurn, active }: AgentRun): AgentRun {
  return { id, type, origin, plan, wave, task, started, time, usage, firstTurn, active };
}

/**
 * Records the final wave `id`'s kept record (a `kept` event), so a reader outside the listing needs its fold alone.
 * Its and its tasks' scouts still running are cancelled first: no run writes after the record, so it equals the session files.
 */
export async function recordWaveKept(id: string): Promise<void> {
  const { fold } = await readWave(id);
  await cancelScouts({ kind: "wave", id });
  for (const task of fold.tasks) if (task.taskId !== null) await cancelScouts({ kind: "task", id: task.taskId });
  await appendWaveEvent(id, { kind: "kept", ...keptOf(await lookWave(id)) });
}

/** The agents of a wave by `started`: its orchestrator, its reviewer, the agent of each started task, every scout of the wave and its tasks. `silentSince`: `WaveView.silentSince`. */
async function waveAgents(fold: WaveFold, silentSince: string | null, looks: Map<string, TaskLook>, orchestrator: WaveOrchestrator | null, waveScoutReads: ScoutRead[]): Promise<AgentRow[]> {
  const rows: AgentRow[] = [];
  if (orchestrator !== null) rows.push(orchestratorRow(fold, orchestrator));
  const reviewerSessionPath = await reviewerSession(waveReviewsDir(fold.id), fold.id);
  if (reviewerSessionPath !== null) rows.push(reviewerRow(fold, silentSince, looks, await sessionSummary(reviewerSessionPath)));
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

function orchestratorRow(fold: WaveFold, orchestrator: WaveOrchestrator): AgentRow {
  const { turns, summary, subject, agent } = orchestrator;
  const idle = waveFinal(fold.stage) ? "done" : "idle";
  const status = subject === null ? idle : typeof subject === "object" ? "answering" : subject;
  const description = subject === null ? "idle" : typeof subject === "object" ? `answering ${subject.task}` : subject;
  return {
    id: `orchestrator:${fold.id}`,
    type: "orchestrator",
    ...wavePlace(fold, null),
    started: turns[0]?.began ?? summary.started ?? fold.createdAt,
    time: turnsTime(turns),
    agent,
    tag: fold.tag,
    ...sessionUsage(summary),
    context: summary.context,
    firstTurn: summary.firstTurnUsage,
    status,
    active: subject !== null,
    name: "orchestrator",
    description,
  };
}

/** The usage fields of an agent with a session file: a session without a call has zero usage. */
function sessionUsage(summary: SessionSummary): Pick<AgentRow, "usage" | "cacheHit"> {
  const usage = summary.ownUsage ?? { ...NO_USAGE };
  return { usage, cacheHit: cacheHitRate(usage) };
}

/** The wave's reviewer: one session for its task reviews and its fit passes; its time the `wallMs` of each, its launch the latest pass's. */
function reviewerRow(fold: WaveFold, silentSince: string | null, looks: Map<string, TaskLook>, summary: SessionSummary): AgentRow {
  const active = silentSince !== null;
  const reviewedTask = fold.tasks.find((task) => {
    const look = looks.get(task.key);
    return look !== undefined && isAwaitingReviewer(fold, look.view);
  });
  const description = reviewedTask !== undefined ? `reviewing ${reviewedTask.key}` : fold.stage === "reviewing" ? "reviewing the wave" : "idle";
  const passes = [...fold.taskReviews, ...fold.reviews];
  const latestPass = passes.toSorted((a, b) => a.at.localeCompare(b.at)).at(-1);
  return {
    id: `reviewer:${fold.id}`,
    type: "reviewer",
    ...wavePlace(fold, null),
    started: summary.started ?? fold.createdAt,
    time: passes.reduce((total, pass) => total + pass.wallMs, 0),
    agent: latestPass?.agent ?? null,
    tag: fold.tag,
    ...sessionUsage(summary),
    context: summary.context,
    firstTurn: summary.firstTurnUsage,
    status: active ? "reviewing" : waveFinal(fold.stage) ? "done" : "idle",
    active,
    name: "reviewer",
    description,
  };
}

/** A started task's agent (coder or documenter), named by its key: its own usage and its time in state `running`. */
function coderRow(key: string, { view, ownUsage, firstTurnUsage, spent }: TaskLook, place: RunPlace, tag: string | null): AgentRow {
  return {
    id: `${view.role}:${view.id}`,
    type: view.role,
    ...place,
    started: view.createdAt,
    time: spent.running ?? 0,
    agent: view.agents?.coder ?? null,
    tag,
    usage: ownUsage,
    cacheHit: cacheHitRate(ownUsage),
    context: view.context,
    firstTurn: firstTurnUsage,
    status: view.interrupted ? "interrupted" : (view.state ?? "starting"),
    active: view.state === "running" && !view.interrupted,
    name: key,
    description: view.title,
  };
}

export function scoutAgentRow({ view, usage, context, firstTurn }: ScoutRead, place: RunPlace, tag: string | null): AgentRow {
  const endedAt = view.endedAt ?? new Date().toISOString();
  return {
    id: `scout:${view.id}`,
    type: "scout",
    ...place,
    started: view.createdAt,
    time: view.runningSince === null ? 0 : Date.parse(endedAt) - Date.parse(view.runningSince),
    agent: view.agent,
    tag,
    usage,
    cacheHit: cacheHitRate(usage),
    context,
    firstTurn,
    status: view.interrupted ? "interrupted" : view.state,
    active: view.state === "running" && view.running,
    name: "scout",
    description: view.concern,
  };
}

function scoutRow({ view, usage, context }: ScoutRead): ScoutRow {
  return { id: view.id, concern: view.concern, state: view.interrupted ? "interrupted" : view.state, usage, context };
}

/** One turn of the orchestrator's session: the prompt that began it, its tool calls, its last answer, its usage, when it began and last wrote. */
type OrchestratorTurn = { prompt: string; calls: { name: string; arguments: Record<string, unknown> }[]; answer: string; usage: Usage | null; began: string; last: string };

function orchestratorTurns(entries: Record<string, unknown>[]): OrchestratorTurn[] {
  const turns: OrchestratorTurn[] = [];
  for (const entry of entries) {
    const message = entry.type === "message" && isRecord(entry.message) ? entry.message : null;
    const at = String(entry.timestamp);
    if (message?.role === "user") turns.push({ prompt: messageText(message), calls: [], answer: "", usage: null, began: at, last: at });
    const turn = turns.at(-1);
    if (turn === undefined) continue;
    turn.usage = addUsage(turn.usage, callUsage(entry));
    if (message?.role !== "assistant") continue;
    turn.last = at;
    const text = messageText(message).trim();
    if (text !== "") turn.answer = text;
    const parts = Array.isArray(message.content) ? message.content : [];
    for (const part of parts) if (isRecord(part) && part.type === "toolCall") turn.calls.push({ name: String(part.name), arguments: isRecord(part.arguments) ? part.arguments : {} });
  }
  return turns;
}

/** A wave's orchestrator session as read once per look: its turns, its summary, its running turn's subject, its last recorded launch. */
type WaveOrchestrator = { turns: OrchestratorTurn[]; summary: SessionSummary; subject: ReturnType<typeof turnSubject>; agent: AgentLaunch | null };

/** The orchestrator of `wave`, null before its first turn; `events`: the wave's log. */
async function readWaveOrchestrator(wave: WaveDeclaration, events: WaveEvent[]): Promise<WaveOrchestrator | null> {
  const { dir, sessionId } = orchestratorHome(wave.id);
  const sessionPath = await reviewerSession(dir, sessionId);
  if (sessionPath === null) return null;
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

/**
 * A wave's orchestrator as clients see it: a row under its wave's row, and as its detail what it wrote, in order of
 * writing. `context`: the tokens its session holds now.
 */
export interface OrchestratorView {
  /** The wave it orchestrates: id, tag, plan store. */
  wave: string;
  tag: string;
  plan: string;
  /** Its last recorded launch. */
  agent: AgentLaunch | null;
  /** Its own calls, cost in dollars. */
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

function orchestratorView({ id, tag }: WaveView, plan: string, { turns, summary, subject, agent }: WaveOrchestrator): OrchestratorView {
  const { usage } = sessionUsage(summary);
  const { context } = summary;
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
    usage,
    context,
    time: turnsTime(turns),
    doing: subject !== null && typeof subject === "object" ? { task: subject.task } : subject,
    contracts: calls.filter((call) => call.name === "contract_write").map((call) => ({ name: String(call.arguments.name), op: call.arguments.op })),
    tasks: calls.filter((call) => call.name === "add_task").map((call) => ({ key: String(call.arguments.key), title: String(call.arguments.title) })),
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
  const ownPlace: RunPlace = { origin, plan: null, wave: null, task: null };
  const ownScouts = (await readScouts({ kind: "session", id: origin })).map((scout) => scoutAgentRow(scout, ownPlace, null));
  return byStarted([...tasks.flat(), ...ownScouts]);
}

/** The agents of a task outside a wave: its coder, its reviewer once it reviewed, its scouts. */
async function taskAgents(record: TaskRecord): Promise<AgentRow[]> {
  const look = await taskLook(record);
  const place: RunPlace = { origin: record.origin, plan: null, wave: null, task: record.id };
  const rows = [coderRow(record.tag, look, place, null)];
  if (look.reviews !== null) rows.push(taskReviewerRow(look.view, look.reviews));
  return [...rows, ...look.scouts.map((scout) => scoutAgentRow(scout, place, null))];
}

/** The reviewer of a task outside a wave: each review a session of its own, one row for all of them. */
function taskReviewerRow(task: TaskView, reviews: ReviewTotal): AgentRow {
  const isReviewing = task.state === "reviewing";
  return {
    id: `reviewer:${task.id}`,
    type: "reviewer",
    origin: task.origin,
    plan: null,
    wave: null,
    task: null,
    started: new Date(reviews.began).toISOString(),
    time: reviews.wallMs,
    agent: task.agents?.reviewer ?? null,
    tag: null,
    usage: reviews.usage,
    cacheHit: cacheHitRate(reviews.usage),
    context: null,
    firstTurn: null,
    status: isReviewing ? "reviewing" : task.state !== null && isFinal(task.state) ? "done" : "idle",
    active: isReviewing && task.running,
    name: "reviewer",
    description: task.title,
  };
}

/** What the factory spent for one Pi session, in dollars (null: unknown): each part, their sum, and the runs of unknown usage (`sessions.cost`). */
export interface SessionCost {
  cost: number | null;
  /** The waves it declared: their orchestrators, reviewers, task agents and scouts. */
  waves: number | null;
  /** The tasks it started outside a wave: their agents, reviewers and scouts. */
  tasks: number | null;
  /** The plans of its waves' stores and those whose architect it gave a turn, whole: the architect and the plan's scouts. */
  plans: number | null;
  /** The scouts it sent itself. */
  scouts: number | null;
  unknown: Unknown[];
}

/** What the factory spent for the Pi session `origin`: the cost of every run counted for it (contract metrics); a final wave's from its kept record. */
export async function sessionCost(origin: string): Promise<SessionCost> {
  const all = await listWaves({ scope: "all" });
  const ownFiles = all.filter((file) => file.declaration.origin === origin);
  const runsOf = async ({ fold }: WaveFile) => fold.kept?.runs ?? (await lookWave(fold.id, all)).runs;
  const [waveRunLists, others, plans] = await Promise.all([
    Promise.all(ownFiles.map(runsOf)),
    sessionAgents(origin),
    treePlanViews(origin, ownFiles.map((file) => file.declaration)),
  ]);
  const waveRuns = waveRunLists.flat();
  const isOwnScout = (row: AgentRow) => row.type === "scout" && row.task === null;
  const planRuns = plans.flatMap((plan) => plan.agents);
  const runs = [...waveRuns, ...others, ...planRuns];
  return { cost: cost(runs), waves: cost(waveRuns), tasks: cost(others.filter((row) => !isOwnScout(row))), plans: cost(planRuns), scouts: cost(others.filter(isOwnScout)), unknown: unknownRuns(runs) };
}

/**
 * What notifications (`notify.ts`) judge for the Pi session `origin`: the views of the tasks it started and of the
 * waves it declared, a wave with whether it builds stuck and its log. Only those records are read; the ids in `skip`
 * not even those (the notifier's finished, delivered ones). `peers`: the other sessions' work on the repositories of
 * its own, the tasks in `skip.peers` (final when read before) left out.
 * `others`: its agents outside its waves (`sessionAgents`). `ended`: the folds of its ended waves outside `waves` and
 * `skip.waves`, `unknown` those whose kept record could not be computed (`sessionEndedFolds`).
 * `plans`: as `treePlanViews` reads them for its waves (`skip.waves` too) and ended waves.
 * `maps`: the map reports of the plan stores of its waves (`skip.waves` too), ended waves and plans.
 */
export async function noticeInputs(
  origin: string,
  skip: { tasks?: ReadonlySet<string>; waves?: ReadonlySet<string>; peers?: ReadonlySet<string> } = {},
): Promise<{ tasks: TaskView[]; waves: WaveLook[]; ended: EndedFold[]; unknown: Unknown[]; maps: TreeInput["maps"]; peers: { tasks: TaskView[]; waves: WaveFile[] }; plans: PlanView[]; others: AgentRow[]; brainstorm: BrainstormLook | null }> {
  const allRecords = await listTasks();
  const all = await listWaves();
  const repos = new Set([...allRecords.filter((record) => record.origin === origin).map((record) => record.repo), ...all.filter((file) => file.declaration.origin === origin).map((file) => file.declaration.repo)]);
  const records = allRecords.filter((record) => record.origin === origin && !skip.tasks?.has(record.id));
  const files = all.filter((file) => file.declaration.origin === origin && !skip.waves?.has(file.declaration.id));
  const peerRecords = allRecords.filter((record) => record.origin !== origin && repos.has(record.repo) && !skip.peers?.has(record.id));
  const tasks = await Promise.all(records.map((record) => taskView(record)));
  const waves = await Promise.all(files.map((file) => lookWave(file.declaration.id, all)));
  const peers = { tasks: await Promise.all(peerRecords.map((record) => taskView(record))), waves: all.filter((file) => file.declaration.origin !== origin && repos.has(file.declaration.repo)) };
  const shownIds = new Set([...all.map((file) => file.declaration.id), ...(skip.waves ?? [])]);
  const { ended, unknown } = await sessionEndedFolds(origin, shownIds, {});
  const ownFiles = all.filter((file) => file.declaration.origin === origin).map((file) => file.declaration);
  const plans = await treePlanViews(origin, [...ownFiles, ...ended]);
  const maps = await mapReports([...ownFiles, ...ended, ...plans.map((view) => ({ plan: view.plan }))]);
  const others = await sessionAgents(origin);
  return { tasks, waves, ended, unknown, maps, peers, plans, others, brainstorm: await sessionBrainstormLook(origin) };
}

export const WAVE_VIEW_HANDLERS = {
  "waves.get": async (params) => {
    const file = await findWave(params.id);
    const { view, agents, unknown } = await lookWave(file.declaration.id);
    const { fold } = await readWave(view.id);
    const tasks = view.tasks.map((task) => {
      const folded = fold.tasks.find((candidate) => candidate.key === task.key)!;
      const { files } = folded;
      return { ...task, request: taskMarkdown(folded), ...(files === undefined ? {} : { files }) };
    });
    return { wave: { ...view, tasks, taskReviews: fold.taskReviews, contracts: fold.contracts ?? [], feedback: await waveFeedback(file.declaration.plan, view.id) }, agents, unknown };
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
    const plan = nonEmpty(params.plan);
    const scope = params.all === true ? "all" : params.open === true ? "open" : "recent";
    const chosen = params.id !== undefined ? [await findWave(params.id)] : await listWaves({ repo, tag, plan, scope });
    const files = chosen.filter((file) => (origin === undefined || file.declaration.origin === origin) && (params.open !== true || !waveFinal(file.fold.stage)));
    // Every open wave, for the waves after each listed one (`removalBlockers`, `afterLook`): a targeted or tag-narrowed answer misses them.
    const isNarrowed = params.id !== undefined || plan !== undefined || tag !== undefined;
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
    const isSessionTotal = origin !== undefined && params.id === undefined && plan === undefined;
    const { ended, unknown } = isSessionTotal ? await sessionEndedFolds(origin, new Set(files.map((file) => file.declaration.id)), { repo, tag }) : { ended: [], unknown: [] };
    const plans = await treePlanViews(origin, [...listed, ...ended]);
    const maps = await mapReports([...listed, ...ended, ...plans.map((view) => ({ plan: view.plan }))]);
    const tree = factoryTree({ waves: found, ended, unknown, plans, maps, others, brainstorm }, new Date().toISOString());
    return { waves: listed, orchestrators: orchestratorViews(found), plans, tree, agents: agentTable(found, plans, others, ended), brainstorm: brainstorm === null ? null : await brainstormAnswer(brainstorm) };
  },

} satisfies Record<string, Handler>;

/**
 * The folds of the final waves the Pi session `origin` declared, narrowed by `filter`, but those in `shownIds`, each
 * with its kept record: one without is computed from its session files (`keptOf`), and when that fails it is in `unknown`.
 */
async function sessionEndedFolds(origin: string, shownIds: ReadonlySet<string>, filter: { repo?: string; tag?: string }): Promise<{ ended: EndedFold[]; unknown: Unknown[] }> {
  const isChosen = (fold: WaveFold) =>
    waveFinal(fold.stage) &&
    fold.origin === origin &&
    !shownIds.has(fold.id) &&
    (filter.repo === undefined || fold.repo === filter.repo) &&
    (filter.tag === undefined || tagInGroup(fold.tag, filter.tag));
  const ended: EndedFold[] = [];
  const unknown: Unknown[] = [];
  for (const fold of (await readWaveFolds()).filter(isChosen)) {
    try {
      ended.push({ ...fold, kept: fold.kept ?? keptOf(await lookWave(fold.id)) });
    } catch (error) {
      unknown.push({ kind: "wave", id: fold.id, why: `its kept record could not be computed: ${oneLine(errorText(error))}` });
    }
  }
  return { ended, unknown };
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
export async function brainstormAnswer(look: BrainstormLook): Promise<BrainstormLook & { graph: BrainstormGraph }> {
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
    const { view, agents: waveRuns } = await lookWave(file.declaration.id, openWaves, read);
    // A run of the wave hangs under its task, else under the wave.
    const waveAgents: GraphAgentInput[] = waveRuns.map((run) => ({ run, parentId: run.task ?? view.id }));
    const tasks = view.tasks.map((task) => ({ id: task.id, title: task.title, state: task.state }));
    const specifications = servedSpecifications(file.declaration.specifications, specificationsOf(planName));
    const wave: GraphWaveInput = { id: view.id, tag: view.tag, title: view.title, planName, stage: view.stage, specifications, tasks };
    return { wave, agents: waveAgents };
  }));
  const waves = waveLooks.map(({ wave }) => wave);
  const agents = waveLooks.flatMap((waveLook) => waveLook.agents);
  const plans: GraphPlanInput[] = await Promise.all([...storesOf].map(async ([planName, stores]) => ({ planName, status: await planStatusOf(stores) })));
  const standalone = [...records.values()].filter((record) => record.repo === look.repo && record.wave === null && (record.from?.length ?? 0) > 0);
  const tasks = await Promise.all(standalone.map(async (record) => {
    const { view } = await taskLook(record);
    return { id: record.id, title: record.title, state: view.state ?? ("pending" as const), from: record.from ?? [] };
  }));
  // A task's reviewer outside a wave belongs to no task by its run (contract metrics): its record names the parent.
  for (const record of standalone) for (const run of await taskAgents(record)) agents.push({ run, parentId: record.id });
  for (const [planName, stores] of storesOf) {
    for (const store of stores) for (const run of (await planView(store))?.agents ?? []) agents.push({ run, planName });
  }
  return { ...look, graph: brainstormGraph({ logs: look.logs, plans, waves, tasks, agents }) };
}
