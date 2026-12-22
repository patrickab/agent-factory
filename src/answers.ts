/**
 * `agent-factory/answers`: the answer types of `waves.list`, `brainstorm.get`, `plans.get`, `insights`, `workspaces.get`,
 * `workspaces.list` and `map.agentView` and every type and enumeration they reach, for clients such as gigachad-bot (contract `factory-answer-types`). Their one home: the
 * factory's modules import them from here.
 * - A closed set: it imports nothing, so a client type-checks it without Bun, node or Pi types (`answers.test.ts`)
 * - Sample answers: `agent-factory/answer-samples`
 * - Versions (contract `answer-version`): each answer carries `version` from `ANSWER_VERSIONS`; one without it counts as 1,
 *   and a removed or retyped key path raises it (`answer-shapes.json` holds the committed shapes)
 */
/** The current version of each published answer; a break of `brainstorm.get` raises `waves.list` too, which nests it. */
export const ANSWER_VERSIONS = { "waves.list": 1, "brainstorm.get": 1, "plans.get": 1, insights: 1, "workspaces.get": 1 } as const;
/** A brainstorm record's item as memory-store stores it: its record's fields beside these. */
export type BrainstormItem = { id: string; seq: number; at: string; by: string } & Record<string, unknown>;

// Tasks

/**
 * `waiting_answer`: the coder asked the supervisor (`factory-question`); the next message answers it. `reviewing`: a
 * task of a wave passed its gates and waits for the wave's reviewer (`review-each.ts`), whose
 * verdict comes as `/factory reviewed`.
 */
export type State = "running" | "waiting_answer" | "blocked" | "merging" | "done" | "cancelled" | "reviewing";
export type Severity = "blocker" | "major" | "minor";
export interface Settings {
  /** The branch the task's worktree starts from, is rebased onto and merges into. */
  branch: string;
  maxRounds: number;
  /** Output tokens of a task's agent since its last file change or report before it is told to report; absent or 0: off. */
  outputReportTokens?: number;
  /** Output tokens of a task's agent in one round before it is stopped with one handoff turn; absent or 0: off. */
  outputStopTokens?: number;
  /** "fast" on every task launched without a wave (reduced prompt, no gates in its rounds); absent on a wave's task. */
  lane?: "fast";
}
/** One agent launch as recorded: the tier picked, the model id that tier resolved to then, the thinking level passed. */
export interface AgentLaunch {
  tier: Tier;
  /** Provider/model id. */
  model: string;
  /** null: no `--thinking` passed, Pi's default. */
  thinking: ThinkingLevel | null;
}
export interface Finding {
  file: string;
  line: number | null;
  severity: Severity;
  text: string;
  /** The finding claims `file` is missing from the change or unchanged: checked by the factory against the change's paths. */
  unchanged?: true;
}
export const UI_CHECK_RESULTS = ["passed", "failed", "not_checked"] as const;
export type UiCheckResult = (typeof UI_CHECK_RESULTS)[number];
/** One check a reviewer ran (or could not run) in the task's running preview; it never rejects on its own. */
export interface UiCheck {
  /** What was exercised: a UI check the task's Tests name (its `proves`), or one the reviewer chose. */
  check: string;
  result: UiCheckResult;
  /** Absolute path of the screenshot of a failing check: present exactly when `result` is `failed`. */
  screenshot?: string;
  /** What was seen, or why it was not checked. */
  detail?: string;
}
/** A minor finding as stored (`TaskView.minors`, `WaveView.minors`): never starts a round, kept with its review's round. */
export interface MinorFinding {
  round: number;
  file: string;
  line: number | null;
  text: string;
  /** The key of the wave's task whose review found it; absent for a task's own view and the wave's own reviews. */
  task?: string;
}
export interface MergeData {
  ok: boolean;
  commit: string | null;
  error: string | null;
  depsSynced: boolean;
  /** A landing: how many files it changed, and whether `factory.yaml` was one of them; absent otherwise. */
  files?: number;
  config?: boolean;
}
/** A coder's note (`factory_note`); `task`: the wave task a handover goes to. */
export interface NoteData {
  kind: "handover" | "contract_change" | "risk" | "left";
  text: string;
  task?: string;
  /** `left` only: the id of the listed point the task does not fix. */
  point?: string;
}
/** Which system prompt a task's agent starts with; absent: coder. */
export const TASK_ROLES = ["coder", "documenter"] as const;
export type TaskRole = (typeof TASK_ROLES)[number];
/** The model tiers a project names; `roles` say which role runs on which. */
export const TIERS = ["mini", "small", "big", "huge"] as const;
export type Tier = (typeof TIERS)[number];
export const MODEL_ROLES = ["coder", "reviewer", "orchestrator", "scout", "architect"] as const;
export type ModelRole = (typeof MODEL_ROLES)[number];
export type TierModels = Record<Tier, string>;
export type Roles = { coder: Tier[] } & Record<Exclude<ModelRole, "coder">, Tier>;
/** Settings as stored or given: every key optional. */
export type StoredSettings = Partial<Omit<Settings, "models" | "branch" | "lane" | "thinking">> & { models?: Partial<TierModels>; roles?: Partial<Roles>; preview?: boolean; fixMinors?: boolean; workspaceIdleDays?: number };
/** Where a repository's stored settings come from: its `factory.yaml` as committed at the tip of its default branch. */
export type SettingsSource = { path: "factory.yaml"; branch: string; commit: string };
/** Tokens and cost (dollars) of model calls; `input` is uncached input tokens. */
export type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number };
/** A limit a step ran into: what timed out, after how long. */
export type Timeout = { what: string; ms: number };
export const FEEDBACK_KINDS = ["runtime", "context", "request", "contract", "tools", "environment", "communication"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export interface FeedbackEntry {
  kind: FeedbackKind;
  what: string;
  cost: string | null;
  suggestion: string | null;
  /** Null: the wave's own (its reviewer's fit pass). */
  task: string | null;
  wave: string | null;
  role: string;
}
export type ScoutState = "queued" | "running" | "done" | "failed" | "cancelled";
export const FINAL_SCOUT_STATES: readonly ScoutState[] = ["done", "failed", "cancelled"];
export const SLOT_NAMES = ["test", "gates"] as const;
export type SlotName = (typeof SLOT_NAMES)[number];
/** What a runner waits for: a test-slots queue or a pi-slot. */
export type SlotWait = SlotName | "pi-slot";
/** One way to decide an ask; exactly one option of an ask is `recommended: true`. */
export type DecisionOption = { label: string; implications: string; recommended?: boolean };
/** The structured fields of an ask to the supervisor. `default`: the label of the option taken when nobody answers. */
export type DecisionAsk = { question: string; problem: string; implications: string; options: DecisionOption[]; default?: string };

// Waves

export type WaveStage = "queued" | "orchestrating" | "building" | "reviewing" | "merging" | "merged" | "blocked" | "cancelled";
export type WaveReason = "conflict" | "gates" | "dirty" | "infra" | "review_failed" | "rejected";
/**
 * The settings `waves.start` got, stored with the wave. Its tasks start with `models` and `maxRounds` from them,
 * `branch` = the wave's branch. A declaration recorded with `squash` keeps the key; nothing reads it.
 */
export type WaveOverrides = Pick<StoredSettings, "models" | "roles" | "maxRounds">;
/** The thinking levels of a wave's orchestrator, lowest first. */
export const THINKING_LEVELS = ["low", "medium", "high"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];
/** A cross-repository dependency of a plan wave: the primary checkout of the other repository and the full sha it is provided at. */
export interface WaveDependency { repo: string; commit: string }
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
  /** The other repositories' commits its directories link under `.deps/`, fixed at declaration (absent: none). */
  dependencies?: WaveDependency[];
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
  /** The UI checks of the review; absent when it ran no UI review. */
  uiChecks?: UiCheck[];
  usage: Usage;
  wallMs: number;
};
/**
 * `flaky`: the failing test names (else the commands) of the steps that failed and then passed on their rerun; absent when none.
 */
export type WaveGate = { at: string; phase: "review" | "merge"; passed: boolean; wallMs: number; log: string | null; flaky?: string[] };
/**
 * The commit range that reached the target: the wave's one commit, `to`, with `ref`, the ref that keeps its task
 * commits, and `commits`, how many. A wave recorded before every wave landed as one commit has neither.
 */
export type WaveMerge = { at: string; from: string; to: string; ref?: string; commits?: number; subjects?: string[] } & Pick<MergeData, "files" | "config">;
/** One `update` event as `waves.get` shows it: the task's `key` (null: the wave's own) and the fields it changed. */
export type WaveUpdate = { at: string; key: string | null; fields: string[] };
/** A scout as a view row: `usage` its own calls (cost in dollars, unrounded; null: unknown), `context` the tokens its session holds now. */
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
  /** Where its wall time went (`waveTime` of `metrics.ts`), computed when read. */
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
/** Wall time in ms. Parallel tasks sum, so the parts may exceed `total` (from its first `building` to its end or now). */
export type WaveTime = { coding: number; gates: number; review: number; merge: number; waiting: number; total: number };
/** The counts of a merged wave's points (`points` event, `WaveFold.points`). */
export interface PointsSummary {
  /** The plan's minor points the wave's minors task did not leave: closed; 0 for a wave without one. */
  fixed: number;
  /** The plan's minor points the wave's minors task left (open, with `why`). */
  left: number;
  /** Every open point of the wave, the left ones included. */
  open: number;
  /** The open points of the plan's list after the wave's were appended. */
  planOpen: number;
}

// Plans

export interface PlanState {
  plan: string;
  planName: string;
  repo: string;
  branch: string;
  worktree: string;
  target: string;
  /** The repository whose brainstorm holds the plan record. */
  brainstormRepo: string;
  origin: string | null;
  stage: "open" | "landed" | "landing_failed";
  /** The last landing; kept until a later one replaces it. */
  landed: { target: string; commit: string; at: string } | null;
  /** The last failed landing; cleared by a landing. */
  landingFailure: { reason: string; at: string } | null;
  minorsWaves: string[];
}
export type SpecificationContracts = { specification: string; provides: string[]; consumes: string[] };
/**
 * A plan's own agents as clients see them: its architect and its scouts (caller kind `plan`), rows above the waves.
 * `usage`: `runsUsage` of its agents, cost in dollars; null: none known.
 */
export interface PlanView {
  plan: string;
  /** null before the architect's first turn. */
  architect: ArchitectView | null;
  usage: Usage | null;
  /** Its architect and its scouts, by `started`. */
  agents: AgentRow[];
}
/**
 * The plan's architect: its turns' sessions, cost in dollars. `usage` null: a turn that ran wrote no session file;
 * `time` (ms) null: an interrupted turn has none to end at.
 */
export interface ArchitectView {
  /** The `agent` of its log's last `launch` event; null before one. */
  agent: AgentLaunch | null;
  usage: Usage | null;
  context: number | null;
  /** Its turns' first-turn usages summed. */
  firstTurn: Usage | null;
  time: number | null;
  /** Oldest first. */
  turns: ArchitectTurnView[];
}
/** `specifications`: a done turn's contracts per specification, else empty. */
export type ArchitectTurnView = { id: string; at: string; origin: string | null; state: "running" | "done" | "failed" | "interrupted"; error: string | null; specifications: SpecificationContracts[] };
/** One brainstorm specification of the plan, as stored on its record; ids `specification-<n>`. */
export interface PlanSpecification {
  id: string;
  /** A conventional commit title. */
  title: string;
  /** The primary checkout of its repository. */
  repo: string;
  today: string[];
  requirements: string[];
  constraints: string[];
  /** Brainstorm ids; a specification of the same plan here means: its wave waits for that one. */
  from: string[];
}
/** What a plan's answers carry of its state besides the waves. */
export type PlanStageFields = Pick<PlanState, "stage" | "landed" | "landingFailure" | "minorsWaves">;
/** `waves`: the tags of the plan's waves that name the specification, oldest first. `cost`: the sum of their known costs (dollars), null when none is known. */
export type SpecificationState = { cost: number | null; waves: string[] };
export type WaveTaskState = { key: string; title: string; state: State | "pending"; commit: string | null; files: string[] };
export type WaveState = { id: string; tag: string; title: string; stage: WaveStage; specifications: string[]; cost: number | null; tasks: WaveTaskState[] };
/** The answer of `plans.get`. */
export type PlanAnswer = { version: number; plan: string; specifications: (PlanSpecification & SpecificationState)[]; waves: WaveState[]; unknown: Unknown[] } & PlanStageFields;

// Brainstorm

export const BRAINSTORM_RECORDS = ["idea", "question", "decision", "plan", "specification", "point", "feedback"] as const;
export type BrainstormRecordName = (typeof BRAINSTORM_RECORDS)[number];
export type BrainstormLog = { seq: number; items: BrainstormItem[] };
export type BrainstormLook = { repo: string; store: string; logs: Record<BrainstormRecordName, BrainstormLog> };
export type GraphNodeKind = BrainstormRecordName | "wave" | "task" | "agent";
export type GraphStatus = "parked" | "open" | "answered" | "decided" | "planned" | "building" | "landed" | "cancelled";
/** `input` the uncached input: the four never overlap. */
export type GraphTokens = { input: number; output: number; cacheWrite: number; cacheRead: number };
/** ISO times; `end` null while it runs or does not rest, never earlier than `start`. */
export type GraphSpan = { start: string; end: string | null };
/** A merged task's commit: git's short hash and its subject line. */
export type GraphCommit = { hash: string; title: string };
/** An agent node's launch (null while none is recorded), first-request cache share and its `contexts.get` handle. */
export type GraphAgent = { role: AgentRow["type"]; tier: string | null; model: string | null; thinking: string | null; cacheShare: number | null; handle: string; sessionIds: string[] };
/**
 * `state`: a wave's stage, a task's state, an agent's status; null for a brainstorm record.
 * `cost` (dollars, unrounded) and `tokens`: an agent's own; a plan's, wave's and task's those of the agents below it; null: unknown.
 * `needsOwnerCount` (roots only): nodes needing the owner in the root's subtree, the root included.
 * `span` (wave, task and agent nodes only): null while the wave or task has not started; an agent's is never null.
 * `commit` (task nodes only): present once the task's change merged.
 * `from` of an agent: the node it worked for; a plan's own agents list every wave of the plan's specifications (its
 * plan record while there is none). Agents of one first `from` are listed by `span.start`. An orchestrator's and a
 * reviewer's `title` is "".
 */
export type GraphNode = { kind: GraphNodeKind; id: string; title: string; state: string | null; status: GraphStatus; cost: number | null; tokens: GraphTokens | null; from: string[]; missing: string[]; needsOwner: boolean; needsOwnerCount?: number; agent?: GraphAgent; span?: GraphSpan | null; commit?: GraphCommit };
export type BrainstormGraph = { nodes: GraphNode[]; roots: string[] };

// Views

export type AgentType = ModelRole | TaskRole | "committer";

/** What opened a task's round. */
export const ROUND_TRIGGERS = ["start", "gates", "review", "protected", "message", "retry", "conflict", "tests", "map"] as const;
export type RoundTrigger = (typeof ROUND_TRIGGERS)[number];

/** Output tokens by kind. `reasoning`: as the provider reported it (`usage.reasoning`, 0 when absent); `toolArguments`: estimated; `text`: the rest of `total`, never below 0. */
export type OutputTokens = { total: number; reasoning: number; toolArguments: number; text: number };
/** Input tokens by kind, as reported; `uncached` is `Usage.input`. */
export type InputTokens = { total: number; cacheRead: number; cacheWrite: number; uncached: number };
/** One tool's calls by one agent: `outTokens` their arguments written, `inTokens` their results read, both estimated. */
export type ToolUse = { calls: number; outTokens: number; inTokens: number };
/** What an agent's session files give, summed over its sessions. */
export interface SessionFigures {
  output: OutputTokens;
  input: InputTokens;
  /** By tool name; a tool it never called is absent (its cells stay empty). */
  tools: Record<string, ToolUse>;
  /** Tool calls that failed or were refused; a bash command that ran and exited non-zero is a result, not a failure, and a probe is no failure. */
  failedCalls: number;
  /**
   * Failed results that only probed: a bash command that exited 1 printing nothing (a grep without a match), an `ls`/`cat`
   * of a missing path, a read of a missing file. Absent in tables kept before probes were counted.
   */
  probes?: number;
  /** Its model calls that are assistant messages (a `usage` entry of kind cache_warm is no turn). */
  turns: number;
  /** The most input tokens (input + cacheRead + cacheWrite) one of its requests sent: the largest context it reached. */
  peakContext: number;
  /**
   * ms it waited on another party, never on the model, summed: a `scout` call until its result, an `ask_supervisor` call
   * until the next user message, and a coder's or documenter's task time in `waiting_answer`.
   */
  waitingMs: number;
}
export interface CoderFigures {
  /** Output tokens of its calls before the first call that changes a file; its whole output when it changed none. null: no session. */
  outputBeforeFirstChange: number | null;
  /** Lines added plus removed by its merged change; null: not merged. */
  linesChanged: number | null;
  /** `linesChanged` per 1,000 output tokens; null when either is unknown or its output is 0. */
  linesPerThousandOutput: number | null;
  /** Every round after its first, with the trigger that opened it, oldest first. */
  rounds: { round: number; trigger: RoundTrigger }[];
}
export interface OrchestratorFigures {
  /** Its calls (output and input tokens of every kind) and the wave's time from its start to its first task's start; null while no task started. */
  beforeFirstTask: { output: number; input: number; ms: number } | null;
  /** The wave's tasks its `waves.add` calls added, and the most of them on one `after` chain (1: none waits for another; 0: none cut). */
  tasksCut: number;
  longestChain: number;
  /** Its relay turns (`orchestratorTurnAt` = "relaying"): those that made a `factory` or `contract_write` call, and those that made none. */
  relays: { changed: number; acknowledged: number };
}
export interface ReviewerFigures {
  /** Findings of every task and wave review, by severity. */
  findings: Record<Severity, number>;
  /** Task and wave reviews by verdict. */
  reviews: { approved: number; rejected: number; failed: number };
  /** Mean tokens (input of every kind plus output) of its reviews' `usage`; null without a review. */
  tokensPerReview: number | null;
  /** Blocker and major findings of rejected task reviews: how many, and how many of them name a file the task's next reviewed round changed (null when a reviewed tree is gone from git). */
  changeFindings: { total: number; ledToChange: number | null };
}
export interface ScoutFigures {
  /** Its tokens (input of every kind plus output) for its one report; null when it ended without a report or its usage is unknown. */
  tokensPerReport: number | null;
}
/** One agent of a wave. */
export interface WaveTableRow {
  role: AgentType;
  /** A task's title, a scout's concern, "orchestrator", "reviewer". */
  name: string;
  /** `AgentRun.id`, the `<type>:<id>` handle by which it is opened (`contexts.get`) or messaged. */
  id: string;
  /** Of its latest recorded launch; null without one. */
  tier: Tier | null;
  model: string | null;
  /** null: its session files are missing. */
  figures: SessionFigures | null;
  /** `AgentRun.time`. */
  wallMs: number | null;
  /** Dollars, unrounded; `AgentRun.usage.cost`, null: unknown. */
  cost: number | null;
  /** On a coder's and a documenter's row only; likewise each other role's on its own rows. */
  coder?: CoderFigures;
  orchestrator?: OrchestratorFigures;
  reviewer?: ReviewerFigures;
  scout?: ScoutFigures;
}
/** Rows of one role summed: `figures` summed (`peakContext` the largest), null when no row has figures; `wallMs` and `cost` as `sumKnown`. */
export interface RoleSum {
  count: number;
  figures: SessionFigures | null;
  wallMs: number | null;
  cost: number | null;
}
/** How the wave's time flowed between its tasks and agents. */
export interface WaveFlow {
  /** Task agents running, and tasks free to start, over the wave's building window: their time averages and peaks. null while no task started. */
  coders: { averageRunning: number; peakRunning: number; averageFree: number; peakFree: number } | null;
  /** The `after` chain with the most wall time, each task counted from when it became free to when it was done (or the window's end). `codingMs`: time in `running`; `notCodingMs`: the rest by state, `unstarted` for free but not yet started. null without a started task. */
  longestChain: { keys: string[]; ms: number; codingMs: number; notCodingMs: Partial<Record<State | "gates" | "unstarted", number>> } | null;
  /** ms of the wave's wall time in which no agent ran: no orchestrator turn, review, running task agent or running scout. */
  idleMs: number;
}
export interface WaveTable {
  wave: string;
  tag: string;
  plan: string;
  /** ISO: when it was computed; a final wave's is its kept one. */
  at: string;
  /** By `AgentRun.started`, oldest first. */
  rows: WaveTableRow[];
  byRole: Partial<Record<AgentType, RoleSum>>;
  flow: WaveFlow;
  /** The one note saying which figures are estimates (characters divided by the factory's chars-per-token). */
  estimated: string;
}
/** One agent, wherever it ran (contract `metrics`). */
export interface AgentRun {
  /** `<type>:<id>`, its `contexts.get` handle. */
  id: string;
  type: AgentType;
  /** The Pi session that caused it; null for a plan's own agents (architect, plan scouts). */
  origin: string | null;
  /** The plan store it ran for; null outside a plan. */
  plan: string | null;
  /** The wave's id; null outside a wave. */
  wave: string | null;
  /** The id of the task it belongs to (its coder or documenter, its scouts); null otherwise. */
  task: string | null;
  /** ISO, its first call. */
  started: string;
  /** ms at work; null: unknown. */
  time: number | null;
  /** Its own model calls; null: unknown (no session file). A session without a call is zero. */
  usage: Usage | null;
  /** The first-turn usages of its sessions summed; null without one. */
  firstTurn: Usage | null;
  active: boolean;
}
// Insights (contract insights-answer): dollars and ms, unrounded; null means unknown, never 0 for unknown.

/** Five-number summary of `n` known values; quartiles interpolated linearly between closest ranks (numpy's default). */
export type FiveNumbers = { min: number; q1: number; median: number; q3: number; max: number; n: number };
/** A task of the scope that left `pending`. `cost`: its own runs and its scouts', its reviews not counted; `rounds`: 0 without a coder or documenter row. */
export type InsightTask = { wave: string; key: string; title: string; durationMs: number | null; cost: number | null; rounds: number };
/** An agent row strictly above its role's `threshold` (Q3 + 1.5 × IQR within the scope); `agent`: its `<type>:<id>` handle. Never on cost. */
export type InsightOutlier = { metric: "wallMs" | "output"; agent: string; wave: string; tag: string; value: number; roleMedian: number; threshold: number };
/** One role's rows of the scope. `tokensByKind`: its rows' tokens by kind (`reasoning` is part of `output`); `cost` a separate total. */
export interface RoleInsight {
  agents: number;
  input: InputTokens;
  output: OutputTokens;
  cost: number | null;
  tokensByKind: { uncached: number; cacheRead: number; cacheWrite: number; output: number; reasoning: number };
  wallMs: { sum: number | null; median: number | null };
  turns: number;
  failedCalls: number;
  /** Its rows' `SessionFigures.probes` summed. */
  probes: number;
  box: { cost: FiveNumbers | null; wallMs: FiveNumbers | null; output: FiveNumbers | null };
  outliers: InsightOutlier[];
}
/** Every kind of part in an agent's first context. */
export const CONTEXT_PART_KINDS = ["systemPrompt", "brief", "map", "contracts", "other"] as const;
export type ContextPartKind = (typeof CONTEXT_PART_KINDS)[number];
export const GATE_KINDS = ["task", "merge", "plan", "landing", "proof"] as const;
export type GateKind = (typeof GATE_KINDS)[number];
export const PROVIDER_EVENT_KINDS = ["provider_error", "rate_limit", "overload", "retry", "stop_reason", "slow_response"] as const;
export type ProviderEventKind = (typeof PROVIDER_EVENT_KINDS)[number];
/** File counts of a repository's map by state. */
export type MapCoverage = { unexplored: number; stale: number; check: number; current: number };

/** ms and its share (0..1) of the whole it is part of; share null when that whole is 0. */
export type TimeShare = { ms: number; share: number | null };

/** Launch contexts of a role: chars summed over `launches`, `share` of their sum. */
export type LaunchComposition = { launches: number; chars: Record<ContextPartKind, number>; share: Record<ContextPartKind, number | null> };
/** Context cost of a role: tokens from its table rows with figures, `launch` from its agents' launch facts; null: no launch recorded in scope. */
export type RoleContext = {
  tokens: { uncached: number; cacheRead: number; output: number };
  medianPerAgent: { uncached: number; cacheRead: number; output: number } | null;
  cacheShare: number | null;
  launch: LaunchComposition | null;
};

/** A wave's wall time split so that every instant counts in exactly one part, in this precedence; parts sum to `wallMs`. */
export const RUNTIME_PARTS = ["landing", "gateRun", "orchestrating", "agents", "gateQueue", "reviewWait", "answerWait", "slotWait", "unaccounted"] as const;
export type RuntimePart = (typeof RUNTIME_PARTS)[number];
/** Summed over gate facts; parallel gates overlap, so not part of the partition. */
export type GateTime = { runs: number; queueMs: number; runMs: number };
export type RuntimeBreakdown = {
  wallMs: number;
  parts: Record<RuntimePart, TimeShare>;
  gates: Partial<Record<GateKind, GateTime>>;
  /** Gate step durations summed by step name, most ms first. */
  steps: { name: string; runs: number; ms: number }[];
};
/** `breakdown` null: the wave predates the run facts; `total`: the covered waves' breakdowns summed, null: none covered. */
export type RuntimeInsight = {
  waves: { wave: string; tag: string; breakdown: RuntimeBreakdown | null }[];
  total: RuntimeBreakdown | null;
};

/** Share of a role's summed tool input tokens (estimated: characters / CHARS_PER_TOKEN); most first. */
export type ToolInputShare = { tool: string; inTokens: number; share: number };

/** Rows of roles orchestrator, architect and scout against all rows of the scope; `firstTask`: ms from a wave's start to its first task's start. */
export type OrchestrationOverhead = {
  cost: number | null; costShare: number | null; output: number; outputShare: number | null;
  firstTask: { median: number | null; waves: { wave: string; tag: string; ms: number | null }[] };
};

/** Sum of a wave's rows' known wallMs over its wall time; `coders*` from the table's flow. */
export type WaveParallelism = { wave: string; tag: string; agentMs: number | null; wallMs: number; effective: number | null; codersAverage: number | null; codersPeak: number | null };
export type ParallelismInsight = { waves: WaveParallelism[]; box: FiveNumbers | null };

/** Failed calls of a tool, from the tool-failure logs; probes (`SessionFigures.probes`) are no failures. */
export type ToolFailures = { tool: string; failures: number; byRole: Partial<Record<AgentType, number>> };
/** Probes of a tool, from the tool-failure logs. */
export type ToolProbes = { tool: string; probes: number; byRole: Partial<Record<AgentType, number>> };

/** waitingMs over wallMs of a role's rows with both known; `top`: the 3 rows of highest share, highest first. */
export type RoleWaiting = { waitingMs: number; wallMs: number; share: number | null; top: { agent: string; name: string; wave: string; tag: string; waitingMs: number; share: number }[] };

export type ErrorRow = { at: string; agent: string; role: AgentType; wave: string | null; model: string | null; provider: string | null; kind: ProviderEventKind; message: string; latencyMs: number | null };
/** Provider events in scope, oldest first; `incidents` count events of kind stop_reason or slow_response, `byProvider` them per provider ("unknown" for null). */
export type ErrorLog = {
  rows: ErrorRow[];
  byKind: Partial<Record<ProviderEventKind, number>>;
  incidents: number;
  byProvider: Record<string, number>;
};

/** A specification's inputs against its outcome; `inputs` null: its plan has no spec inputs recorded, `durationMs` null while a wave runs. */
export type SpecificationOutcome = {
  plan: string; id: string;
  inputs: { at: string; requirements: number; textChars: number; estimate: string | null; repo: { sourceFiles: number; sourceChars: number; map: MapCoverage } } | null;
  waves: number; tasks: number; rounds: number;
  cost: number | null;
  durationMs: number | null;
};
/** One run of a wave on its timeline: ms since the wave began; `endMs` null when its time at work is unknown. */
export type InsightLane = { agent: string; role: AgentType; name: string; startMs: number; endMs: number | null };
/** One landed plan's waves in scope, per done task; every per-task figure is null at 0 done tasks. */
export type TrendPoint = { plan: string; landedAt: string; tasks: number; costPerTask: number | null; durationPerTask: number | null; cacheShare: number | null; roundsPerTask: number | null };
/** The `insights` answer: every final wave's kept figures (`all`), or one wave's (`wave`). `lanes` only for a wave, `trend` only for all. */
export interface Insights {
  version: number;
  scope: { kind: "all" } | { kind: "wave"; wave: string; tag: string; plan: string };
  /** ISO, when computed. */
  at: string;
  waves: number;
  /** The note on which figures are estimates. */
  estimated: string;
  /** `cacheShare`: cache reads over all input tokens of every row, 0..1; null without input tokens. */
  totals: { cost: number | null; wallMs: number | null; tasks: number; cacheShare: number | null };
  tasks: InsightTask[];
  roles: Partial<Record<AgentType, RoleInsight>>;
  taskBox: { durationMs: FiveNumbers | null; cost: FiveNumbers | null };
  lanes: InsightLane[] | null;
  trend: TrendPoint[] | null;
  /** The scope's wave ids recorded from their declaration (`covered`) and those that predate the run facts. */
  facts: { covered: string[]; uncovered: string[] };
  context: Partial<Record<AgentType, RoleContext>>;
  runtime: RuntimeInsight;
  toolInput: Partial<Record<AgentType, ToolInputShare[]>>;
  overhead: OrchestrationOverhead;
  parallelism: ParallelismInsight;
  /** Most failures first; null: no tool-failure log covers the scope. */
  failures: ToolFailures[] | null;
  /** Most probes first; null: no tool-failure log covers the scope. */
  probes: ToolProbes[] | null;
  waiting: Partial<Record<AgentType, RoleWaiting>>;
  /** null: no wave of the scope is covered. */
  errors: ErrorLog | null;
  /** null in a wave scope. */
  specifications: SpecificationOutcome[] | null;
}
/** Data a derivation could not know; `why`: one line. */
export interface Unknown {
  kind: "wave" | "agent";
  id: string;
  why: string;
}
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
  /** The Pi session ids of all its sessions (`findSession`), oldest first: an orchestrator, reviewer and coder have one, an architect one per turn, a scout one; empty when none is known. */
  sessionIds: string[];
  /** Its state in its type's own words. */
  status: string;
  name: string;
  /** What it does now, or what it is for. One line. */
  description: string;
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
/** The answer of `brainstorm.get` and the `brainstorm` of `waves.list`: the brainstorm's logs and its relation graph. */
export type BrainstormAnswer = BrainstormLook & { version: number; graph: BrainstormGraph };
/** The answer of `waves.list`; `brainstorm` is null without a brainstorm session's `origin`. */
/** `workspaces`: the open workspaces of the listing's repository, every open one without a repository. */
export type WavesListAnswer = { version: number; waves: WaveView[]; orchestrators: OrchestratorView[]; plans: PlanView[]; tree: FactoryTree; agents: AgentTable; brainstorm: BrainstormAnswer | null; workspaces: WorkspaceView[] };
export type TreeRowKind = "architect" | "plan" | "wave" | "finished" | "orchestrator" | "reviewer" | "task" | "scout" | "why" | "brainstorm" | "brainstorm-item" | "workspace";
/** The type column: an agent's role, or the stage of a row that is no single agent. */
export type TreeRowType = AgentType | "plan" | "wave";
export type TreeMark = "working" | "done" | "cancelled" | "attention" | "question" | "waiting";
/** `<done>/<total> tasks` or `<done>/<total> specifications`. */
export type TreeCount = { done: number; total: number; of: "tasks" | "specifications" };
export const PLAN_MAP_KEYS = ["pagesDelivered", "pagesCurrent", "pagesCited", "confirms", "replacements", "refusedWrites"] as const;
/** A plan's map numbers, summed over its stores' map reports. */
export type PlanMap = Record<(typeof PLAN_MAP_KEYS)[number], number>;
export interface TreeRow {
  /** Unique in the tree and the same at every read, starting with its group: a surface keys its open state on it. */
  id: string;
  kind: TreeRowKind;
  mark: TreeMark | null;
  /** ms. */
  time: number | null;
  /** Output tokens of all the agent's own calls, every round; null on a row that is no single agent. */
  context: number | null;
  tier: Tier | null;
  /** On a row that is no single agent: shown where context and tier are. null on an agent's row. */
  count: TreeCount | null;
  type: TreeRowType | null;
  name: string;
  /** The conventional `type(scope)` prefix of the row's title, with `!`; "" without one. */
  prefix: string;
  /** On a titled row (wave, task): the title's text after `prefix`. */
  description: string;
  /** What moves a wave of `now` now, or why it waits; "" on every other row. */
  step: string;
  /** Shown after the description, in order; the first to give way to the width. */
  facts: string[];
  /** Dollars, unrounded. */
  cost: number | null;
  /** One or two words; empty: none. */
  status: string;
  /** Open by default; without meaning for a row with no rows. */
  open: boolean;
  /** What a click opens: the task's id for `task`, the plan's store for `architect`, the wave's id for the others. */
  detail: { kind: "task" | "orchestrator" | "reviewer" | "architect"; id: string } | null;
  /** On a plan row whose stores have a map report; null elsewhere. */
  map: PlanMap | null;
  rows: TreeRow[];
}
export interface TreeHeader {
  /** Agents at work now. */
  active: number;
  /** Dollars, unrounded: the session's total (`sessionRuns`); null: none known. */
  cost: number | null;
  /** Over the done tasks of the newest `RECENT_PLANS` ended plans. */
  perTask: PerTask;
}
export interface FactoryTree {
  header: TreeHeader;
  now: TreeRow[];
  plans: TreeRow[];
  history: TreeRow[];
  /** What the tree's numbers could not know; empty when all is known. */
  unknown: Unknown[];
}
export interface AgentTable {
  /** The agents of `window` (`agentTable`), by `started`, oldest first. */
  rows: AgentRow[];
  window: Window;
  /** `byType` over `rows`: one per type, in the order of the type's first row. */
  foot: TypeTotal[];
  /** `byType` over the session's runs (`sessionRuns`): their costs sum to `TreeHeader.cost`. */
  totals: TypeTotal[];
}
export type TypeTotal = { type: AgentType; count: number; cost: number | null; time: number | null };
/** Which plans the per-task numbers span: `all` and `listed` every plan given (`listed`: a listing's window of `ms`), `plans` the newest `n`. */
export type Window = { kind: "all" } | { kind: "listed"; ms: number } | { kind: "plans"; n: number };
/**
 * Per done task of the window's plans, each over the same tasks: `cost` and `time` the means of the tasks' own,
 * `allInCost` the plans' whole cost, `throughput` the plans' durations; null without a done task or with an unknown member.
 */
export interface PerTask {
  window: Window;
  plans: number;
  tasks: number;
  cost: number | null;
  allInCost: number | null;
  time: number | null;
  throughput: number | null;
}

// Workspaces (contract `workspaces`): a long-lived worktree an outside agent works in, landed through the factory.

export type WorkspaceState = "open" | "conflict" | "landing" | "reviewing" | "landed" | "released";
/** The answer of `workspaces.get`, versioned as `workspaces.get` in `ANSWER_VERSIONS` though it carries no `version`. */
export type WorkspaceView = {
  /** Opaque, stable, unique per machine. */
  id: string;
  /** The repository's name as `repos.list` knows it. */
  repo: string;
  title: string;
  /** The opaque caller handle given at open (e.g. a thread id); the factory never interprets it. */
  owner: string | null;
  branch: string;
  /** The branch it forked from and lands on: the repository's default branch. */
  target: string;
  /** The absolute worktree path the outside agent works in; null once released. */
  path: string | null;
  state: WorkspaceState;
  /** The commit of `target` last merged in. */
  base: string;
  /** Commits on `target` not yet merged in. */
  behind: number;
  /** Set while the worktree holds conflict markers from a sync, or the branch's commits conflict with `target`. */
  conflict: { files: string[]; target: string } | null;
  /** `failed`: any other refusal (a git operation in progress, the primary checkout's files collide); `detail` says what and the way out. */
  lastLand: { ok: true; commit: string } | { ok: false; reason: "conflict" | "gates" | "empty" | "moved" | "failed"; detail: string } | null;
  review: { state: "running" } | { state: "done"; verdict: "approve" | "changes"; findings: string[] } | null;
  createdAt: string;
  /** Moves on every `workspaces.*` call naming the workspace. */
  lastActiveAt: string;
  /** The idle expiry. */
  releasesAt: string | null;
  /** Dollars of the agents the workspace caused (commit-message writer, reviewer). */
  cost: number;
};
/** The answer of `workspaces.list`: released workspaces excluded; `version` is `workspaces.get`'s. */
export type WorkspacesListAnswer = { version: number; workspaces: WorkspaceView[] };
/** The answer of `workspaces.sync`; `reinstalled`: the package directories reinstalled. */
export type WorkspaceSync = { merged: number; base: string; conflict: WorkspaceView["conflict"]; reinstalled: string[] };

// Map views (`map.agentView`): what an agent sees of a repository's map; tokens are characters / 4, rounded up.

/** `orchestrator` stands for the orchestrator and the architect, `coder` for every role launched on a task's paths. */
export const MAP_VIEW_ROLES = ["orchestrator", "coder"] as const;
export type MapViewRole = (typeof MAP_VIEW_ROLES)[number];
/** `always`: in every launch context of the role; `on-demand`: in a launch whose goal or task names the directory. */
export type MapPartKind = "always" | "on-demand";
/** One part as the launch context renders it; `path` the directory of an on-demand part, `""` the root and every always part. */
export type MapViewPart = { name: string; path: string; kind: MapPartKind; chars: number; tokens: number; text: string };
/** `note` only when the map cannot be read: then `parts` is empty. */
export interface MapAgentView {
  repo: string;
  role: MapViewRole;
  parts: MapViewPart[];
  alwaysTokens: number;
  onDemandTokens: number;
  totalTokens: number;
  note?: string;
}
