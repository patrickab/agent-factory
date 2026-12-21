/**
 * A wave's record: its declaration types, its events and the fold from them to its state, with the stage table and the
 * pure readers of events. Pure: no I/O, no process; `wave-store.ts` keeps the log and folds it through `applyWaveEvent`.
 * - Invariant 8, a wave never waits silently: a `stage` event may carry `detail`, one sentence on why
 * - A `gate` event stores the `GateStep`s of its run as `gates.ts` gives them; the fold maps them to `WaveGate`
 * - A change of `applyWaveEvent` or `WaveFold` raises `WAVE_FOLD.version` in `wave-store.ts`
 */
import { type AgentLaunch, type DecisionAsk, type PointsSummary, type State, type TaskRole, type ThinkingLevel, type Tier, type Timeout, type WaveDeclaration, type WaveGate, type WaveMerge, type WaveReason, type WaveReview, type WaveStage, type WaveUpdate } from "../answers.ts";
import type { GateStep } from "../task/gates.ts";
import { OUTPUT_LIMIT_REASON } from "../task/output-limits.ts";
import type { ContractChange } from "./contracts.ts";
import type { FactoryCard } from "../base/card.ts";
import type { Kept } from "../agents/metrics.ts";
import { closeSpan, isFinal, type Spent } from "../task/state.ts";
import { type StructuredBody, type TaskBody } from "../task/task-shape.ts";
import { outputTail } from "../base/util.ts";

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

/** Blocked by a failed gate proof of its base or a failed suite: a green target tip may cure it (`retryOnGreenTarget`). */
export const isBlockedByGates = (fold: Pick<WaveFold, "stage" | "reason">): boolean => fold.stage === "blocked" && fold.reason === "gates";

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

// DECISION GATE: Default wave thinking: factory constant, used when the wave declares none
/** The level of a wave whose declaration names none. */
export const DEFAULT_THINKING: ThinkingLevel = "medium";

/**
 * One review of a task of a wave (`review-each.ts`): `key`/`taskId` the task, `round` the task's round
 * judged, `tree` the worktree's tree it judged on `base` (the next review's diff starts there while the base stays),
 * `contracts` the hash of the contracts' text in its prompt (null: none), `change` the patch id of `tree` against
 * `base`: a later round with the same change takes an approval over unreviewed.
 */
export type WaveTaskReview = WaveReview & { key: string; taskId: string; tree: string; base: string; change: string; contracts: string | null };
/**
 * A rebase onto the target that conflicted (`wave-review.ts`): the wave builds again with the task `key`,
 * whose worktree holds the wave's branch `head` merged onto the target's tip `onto` with the markers left
 * (`wave-fixes.ts`). `files`: the conflicting paths.
 */
export type WaveConflict = { at: string; phase: "review" | "merge"; key: string; head: string; onto: string; files: string[] };

/** The owner-notes section an orchestrator's entry marked `owner` goes to: owner_changes, deviations, limits, follow_ups in turn. */
export type OwnerNoteSection = "can_do" | "differs" | "limits" | "open";
/** An entry of a wave's closing that the owner sees, uses or must decide. */
export type OwnerNote = { section: OwnerNoteSection; text: string };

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
  /**
   * The orchestrator ended a turn with `orchestration_done`. `goal`: the goal that turn was given. The string lists hold
   * every entry's text, owner and internal; `owner_notes` only the owner's (absent in an event written before it: none).
   */
  | { at: string; kind: "orchestrated"; summary: string; goal: string; deviations?: string[]; owner_changes?: string[]; breaking?: string[]; follow_ups?: string[]; limits?: string[]; owner_notes?: OwnerNote[] }
  /** The `GateStep`s of a suite (`review`, on `commit`) or a merge's gates. */
  | { at: string; kind: "gate"; phase: WaveGate["phase"]; steps: GateStep[]; commit?: string }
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
   * `message` (with `key`): a `tasks.message` to the pending task, its sender line in, queued until it starts;
   * `delivered` (with `key`): its first that many queued messages were handed to its session (`startWaveTasks`).
   */
  | ({ at: string; kind: "update"; key?: string; title?: string; request?: string; goal?: string; specifications?: string[]; after?: string[]; model?: Tier; message?: string; delivered?: number } & Partial<StructuredBody>)
  /** The supervisor's word to the wave's orchestrator (`waves.message`): an answer to its question, or unasked. */
  | { at: string; kind: "message"; text: string }
  /**
   * A turn of the orchestrator on the wave was given `count` messages it had not been told, `contracts` contract events
   * and the handoffs of the coders who finished `handoffs` (their task keys), `syncs` messages of the wave branch's syncs (absent: none).
   */
  | { at: string; kind: "told"; count: number; contracts?: number; handoffs?: string[]; syncs?: number }
  /** A turn of the orchestrator launched on `agent`, working on `turn` (absent: launched before turns were recorded); a rate-limit rerun is the same launch. */
  | { at: string; kind: "orchestrator_launch"; agent: AgentLaunch; turn?: OrchestratorTurn }
  /** The runner launches the pending task `key` with its spec as folded now; its `task` event follows (or a `stage` event). */
  | { at: string; kind: "launch"; key: string }
  | ({ kind: "conflict" } & WaveConflict)
  /**
   * The wave's reviewer told the supervisor `text` (`notify_supervisor`), while reviewing the task `taskId` (null: none);
   * with `to`: the coder of `taskId` handed `text` over to the done or cancelled task `to` (`factory_note`); `by` the
   * orchestrator: its `ask_supervisor`, passing on the question of `taskId`'s coder when not null; `ask` its structured
   * fields (`text` then holds them rendered), set only by the orchestrator; `by` retry: the factory retried the wave
   * blocked by gates on a green target tip.
   */
  | { at: string; kind: "note"; text: string; taskId: string | null; to?: string; by?: "orchestrator" | "plan" | "plan_failed" | "retry"; card?: FactoryCard; ask?: DecisionAsk }
  /** The orchestrator's ruling turn on the block of task `key` (null: on the wave's rejection) ended. */
  | { at: string; kind: "ruling"; key: string | null }
  /** A step of its runner ran into a limit (`timedOut`). */
  | ({ at: string; kind: "timeout" } & Timeout)
  /** The wave's runs and task facts, recorded once it reached a final stage (`recordWaveKept`). */
  | ({ at: string; kind: "kept" } & Kept);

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
  const isFailedSuite = before?.kind === "gate" && !before.steps.every(gateStepPassed);
  return stage === "blocked" && stageEvent.reason === "gates" && isFailedSuite;
}

/** A wave task's block its orchestrator rules on: its rounds used up (`max_rounds: <gates or review>`) or stopped at the output limit (`output limit`), its runner gone. */
export function isRoundsBlock(task: { state: State | null; reason: string | null; running: boolean; interrupted: boolean }): boolean {
  return task.state === "blocked" && (task.reason?.startsWith("max_rounds") === true || task.reason === OUTPUT_LIMIT_REASON) && !task.running && !task.interrupted;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** An event to append; `at` defaults to now. */
export type NewWaveEvent = DistributiveOmit<WaveEvent, "at"> & { at?: string };

export interface WaveFile {
  declaration: WaveDeclaration;
  events: WaveEvent[];
  fold: WaveFold;
}

/**
 * A wave's task as the log knows it: `started` and `sessionId` set by the `task` event that started it. `dropped`: never
 * started, and a later `tasks` event dropped it (it could never start, or `tasks.cancel` cancelled it pending); it counts as cancelled.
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
  started: boolean;
  sessionId: string | null;
  /** The id declared with its spec: the started task's id too. */
  id: string;
  dropped?: boolean;
  /** The runner launches it (a `launch` event), its `task` event has not come yet. */
  launching?: boolean;
  /** Messages sent it before it started, not yet delivered, oldest first; absent: none. */
  messages?: string[];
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
  /** Its last `kept` event; absent before it ended. */
  kept?: Kept;
}

/** An ended wave's fold with its kept record. */
export type EndedFold = WaveFold & { kept: Kept };

/** The wave's wall time by stage until `now`: the open span counts for its stage, for `blocked` when its runner died, for none once final. */
export function waveSpentUntil(fold: WaveFold, interrupted: boolean, now: string): Spent<WaveStage>["ms"] {
  return waveFinal(fold.stage) ? fold.spent.ms : closeSpan(fold.spent, interrupted ? "blocked" : fold.stage, now).ms;
}

/** A declared wave's state: `building` (`orchestrating` with a goal), `queued` with `after`. */
export function initialFold(declaration: WaveDeclaration): WaveFold {
  const after = declaration.after ?? [];
  const queued = after.length > 0;
  const stage: WaveStage = queued ? "queued" : firstStage(declaration);
  return { ...declaration, after: [...after], started: !queued, stage, reason: null, detail: null, tasks: [], reviews: [], gates: [], merge: null, points: null, updates: [], conflicts: [], taskReviews: [], fixes: 0, orchestration: null, reviewBegan: false, gatedCommit: null, spent: { since: declaration.createdAt, ms: {} }, timeouts: [] };
}

/** The stage a wave starts in: `orchestrating` when declared with a goal. */
function firstStage(declaration: WaveDeclaration): WaveStage {
  return declaration.goal === undefined ? "building" : "orchestrating";
}

/** Whether a gate step passed: exit 0, not killed. */
export function gateStepPassed(step: GateStep): boolean {
  return step.exitCode === 0 && !step.killed;
}

/** A `gate` event as the wave shows it: passed when every step passed, the output tail of the last step run. */
function waveGate(event: Extract<WaveEvent, { kind: "gate" }>): WaveGate {
  const { at, phase, steps } = event;
  const last = steps.at(-1);
  const flaky = steps.flatMap((step) => step.flaky ?? []);
  return {
    at,
    phase,
    passed: steps.every(gateStepPassed),
    wallMs: steps.reduce((sum, step) => sum + step.durationMs, 0),
    log: last === undefined ? null : outputTail(last.outputTail),
    ...(flaky.length === 0 ? {} : { flaky }),
  };
}

/** Applies one event to `fold` in place. */
export function applyWaveEvent(fold: WaveFold, declaration: WaveDeclaration, event: WaveEvent): void {
  switch (event.kind) {
    case "tasks":
      for (const key of event.dropped ?? []) {
        const task = fold.tasks.find((candidate) => candidate.key === key);
        if (task !== undefined && !task.started) task.dropped = true;
      }
      for (const spec of event.tasks) {
        // Validation keeps keys unique; a repeated key in a hand-edited log keeps its first declaration.
        if (fold.tasks.some((task) => task.key === spec.key)) continue;
        const { key, title, after, model, role, files, id, ...body } = spec;
        fold.tasks.push({ key, title, ...body, after: [...after], ...(model === undefined ? {} : { model }), ...(role === undefined ? {} : { role }), ...(files === undefined ? {} : { files }), started: false, sessionId: null, id });
      }
      if (event.by === "reviewer") fold.fixes += event.tasks.length;
      break;
    case "task": {
      const task = fold.tasks.find((candidate) => candidate.key === event.key);
      if (task) {
        task.started = true;
        task.sessionId = event.sessionId;
        delete task.launching;
      }
      break;
    }
    case "launch": {
      const task = fold.tasks.find((candidate) => candidate.key === event.key);
      if (task !== undefined && !task.started) task.launching = true;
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
      const gate = waveGate(event);
      fold.gates.push(gate);
      if (gate.phase === "review" && gate.passed && event.commit !== undefined) fold.gatedCommit = event.commit;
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
    case "kept": {
      const { kind: _kind, at: _at, ...kept } = event;
      fold.kept = kept;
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

/** What an orchestrator turn works on, recorded at its launch: orchestrating, a ruling, a relay, or a coder's question (`task`: its key). */
export type OrchestratorTurn = "orchestrating" | "ruling" | "relaying" | { task: string; question: string };

/** The turn recorded by the wave's latest orchestrator launch at or before `at`; null: none, or one launched without a turn. */
export function orchestratorTurnAt(events: readonly WaveEvent[], at: string): OrchestratorTurn | null {
  const time = Date.parse(at);
  const launch = events.findLast((event) => event.kind === "orchestrator_launch" && Date.parse(event.at) <= time);
  return launch?.kind === "orchestrator_launch" ? (launch.turn ?? null) : null;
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

type OrchestratorNote = { kind: "note"; taskId: string | null; by?: string };
const isOrchestratorQuestion = (entry: { kind: string }): boolean => entry.kind === "note" && (entry as OrchestratorNote).by === "orchestrator" && (entry as OrchestratorNote).taskId === null;

/** Whether a `message` event follows the event at `index`. */
export const isAnsweredAt = (events: readonly { kind: string }[], index: number): boolean => events.slice(index + 1).some((entry) => entry.kind === "message");

/** The index of the orchestrator's last own question that no `message` event follows; -1 when none. */
export function openOrchestratorQuestionIndex(events: readonly { kind: string }[]): number {
  const index = events.findLastIndex(isOrchestratorQuestion);
  return index === -1 || isAnsweredAt(events, index) ? -1 : index;
}

/**
 * Whether an orchestrating wave without a task waits on its orchestrator's open question (`waves.message` answers it):
 * its runner takes no turn and rests, and the wave is not interrupted.
 */
export function awaitsOrchestratorAnswer(fold: Pick<WaveFold, "stage" | "tasks">, events: readonly WaveEvent[]): boolean {
  return fold.stage === "orchestrating" && fold.tasks.length === 0 && openOrchestratorQuestionIndex(events) !== -1;
}

/** The contract changes no turn of the wave's orchestrator was told yet; never its own writes. */
export function untoldContractChanges(events: readonly WaveEvent[], waveId: string): Extract<WaveEvent, { kind: "contract" }>[] {
  const told = events.reduce((sum, event) => sum + (event.kind === "told" ? (event.contracts ?? 0) : 0), 0);
  const changes = events.filter(
    (event): event is Extract<WaveEvent, { kind: "contract" }> => event.kind === "contract" && event.orchestrator !== waveId,
  );
  return changes.slice(told);
}

/** The messages of `syncs` (the wave's, oldest first) no turn of its orchestrator was told yet; a silent sync (null) is never told. */
export function untoldSyncMessages(events: readonly WaveEvent[], syncs: readonly { message: string | null }[]): string[] {
  const told = events.reduce((sum, event) => sum + (event.kind === "told" ? (event.syncs ?? 0) : 0), 0);
  return syncs.flatMap(({ message }) => (message === null ? [] : [message])).slice(told);
}

/** A wave task's handoff (contract coder-handoffs): null when its report holds none and it is not `done`, or it is cancelled or not started. */
export type TaskHandoff = { key: string; title: string; handoff: string | null };

/** The handoffs of `tasks` no turn of the wave's orchestrator was told yet; never an absent one. */
export function untoldHandoffs(events: readonly WaveEvent[], tasks: readonly TaskHandoff[]): (TaskHandoff & { handoff: string })[] {
  const told = new Set(events.flatMap((event) => (event.kind === "told" ? (event.handoffs ?? []) : [])));
  return tasks.filter((task): task is TaskHandoff & { handoff: string } => task.handoff !== null && !told.has(task.key));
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
    // A delivery changes nothing of the task's spec: no update to show.
    if (event.delivered !== undefined) {
      task.messages = (task.messages ?? []).slice(event.delivered);
      return;
    }
    if (event.message !== undefined) {
      task.messages = [...(task.messages ?? []), event.message];
      fields.push("message");
    }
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
