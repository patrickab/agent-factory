/**
 * The wave as clients see it (`waves.get`, `waves.list`, `sessions.cost`), and what the wave's runner, the plugin and
 * the notifier ask of the core about waves.
 */
import { sessionBrainstormLook, type BrainstormLook } from "./brainstorm.ts";
import { brainstormGraph, type BrainstormGraph, type GraphAgentInput, type GraphPlanInput, type GraphWaveInput, type PlanStatus } from "./brainstorm-graph.ts";
import { isPlanLanded, servedSpecifications } from "./feature-plans.ts";
import { agentTable, agentTotals, doneWaveTasks, factoryTree, type AgentTable, type FactoryTree, type TreeInput } from "./view-rows.ts";
import { readMapReport, type MapReport } from "./map-use.ts";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { ORCHESTRATOR_TURN_LOCK, orchestratorHome, turnSubject } from "./orchestrator.ts";
import { sessionEntries } from "./runner.ts";
import { nonEmpty, primaryOf, tagParam, type Handler } from "./core-shared.ts";
import { refusal, sessionSummary, taskLook, taskView, type ReviewTotal, type SessionSummary, type TaskView } from "./core-tasks.ts";
import { type ModelRole } from "./settings.ts";
import { type AgentLaunch, isFinal, messageText, minorFindings, type MinorFinding } from "./state.ts";
import { listTasks, tagInGroup, tasksById, type TaskRecord } from "./tasks.ts";
import { taskMarkdown, type TaskRole } from "./task-shape.ts";
import { addUsage, cacheHitRate, cents, FactoryError, isRecord, piUsage, type Usage } from "./util.ts";
import { appendWaveEvent, listWaves, readWave, readWaveFolds, waveRests, waveAttention, waveFinal, waveClosed, waveTime, activeStages, type ScoutRow, type WaveEvent, type EndedFold, type WaveDeclaration, type WaveFile, type WaveFold, type WaveView } from "./waves.ts";
import { stackOf, stuckKeys, waveCounts, waveTaskState } from "./wave-tasks.ts";
import { liveWaveRunners, waveLockPath, waveReviewsDir } from "./wave-poke.ts";
import { lastReviewerWrite, reviewerSession } from "./review.ts";
import { lockHeld } from "./lock.ts";
import { scoutDirs, scoutUsage, scoutView, type ScoutCaller, type ScoutView } from "./scouts.ts";
import { waveFeedback } from "./feedback.ts";
import { slotWaitingFor } from "./test-slots.ts";
import { lookPiSlots } from "./pi-slots.ts";
import { type ListingReads, type WaveActionName, findWave, removalBlockers, waveTaskViews } from "./core-waves.ts";
import { afterLook, queueStalled } from "./wave-start.ts";
import { type PlanView, planView, sessionPlanViews } from "./plan-views.ts";

/**
 * A wave's view and the log it was folded from (a notice keys on it), its agents, when it left the queue and when it
 * reached its final stage. `orchestrator`: its session read once for the look, null before its first turn.
 */
export type WaveLook = { view: WaveView; events: WaveEvent[]; orchestratorUsage: Usage | null; orchestrator: WaveOrchestrator | null; agents: AgentRow[]; began: string | null; ended: string | null };

/** One agent of a wave or a plan as one row (contract views-data/agent-row). */
export interface AgentRow {
  /** `<type>:<id>`; id = the plan's store (architect), the wave's id (orchestrator, a wave's reviewer), the task's id (the task's agent, typed by its role, the reviewer of a task outside a wave), the scout's id. The agent's `contexts.get` handle. */
  id: string;
  type: ModelRole | TaskRole;
  /** ISO time its first call began. */
  started: string;
  /** Its own wall time at work so far, ms. */
  time: number;
  /** Its latest recorded launch; null while none is recorded (a wave reviewer before its first review). */
  agent: AgentLaunch | null;
  /** Its wave's tag; null for an agent outside a wave: a plan's architect and scouts, a task started outside a wave with its reviewer and scouts, a scout a Pi session sent itself. */
  wave: string | null;
  /** Its own model calls only, `cost` in dollars rounded to cents; null before its first call. */
  usage: Usage | null;
  /** The tokens its session holds now; null before a request. */
  context: number | null;
  /** `cacheHitRate(usage)`: cache reads over all input tokens, 0..1; null without input tokens. */
  cacheHit: number | null;
  /** The first-turn usages of its session files summed; null without one (the reviewer of a task outside a wave keeps no session). */
  firstTurn: Usage | null;
  /** Its state in its type's own words. */
  status: string;
  active: boolean;
  name: string;
  /** What it does now, or what it is for. One line. */
  description: string;
}

/** The usage fields of a row: `usage` with `cost` in dollars rounded to cents, `cacheHit` from the unrounded usage. */
export function rowUsage(usage: Usage | null): Pick<AgentRow, "usage" | "cacheHit"> {
  return { usage: usage === null ? null : { ...usage, cost: cents(usage.cost) }, cacheHit: cacheHitRate(usage) };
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
  const interrupted = (!waveRests(fold.stage) && !held && !stuck) || (queue !== null && (await queueStalled(full, queue, running)));
  let usage: Usage | null = null;
  const tasks = fold.tasks.map((task) => {
    usage = addUsage(usage, usages.get(task.key) ?? null);
    const state = waveTaskState(task, states);
    const isStacked = task.taskId !== null && state !== "done" && state !== "cancelled";
    return { key: task.key, title: task.title, after: task.after, stackedOn: isStacked ? stackOf(full, task.key, states) : [], model: task.model, role: task.role ?? "coder", taskId: task.taskId, sessionId: task.sessionId, state, interrupted: views.get(task.key)?.interrupted ?? false, usage: views.get(task.key)?.usage ?? null, context: views.get(task.key)?.context ?? null, time: Object.values(spents.get(task.key) ?? {}).reduce((total, ms) => total + ms, 0), id: task.taskId ?? task.id, merged: views.get(task.key)?.merged ?? null };
  });
  for (const review of fold.reviews) usage = addUsage(usage, review.usage);
  const minors: MinorFinding[] = [
    ...fold.tasks.flatMap((task) => (views.get(task.key)?.minors ?? []).map((minor) => ({ ...minor, task: task.key }))),
    ...fold.reviews.flatMap((review) => minorFindings(review.round, review.findings)),
  ];
  const notes = fold.tasks.flatMap((task) => (views.get(task.key)?.notes ?? []).map((note) => ({ ...note, task: task.key })));
  // The wave's own scouts (its reviewer's), then its tasks' (in their usage already).
  usage = addUsage(usage, await scoutUsage({ kind: "wave", id: fold.id }));
  const orchestrator = await readWaveOrchestrator(full, file.events);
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
  const reviews = fold.reviews.map((review) => ({ ...review, usage: { ...review.usage, cost: cents(review.usage.cost) } }));
  const total = usage === null ? null : { ...usage, cost: cents(usage.cost) };
  const attention = interrupted || stuck || waveAttention(fold.stage);
  const time = waveTime(full, [...spents.values()], interrupted, new Date().toISOString());
  const silentSince = running ? await reviewerSilentSince(full, [...views.values()]) : null;
  const view: WaveView = { ...fold, stackedOn, stages, scouts: scouting || fold.stage === "orchestrating" ? scouts : [], reviews, minors, notes, running, interrupted, stuck, attention, tasks, counts: waveCounts(full, states), usage: total, time, silentSince, actions, ...(waitingForSlot ? { waitingForSlot } : {}) };
  const agents = await waveAgents(full, view, { views, ownUsages, firstTurns, spents }, orchestrator, waveScoutReads);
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
): Promise<AgentRow[]> {
  const rows: AgentRow[] = [];
  if (orchestrator !== null) rows.push(orchestratorRow(view, orchestrator));
  const reviewerSessionPath = await reviewerSession(waveReviewsDir(fold.id), fold.id);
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
  return {
    id: `orchestrator:${view.id}`,
    type: "orchestrator",
    started: turns[0]?.began ?? summary.started ?? view.createdAt,
    time: turnsTime(turns),
    agent,
    wave: view.tag,
    ...rowUsage(summary.usage),
    context: summary.context,
    firstTurn: summary.firstTurnUsage,
    status,
    active: subject !== null,
    name: "orchestrator",
    description,
  };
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
  return {
    id: `reviewer:${fold.id}`,
    type: "reviewer",
    started: summary.started ?? fold.createdAt,
    time: passes.reduce((total, pass) => total + pass.wallMs, 0),
    agent: latestPass?.agent ?? null,
    wave: fold.tag,
    ...rowUsage(summary.usage),
    context: summary.context,
    firstTurn: summary.firstTurnUsage,
    status: active ? "reviewing" : waveFinal(fold.stage) ? "done" : "idle",
    active,
    name: "reviewer",
    description,
  };
}

/** A started task's agent (coder or documenter), named by its key: its own usage (`ownUsage`) and its time in state `running` (`runningMs`). */
function coderRow(key: string, task: TaskView, ownUsage: Usage | null, firstTurn: Usage | null, runningMs: number, wave: string | null): AgentRow {
  return {
    id: `${task.role}:${task.id}`,
    type: task.role,
    started: task.createdAt,
    time: runningMs,
    agent: task.agents?.coder ?? null,
    wave,
    ...rowUsage(ownUsage),
    context: task.context,
    firstTurn,
    status: task.interrupted ? "interrupted" : (task.state ?? "starting"),
    active: task.state === "running" && !task.interrupted,
    name: key,
    description: task.title,
  };
}

export function scoutAgentRow({ view, context, firstTurn }: ScoutRead, wave: string | null): AgentRow {
  const endedAt = view.endedAt ?? new Date().toISOString();
  return {
    id: `scout:${view.id}`,
    type: "scout",
    started: view.createdAt,
    time: view.runningSince === null ? 0 : Date.parse(endedAt) - Date.parse(view.runningSince),
    agent: view.agent,
    wave,
    ...rowUsage(view.usage),
    context,
    firstTurn,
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

/** A scout's view, the tokens its session holds now and its first turn's usage. */
type ScoutRead = { view: ScoutView; context: number | null; firstTurn: Usage | null };

/** The scouts started for `caller`, oldest first. */
export async function readScouts(caller: ScoutCaller): Promise<ScoutRead[]> {
  const reads = (await scoutDirs(caller)).map(async (dir) => {
    const { context, firstTurnUsage } = await sessionSummary(await scoutSessionPath(dir));
    return { view: await scoutView(dir), context, firstTurn: firstTurnUsage };
  });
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
    usage: usage === null ? null : { ...usage, cost: cents(usage.cost) },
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
  return {
    id: `reviewer:${task.id}`,
    type: "reviewer",
    started: new Date(reviews.began).toISOString(),
    time: reviews.wallMs,
    agent: task.agents?.reviewer ?? null,
    wave: null,
    ...rowUsage(reviews.usage),
    context: null,
    firstTurn: null,
    status: isReviewing ? "reviewing" : task.state !== null && isFinal(task.state) ? "done" : "idle",
    active: isReviewing && task.running,
    name: "reviewer",
    description: task.title,
  };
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
  const sum = (costs: number[]) => cents(costs.reduce((total, cost) => total + cost, 0));
  const parts = { waves: sum(waves), tasks: sum(tasks), plans: sum(plans), scouts: sum(scouts) };
  return { cost: sum(Object.values(parts)), ...parts };
}

/**
 * What notifications (`notify.ts`) judge for the Pi session `origin`: the views of the tasks it started and of the
 * waves it declared, a wave with whether it builds stuck and its log. Only those records are read; the ids in `skip`
 * not even those (the notifier's finished, delivered ones). `peers`: the other sessions' work on the repositories of
 * its own, the tasks in `skip.peers` (final when read before) left out.
 * `others`: its agents outside its waves (`sessionAgents`). `ended`: the folds of its ended waves outside `waves` and `skip.waves`.
 * `plans`: as `treePlanViews` reads them for its waves (`skip.waves` too) and ended waves.
 * `maps`: the map reports of the plan stores of its waves (`skip.waves` too), ended waves and plans.
 */
export async function noticeInputs(
  origin: string,
  skip: { tasks?: ReadonlySet<string>; waves?: ReadonlySet<string>; peers?: ReadonlySet<string> } = {},
): Promise<{ tasks: TaskView[]; waves: WaveLook[]; ended: EndedFold[]; maps: TreeInput["maps"]; peers: { tasks: TaskView[]; waves: WaveFile[] }; plans: PlanView[]; others: AgentRow[]; brainstorm: BrainstormLook | null }> {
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
  const ended = await sessionEndedFolds(origin, shownIds, {});
  const ownFiles = all.filter((file) => file.declaration.origin === origin).map((file) => file.declaration);
  const plans = await treePlanViews(origin, [...ownFiles, ...ended]);
  const maps = await mapReports([...ownFiles, ...ended, ...plans.map((view) => ({ plan: view.plan }))]);
  const others = await sessionAgents(origin);
  return { tasks, waves, ended, maps, peers, plans, others, brainstorm: await sessionBrainstormLook(origin) };
}

export const WAVE_VIEW_HANDLERS = {
  "waves.get": async (params) => {
    const file = await findWave(params.id);
    const { view, agents } = await lookWave(file.declaration.id);
    const { fold } = await readWave(view.id);
    const taskReviews = fold.taskReviews.map((review) => ({ ...review, usage: { ...review.usage, cost: cents(review.usage.cost) } }));
    const tasks = view.tasks.map((task) => {
      const folded = fold.tasks.find((candidate) => candidate.key === task.key)!;
      const { files } = folded;
      return { ...task, request: taskMarkdown(folded), ...(files === undefined ? {} : { files }) };
    });
    return { wave: { ...view, tasks, taskReviews, contracts: fold.contracts ?? [], feedback: await waveFeedback(file.declaration.plan, view.id) }, agents };
  },

  "sessions.cost": async (params, { origin }) => {
    const session = nonEmpty(params.origin) ?? origin;
    if (session === undefined) throw new FactoryError("invalid", "sessions.cost needs origin, the session's id, outside a Pi session");
    return sessionCost(session);
  },
  "waves.list": async (params, { cwd }): Promise<WavesListAnswer> => {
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
    const ended = isSessionTotal ? await sessionEndedFolds(origin, new Set(files.map((file) => file.declaration.id)), { repo, tag }) : [];
    const plans = await treePlanViews(origin, [...listed, ...ended]);
    const maps = await mapReports([...listed, ...ended, ...plans.map((view) => ({ plan: view.plan }))]);
    const tree = factoryTree({ waves: found, ended, plans, maps, others, brainstorm }, new Date().toISOString());
    return { waves: listed, orchestrators: orchestratorViews(found), plans, tree, agents: agentTable(found, plans, others, ended), brainstorm: brainstorm === null ? null : await brainstormAnswer(brainstorm) };
  },

} satisfies Record<string, Handler>;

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

/** The answer of `brainstorm.get` and the `brainstorm` of `waves.list`: the brainstorm's logs and its relation graph. */
export type BrainstormAnswer = BrainstormLook & { graph: BrainstormGraph };

/** The answer of `waves.list`; `brainstorm` is null without a brainstorm session's `origin`. */
export type WavesListAnswer = { waves: WaveView[]; orchestrators: OrchestratorView[]; plans: PlanView[]; tree: FactoryTree; agents: AgentTable; brainstorm: BrainstormAnswer | null };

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
