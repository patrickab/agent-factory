/**
 * A wave's record on disk and the fold from its events to its state. Pure: nothing here starts a process.
 * - One append-only log per wave, `wave.jsonl` in its home (`waveHome`), read through the link `wavesDir()/<id>`
 *   (`wavePath`): line 1 the declaration, every later line one event. The state is only ever `foldWave` of the events
 *   plus the tasks' states. (`<id>.log` beside the link is the runner's output, not this log.)
 * - Invariant 8, a wave never waits silently: a `stage` event may carry `detail`, one sentence on why
 * - Every append holds `<id>.log.lock` from the read to the write: appends never interleave, and `appendWaveEvents` is a
 *   compare-and-append. A line cut short by a crash is skipped when read; the next append starts a line of its own
 */
import type { ScoutState } from "./scouts.ts";
import type { ContractChange } from "./contracts.ts";
import { mkdir, open, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { currentRoles, TIERS, type Tier, type StoredSettings } from "./settings.ts";
import { closeSpan, isFactoryTurn, isFinal, isResting, type Finding, type MergeData, type MinorFinding, type NoteData, type Spent, type State } from "./state.ts";
import type { SlotName } from "./test-slots.ts";
import { withLock } from "./lock.ts";
import type { Timeout } from "./run.ts";
import { requireConventionalTitle } from "./commitmsg.ts";
import { checkTaskBody, type StructuredBody, type TaskBody } from "./task-shape.ts";
import { errorText, FactoryError, ifMissing, isRecord, jsonLines, type Usage } from "./util.ts";
import { isWaveId, waveDir, waveHome, waveLockPath, waveLogLockPath, waveLogPath, wavePath, wavePokePath, wavesDir } from "./wave-poke.ts";
import type { FeedbackEntry } from "./feedback.ts";
import type { PointsSummary } from "./feature-points.ts";

/** How long an append waits for the log lock before the wave counts as busy. */
const LOG_LOCK_WAIT_MS = 10_000;

export type WaveStage = "queued" | "orchestrating" | "building" | "reviewing" | "rejected" | "merging" | "waiting_approve" | "merged" | "blocked" | "cancelled";
export type WaveReason = "conflict" | "gates" | "dirty" | "infra" | "review_failed";

/**
 * A task spec as the `tasks` event stores it, its body (`TaskBody`) flat on it. `key` unique in the wave,
 * `[A-Za-z0-9._-]+`; `after` = keys of the same wave; `model`: which tier this task's coder runs on, absent: the last
 * of the wave's `roles.coder`, resolved against the wave's stored settings when the task starts. `id`: the task's id,
 * given when it is declared and taken by its launch.
 */
export type WaveTaskEntry = { key: string; title: string; after: string[]; model?: Tier; files?: string[]; id: string } & TaskBody;

/**
 * One row per stage: `rests`: no runner drives it (`queued` too: a merge of a wave it waits for pokes it,
 * `queuedWaves`); `final`: nothing leaves it; `attention`: it waits for the supervisor (`interrupted` and stuck too:
 * `WaveView.attention`); `closed`: it takes no more tasks (`merging` too: its rebased branch is in the merge queue);
 * `keepsReview`: entering it does not begin the review; `tasksMerged`: all its tasks are reviewed and merged into its branch,
 * so a wave after it may start on its change (suites and reviewer may still change it).
 */
const WAVE_STAGES: Record<WaveStage, { rests: boolean; final?: true; attention?: true; closed?: true; keepsReview?: true; tasksMerged?: true }> = {
  queued: { rests: true, keepsReview: true },
  orchestrating: { rests: false, keepsReview: true },
  building: { rests: false, keepsReview: true },
  reviewing: { rests: false, tasksMerged: true },
  rejected: { rests: true, attention: true },
  merging: { rests: false, closed: true, tasksMerged: true },
  waiting_approve: { rests: true, attention: true, tasksMerged: true },
  merged: { rests: true, final: true, closed: true, tasksMerged: true },
  blocked: { rests: true, attention: true, keepsReview: true },
  cancelled: { rests: true, final: true, closed: true, keepsReview: true },
};
export const waveRests = (stage: WaveStage): boolean => WAVE_STAGES[stage].rests;

/** What the active stages are judged on: the stored stage, its tasks' states, whether its scouts and its orchestrator work for it. */
export type StageFacts = { stage: WaveStage; tasks: (State | "pending")[]; scouting: boolean; orchestrating: boolean };

/**
 * Every stage that can be active at once, in the order a view shows them (`WaveView.stages`): a new one is one entry
 * here. `building` holds beside `orchestrating` while tasks the orchestrator wrote run or wait to start.
 */
const ACTIVE_STAGES: [name: string, isActive: (facts: StageFacts) => boolean][] = [
  ["queued", (facts) => facts.stage === "queued"],
  ["scouting", (facts) => facts.scouting],
  ["orchestrating", (facts) => facts.orchestrating],
  ["building", (facts) => facts.stage === "building" || (facts.stage === "orchestrating" && facts.tasks.some((state) => state === "pending" || !isFinal(state)))],
  ["reviewing", (facts) => facts.stage === "reviewing"],
  ["merging", (facts) => facts.stage === "merging"],
];

export function activeStages(facts: StageFacts): string[] {
  return ACTIVE_STAGES.filter(([, isActive]) => isActive(facts)).map(([name]) => name);
}
export const waveFinal = (stage: WaveStage): boolean => WAVE_STAGES[stage].final === true;
export const waveAttention = (stage: WaveStage): boolean => WAVE_STAGES[stage].attention === true;
export const waveClosed = (stage: WaveStage): boolean => WAVE_STAGES[stage].closed === true;
/** A wave whose tasks are all merged into its branch: a wave after it may start on its change (`afterLook`). */
export const waveTasksMerged = (stage: WaveStage): boolean => WAVE_STAGES[stage].tasksMerged === true;

/** A milestone's tag prefix: the tag up to and including its last `/`; a one-segment tag: "". */
export function tagPrefix(tag: string): string {
  return tag.slice(0, tag.lastIndexOf("/") + 1);
}

/** Whether a milestone with its waves at `stages` has ended: every one final and one merged (a milestone with nothing merged was given up). */
export function milestoneEnded(stages: readonly WaveStage[]): boolean {
  return stages.every(waveFinal) && stages.includes("merged");
}

/**
 * The settings `waves.start` got, stored with the wave. Its tasks start with `models`, `maxRounds` and `review` from
 * them, `branch` = the wave's branch and `merge: "auto"`; `merge` is the wave's own (`review`: wait for approve), so is
 * `squash` (the wave lands as one commit, `merge.ts`; absent = off, stored only when on).
 */
export type WaveOverrides = Pick<StoredSettings, "models" | "roles" | "maxRounds" | "merge" | "review" | "squash">;

/** The thinking levels of a wave's orchestrator, lowest first. */
export const THINKING_LEVELS = ["low", "medium", "high"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];
/** The level of a wave whose declaration names none. */
export const DEFAULT_THINKING: ThinkingLevel = "medium";

export function isThinkingLevel(value: unknown): value is ThinkingLevel {
  return THINKING_LEVELS.includes(value as ThinkingLevel);
}

/**
 * Line 1 of a wave's file. `base`: the commit the wave branched from; `origin`: the declaring Pi session's id. `after`:
 * the ids of the waves it waits for (absent: none); such a wave, or one with a `proof`, is declared `queued`, its branch cut at the target's
 * tip: its `start` event moves it to the target's tip or to a stack commit of the waves it is stacked on, its new `base`.
 */
export interface WaveDeclaration {
  id: string;
  repo: string;
  tag: string;
  plan: string | null;
  title: string;
  /** The reviewer's instructions. */
  request: string;
  /** The requirements and constraints, no steps: the wave starts `orchestrating`; its orchestrator alone decides the tasks and their order (a requirement needing another wave first goes to the supervisor with `ask_supervisor`). */
  goal?: string;
  /** Its orchestrator's thinking level when it orchestrates the wave; absent: `DEFAULT_THINKING`. */
  thinking?: ThinkingLevel;
  /** The goal ids of the plan's plan file the wave serves; absent: none. */
  goals?: string[];
  branch: string;
  target: string;
  base: string;
  after?: string[];
  /** The gate proof of the target's tip it waits for (`gates-prove.ts` `baseProof`); its flaky names reach the reviewer. */
  proof?: string;
  /** The contracts (memory-store, the store is `plan`) its tasks work by (absent: none). */
  contracts?: string[];
  origin: string | null;
  createdAt: string;
  /** Stored only: not part of a `WaveView`. */
  overrides: WaveOverrides;
}

export type WaveReview = {
  round: number;
  at: string;
  sessionId: string | null;
  model: string | null;
  verdict: "approved" | "rejected" | "failed";
  status: string;
  findings: Finding[];
  usage: Usage;
  wallMs: number;
};
/**
 * One review of a task of a wave (`review-each.ts`): `key`/`taskId` the task, `round` the task's round
 * judged, `tree` the worktree's tree it judged on `base` (the next review's diff starts there while the base stays),
 * `contracts` the hash of the contracts' text in its prompt (null: none), `change` the patch id of `tree` against
 * `base`: a later round with the same change takes an approval over unreviewed.
 */
export type WaveTaskReview = WaveReview & { key: string; taskId: string; tree: string; base: string; change: string; contracts: string | null };
/** `flaky`: the failing test names (else the commands) of the steps that failed and then passed on their rerun; absent when none. */
export type WaveGate = { at: string; phase: "review" | "merge"; passed: boolean; wallMs: number; log: string | null; flaky?: string[] };
/**
 * The commit range that reached the target. A `squash` wave's (one commit, `to`) also names `ref`, the ref that keeps
 * its task commits, and `commits`, how many; absent otherwise.
 */
export type WaveMerge = { at: string; from: string; to: string; ref?: string; commits?: number; subjects?: string[] } & Pick<MergeData, "stashConflicts" | "files" | "config">;
/**
 * A rebase onto the target that conflicted (`wave-runner.ts`): the wave builds again with the task `key`,
 * whose worktree holds the wave's branch `head` merged onto the target's tip `onto` with the markers left
 * (`core-waves.ts`). `files`: the conflicting paths.
 */
export type WaveConflict = { at: string; phase: "review" | "merge"; key: string; head: string; onto: string; files: string[] };

/** One line after the declaration. */
export type WaveEvent =
  /** `by: "reviewer"`: added by the wave's reviewer (`start_fix`), counted against `REVIEWER_FIX_CAP`; absent otherwise. */
  | { at: string; kind: "tasks"; tasks: WaveTaskEntry[]; dropped?: string[]; by?: "reviewer" }
  | { at: string; kind: "task"; key: string; taskId: string; sessionId: string }
  | { at: string; kind: "stage"; stage: WaveStage; reason: WaveReason | null; detail?: string }
  /** A queued wave starts: its branch is on `base`, the target's tip or a stack commit on it (`startQueuedWave`), it builds. */
  | { at: string; kind: "start"; base: string }
  /** The orchestrator ended a turn with `orchestration_done`. `goal`: the goal that turn was given (absent in an older log: the declared goal). */
  | { at: string; kind: "orchestrated"; summary: string; goal?: string }
  | ({ kind: "gate"; commit?: string } & WaveGate)
  | ({ kind: "review" } & WaveReview)
  | ({ kind: "task_review" } & WaveTaskReview)
  | ({ kind: "merge" } & WaveMerge)
  /** The counts of the wave's points, written with its merge once they are on the plan's list. */
  | ({ at: string; kind: "points" } & PointsSummary)
  /**
   * `contracts.apply` changed the contract `name` (its facts `paths`); `changes`: the changed parts, absent on an event
   * of an older log. `done`: the wave's done tasks, reported to the supervisor (none for a change that only adds).
   * `by`: the Pi session that applied it (absent: none did).
   * `orchestrator`: the id of the wave whose orchestrator wrote the change (never told to that orchestrator).
   */
  | { at: string; kind: "contract"; name: string; paths: string[]; changes?: ContractChange[]; done: string[]; by?: string; orchestrator?: string }
  /**
   * `tasks.update` (with `key`, a pending task) or `waves.update` (without): the fields given replace the task's spec or
   * the wave's title and request; `goal` (without `key`): the new goal of an orchestrated wave, whole. `after` without `key`:
   * the ids of the waves it waits for from now on (it is queued again); `why`: the orchestrator's reason when it ordered
   * the wave (`order_wave`). `goals` without `key`: the goal ids the wave serves from now on.
   */
  | ({ at: string; kind: "update"; key?: string; title?: string; request?: string; goal?: string; goals?: string[]; after?: string[]; model?: Tier; why?: string } & Partial<StructuredBody>)
  /** The supervisor's word to the wave's orchestrator (`waves.message`): an answer to its question, or unasked. */
  | { at: string; kind: "message"; text: string }
  /** A turn of the orchestrator on the wave was given `count` messages it had not been told, and `contracts` contract events (absent: none). */
  | { at: string; kind: "told"; count: number; contracts?: number }
  /** The orchestrator's `add_task` did not add the task `key`: the open waves `by` (ids) hold its files. */
  | { at: string; kind: "held"; key: string; by: string[] }
  /** The runner launches the pending task `key` with its spec as folded now; its `task` event follows (or a `stage` event). */
  | { at: string; kind: "launch"; key: string }
  | ({ kind: "conflict" } & WaveConflict)
  /**
   * The wave's reviewer told the supervisor `text` (`notify_supervisor`), while reviewing the task `taskId` (null: none);
   * with `to`: the coder of `taskId` handed `text` over to the done or cancelled task `to` (`factory_note`); `by` the
   * orchestrator: its `ask_supervisor`, passing on the question of `taskId`'s coder when not null.
   */
  | { at: string; kind: "note"; text: string; taskId: string | null; to?: string; by?: "orchestrator" | "plan" | "plan_failed" }
  /** The orchestrator's ruling turn on the block of task `key` (null: on the wave's rejection) ended. */
  | { at: string; kind: "ruling"; key: string | null }
  /** A step of its runner ran into a limit (`timedOut`). */
  | ({ at: string; kind: "timeout" } & Timeout);

/** The orchestrator's ruling turns at most on one task's blocks, and on one wave's rejections and failed suites together; then the supervisor rules. */
const ORCHESTRATOR_RULINGS = 2;

/** Whether the orchestrator of an orchestrated wave rules on the block of task `key` (null: the rejection) since `since`. */
export function awaitsRuling(events: readonly WaveEvent[], key: string | null, since: string): boolean {
  const rulings = events.filter((event) => event.kind === "ruling" && event.key === key);
  return rulings.length < ORCHESTRATOR_RULINGS && !rulings.some((ruling) => ruling.at >= since);
}

/**
 * Whether an orchestrated wave still awaits its orchestrator's ruling on the wave: its rejection, or its own suites
 * failing (blocked `gates` right after a failed `gate` event). A failed gate proof of a queued wave has no `gate`
 * event before its stage event and stays the supervisor's, as does `infra`.
 */
export function awaitsWaveRuling(stage: WaveStage, isOrchestrated: boolean, events: readonly WaveEvent[]): boolean {
  const stageIndex = events.findLastIndex((event) => event.kind === "stage");
  const stageEvent = events[stageIndex];
  if (!isOrchestrated || stageEvent?.kind !== "stage" || !awaitsRuling(events, null, stageEvent.at)) return false;
  if (stage === "rejected") return true;
  const before = events[stageIndex - 1];
  const isFailedSuite = before?.kind === "gate" && !before.passed;
  return stage === "blocked" && stageEvent.reason === "gates" && isFailedSuite;
}

/** A wave task's block its orchestrator rules on: its rounds used up (`max_rounds: <gates or review>`), its runner gone. */
export function isRoundsBlock(task: { state: State | null; reason: string | null; running: boolean; interrupted: boolean }): boolean {
  return task.state === "blocked" && task.reason?.startsWith("max_rounds") === true && !task.running && !task.interrupted;
}

/** One `update` event as `waves.get` shows it: the task's `key` (null: the wave's own) and the fields it changed. */
export type WaveUpdate = { at: string; key: string | null; fields: string[] };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** An event to append; `at` defaults to now. */
export type NewWaveEvent = DistributiveOmit<WaveEvent, "at"> & { at?: string };

export interface WaveFile {
  declaration: WaveDeclaration;
  events: WaveEvent[];
  fold: WaveFold;
}

/**
 * A wave's task as the log knows it: null ids until the `task` event that started it. `dropped`: never started, and a
 * later `tasks` event dropped it (it could never start); it counts as cancelled.
 */
export type FoldedTask = {
  key: string;
  title: string;
  after: string[];
  /** The tier this task's coder runs on; absent: the last of the wave's `roles.coder`. */
  model?: Tier;
  /** Paths it declared it changes; a directory ends in `/`. */
  files?: string[];
  taskId: string | null;
  sessionId: string | null;
  /** The id declared with its spec: the started task's id too. */
  id: string;
  dropped?: boolean;
  /** The runner launches it (a `launch` event), its `task` event has not come yet. */
  launching?: boolean;
} & TaskBody;

/** Everything of a `WaveView` that needs no task state, and the last stage event's `detail`. */
export interface WaveFold extends WaveDeclaration {
  /** The waves it waits for, `[]` when none. */
  after: string[];
  /** Declared without `after`, or its `start` event came. */
  started: boolean;
  stage: WaveStage;
  /** Only when `stage` is `blocked`. */
  reason: WaveReason | null;
  /** Why the wave is at its stage, when the last `stage` event says (invariant 8); null otherwise. */
  detail: string | null;
  tasks: FoldedTask[];
  reviews: WaveReview[];
  gates: WaveGate[];
  merge: WaveMerge | null;
  points: PointsSummary | null;
  /** The `update` events, oldest first. */
  updates: WaveUpdate[];
  /** The `conflict` events, oldest first. */
  conflicts: WaveConflict[];
  /** The `task_review` events, oldest first. */
  taskReviews: WaveTaskReview[];
  /** How many tasks the wave's reviewer added (`start_fix`). */
  fixes: number;
  /** The orchestrator's `orchestration_done` summary, null before a finished turn on the current goal. */
  orchestration: string | null;
  /**
   * Whether the wave's review began since it last built (invariant 2): from then on nothing may reach its branch until
   * `waves.add` makes it build again or a goal update makes it orchestrate again. A wave blocked or cancelled while it built (a launch failed) has not begun one,
   * so the merges of its tasks still running land.
   */
  reviewBegan: boolean;
  /**
   * The commit the wave's `merge_gates` last passed on before its review (the last passed `review` gate), null when
   * none: its merge runs them again only on another commit (the target moved since).
   */
  gatedCommit: string | null;
  /** The wall time by stage (`Spent`), from its declaration on. */
  spent: Spent<WaveStage>;
  /** The `timeout` events, oldest first. */
  timeouts: ({ at: string } & Timeout)[];
  /** The ids of the waves holding files of tasks the orchestrator could not add (`held`); emptied once it orchestrates or queues again. */
  heldBy: string[];
}

/** A scout as a view row: `usage.cost` in cents, `context` the tokens its session holds now. */
export type ScoutRow = { id: string; concern: string; state: ScoutState | "interrupted"; usage: Usage | null; context: number | null };

/** A wave as every client sees it (the contract's shape); the core builds it from the fold and the tasks. */
export interface WaveView extends Omit<WaveDeclaration, "overrides" | "after" | "base" | "contracts"> {
  /** The ids of the waves it waits for (`queued` until every one passed its review), `[]` when none. */
  after: string[];
  /** A started wave not final: the waves of `after` not merged, whose change its branch was started on (`afterLook`); else []. */
  stackedOn: string[];
  stage: WaveStage;
  /** Every stage active now (`activeStages`), several at once possible; `stage` is the stored one. */
  stages: string[];
  reason: WaveReason | null;
  /** Why the wave is at its stage, when its last `stage` event says (`WaveFold.detail`); null otherwise. Added in factory/w2. */
  detail: string | null;
  /** `WaveFold.heldBy`: it does not review while not empty. */
  heldBy: string[];
  running: boolean;
  interrupted: boolean;
  /**
   * It builds with tasks that can never start while nothing else moves it (`stuckKeys`), or it is queued after a wave
   * that was cancelled or removed (`afterLook`). A stuck wave rests (its runner does too); it is not interrupted.
   */
  stuck: boolean;
  /** It waits for the supervisor: interrupted, stuck, or in one of `waveAttention`, whatever `running` says. */
  attention: boolean;
  /** The slot its runner waits for (`test-slots.ts`): a test slot for a merge gate, an agent slot for its reviewer; absent otherwise. */
  waitingForSlot?: SlotName;
  /** `id`: the task's id, a pending one's too (declared with it). `time`: its wall time so far in ms (`spentUntil`), 0 before it started. `stackedOn`: `stackOf` of a started task neither done nor cancelled, else []. */
  tasks: { key: string; title: string; after: string[]; stackedOn: string[]; model?: Tier; taskId: string | null; sessionId: string | null; state: State | "pending"; interrupted: boolean; usage: Usage | null; context: number | null; time: number; id: string }[];
  /** Its scouts (the reviewer's and the orchestrator's for it) while one runs or the wave is `orchestrating`, else `[]`: then only in `usage`. */
  scouts: ScoutRow[];
  counts: { total: number; done: number };
  reviews: WaveReview[];
  /**
   * The minor findings of its tasks' reviews (`task`: the task's key), then of its own reviews, oldest first: stored,
   * they never reject.
   */
  minors: MinorFinding[];
  /** Its tasks' contract change requests and risks (`factory_note`, `task`: the author's key), oldest first per task: open points. */
  notes: (NoteData & { task: string })[];
  gates: WaveGate[];
  merge: WaveMerge | null;
  points: PointsSummary | null;
  /** What `tasks.update` and `waves.update` changed, oldest first. */
  updates: WaveUpdate[];
  usage: Usage | null;
  /** Where its wall time went (`waveTime`), computed when read. */
  time: WaveTime;
  timeouts: ({ at: string } & Timeout)[];
  /**
   * While a live runner holds it and its reviewer is at work: the reviewer's last write, null otherwise. At work: it
   * wrote since its step began (the stage `reviewing`, or the first of its tasks resting `reviewing` while it builds);
   * the merge gates before it write nothing there.
   */
  silentSince: string | null;
  actions: string[];
  /** What the agents reported (`feedback.ts`), oldest first; only `waves.get` reads the store. */
  feedback?: FeedbackEntry[];
}

const TASK_KEY = /^[A-Za-z0-9._-]+$/;

// ---- the file ----

/** Makes a new wave's home with its log holding its declaration, then links it from `wavesDir()`. Throws when the wave exists. */
export async function createWave(declaration: WaveDeclaration): Promise<void> {
  if (!isWaveId(declaration.id)) throw new Error(`${declaration.id} is not a wave id`);
  const home = waveHome(declaration);
  await mkdir(home, { recursive: true });
  // Written in full before the link: no reader sees a half-written log; `wx` and the link fail on an existing wave.
  await writeFile(join(home, "wave.jsonl"), `${JSON.stringify(declaration)}\n`, { encoding: "utf8", flag: "wx" });
  await mkdir(wavesDir(), { recursive: true });
  await symlink(home, waveDir(declaration.id));
}

/** Appends one event to an existing wave under its log lock. Returns the event as written. */
export async function appendWaveEvent(id: string, event: NewWaveEvent): Promise<WaveEvent> {
  const [written] = (await appendWaveEvents(id, [event])) ?? [];
  return written;
}

/**
 * Appends events to an existing wave in one write, under its log lock. `events` may be a function of the wave's fold
 * read under that lock (a compare-and-append): it returns the events, or null to append nothing; it may throw. Returns
 * the events as written, null when the function returned null.
 */
export async function appendWaveEvents(id: string, events: NewWaveEvent[] | ((fold: WaveFold) => NewWaveEvent[] | null | Promise<NewWaveEvent[] | null>)): Promise<WaveEvent[] | null> {
  if (!isWaveId(id)) throw new FactoryError("not_found", `${id} is not a wave id`);
  return withLock(waveLogLockPath(id), `wave ${id.slice(0, 8)} is busy: another process writes its log, try again`, LOG_LOCK_WAIT_MS, async () => {
    let chosen: NewWaveEvent[] | null;
    if (typeof events === "function") {
      chosen = await events((await readWave(id)).fold);
      if (chosen === null) return null;
    } else {
      chosen = events;
    }
    const at = new Date().toISOString();
    const written = chosen.map((event) => ({ ...event, at: event.at ?? at }) as WaveEvent);
    const handle = await ifMissing(open(wavePath(id), "r+"), null);
    if (handle === null) throw new FactoryError("not_found", `no wave ${id}`);
    try {
      const { size } = await handle.stat();
      const last = Buffer.alloc(1);
      if (size > 0) await handle.read(last, 0, 1, size - 1);
      // After a torn append the new events start on a line of their own; the torn line is skipped on read.
      const prefix = size > 0 && last[0] !== 0x0a ? "\n" : "";
      await handle.write(`${prefix}${written.map((event) => `${JSON.stringify(event)}\n`).join("")}`, size);
    } finally {
      await handle.close();
    }
    return written;
  });
}

/** The wave's file. A missing wave is a `not_found` `FactoryError`; an invalid file an `Error` naming it. */
export async function readWave(id: string): Promise<WaveFile> {
  const path = wavePath(id);
  if (!isWaveId(id)) throw new FactoryError("not_found", `${id} is not a wave id`);
  const text = await ifMissing(readFile(path, "utf8"), null);
  if (text === null) throw new FactoryError("not_found", `no wave ${id}`);
  // Line 1 the declaration, then the events; a torn append is skipped, a corrupt declaration is not.
  const newline = text.indexOf("\n");
  let declaration: WaveDeclaration;
  try {
    declaration = JSON.parse(newline === -1 ? text : text.slice(0, newline));
  } catch (error) {
    throw new Error(`${path}: the declaration is no JSON (${errorText(error)})`);
  }
  const events = jsonLines<WaveEvent>(newline === -1 ? "" : text.slice(newline + 1)).map(currentEvent);
  if (isRecord(declaration.overrides.roles)) declaration.overrides.roles = currentRoles(declaration.overrides.roles) as StoredSettings["roles"];
  return { declaration, events, fold: foldWave(declaration, events) };
}

/** `event` in today's names: logs written before the rename say advisor, advising and advised. */
function currentEvent(event: WaveEvent): WaveEvent {
  const stored = event as Record<string, unknown>;
  if (stored.kind === "advised") return { ...stored, kind: "orchestrated" } as WaveEvent;
  if (stored.kind === "stage" && stored.stage === "advising") return { ...stored, stage: "orchestrating" } as WaveEvent;
  if (stored.kind === "note" && stored.by === "advisor") return { ...stored, by: "orchestrator" } as WaveEvent;
  if (stored.kind !== "contract" || stored.advisor === undefined) return event;
  const { advisor, ...contract } = stored;
  return { ...contract, orchestrator: advisor } as WaveEvent;
}

/** Every wave, oldest first; only those of `repo` when given. Entries that are no valid wave (a home deleted by hand) are skipped. */
export async function listWaves(repo?: string): Promise<WaveFile[]> {
  const waves: WaveFile[] = [];
  for (const name of await ifMissing(readdir(wavesDir()), [])) {
    if (!isWaveId(name)) continue;
    const wave = await readWave(name).catch(() => undefined);
    if (wave !== undefined && (repo === undefined || wave.declaration.repo === repo)) waves.push(wave);
  }
  return waves.sort((a, b) => a.declaration.createdAt.localeCompare(b.declaration.createdAt));
}

/** Removes the wave's link, its runner log, its locks and its poke marker. Its home, tasks and branch stay. */
export async function removeWave(id: string): Promise<void> {
  if (!isWaveId(id)) return;
  for (const path of [waveDir(id), waveLogPath(id), waveLockPath(id), waveLogLockPath(id), wavePokePath(id)]) await rm(path, { recursive: true, force: true });
}

// ---- the fold ----

/** The wave's state from its declaration and events: a declared wave is `building` (`orchestrating` with a goal), `queued` with `after`. */
function foldWave(declaration: WaveDeclaration, events: readonly WaveEvent[]): WaveFold {
  const after = declaration.after ?? [];
  const queued = after.length > 0 || declaration.proof !== undefined;
  const firstStage: WaveStage = declaration.goal === undefined ? "building" : "orchestrating";
  const stage: WaveStage = queued ? "queued" : firstStage;
  const fold: WaveFold = { ...declaration, after: [...after], started: !queued, stage, reason: null, detail: null, tasks: [], reviews: [], gates: [], merge: null, points: null, updates: [], conflicts: [], taskReviews: [], fixes: 0, orchestration: null, reviewBegan: false, gatedCommit: null, spent: { since: declaration.createdAt, ms: {} }, timeouts: [], heldBy: [] };
  for (const event of events) {
    switch (event.kind) {
      case "tasks":
        for (const key of event.dropped ?? []) {
          const task = fold.tasks.find((candidate) => candidate.key === key);
          if (task !== undefined && task.taskId === null) task.dropped = true;
        }
        for (const spec of event.tasks) {
          // Validation keeps keys unique; a repeated key in a hand-edited log keeps its first declaration.
          if (fold.tasks.some((task) => task.key === spec.key)) continue;
          const { key, title, after, model, files, id, ...body } = spec;
          fold.tasks.push({ key, title, ...body, after: [...after], ...(model === undefined ? {} : { model }), ...(files === undefined ? {} : { files }), taskId: null, sessionId: null, id });
        }
        if (event.by === "reviewer") fold.fixes += event.tasks.length;
        break;
      case "task": {
        const task = fold.tasks.find((candidate) => candidate.key === event.key);
        if (task) {
          task.taskId = event.taskId;
          task.sessionId = event.sessionId;
          delete task.launching;
        }
        break;
      }
      case "launch": {
        const task = fold.tasks.find((candidate) => candidate.key === event.key);
        if (task !== undefined && task.taskId === null) task.launching = true;
        break;
      }
      case "update":
        foldUpdate(fold, event);
        break;
      case "stage":
        fold.spent = closeSpan(fold.spent, fold.stage, event.at);
        fold.stage = event.stage;
        fold.reason = event.stage === "blocked" ? event.reason : null;
        fold.detail = event.detail ?? null;
        if (event.stage === "building" || event.stage === "orchestrating") fold.reviewBegan = false;
        else if (!WAVE_STAGES[event.stage].keepsReview) fold.reviewBegan = true;
        // A launch the runner did not record ended with it (failed, stopped): the task is plainly pending again.
        for (const task of fold.tasks) delete task.launching;
        if (event.stage === "orchestrating" || event.stage === "queued") fold.heldBy = [];
        break;
      case "start":
        fold.spent = closeSpan(fold.spent, fold.stage, event.at);
        fold.started = true;
        fold.base = event.base;
        fold.stage = firstStage;
        fold.reason = null;
        fold.detail = null;
        fold.heldBy = [];
        break;
      case "orchestrated":
        if (event.goal === undefined || event.goal === fold.goal) fold.orchestration = event.summary;
        break;
      case "gate": {
        const { kind: _kind, commit, ...gate } = event;
        fold.gates.push(gate);
        if (gate.phase === "review" && gate.passed && commit !== undefined) fold.gatedCommit = commit;
        break;
      }
      case "review": {
        const { kind: _kind, ...review } = event;
        fold.reviews.push({ ...review, findings: review.findings.map((finding) => ({ ...finding })) });
        break;
      }
      case "merge": {
        const { kind: _kind, ...merge } = event;
        fold.merge = merge;
        break;
      }
      case "points": {
        const { kind: _kind, at: _at, ...points } = event;
        fold.points = points;
        break;
      }
      case "contract":
        // A contract the orchestrator wrote: the wave's tasks work by it from then on.
        if (!(fold.contracts ?? []).includes(event.name)) fold.contracts = [...(fold.contracts ?? []), event.name];
        break;
      case "held":
        fold.heldBy = [...new Set([...fold.heldBy, ...event.by])];
        break;
      case "note":
      case "ruling":
      case "message":
      case "told":
        break;
      case "conflict": {
        const { kind: _kind, ...conflict } = event;
        fold.conflicts.push({ ...conflict, files: [...conflict.files] });
        break;
      }
      case "timeout": {
        const { kind: _kind, ...timeout } = event;
        fold.timeouts.push(timeout);
        break;
      }
      case "task_review": {
        const { kind: _kind, ...review } = event;
        fold.taskReviews.push({ ...review, findings: review.findings.map((finding) => ({ ...finding })) });
        break;
      }
      default:
        throw new Error(`kind ${JSON.stringify((event as { kind: unknown }).kind)} is no wave event`);
    }
  }
  return fold;
}

/** The goal the orchestrator's last finished turn was given, null before any. */
export function orchestratedGoal(file: Pick<WaveFile, "declaration" | "events">): string | null {
  const lastOrchestrated = file.events.findLast((event) => event.kind === "orchestrated");
  if (lastOrchestrated === undefined) return null;
  return lastOrchestrated.goal ?? file.declaration.goal ?? null;
}

/** The supervisor's messages no turn of the orchestrator was told yet, each with the orchestrator's question it answers (null: none). */
export function untoldMessages(events: readonly WaveEvent[]): { text: string; question: string | null }[] {
  const messages: { text: string; question: string | null }[] = [];
  let told = 0;
  let question: string | null = null;
  for (const event of events) {
    if (event.kind === "note" && event.by === "orchestrator" && event.taskId === null) question = event.text;
    if (event.kind === "told") told += event.count;
    if (event.kind !== "message") continue;
    messages.push({ text: event.text, question });
    question = null;
  }
  return messages.slice(told);
}

/** The contract changes no turn of the wave's orchestrator was told yet; never its own writes. */
export function untoldContractChanges(events: readonly WaveEvent[], waveId: string): Extract<WaveEvent, { kind: "contract" }>[] {
  const told = events.reduce((sum, event) => sum + (event.kind === "told" ? (event.contracts ?? 0) : 0), 0);
  const changes = events.filter(
    (event): event is Extract<WaveEvent, { kind: "contract" }> => event.kind === "contract" && event.changes !== undefined && event.orchestrator !== waveId,
  );
  return changes.slice(told);
}

/** Applies an `update` event: to the task `key`, else to the wave. */
function foldUpdate(fold: WaveFold, event: Extract<WaveEvent, { kind: "update" }>): void {
  const fields: string[] = [];
  if (event.key === undefined) {
    if (event.title !== undefined) fields.push("title");
    if (event.request !== undefined) fields.push("request");
    if (event.goal !== undefined) {
      fields.push("goal");
      fold.goal = event.goal;
      fold.orchestration = null;
    }
    if (event.goals !== undefined) {
      fields.push("goals");
      fold.goals = event.goals;
    }
    if (event.after !== undefined) {
      fields.push("after");
      fold.spent = closeSpan(fold.spent, fold.stage, event.at);
      fold.after = [...event.after];
      fold.started = false;
      fold.stage = "queued";
      fold.reason = null;
      fold.detail = null;
      fold.heldBy = [];
    }
    fold.title = event.title ?? fold.title;
    fold.request = event.request ?? fold.request;
  } else {
    const task = fold.tasks.find((candidate) => candidate.key === event.key);
    if (task === undefined) return;
    if (event.title !== undefined) {
      task.title = event.title;
      fields.push("title");
    }
    for (const field of ["request", "change", "contracts", "facts", "tests"] as const) {
      if (event[field] === undefined) continue;
      Object.assign(task, { [field]: event[field] });
      fields.push(field);
    }
    if (event.after !== undefined) {
      task.after = [...event.after];
      fields.push("after");
    }
    if (event.model !== undefined) {
      task.model = event.model;
      fields.push("model");
    }
  }
  fold.updates.push({ at: event.at, key: event.key ?? null, fields });
}

// ---- scheduling ----

/** Task states by wave task key; a key missing or null means no state is known yet. */
export type TaskStates = ReadonlyMap<string, State | null>;

/** A wave task's state: `pending` before it started (`cancelled` when dropped), `running` once started but before its first state. */
export function waveTaskState(task: FoldedTask, states: TaskStates): State | "pending" {
  if (task.taskId === null) return task.dropped ? "cancelled" : "pending";
  return states.get(task.key) ?? "running";
}

/** Whether the wave starts its tasks now: building, or orchestrating (the orchestrator's tasks start while it writes the next). */
export const startsTasks = (stage: WaveStage): boolean => stage === "building" || stage === "orchestrating";

/** The keys of tasks not yet started (nor dropped) whose stack has passed its review, in declaration order. */
export function startableKeys(fold: WaveFold, states: TaskStates): string[] {
  const byKey = new Map(fold.tasks.map((task) => [task.key, task]));
  const passed = (key: string) => {
    const task = byKey.get(key);
    return task !== undefined && passedReview(fold, task, states) !== null;
  };
  return fold.tasks.filter((task) => task.taskId === null && !task.dropped && stackOf(fold, task.key, states).every(passed)).map((task) => task.key);
}

/** The approved review of a task that passed its review: `merging` or `reviewing`, its last review approved; else null. */
export function passedReview(fold: WaveFold, task: FoldedTask, states: TaskStates): WaveTaskReview | null {
  const state = waveTaskState(task, states);
  if (state !== "merging" && state !== "reviewing") return null;
  const last = fold.taskReviews.findLast((review) => review.taskId === task.taskId);
  return last?.verdict === "approved" ? last : null;
}

/**
 * The stack of the task `key`: the tasks it reaches through `after`, transitively, that are not `done`, predecessors
 * first. The walk stops at a `done` task; a key no task has is part of the stack. A cycle (hand-edited log) ends the walk.
 */
export function stackOf(fold: WaveFold, key: string, states: TaskStates): string[] {
  const byKey = new Map(fold.tasks.map((task) => [task.key, task]));
  const visited = new Set<string>([key]);
  const stack: string[] = [];
  const walk = (afterKeys: string[]) => {
    for (const afterKey of afterKeys) {
      if (visited.has(afterKey)) continue;
      visited.add(afterKey);
      const task = byKey.get(afterKey);
      if (task !== undefined && waveTaskState(task, states) === "done") continue;
      if (task !== undefined) walk(task.after);
      stack.push(afterKey);
    }
  };
  walk(byKey.get(key)?.after ?? []);
  return stack;
}

/** The started tasks, neither `done` nor `cancelled`, whose stack holds a `cancelled` task or a key no task has; in declaration order. */
export function strandedKeys(fold: WaveFold, states: TaskStates): string[] {
  const byKey = new Map(fold.tasks.map((task) => [task.key, task]));
  const isDeadEnd = (key: string) => {
    const task = byKey.get(key);
    return task === undefined || waveTaskState(task, states) === "cancelled";
  };
  return fold.tasks
    .filter((task) => {
      const state = waveTaskState(task, states);
      const isLive = task.taskId !== null && state !== "done" && state !== "cancelled";
      return isLive && stackOf(fold, task.key, states).some(isDeadEnd);
    })
    .map((task) => task.key);
}

/**
 * The keys of tasks not yet started (nor dropped) that never can: an `after` task, directly or through others, is
 * `cancelled`.
 */
export function unreachableKeys(fold: WaveFold, states: TaskStates): string[] {
  const byKey = new Map(fold.tasks.map((task) => [task.key, task]));
  const memo = new Map<string, boolean>();
  const dead = (key: string): boolean => {
    const known = memo.get(key);
    if (known !== undefined) return known;
    memo.set(key, false); // a cycle (only in a hand-edited log) is no proof of anything
    const task = byKey.get(key);
    const state = task === undefined ? "cancelled" : waveTaskState(task, states);
    const result = state === "cancelled" || (state === "pending" && task !== undefined && task.after.some(dead));
    memo.set(key, result);
    return result;
  };
  return fold.tasks.filter((task) => task.taskId === null && !task.dropped && task.after.some(dead)).map((task) => task.key);
}

/**
 * The keys of the tasks that can never start while nothing else can move the wave: no task can start and no started
 * task is active (every one rests). Empty otherwise. A `building` wave with such keys waits for the supervisor
 * (`waves.cancel`, or `waves.add`, which drops them): it needs attention and its runner rests.
 */
export function stuckKeys(fold: WaveFold, states: TaskStates): string[] {
  const unreachable = unreachableKeys(fold, states);
  if (unreachable.length === 0 || startableKeys(fold, states).length > 0) return [];
  const active = fold.tasks.some((task) => {
    if (task.taskId === null) return false;
    const state = states.get(task.key) ?? null;
    return state === null || !isResting(state) || isFactoryTurn(state);
  });
  return active ? [] : unreachable;
}

/** Every task, started or pending, is `done` or `cancelled`, and at least one is `done`. */
export function readyForReview(fold: WaveFold, states: TaskStates): boolean {
  const all = fold.tasks.map((task) => waveTaskState(task, states));
  return fold.heldBy.length === 0 && all.every((state) => state !== "pending" && isFinal(state)) && all.includes("done");
}

/** The wave has tasks and every one of them is `cancelled`. */
export function allCancelled(fold: WaveFold, states: TaskStates): boolean {
  return fold.tasks.length > 0 && fold.tasks.every((task) => waveTaskState(task, states) === "cancelled");
}

/** `total`: tasks not cancelled; `done`: tasks done. */
export function waveCounts(fold: WaveFold, states: TaskStates): { total: number; done: number } {
  const all = fold.tasks.map((task) => waveTaskState(task, states));
  return { total: all.filter((state) => state !== "cancelled").length, done: all.filter((state) => state === "done").length };
}

/** Wall time in ms. Parallel tasks sum, so the parts may exceed `total` (from its first `building` to its end or now). */
export type WaveTime = { coding: number; gates: number; review: number; merge: number; waiting: number; total: number };

/**
 * Where the wave's wall time went, until `now`. `tasks`: each started task's time by state (`spentUntil`). The wave's
 * `reviewing` and `merging` time not spent in its gates or reviews is its rebase and landing (`merge`); `queued` counts nowhere.
 */
export function waveTime(fold: WaveFold, tasks: readonly Spent<State | "gates">["ms"][], interrupted: boolean, now: string): WaveTime {
  const { queued: _queued, ...ms } = waveFinal(fold.stage) ? fold.spent.ms : closeSpan(fold.spent, interrupted ? "blocked" : fold.stage, now).ms;
  const of = (stage: keyof typeof ms) => ms[stage] ?? 0;
  const sum = (key: State | "gates") => tasks.reduce((total, task) => total + (task[key] ?? 0), 0);
  const gates = fold.gates.reduce((total, gate) => total + gate.wallMs, 0);
  const reviews = fold.reviews.reduce((total, review) => total + review.wallMs, 0);
  return {
    coding: sum("running"),
    gates: sum("gates") + gates,
    review: sum("reviewing") + reviews,
    merge: sum("merging") + of("reviewing") + of("merging") - gates - reviews,
    waiting: sum("waiting_answer") + sum("blocked") + of("blocked") + of("rejected") + of("waiting_approve"),
    total: Object.values(ms).reduce((total, part) => total + part, 0),
  };
}

// ---- validation ----

/**
 * Checks task specs a wave adds against the keys it has: an object each, unique key of `[A-Za-z0-9._-]+`, non-empty
 * title, a body (`checkTaskBody`), `after` naming keys of the wave (existing or added), no cycle, `model` one of `TIERS` when
 * given (never a concrete model: the wave's settings name those). Gives each a new task id. Throws a `FactoryError` `invalid`.
 */
export function validateTaskSpecs(raw: unknown, existing: readonly { key: string; after?: readonly string[] }[] = []): WaveTaskEntry[] {
  const invalid = (message: string) => new FactoryError("invalid", message);
  if (!Array.isArray(raw) || raw.length === 0) throw invalid("tasks must be a non-empty array of {key, title, request, after?, model?}");
  const keys = new Set(existing.map((task) => task.key));
  const specs: WaveTaskEntry[] = [];
  for (const [index, item] of raw.entries()) {
    if (!isRecord(item)) throw invalid(`tasks[${index}] must be an object`);
    const { key, title, after = [], model = null, files } = item;
    if (typeof key !== "string" || !TASK_KEY.test(key)) throw invalid(`tasks[${index}].key must be a string of A-Z a-z 0-9 . _ -`);
    if (keys.has(key)) throw invalid(`task key ${key} is not unique in the wave`);
    if (typeof title !== "string" || title.trim() === "") throw invalid(`tasks[${index}].title must be a non-empty string`);
    requireConventionalTitle(`tasks[${index}].title`, title);
    const body = checkTaskBody(item, `tasks[${index}]`);
    if (!Array.isArray(after) || !after.every((name) => typeof name === "string")) throw invalid(`tasks[${index}].after must be an array of keys`);
    if (model !== null && !TIERS.includes(model as Tier)) {
      throw invalid(`tasks[${index}].model must be a tier (${TIERS.join(", ")}), not ${JSON.stringify(model)}`);
    }
    if (files !== undefined && !(Array.isArray(files) && files.every((path) => typeof path === "string" && path.trim() !== ""))) {
      throw invalid(`tasks[${index}].files must be an array of repository paths (a directory ends in /)`);
    }
    keys.add(key);
    specs.push({ key, title, ...body, after: [...new Set(after as string[])], ...(model === null ? {} : { model: model as Tier }), ...(files === undefined ? {} : { files: files as string[] }), id: crypto.randomUUID() });
  }
  checkTaskGraph([...specs, ...existing]);
  return specs;
}

type FilesTask = { key: string; after?: readonly string[]; files?: readonly string[] };

/** A path both lists cover (equal, or the inner one of a directory ending in `/` and a path in it), or undefined. */
function sharedPath(a: readonly string[], b: readonly string[]): string | undefined {
  const holds = (outer: string, inner: string) => outer === inner || (outer.endsWith("/") && inner.startsWith(outer));
  for (const x of a) {
    const overlapping = b.find((y) => holds(x, y) || holds(y, x));
    if (overlapping !== undefined) return overlapping.length > x.length ? overlapping : x;
  }
  return undefined;
}

/** The ids of the `others` with a task whose `files` share a path with `files`, each once. */
export function fileHolders(files: readonly string[], others: readonly { id: string; tasks: readonly { files?: readonly string[] }[] }[]): string[] {
  const holds = (wave: (typeof others)[number]) => wave.tasks.some((task) => task.files !== undefined && sharedPath(files, task.files) !== undefined);
  return [...new Set(others.filter(holds).map((wave) => wave.id))];
}

/**
 * Refuses tasks that may change the same file in parallel: two tasks of `tasks` (the whole wave) with overlapping
 * `files` where neither waits for the other through `after`, and a task of `tasks` overlapping one of an `others` wave
 * (open waves this one is not ordered with). Throws a `FactoryError` `refused`.
 */
export function checkFileOverlaps(tasks: readonly FilesTask[], others: readonly { tag: string; tasks: readonly FilesTask[] }[]): void {
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  // The graph is acyclic (`checkTaskGraph`), so the walk ends.
  const waitsFor = (key: string, other: string): boolean => (byKey.get(key)?.after ?? []).some((name) => name === other || waitsFor(name, other));
  for (const [index, task] of tasks.entries()) {
    if (task.files === undefined) continue;
    for (const other of tasks.slice(index + 1)) {
      const path = other.files === undefined ? undefined : sharedPath(task.files, other.files);
      if (path === undefined || waitsFor(task.key, other.key) || waitsFor(other.key, task.key)) continue;
      throw new FactoryError("refused", `tasks ${task.key} and ${other.key} both change ${path}: let one wait for the other (after) or split the files`);
    }
    for (const wave of others) {
      for (const other of wave.tasks) {
        const path = other.files === undefined ? undefined : sharedPath(task.files, other.files);
        if (path !== undefined) throw new FactoryError("refused", `task ${task.key} changes ${path}, as task ${other.key} of the open wave ${wave.tag}: wait for that wave (after) or split the files`);
      }
    }
  }
}

/**
 * Checks that the wave's tasks wait only for other tasks of the wave and not in a cycle; a cycle is named from the
 * first of `tasks` in it. Throws a `FactoryError` `invalid`.
 */
export function checkTaskGraph(tasks: readonly { key: string; after?: readonly string[] }[]): void {
  const invalid = (message: string) => new FactoryError("invalid", message);
  const graph = new Map(tasks.map((task) => [task.key, task.after ?? []]));
  const finished = new Set<string>();
  const visit = (key: string, path: string[]): void => {
    if (finished.has(key)) return;
    if (path.includes(key)) throw invalid(`tasks wait for each other in a cycle: ${[...path.slice(path.indexOf(key)), key].join(" -> ")}`);
    for (const name of graph.get(key) ?? []) {
      if (name === key) throw invalid(`task ${key} waits for itself`);
      if (!graph.has(name)) throw invalid(`task ${key} waits for ${name}, no task of the wave`);
      visit(name, [...path, key]);
    }
    finished.add(key);
  };
  for (const key of graph.keys()) visit(key, []);
}
