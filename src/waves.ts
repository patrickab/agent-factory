/**
 * A wave's record on disk and the fold from its events to its state. Pure: nothing here starts a process.
 * - One log of the record primitive (`memory-store`'s log) per wave, `wave.jsonl` in its home (`waveHome`), read through
 *   the link `wavesDir()/<id>` (`wavePath`): only `event` actions, seq 1 the declaration, every later one a wave event.
 *   (`<id>.log` beside the link is the runner's output, not this log.)
 * - The state is the log's kept fold (`WAVE_FOLD`: `{ declaration, fold }`), which memory-store writes beside the log
 *   under the log's own lock and rebuilds when it lags the log: readers never fold. The task states join it in the views
 * - `appendWaveEvents` is a compare-and-append (`Log.appendWith`): appends never interleave, and a line cut short by a
 *   crash is skipped by the primitive's reads
 * - Per repository an index of its waves, `wavesDir()/index/<repo>.json`: open ones null, ended ones when they ended,
 *   kept `RECENT_WAVES_MS`; `listWaves` reads it instead of every wave ever written. Updated after an append, under its
 *   own lock, never under the log's
 * - Every append rewrites the empty marker `wavesDir()/<id>.changed` (`waveChangedPath`): the notifier watches
 *   `wavesDir()`, while the log lies in the wave's home
 * - Invariant 8, a wave never waits silently: a `stage` event may carry `detail`, one sentence on why
 */
import type { ScoutState } from "./scouts.ts";
import type { ContractChange } from "./contracts.ts";
import type { FactoryCard } from "./cards.ts";
import { mkdir, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { Log, record, type Fold } from "memory-store";
import { dirname, join } from "node:path";
import type { ModelRole, Tier, StoredSettings } from "./settings.ts";
import { closeSpan, isFinal, type AgentLaunch, type Finding, type MergeData, type MinorFinding, type NoteData, type Spent, type State } from "./state.ts";
import type { SlotWait } from "./pi-slots.ts";
import { withLock } from "./lock.ts";
import type { Timeout } from "./run.ts";
import { type StructuredBody, type TaskBody, type TaskRole } from "./task-shape.ts";
import { errorText, FactoryError, ifMissing, writeAtomic, type Usage } from "./util.ts";
import { memoryStoreRoot } from "./store.ts";
import { tagInGroup } from "./tasks.ts";
import { isWaveId, waveChangedPath, waveDir, waveHome, waveLockPath, waveLogPath, wavePath, wavePokePath, wavesDir } from "./wave-poke.ts";
import type { FeedbackEntry } from "./feedback.ts";
import type { PointsSummary } from "./feature-points.ts";

/** How long an index update waits for the index lock before the index counts as busy. */
const INDEX_LOCK_WAIT_MS = 10_000;

export type WaveStage = "queued" | "orchestrating" | "building" | "reviewing" | "merging" | "merged" | "blocked" | "cancelled";
export type WaveReason = "conflict" | "gates" | "dirty" | "infra" | "review_failed" | "rejected" | "base_red";

/**
 * A task spec as the `tasks` event stores it, its body (`TaskBody`) flat on it. `key` unique in the wave,
 * `[A-Za-z0-9._-]+`; `after` = keys of the same wave; `model`: which tier this task's coder runs on, absent: the last
 * of the wave's `roles.coder`, resolved against the wave's stored settings when the task starts. `id`: the task's id,
 * given when it is declared and taken by its launch.
 */
export type WaveTaskEntry = { key: string; title: string; after: string[]; model?: Tier; role?: TaskRole; files?: string[]; id: string } & TaskBody;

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
  merging: { rests: false, closed: true, tasksMerged: true },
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
export type WaveOverrides = Pick<StoredSettings, "models" | "roles" | "maxRounds" | "review" | "squash">;

/** The thinking levels of a wave's orchestrator, lowest first. */
export const THINKING_LEVELS = ["low", "medium", "high"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];
// DECISION GATE: Default wave thinking: factory constant, used when the wave declares none
/** The level of a wave whose declaration names none. */
export const DEFAULT_THINKING: ThinkingLevel = "medium";

export function isThinkingLevel(value: unknown): value is ThinkingLevel {
  return THINKING_LEVELS.includes(value as ThinkingLevel);
}

/**
 * Line 1 of a wave's file. `base`: the commit the wave branched from; `origin`: the declaring Pi session's id. `after`:
 * the ids of the waves it waits for (absent: none); such a wave is declared `queued`, its branch cut at the target's
 * tip: its `start` event moves it to the target's tip or to a stack commit of the waves it is stacked on, its new `base`.
 * A wave without `after` starts at once on `base`, even while its `proof` runs: its tasks wait for the proof to pass.
 */
export interface WaveDeclaration {
  id: string;
  repo: string;
  tag: string;
  plan: string | null;
  title: string;
  /** An extra instruction for the wave's reviewer beside its goal (absent: none). */
  request?: string;
  /** The requirements and constraints, no steps: the wave starts `orchestrating`; its orchestrator alone decides the tasks and their order (a requirement needing another wave first goes to the supervisor with `ask_supervisor`). */
  goal?: string;
  /** Its orchestrator's thinking level when it orchestrates the wave; absent: `DEFAULT_THINKING`. */
  thinking?: ThinkingLevel;
  /** The ids of the plan's specifications the wave serves; absent: none. */
  specifications?: string[];
  branch: string;
  target: string;
  base: string;
  after?: string[];
  /** The gate proof of `base` its tasks wait for (`gates-prove.ts` `baseProof`); a `proof` event replaces it in the fold, whose flaky names reach the reviewer. */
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
  agent: AgentLaunch;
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
/**
 * `flaky`: the failing test names (else the commands) of the steps that failed and then passed on their rerun; absent when none.
 * `baseRed`: the failing files of a failed gate that fail on the wave's base too; absent when none or not checked.
 */
export type WaveGate = { at: string; phase: "review" | "merge"; passed: boolean; wallMs: number; log: string | null; flaky?: string[]; baseRed?: string[] };
/**
 * The commit range that reached the target. A `squash` wave's (one commit, `to`) also names `ref`, the ref that keeps
 * its task commits, and `commits`, how many; absent otherwise.
 */
export type WaveMerge = { at: string; from: string; to: string; ref?: string; commits?: number; subjects?: string[] } & Pick<MergeData, "stashConflicts" | "files" | "config">;
/**
 * A rebase onto the target that conflicted (`wave-review.ts`): the wave builds again with the task `key`,
 * whose worktree holds the wave's branch `head` merged onto the target's tip `onto` with the markers left
 * (`wave-fixes.ts`). `files`: the conflicting paths.
 */
export type WaveConflict = { at: string; phase: "review" | "merge"; key: string; head: string; onto: string; files: string[] };

/** One line after the declaration. */
export type WaveEvent =
  /** `by: "reviewer"`: the factory's fix task from the wave's fit findings (`reviewerFixEvents`), counted against `REVIEWER_FIX_CAP`; absent otherwise. */
  | { at: string; kind: "tasks"; tasks: WaveTaskEntry[]; dropped?: string[]; by?: "reviewer" }
  | { at: string; kind: "task"; key: string; taskId: string; sessionId: string }
  | { at: string; kind: "stage"; stage: WaveStage; reason: WaveReason | null; detail?: string }
  /** A queued wave starts: its branch is on `base`, the target's tip or a stack commit on it (`startQueuedWave`), it builds. */
  | { at: string; kind: "start"; base: string }
  /** `waves.retry` moved the branch to the target's tip `base` and proved it again: `proof` absent when that tip is known green. */
  | { at: string; kind: "proof"; base: string; proof?: string }
  /** The orchestrator ended a turn with `orchestration_done`. `goal`: the goal that turn was given. */
  | { at: string; kind: "orchestrated"; summary: string; goal: string; deviations?: string[]; owner_changes?: string[]; breaking?: string[]; follow_ups?: string[] }
  | ({ kind: "gate"; commit?: string } & WaveGate)
  | ({ kind: "review" } & WaveReview)
  | ({ kind: "task_review" } & WaveTaskReview)
  | ({ kind: "merge" } & WaveMerge)
  /** The counts of the wave's points, written with its merge once they are on the plan's list. */
  | ({ at: string; kind: "points" } & PointsSummary)
  /**
   * `contracts.apply` changed the contract `name` (its facts `paths`); `changes`: the changed parts. `done`: the wave's done tasks, reported to the supervisor (none for a change that only adds).
   * `by`: the Pi session that applied it (absent: none did).
   * `orchestrator`: the id of the wave whose orchestrator wrote the change (never told to that orchestrator).
   */
  | { at: string; kind: "contract"; name: string; paths: string[]; changes: ContractChange[]; done: string[]; by?: string; orchestrator?: string }
  /**
   * `tasks.update` (with `key`, a pending task) or `waves.update` (without): the fields given replace the task's spec or
   * the wave's title and request; `goal` (without `key`): the new goal of an orchestrated wave, whole. `after` without `key`:
   * the ids of the waves it waits for from now on (it is queued again). `specifications` without `key`: the specification ids the wave serves from now on.
   */
  | ({ at: string; kind: "update"; key?: string; title?: string; request?: string; goal?: string; specifications?: string[]; after?: string[]; model?: Tier } & Partial<StructuredBody>)
  /** The supervisor's word to the wave's orchestrator (`waves.message`): an answer to its question, or unasked. */
  | { at: string; kind: "message"; text: string }
  /** A turn of the orchestrator on the wave was given `count` messages it had not been told, and `contracts` contract events (absent: none). */
  | { at: string; kind: "told"; count: number; contracts?: number }
  /** A turn of the orchestrator launched on `agent`; a rate-limit rerun is the same launch. */
  | { at: string; kind: "orchestrator_launch"; agent: AgentLaunch }
  /** The runner launches the pending task `key` with its spec as folded now; its `task` event follows (or a `stage` event). */
  | { at: string; kind: "launch"; key: string }
  | ({ kind: "conflict" } & WaveConflict)
  /**
   * The wave's reviewer told the supervisor `text` (`notify_supervisor`), while reviewing the task `taskId` (null: none);
   * with `to`: the coder of `taskId` handed `text` over to the done or cancelled task `to` (`factory_note`); `by` the
   * orchestrator: its `ask_supervisor`, passing on the question of `taskId`'s coder when not null.
   */
  | { at: string; kind: "note"; text: string; taskId: string | null; to?: string; by?: "orchestrator" | "plan" | "plan_failed"; card?: FactoryCard }
  /** The orchestrator's ruling turn on the block of task `key` (null: on the wave's rejection) ended. */
  | { at: string; kind: "ruling"; key: string | null }
  /** A step of its runner ran into a limit (`timedOut`). */
  | ({ at: string; kind: "timeout" } & Timeout)
  /** What the wave spent and finished, recorded once it reached a final stage (`recordWaveTotals`). */
  | ({ at: string; kind: "totals" } & Totals);

/** Per agent type: how many agents, their cost in dollars (unrounded) and their summed row time in ms. */
export type AgentTotal = { count: number; cost: number; time: number };

/** What an ended wave spent and finished, kept in its fold for the factory's totals without reading its tasks or agents. */
export type Totals = {
  /** Dollars, unrounded: the wave's whole cost (`WaveView.usage.cost`). */
  cost: number;
  /** Done tasks. */
  tasks: number;
  /** The done tasks' own time summed, ms: each task's time over all its states (`WaveView.tasks[].time`). */
  doneTaskTime: number;
  /** The done tasks' own cost summed, dollars (their `usage.cost`, scouts included). */
  doneTaskCost: number;
  /** By `AgentRow.type`; a type without an agent is absent. */
  agents: Partial<Record<ModelRole | TaskRole, AgentTotal>>;
  /** ISO wall interval: its start event (else its declaration) to its final stage. */
  began: string;
  ended: string;
};

/** The orchestrator's ruling turns at most on one task's blocks, and on one wave's rejections and failed suites together; then the supervisor rules. */
const ORCHESTRATOR_RULINGS = 2;

/** Whether the orchestrator of an orchestrated wave rules on the block of task `key` (null: the rejection) since `since`. */
export function awaitsRuling(events: readonly WaveEvent[], key: string | null, since: string): boolean {
  const rulings = events.filter((event) => event.kind === "ruling" && event.key === key);
  return rulings.length < ORCHESTRATOR_RULINGS && !rulings.some((ruling) => ruling.at >= since);
}

// DECISION GATE: Whether the orchestrator rules on the wave: factory, from the stage, an orchestrator, and the wave's events
/**
 * Whether an orchestrated wave still awaits its orchestrator's ruling on the wave: its rejection, or its own suites
 * failing (blocked `gates` right after a failed `gate` event). A failed gate proof blocks `building` with no `gate`
 * event before its stage event and stays the supervisor's, as does `infra`.
 */
export function awaitsWaveRuling(stage: WaveStage, isOrchestrated: boolean, events: readonly WaveEvent[]): boolean {
  const stageIndex = events.findLastIndex((event) => event.kind === "stage");
  const stageEvent = events[stageIndex];
  if (!isOrchestrated || stageEvent?.kind !== "stage" || !awaitsRuling(events, null, stageEvent.at)) return false;
  if (stage === "blocked" && stageEvent.reason === "rejected") return true;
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
 * later `tasks` event dropped it (it could never start, or `tasks.cancel` cancelled it pending); it counts as cancelled.
 */
export type FoldedTask = {
  key: string;
  title: string;
  after: string[];
  /** The tier this task's coder runs on; absent: the last of the wave's `roles.coder`. */
  model?: Tier;
  role?: TaskRole;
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
  /** How many fix tasks the factory added from the wave's fit findings (`reviewerFixEvents`). */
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
  /** Its last `totals` event; absent before it ended. */
  totals?: Totals;
}

/** An ended wave's fold with its kept totals. */
export type EndedFold = WaveFold & { totals: Totals };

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
  running: boolean;
  interrupted: boolean;
  /**
   * It builds with tasks that can never start while nothing else moves it (`stuckKeys`), or it is queued after a wave
   * that was cancelled or removed (`afterLook`). A stuck wave rests (its runner does too); it is not interrupted.
   */
  stuck: boolean;
  /** It waits for the supervisor: interrupted, stuck, or in one of `waveAttention`, whatever `running` says. */
  attention: boolean;
  /** The slot its runner waits for (`test-slots.ts`): a test slot for a merge gate, a pi-slot for its reviewer; absent otherwise. */
  waitingForSlot?: SlotWait;
  /** `id`: the task's id, a pending one's too (declared with it). `time`: its wall time so far in ms (`spentUntil`), 0 before it started. `stackedOn`: `stackOf` of a started task neither done nor cancelled, else []. */
  tasks: { key: string; title: string; after: string[]; stackedOn: string[]; model?: Tier; role: TaskRole; taskId: string | null; sessionId: string | null; state: State | "pending"; interrupted: boolean; usage: Usage | null; context: number | null; time: number; id: string; merged: string | null }[];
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

// ---- the file ----

/** How long an ended wave stays in the default listing and in its repository's index. */
export const RECENT_WAVES_MS = 24 * 60 * 60 * 1000;

const LOG_FILE = "wave.jsonl";
/** Where memory-store keeps the log's fold: `<base>.fold` beside `wave.jsonl`. */
const KEPT_FOLD_FILE = "wave.fold";

const WAVE_RECORD = record("wave", { describe: "A wave's declaration and the events its state folds from", fields: {} });

/** The kept state of a wave: null before its declaration (seq 1). */
type WaveState = { declaration: WaveDeclaration; fold: WaveFold } | null;

const WAVE_FOLD: Fold<WaveState> = {
  // A new version whenever `applyWaveEvent` or `WaveFold` changes: memory-store then replays each wave once.
  version: "1",
  initial: null,
  // Steps in place: memory-store hands each fold a state of its own, parsed from its file or replayed from `initial`.
  step(state, action) {
    if (state === null) {
      // SAFETY: seq 1 of a wave log is the declaration createWave wrote.
      const declaration = action.data as unknown as WaveDeclaration;
      return { declaration, fold: initialFold(declaration) };
    }
    // SAFETY: every later action is a wave event appendWaveEvents wrote.
    applyWaveEvent(state.fold, state.declaration, action.data as unknown as WaveEvent);
    return state;
  },
};

/**
 * Which waves `listWaves` reads.
 * - `scope`: `open` the index's open waves, `recent` (default) those and the ones ended within `RECENT_WAVES_MS`,
 *   `all` every wave linked from `wavesDir()`
 * - `plan`, `ids`: those waves whatever `scope` says; `repo`, `tag` (and `plan`, `ids` when both are given) narrow
 */
export type WaveFilter = { repo?: string; plan?: string; ids?: string[]; tag?: string; scope?: "open" | "recent" | "all" };

type WaveLog = Log<Record<string, never>, WaveState>;

function logAt(path: string): WaveLog {
  return new Log(WAVE_RECORD, path, {}, { fold: WAVE_FOLD });
}

function waveLog(id: string): WaveLog {
  return logAt(wavePath(id));
}

function indexPath(repo: string): string {
  return join(wavesDir(), "index", `${encodeURIComponent(repo)}.json`);
}

/** `state` of a declared wave; a log without its declaration throws. */
function declaredState(state: WaveState | undefined, id: string): NonNullable<WaveState> {
  if (state == null) throw new Error(`wave ${id}: the declaration is missing or corrupt`);
  return state;
}

async function keptState(log: WaveLog, id: string): Promise<NonNullable<WaveState> & { seq: number }> {
  const { seq, state } = await log.folded();
  return { seq, ...declaredState(state, id) };
}

/** Makes a new wave's home with its log holding its declaration and its index entry, then links it from `wavesDir()`. Throws when the wave exists. */
export async function createWave(declaration: WaveDeclaration): Promise<void> {
  if (!isWaveId(declaration.id)) throw new Error(`${declaration.id} is not a wave id`);
  const home = waveHome(declaration);
  await mkdir(home, { recursive: true });
  // Exclusive create: an existing wave throws; the link comes last, it makes the wave visible.
  await writeFile(join(home, LOG_FILE), "", { encoding: "utf8", flag: "wx" });
  const log = logAt(join(home, LOG_FILE));
  await log.event({ ...declaration }, "factory");
  await syncIndex(declaration.id, log);
  await mkdir(wavesDir(), { recursive: true });
  await symlink(home, waveDir(declaration.id));
}

/** Appends one event to an existing wave. Returns the event as written. */
export async function appendWaveEvent(id: string, event: NewWaveEvent): Promise<WaveEvent> {
  const [written] = (await appendWaveEvents(id, [event])) ?? [];
  return written;
}

/**
 * Appends events to an existing wave in one write under its log's lock. `events` may be a function of the wave's fold
 * read under that lock (a compare-and-append): it returns the events, or null to append nothing; it may throw, and it
 * never appends to the same wave (it would wait on the lock it runs inside). Returns the events as written, null when
 * the function returned null.
 */
export async function appendWaveEvents(id: string, events: NewWaveEvent[] | ((fold: WaveFold) => NewWaveEvent[] | null | Promise<NewWaveEvent[] | null>)): Promise<WaveEvent[] | null> {
  if (!isWaveId(id)) throw new FactoryError("not_found", `${id} is not a wave id`);
  if ((await ifMissing(stat(wavePath(id)), null)) === null) throw new FactoryError("not_found", `no wave ${id}`);
  const log = waveLog(id);
  const appended = await log.appendWith(async (view) => {
    const chosen = typeof events === "function" ? await events(declaredState(view.fold, id).fold) : events;
    if (chosen === null) return null;
    const at = new Date().toISOString();
    return chosen.map((event) => ({ op: "event", data: { ...event, at: event.at ?? at } }));
  }, "factory");
  if (appended === null) return null;
  await writeFile(waveChangedPath(id), "", "utf8");
  await syncIndex(id, log);
  // SAFETY: the actions are the events just built from `chosen`.
  return appended.map((action) => action.data as unknown as WaveEvent);
}

/** The wave's file. A missing wave is a `not_found` `FactoryError`; a log without its declaration an `Error` naming it. */
export async function readWave(id: string): Promise<WaveFile> {
  if (!isWaveId(id)) throw new FactoryError("not_found", `${id} is not a wave id`);
  if ((await ifMissing(stat(wavePath(id)), null)) === null) throw new FactoryError("not_found", `no wave ${id}`);
  const log = waveLog(id);
  return waveFileOf(await keptState(log, id), log);
}

/** The waves `filter` chooses (`WaveFilter`), oldest first. A wave whose link dangles is left out. */
export async function listWaves(filter: WaveFilter = {}): Promise<WaveFile[]> {
  const chosen = await chosenWaves(filter);
  const isWanted = ({ declaration }: WaveFile): boolean =>
    (filter.repo === undefined || declaration.repo === filter.repo) &&
    (filter.tag === undefined || tagInGroup(declaration.tag, filter.tag)) &&
    (filter.plan === undefined || declaration.plan === filter.plan) &&
    (filter.ids === undefined || filter.ids.includes(declaration.id));
  return chosen.filter(isWanted).sort((a, b) => a.declaration.createdAt.localeCompare(b.declaration.createdAt));
}

async function chosenWaves(filter: WaveFilter): Promise<WaveFile[]> {
  if (filter.ids !== undefined) return readLinkedWaves(filter.ids);
  if (filter.plan !== undefined) return planWaves(filter.plan);
  const scope = filter.scope ?? "recent";
  if (scope === "all") return readLinkedWaves((await ifMissing(readdir(wavesDir()), [])).filter(isWaveId));
  return readLinkedWaves(await indexedWaveIds(filter.repo, scope));
}

async function readLinkedWaves(ids: readonly string[]): Promise<WaveFile[]> {
  const waves: WaveFile[] = [];
  for (const id of ids) {
    const wave = await readWave(id).catch((error: unknown) => {
      if (error instanceof FactoryError && error.code === "not_found") return undefined;
      throw error;
    });
    if (wave !== undefined) waves.push(wave);
  }
  return waves;
}

/** The waves whose home lies in the plan store `store` and that are still linked from `wavesDir()`. */
async function planWaves(store: string): Promise<WaveFile[]> {
  const waves: WaveFile[] = [];
  for (const home of await waveHomesUnder(join(memoryStoreRoot(), store, "run", "waves"))) {
    const log = logAt(join(home, LOG_FILE));
    const { seq, state } = await log.folded();
    // A home is named by the first 8 characters of its wave's id; a wave still being created has no declaration
    // yet, and the link to its home comes last.
    if (state == null) continue;
    const isLinked = (await ifMissing(stat(waveDir(state.declaration.id)), null)) !== null;
    if (isLinked) waves.push(await waveFileOf({ seq, ...state }, log));
  }
  return waves;
}

/** The wave homes in `dir` and below: the directories holding a wave log (nested by the waves' tags). */
async function waveHomesUnder(dir: string): Promise<string[]> {
  const entries = await ifMissing(readdir(dir, { withFileTypes: true }), []);
  if (entries.some((entry) => entry.name === LOG_FILE)) return [dir];
  const subdirs = entries.filter((entry) => entry.isDirectory()).map((entry) => join(dir, entry.name));
  return (await Promise.all(subdirs.map(waveHomesUnder))).flat();
}

/** The kept fold of every wave linked from `wavesDir()`: one read of its kept fold each while current. A dangling link is left out. */
export async function readWaveFolds(): Promise<WaveFold[]> {
  const ids = (await ifMissing(readdir(wavesDir()), [])).filter(isWaveId);
  const folds = await Promise.all(
    ids.map(async (id) => ((await ifMissing(stat(wavePath(id)), null)) === null ? [] : [(await keptState(waveLog(id), id)).fold])),
  );
  return folds.flat();
}

/** The ids of the open waves (and with `recent` those ended within the window) of `repo`, of every repository without one. */
async function indexedWaveIds(repo: string | undefined, scope: "open" | "recent"): Promise<string[]> {
  const indexFiles = repo !== undefined ? [indexPath(repo)] : (await ifMissing(readdir(join(wavesDir(), "index")), [])).filter((name) => name.endsWith(".json")).map((name) => join(wavesDir(), "index", name));
  const ids: string[] = [];
  const now = Date.now();
  for (const path of indexFiles) {
    for (const [id, endedAt] of Object.entries(await readIndex(path))) {
      const isChosen = scope === "open" ? endedAt === null : !hasEndedBeforeWindow(endedAt, now);
      if (isChosen) ids.push(id);
    }
  }
  return ids;
}

function hasEndedBeforeWindow(endedAt: string | null, now: number): boolean {
  return endedAt !== null && Date.parse(endedAt) < now - RECENT_WAVES_MS;
}

async function readIndex(path: string): Promise<Record<string, string | null>> {
  const text = await ifMissing(readFile(path, "utf8"), "{}");
  try {
    return JSON.parse(text) as Record<string, string | null>;
  } catch (error) {
    throw new Error(`the wave index ${path} is corrupt: ${errorText(error)}`);
  }
}

/**
 * Changes a repository's index under its own lock, dropping the entries ended before the window. Never taken under a
 * wave log's lock.
 */
async function updateIndex(path: string, change: (entries: Record<string, string | null>) => void | Promise<void>): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await withLock(`${path}.lock`, `the wave index ${path} is busy, try again`, INDEX_LOCK_WAIT_MS, async () => {
    const entries = await readIndex(path);
    await change(entries);
    const now = Date.now();
    const kept = Object.entries(entries).filter(([, endedAt]) => !hasEndedBeforeWindow(endedAt, now));
    await writeAtomic(path, JSON.stringify(Object.fromEntries(kept)));
  });
}

/** Sets the wave's index entry from its newest fold, when the index disagrees: null while open, else when its final stage began. */
async function syncIndex(id: string, log: WaveLog): Promise<void> {
  const { fold } = await keptState(log, id);
  const isOpenInIndex = (await readIndex(indexPath(fold.repo)))[id] === null;
  if (waveFinal(fold.stage) !== isOpenInIndex) return;
  await updateIndex(indexPath(fold.repo), async (entries) => {
    // Read again under the index's lock: of two appends racing here, the later one writes the newest fold's entry.
    const newest = (await keptState(log, id)).fold;
    entries[id] = waveFinal(newest.stage) ? newest.spent.since : null;
  });
}

/** The wave's file from its kept fold: the log's events up to the fold's seq, the declaration (seq 1) left out. */
async function waveFileOf(state: NonNullable<WaveState> & { seq: number }, log: WaveLog): Promise<WaveFile> {
  const actions = await log.since(1);
  // SAFETY: every action after seq 1 is a wave event appendWaveEvents wrote.
  const events = actions.filter((action) => action.seq <= state.seq).map((action) => action.data as unknown as WaveEvent);
  return { declaration: state.declaration, fold: state.fold, events };
}

/** Removes the wave's link, its index entry, its runner log, its lock, its change and poke markers. Its home, tasks and branch stay. */
export async function removeWave(id: string): Promise<void> {
  if (!isWaveId(id)) return;
  // Every index: a wave whose home is gone no longer tells its repository.
  for (const name of await ifMissing(readdir(join(wavesDir(), "index")), [])) {
    if (!name.endsWith(".json")) continue;
    const path = join(wavesDir(), "index", name);
    if (id in (await readIndex(path))) await updateIndex(path, (entries) => {
      delete entries[id];
    });
  }
  for (const path of [waveDir(id), waveLogPath(id), waveLockPath(id), waveChangedPath(id), wavePokePath(id)]) await rm(path, { recursive: true, force: true });
}

/**
 * Replays the wave's whole log into its kept fold and index entry, for a script that rewrote the log underneath while
 * nothing appends to it (`scripts/migrate-wave-specifications.ts`). Returns the fold.
 */
export async function rebuildWaveState(id: string): Promise<WaveFold> {
  await rm(join(waveDir(id), KEPT_FOLD_FILE), { force: true });
  const log = waveLog(id);
  const { fold } = await keptState(log, id);
  await syncIndex(id, log);
  return fold;
}

// ---- the fold ----

/** A declared wave's state: `building` (`orchestrating` with a goal), `queued` with `after`. */
function initialFold(declaration: WaveDeclaration): WaveFold {
  const after = declaration.after ?? [];
  const queued = after.length > 0;
  const stage: WaveStage = queued ? "queued" : firstStage(declaration);
  return { ...declaration, after: [...after], started: !queued, stage, reason: null, detail: null, tasks: [], reviews: [], gates: [], merge: null, points: null, updates: [], conflicts: [], taskReviews: [], fixes: 0, orchestration: null, reviewBegan: false, gatedCommit: null, spent: { since: declaration.createdAt, ms: {} }, timeouts: [] };
}

/** The stage a wave starts in: `orchestrating` when declared with a goal. */
function firstStage(declaration: WaveDeclaration): WaveStage {
  return declaration.goal === undefined ? "building" : "orchestrating";
}

/** Applies one event to `fold` in place. */
function applyWaveEvent(fold: WaveFold, declaration: WaveDeclaration, event: WaveEvent): void {
  switch (event.kind) {
    case "tasks":
      for (const key of event.dropped ?? []) {
        const task = fold.tasks.find((candidate) => candidate.key === key);
        if (task !== undefined && task.taskId === null) task.dropped = true;
      }
      for (const spec of event.tasks) {
        // Validation keeps keys unique; a repeated key in a hand-edited log keeps its first declaration.
        if (fold.tasks.some((task) => task.key === spec.key)) continue;
        const { key, title, after, model, role, files, id, ...body } = spec;
        fold.tasks.push({ key, title, ...body, after: [...after], ...(model === undefined ? {} : { model }), ...(role === undefined ? {} : { role }), ...(files === undefined ? {} : { files }), taskId: null, sessionId: null, id });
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
      break;
    case "start":
      fold.spent = closeSpan(fold.spent, fold.stage, event.at);
      fold.started = true;
      fold.base = event.base;
      fold.stage = firstStage(declaration);
      fold.reason = null;
      fold.detail = null;
      break;
    case "proof":
      fold.base = event.base;
      if (event.proof === undefined) delete fold.proof;
      else fold.proof = event.proof;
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
    case "note":
    case "ruling":
    case "message":
    case "told":
    case "orchestrator_launch":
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
    case "totals": {
      const { kind: _kind, at: _at, ...totals } = event;
      fold.totals = totals;
      break;
    }
    default:
      throw new Error(`kind ${JSON.stringify((event as { kind: unknown }).kind)} is no wave event`);
  }
}

/** The goal the orchestrator's last finished turn was given, null before any. */
export function orchestratedGoal(file: Pick<WaveFile, "declaration" | "events">): string | null {
  const lastOrchestrated = file.events.findLast((event) => event.kind === "orchestrated");
  if (lastOrchestrated === undefined) return null;
  return lastOrchestrated.goal;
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
    (event): event is Extract<WaveEvent, { kind: "contract" }> => event.kind === "contract" && event.orchestrator !== waveId,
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
    if (event.specifications !== undefined) {
      fields.push("specifications");
      fold.specifications = event.specifications;
    }
    if (event.after !== undefined) {
      fields.push("after");
      fold.spent = closeSpan(fold.spent, fold.stage, event.at);
      fold.after = [...event.after];
      fold.started = false;
      fold.stage = "queued";
      fold.reason = null;
      fold.detail = null;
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
    for (const field of ["request", "change", "contracts", "tests"] as const) {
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
    waiting: sum("waiting_answer") + sum("blocked") + of("blocked"),
    total: Object.values(ms).reduce((total, part) => total + part, 0),
  };
}
