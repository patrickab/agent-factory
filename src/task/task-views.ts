/**
 * The task as clients see it (`TaskView`), read from the task's session file, and its timeline.
 * - One check per task action (`refusal`): the steps (`task-steps.ts`) throw it, `TaskView.actions` lists the actions
 *   without one
 * - A task of a wave takes more work only while its wave builds (invariant 2)
 * - A session's summary is parsed again only when its file changed; a finished task's is cached on disk
 */
import type { AgentLaunch, Finding, MinorFinding, NoteData, Settings, SlotWait, State, TaskRole, Timeout, Usage, WaveStage } from "../answers.ts";
import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { DONE_REFUSAL, liveRunners, MERGING_REFUSAL, refusesDone } from "./launch.ts";
import { latestSessionFile, readAgentRecords, sessionFile, type AgentCaller } from "../agents/agent-runs.ts";
import { sessionEntries } from "./runner.ts";
import { lastReviewerWrite, taskReviewsDir } from "../agents/review.ts";
import { factoryHome } from "../base/settings.ts";
import { COMMIT_ASK_TYPE, isFactoryTurn, isFinal, isFactoryPrompt, messageText, rebuild, isResting, SNAPSHOT_VERSION, spentUntil, type ReviewData, type RoundData, type TaskAgents, type Trigger, type Snapshot, type Spent } from "./state.ts";
import { listTasks, tagInGroup, type TaskRecord } from "./tasks.ts";
import { addUsage, FactoryError, isRecord, jsonLines, NO_USAGE, short, writeAtomic } from "../base/util.ts";
import { waveFinal, type WaveFold } from "../wave/wave-record.ts";
import { readWave } from "../wave/wave-store.ts";
import { callUsage, taskUsage } from "../stats/metrics.ts";
import { scoutDirs, scoutView, type ScoutView } from "../agents/scouts.ts";
import { slotWaitingFor } from "../pool/test-slots.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";

/** A task as every client sees it. `running`: a live runner holds the task. */
export interface TaskView {
  id: string;
  /** What its agent does: code or documentation. */
  role: TaskRole;
  /** Ids of the brainstorm ideas or decisions the task comes from; absent when none were named. */
  from?: string[];
  repo: string;
  branch: string;
  title: string;
  createdAt: string;
  tag: string;
  plan: string | null;
  /** The wave the task belongs to (`waves.start`, `waves.add`), null outside one. */
  wave: string | null;
  /** `contexts.get` handles of its coder and of its reviewer (the wave's reviewer in a wave). */
  contextHandles: { coder: string; reviewer: string };
  /** The Pi session that started the task (a wave's task: the wave's); null when none did (CLI). */
  origin: string | null;
  sessionId: string;
  sessionPath: string | null;
  state: State | null;
  round: number | null;
  reason: string | null;
  /** The timestamp of the last `factory-state` entry. */
  at: string | null;
  /** The coder's open question (`factory_ask_supervisor`) while the state is `waiting_answer`, else null. */
  question: string | null;
  running: boolean;
  /** No runner lives and the state does not rest: `running` or `merging` (it crashed, the host rebooted), or none yet (its runner died before its first state). */
  interrupted: boolean;
  /** The queue its runner waits for (`test-slots.ts`) or a pi-slot for its coder; absent otherwise. */
  waitingForSlot?: SlotWait;
  /**
   * While a live runner holds it `running`: the last write of the agent at work, null while none is. The coder works
   * while its turn is open (its session's last entry is no finished assistant message); after the turn the factory's
   * steps run (gates, hooks, merge), and only a reviewer of the task writing after the turn ended is at work. A wait
   * for a slot is no silence.
   */
  silentSince: string | null;
  /** The limits its steps ran into, oldest first; absent before the first. */
  timeouts?: Timeout[];
  /** The settings of the session's `factory-task` entry, null before it. */
  settings: Settings | null;
  /** The task's recorded launches (`factory-task` entry), null before it. */
  agents: TaskAgents | null;
  /** One per `factory-round` entry, oldest first; [] before the first. */
  rounds: TaskRound[];
  /** Its whole usage (`taskUsage`): its coder's calls, its scouts' and its review records; cost in dollars, unrounded. Null: unknown. */
  usage: Usage | null;
  /** The coder's last message (its text), null before one. The answer to the commit message ask does not count. */
  lastMessage: string | null;
  /** The tokens its coder's session holds now (`SessionSummary.context`), null before a model request. */
  context: number | null;
  /**
   * Why the task is blocked, from the round it stopped in: the failed gate (`<argv> (exit N)` and its output tail) or
   * the failed merge's error; null unless the state is `blocked` and one of them says why.
   */
  failure: string | null;
  /** The task's last review (`factory-review`), null before one. */
  review: { round: number; status: string; approved: boolean; findings: Finding[] } | null;
  /** The minor findings of every review (`factory-review`), oldest first: stored, they never start a round. */
  minors: MinorFinding[];
  /** The coder's contract change requests and risks (`factory_note`), oldest first: open points. */
  notes: NoteData[];
  /** The commit the last successful merge landed, null before one. */
  merged: string | null;
  /** The last merge's `MergeData.files` and `MergeData.config`. */
  mergedFiles?: number;
  mergedConfig?: boolean;
  /** What the last landing's push did. */
  push?: string;
  /** The `flaky` names of the task's gate records (steps that failed and then passed on their rerun), in order. */
  flaky: string[];
  /** The task actions the core would accept now (`remove` maybe only with `force`). */
  actions: TaskActionName[];
}

/** A round of a task and the agents it ran with. */
export interface TaskRound {
  round: number;
  trigger: Trigger;
  coder: AgentLaunch;
  /** The task's own reviewer when it reviewed this round; null without a review, and for a wave task (the wave reviews it). */
  reviewer: AgentLaunch | null;
}

const TASK_ACTIONS = ["tasks.approve", "tasks.retry", "tasks.cancel", "tasks.remove", "tasks.message"] as const;
export type TaskActionName = (typeof TASK_ACTIONS)[number];

export type TimelineKind = "task" | "round" | "gate" | "review" | "merge" | "state" | "coder" | "user" | "question";

/** `coder`/`user` data is `{text}`; the others carry the `factory-*` entry's data unchanged. */
export interface TimelineEntry {
  at: string;
  kind: TimelineKind;
  data: object;
}

/**
 * The fold of the record's wave, null outside one, `removed` when its wave is gone. `known`: the fold the caller
 * read already (`waveTaskViews`).
 */
export async function taskWave(record: TaskRecord, known?: WaveFold): Promise<WaveFold | "removed" | null> {
  if (record.wave === null) return null;
  if (known !== undefined) return known;
  try {
    return (await readWave(record.wave)).fold;
  } catch (error) {
    if (error instanceof FactoryError && error.code === "not_found") return "removed";
    throw error;
  }
}

/** The stage `refusal` reads of a task's wave (`taskWave`). */
export function stageOf(wave: WaveFold | "removed" | null): WaveStage | "removed" | null {
  return wave === "removed" || wave === null ? wave : wave.stage;
}

/** What a task's session file says (`sessionSummary`): a function of its content only. `usage` unrounded. */
export interface SessionSummary {
  snapshot?: Snapshot;
  /** Its own model calls and the reviews handed to it. */
  usage: Usage | null;
  /** The session's own model calls (`metrics.ts`), without the reviews handed to it. */
  ownUsage: Usage | null;
  /** The usage of the first assistant message carrying one; review entries are not the session's own turn. */
  firstTurnUsage: Usage | null;
  /** The timestamp of the session's first entry, null without entries. */
  started: string | null;
  /** The reviews handed to the session (`factory-review`) together, null before one. */
  reviews: ReviewTotal | null;
  lastMessage: string | null;
  /** The tokens the session holds now: the input side of its last model request (input + cache read + cache write). */
  context: number | null;
  /** One per `factory-round` entry, oldest first; `reviewed`: a `factory-review` entry for that round followed. */
  rounds: (RoundData & { reviewed: boolean })[];
  /** When the coder's turn ended (its last message is a finished assistant message; compaction and custom entries after it do not reopen the turn), null while it is open. */
  turnEnded: string | null;
}

/** Reviews together: when the first began (epoch ms: its entry's time minus its `wallMs`), their wall time and usage. */
export type ReviewTotal = { began: number; wallMs: number; usage: Usage | null };

/** The plugin's reducer (`rebuild`), and what no custom entry holds: usage and the coder's last message (not its answer to the commit message ask). */
export function summarize(entries: Record<string, unknown>[]): SessionSummary {
  let usage: Usage | null = null;
  let ownUsage: Usage | null = null;
  let firstTurnUsage: Usage | null = null;
  let reviews: ReviewTotal | null = null;
  let lastMessage: string | null = null;
  let context: number | null = null;
  let answeringCommitAsk = false;
  const rounds: SessionSummary["rounds"] = [];
  for (const entry of entries) {
    if (entry.type === "custom" && entry.customType === "factory-round") rounds.push({ ...(entry.data as RoundData), reviewed: false });
    if (entry.type === "custom_message" && entry.customType === COMMIT_ASK_TYPE) answeringCommitAsk = true;
    if (entry.type === "custom" && entry.customType === "factory-round") answeringCommitAsk = false;
    if (entry.type === "custom" && entry.customType === "factory-review") {
      const review = entry.data as ReviewData;
      const reviewedRound = rounds.findLast((round) => round.round === review.round);
      if (reviewedRound) reviewedRound.reviewed = true;
      usage = addUsage(usage, review.usage);
      const earlier = reviews as ReviewTotal | null;
      const began = earlier?.began ?? Date.parse(String(entry.timestamp)) - review.wallMs;
      reviews = { began, wallMs: (earlier?.wallMs ?? 0) + review.wallMs, usage: addUsage(earlier?.usage ?? null, review.usage) };
    }
    const requestUsage = callUsage(entry);
    usage = addUsage(usage, requestUsage);
    ownUsage = addUsage(ownUsage, requestUsage);
    if (entry.type !== "message" || !isRecord(entry.message)) continue;
    const message = entry.message;
    const text = messageText(message).trim();
    if (message.role === "user" && !isFactoryPrompt(text)) answeringCommitAsk = false;
    if (message.role !== "assistant") continue;
    if (text !== "" && !answeringCommitAsk) lastMessage = text;
    firstTurnUsage ??= requestUsage;
    if (requestUsage !== null) context = requestUsage.input + requestUsage.cacheRead + requestUsage.cacheWrite;
  }
  const lastMessageEntry = entries.findLast((entry) => entry.type === "message");
  const lastMessageRecord = lastMessageEntry?.message as Record<string, unknown> | undefined;
  const isTurnEnded = lastMessageRecord?.role === "assistant" && lastMessageRecord.stopReason !== "toolUse";
  const started = entries.length === 0 ? null : String(entries[0].timestamp);
  return { snapshot: rebuild(entries), usage, ownUsage, firstTurnUsage, started, reviews, lastMessage, context, rounds, turnEnded: isTurnEnded ? String(lastMessageEntry?.timestamp) : null };
}

/** Where the summary of the session file `sessionPath` is kept once its task finished: `cache/sessions/<file name>.json`. */
function summaryCachePath(sessionPath: string): string {
  return join(factoryHome(), "cache", "sessions", `${basename(sessionPath)}.json`);
}

/**
 * Summaries read in this process, by session path, with the file's size and mtime: a poll parses only what changed. At
 * most `MAX_SUMMARIES`, the least recently stored go first: a long-lived host lists tasks for months.
 */
const summaries = new Map<string, SessionSummary & { size: number; mtimeMs: number }>();
const MAX_SUMMARIES = 500;

/**
 * The summary of the session file `sessionPath` (none: empty), parsed again only when its size or mtime changed. A
 * finished task's (`done`, `cancelled`) is kept on disk too: a listing does not read and parse the sessions of every
 * task ever run again.
 */
export async function sessionSummary(sessionPath: string | null): Promise<SessionSummary> {
  if (sessionPath === null) return summarize([]);
  const file = await stat(sessionPath).catch(() => null);
  const cachePath = summaryCachePath(sessionPath);
  if (file !== null) {
    const known = summaries.get(sessionPath);
    if (known?.size === file.size && known.mtimeMs === file.mtimeMs) return known;
    // SAFETY: a cache of this Snapshot version and file size and mtime is a summary this module wrote; one written
    // for another Snapshot shape (or none) is read again and rewritten.
    const cached: unknown = await readFile(cachePath, "utf8").then(JSON.parse, () => null).catch(() => null);
    if (isRecord(cached) && cached.version === SNAPSHOT_VERSION && cached.size === file.size && cached.mtimeMs === file.mtimeMs) return cached as unknown as SessionSummary;
  }
  const summary = summarize(await sessionEntries(sessionPath));
  if (file === null) return summary;
  const stored = { ...summary, size: file.size, mtimeMs: file.mtimeMs };
  summaries.delete(sessionPath);
  if (summaries.size >= MAX_SUMMARIES) summaries.delete(summaries.keys().next().value as string);
  summaries.set(sessionPath, stored);
  if (summary.snapshot && isFinal(summary.snapshot.state)) {
    // Only a cache: on a failure the next listing reads the session again.
    await writeAtomic(cachePath, JSON.stringify({ ...stored, version: SNAPSHOT_VERSION })).catch(() => undefined);
  }
  return summary;
}

/** A scout's view, its own usage (contract runs: null once it began running without a session file), the tokens its session holds now and its first turn's usage. */
export type ScoutRead = { view: ScoutView; usage: Usage | null; context: number | null; firstTurn: Usage | null };

/** The scouts started for `caller`, oldest first; their sessions from the caller's agent records. */
export async function readScouts(caller: AgentCaller): Promise<ScoutRead[]> {
  const records = await readAgentRecords(caller);
  const reads = (await scoutDirs(caller)).map(async (dir) => {
    const view = await scoutView(dir);
    const sessionPath = await latestSessionFile(records, `scout:${view.id}`);
    const { ownUsage, context, firstTurnUsage } = await sessionSummary(sessionPath);
    const isUnknown = sessionPath === null && view.runningSince !== null;
    return { view, usage: isUnknown ? null : (ownUsage ?? { ...NO_USAGE }), context, firstTurn: firstTurnUsage };
  });
  return (await Promise.all(reads)).sort((a, b) => a.view.createdAt.localeCompare(b.view.createdAt));
}

/** A task's review records (contract review-records): its wave's `task_review` events of it, or outside a wave the reviews handed to its session. */
function taskReviewRecords(taskId: string, wave: WaveFold | null, sessionReviews: ReviewTotal | null): { usage: Usage | null }[] {
  if (wave !== null) return wave.taskReviews.filter((review) => review.taskId === taskId);
  return sessionReviews === null ? [] : [sessionReviews];
}

/** What `taskLook` answers. */
export type TaskLook = { view: TaskView; ownUsage: Usage | null; firstTurnUsage: Usage | null; reviews: ReviewTotal | null; spent: Spent<State | "gates">["ms"]; scouts: ScoutRead[] };

/**
 * The task as clients see it, its coder's own usage (no reviews, no scouts; null: unknown, its session file missing
 * while no runner starts it), its reviews handed to its session together, its wall time by state and its scouts.
 * `knownWave`: its wave's fold, read already.
 */
export async function taskLook(record: TaskRecord, knownWave?: WaveFold): Promise<TaskLook> {
  // Liveness before the state: a runner writes its last state before it exits, so a state read after a dead runner is
  // its last one; read the other way round, a runner that wrote `done` and exited in between looks interrupted.
  const runners = await liveRunners(record);
  const running = runners.length > 0;
  const isQueuedForPiSlot = running && (await lookPiSlots()).waiting.some((owner) => owner.kind === "task" && owner.id === record.id);
  const waitingForSlot = (await slotWaitingFor(runners)) ?? (isQueuedForPiSlot ? "pi-slot" : undefined);
  const sessionPath = await sessionFile({ dir: record.sessionDir, id: record.sessionId });
  const { snapshot, ownUsage: sessionOwnUsage, firstTurnUsage, reviews, lastMessage, context, rounds, turnEnded } = await sessionSummary(sessionPath);
  const agents = snapshot?.task.agents ?? null;
  const isOwnReviewer = record.wave === null;
  const ownUsage = sessionPath === null && !running ? null : (sessionOwnUsage ?? { ...NO_USAGE });
  const wave = await taskWave(record, knownWave);
  const scouts = await readScouts({ kind: "task", id: record.id });
  const runs = [{ task: record.id, usage: ownUsage }, ...scouts.map((scout) => ({ task: record.id, usage: scout.usage }))];
  const usage = taskUsage(runs, taskReviewRecords(record.id, wave === "removed" ? null : wave, reviews), record.id);
  // The task has a state once it wrote a `factory-state` entry.
  const last = snapshot?.at ? snapshot : null;
  const { sessionDir: _dir, contracts: _contracts, contractNotes: _notes, start: _start, ...fields } = record;
  const view: Omit<TaskView, "actions"> = {
    ...fields,
    role: record.role ?? "coder",
    contextHandles: { coder: `${record.role ?? "coder"}:${record.id}`, reviewer: `reviewer:${record.wave ?? record.id}` },
    sessionPath,
    state: last?.state ?? null,
    round: last?.round ?? null,
    reason: last?.reason ?? null,
    at: last?.at ?? null,
    question: last?.state === "waiting_answer" ? (last.question ?? null) : null,
    running,
    interrupted: (last === null || !isResting(last.state)) && !running,
    settings: snapshot?.task.settings ?? null,
    agents,
    rounds: agents === null ? [] : rounds.map(({ round, trigger, reviewed }) => ({ round, trigger, coder: agents.coder, reviewer: reviewed && isOwnReviewer ? agents.reviewer : null })),
    usage,
    lastMessage,
    context,
    failure: last?.state === "blocked" ? last.failure : null,
    review: snapshot?.review ?? null,
    minors: snapshot?.minors ?? [],
    notes: snapshot?.notes ?? [],
    merged: snapshot?.mergedCommit ?? null,
    mergedFiles: snapshot?.mergedFiles,
    mergedConfig: snapshot?.mergedConfig,
    ...(snapshot?.push ? { push: snapshot.push } : {}),
    flaky: snapshot?.flaky ?? [],
    ...(waitingForSlot ? { waitingForSlot } : {}),
    silentSince: running && last?.state === "running" && !waitingForSlot && sessionPath !== null ? await silentSince(sessionPath, turnEnded, record.sessionId) : null,
    ...(snapshot?.timeouts ? { timeouts: snapshot.timeouts } : {}),
  };
  const waveStage = stageOf(wave);
  const spent = snapshot ? spentUntil(snapshot, view.interrupted, new Date().toISOString()) : {};
  return { view: { ...view, actions: TASK_ACTIONS.filter((action) => refusal(view, action, waveStage) === null) }, ownUsage, firstTurnUsage, reviews, spent, scouts };
}

/** `TaskView.silentSince` of a task running in `sessionPath`. */
async function silentSince(sessionPath: string, turnEnded: string | null, sessionId: string): Promise<string | null> {
  if (turnEnded === null) return new Date((await stat(sessionPath)).mtimeMs).toISOString();
  const reviewer = await lastReviewerWrite(taskReviewsDir(sessionId));
  return reviewer !== null && reviewer > Date.parse(turnEnded) ? new Date(reviewer).toISOString() : null;
}

export async function taskView(record: TaskRecord): Promise<TaskView> {
  return (await taskLook(record)).view;
}

/**
 * Why the task refuses `action`, null when it takes it: the one check of each task action, which its handler throws and
 * `TaskView.actions` lists. `waveStage`: its wave's (`taskWave`). A task of a wave that left `building` takes no
 * more work but the answer to its question (invariant 2): from its review on, the gates and the reviewer have seen the
 * wave's branch, and a commit of the task would reach it unseen (or, once merged, be lost). A done task its wave still
 * counts on (neither merged, cancelled nor removed) is not removed: removed, it would count as cancelled and strand the
 * tasks waiting for it; `waves.remove` removes it with its wave (`waveStage` null).
 */
export function refusal(view: Omit<TaskView, "actions">, action: TaskActionName, waveStage: WaveStage | "removed" | null): FactoryError | null {
  const task = `task ${short(view.id)}`;
  const refused = (why: string) => new FactoryError("refused", `${task} ${why}`);
  const leftBuilding = (what: string) =>
    waveStage === null || waveStage === "building"
      ? null
      : refused(`belongs to wave ${short(view.wave)}, which is ${waveStage}: its tasks take no more work once it left building, ${what} is refused; give the work to the wave with waves.add`);
  // A resting task whose runner has not exited yet.
  const ending = view.running ? new FactoryError("busy", `the runner of ${task} is still ending, try again in a few seconds`) : null;
  switch (action) {
    case "tasks.approve":
      if (view.state !== "waiting_approve" || view.interrupted) return refused(`is ${stateText(view)}, approve needs waiting_approve`);
      return ending ?? leftBuilding("approve");
    case "tasks.retry":
      if (!view.interrupted && view.state !== "blocked" && view.state !== "cancelled") return refused(`is ${stateText(view)}, retry needs blocked, cancelled or interrupted`);
      return ending ?? leftBuilding("retry");
    case "tasks.cancel":
      return view.state !== null && isFinal(view.state) ? refused(`is ${view.state} already`) : null;
    case "tasks.remove":
      if (view.running) return refused("is running, cancel it first");
      if (view.state === "waiting_answer") return refused("waits for the answer to its question, answer it with tasks.message or cancel it first");
      if (view.state !== "done" || waveStage === null || waveStage === "removed" || waveFinal(waveStage)) return null;
      return refused(
        `is done in wave ${short(view.wave)}, which is ${waveStage}: the wave counts on it (removed, the tasks waiting for it could never start); remove it once the wave is merged or cancelled, or with its wave (waves.remove)`,
      );
    case "tasks.message":
      if (view.state === null) return refused("has not started yet, send the message once it runs");
      if (view.state === "merging") return refused(MERGING_REFUSAL);
      if (refusesDone(view.state, view.wave)) return refused(DONE_REFUSAL);
      return view.state === "waiting_answer" ? null : leftBuilding("a message");
  }
}

/**
 * No runner lives and nothing moves the task on by itself: its state is a resting one, or it is interrupted. A task
 * waiting for the factory (`isFactoryTurn`: its wave's reviewer) does not rest.
 */
export function rests(view: TaskView): boolean {
  return !view.running && (view.interrupted || (view.state !== null && isResting(view.state) && !isFactoryTurn(view.state)));
}

/** It rests and waits for someone: every resting state but `done`. */
export function needsAttention(view: TaskView): boolean {
  return rests(view) && view.state !== "done";
}

function stateText(view: Omit<TaskView, "actions">): string {
  if (view.interrupted) return view.state === null ? "interrupted (its runner ended before its first state)" : `interrupted (${view.state} when its runner ended, round ${view.round}, ${view.reason})`;
  if (view.state === null) return "starting";
  return `${view.state} (round ${view.round}, ${view.reason})`;
}

function timelineKind(entry: Record<string, unknown>): { kind: TimelineKind; data: object } | undefined {
  if (entry.type === "custom" && typeof entry.customType === "string" && isRecord(entry.data)) {
    const kind = CUSTOM_KINDS[entry.customType];
    return kind === undefined ? undefined : { kind, data: entry.data };
  }
  if (entry.type !== "message" || !isRecord(entry.message)) return undefined;
  const text = messageText(entry.message);
  if (text.trim() === "") return undefined;
  if (entry.message.role === "assistant") return { kind: "coder", data: { text } };
  if (entry.message.role === "user" && !isFactoryPrompt(text)) return { kind: "user", data: { text } };
  return undefined;
}

const CUSTOM_KINDS: Record<string, TimelineKind | undefined> = {
  "factory-task": "task",
  "factory-round": "round",
  "factory-gate": "gate",
  "factory-review": "review",
  "factory-merge": "merge",
  "factory-state": "state",
  "factory-question": "question",
};

/** The entries of the session file's complete lines from byte `since` on; `next` is the end of the last one. */
export async function taskTimeline(record: TaskRecord, since: number): Promise<{ entries: TimelineEntry[]; next: number }> {
  const path = await sessionFile({ dir: record.sessionDir, id: record.sessionId });
  if (path === null) {
    if (since > 0) throw new FactoryError("invalid", `task ${short(record.id)} has no session file yet, since must be 0`);
    return { entries: [], next: 0 };
  }
  const size = (await stat(path)).size;
  if (since > size) throw new FactoryError("invalid", `since ${since} is past the end of the session file (${size} bytes)`);
  // Only the bytes from `since` on: a poll costs what was appended, not the whole session.
  const bytes = Buffer.from(await Bun.file(path).slice(since, size).arrayBuffer());
  const end = bytes.lastIndexOf(0x0a) + 1;
  if (end === 0) return { entries: [], next: since };
  const entries: TimelineEntry[] = [];
  for (const entry of jsonLines(bytes.subarray(0, end).toString("utf8"))) {
    const kind = timelineKind(entry);
    if (kind) entries.push({ at: typeof entry.timestamp === "string" ? entry.timestamp : "", ...kind });
  }
  return { entries, next: since + end };
}

/** The tasks of `repo` (every repository's without), only those in the tag group `tag` when given. */
export async function tasksIn(repo: string | undefined, tag: string | undefined): Promise<TaskRecord[]> {
  const records = await listTasks(repo);
  return tag === undefined ? records : records.filter((record) => tagInGroup(record.tag, tag));
}
