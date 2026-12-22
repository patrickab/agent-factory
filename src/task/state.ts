/**
 * Factory task state, without Pi, git or I/O.
 *
 * - Provides the entry shapes the extension writes (`factory-task`, `-round`, `-gate`, `-review`, `-merge-intent`,
 *   `-merge`, `-state`, `-commit-message`, `-question`)
 * - Provides the reducer that rebuilds a task from those entries (`rebuild`), the same one that tracks it live (`applyEntry`)
 * - Provides the round budget, the `/factory start` payload check and the feedback texts the coder reads
 * - Feedback texts are as short as what the coder must act on (thread coders pay per token): the recorded entries
 *   keep the full detail, and a shortened text names where to find it
 */
import type { StaleReason } from "memory-store/repo-map";
import type { CommitMessage } from "./commitmsg.ts";
import type { MapGaps } from "./map-gaps.ts";
import type { AgentLaunch, DecisionAsk, Finding, MergeData, MinorFinding, NoteData, RoundTrigger, Settings, State, TaskRole, Timeout, UiCheck, Usage } from "../answers.ts";
import type { CommandResult } from "../base/run.ts";
import type { GateStep, TestSelection } from "./gates.ts";

/** `factoryTurn`: resting, but the next step is the factory's (a watcher does not count it as rest). */
const STATES: Record<State, { rests: boolean; factoryTurn?: true; final?: true }> = {
  running: { rests: false },
  waiting_answer: { rests: true },
  blocked: { rests: true },
  merging: { rests: false },
  done: { rests: true, final: true },
  cancelled: { rests: true, final: true },
  reviewing: { rests: true, factoryTurn: true },
};
export const isResting = (state: State): boolean => STATES[state].rests;
export const isFactoryTurn = (state: State): boolean => STATES[state].factoryTurn === true;
export const isFinal = (state: State): boolean => STATES[state].final === true;
export type GatePhase = "gates" | "merge_gates" | "after_merge";
export type Trigger = RoundTrigger;
export type ReviewStatus = "ok" | "malformed" | "aborted" | "failed" | "no_diff";

/** A task's launches, written once by `launchTask`: they do not change between rounds. */
export interface TaskAgents {
  coder: AgentLaunch;
}

export interface StartPayload {
  request: string;
  title: string;
  settings: Settings;
  agents: TaskAgents;
  /** Only in the payload, never recorded: a wave task's contracts part, before the map in the coder's first message. */
  prefix?: string;
  /** Only in the payload: the wave task's files, whose directories the coder's first message maps. */
  files?: string[];
  /** The commit the task's change is taken against, when not HEAD at start (a conflict task's target tip). */
  baseSha?: string;
  /** Only in the payload: the memory-store plan the coder's map uses are recorded in; none for a standalone task. */
  plan?: string;
  /** Only in the payload: the task's role, default coder. */
  role?: TaskRole;
}

export interface Task extends StartPayload {
  /** The task's own branch, checked out in its worktree. */
  branch: string;
  /** `settings.branch`: what the task branch is rebased onto and merges into. */
  mainBranch: string;
  /** The payload's `baseSha`, else HEAD at start. */
  baseSha: string;
  /** `git status --porcelain` entries of the repository's main checkout at start; absent in a task started before it was recorded. */
  mainCheckoutStatus?: string[];
}

export interface RoundData {
  round: number;
  trigger: Trigger;
}

/** A gate step of a round (`gates`), a merge (`merge_gates`) or an `after_merge` hook, as the session stores it. */
export type GateData = GateStep & { round: number; phase: GatePhase };

export function minorFindings(round: number, findings: readonly Finding[]): MinorFinding[] {
  return findings.filter((finding) => finding.severity === "minor").map(({ file, line, text }) => ({ round, file, line, text }));
}

export interface ReviewData {
  round: number;
  status: ReviewStatus;
  approved: boolean;
  findings: Finding[];
  /** The review's UI checks; absent when it ran no UI review. */
  uiChecks?: UiCheck[];
  model: string | null;
  sessionFile: string | null;
  usage: Usage;
  wallMs: number;
}

/**
 * Written right before the step of a merge that cannot be undone, so a session that dies during it can tell on resume
 * whether the merge landed: `commit` is the commit the main branch moves to, `before` where it was.
 */
export interface MergeIntentData {
  commit: string;
  before: string;
}

/** What the coder asked the supervisor with `factory_ask_supervisor`. */
export interface QuestionData {
  /** The free text, or the structured ask rendered (`renderDecisionAsk`). */
  text: string;
  /** The structured ask; absent for a free-text one. */
  ask?: DecisionAsk;
}

export interface StateData {
  state: State;
  round: number;
  reason: string;
}

/**
 * Wall time by key of the closed spans (ms); `since`: when the open span began. Computed while folding, never stored.
 * A task's gate time moves from the state it ran in to `gates`.
 */
export type Spent<K extends string> = { since: string; ms: Partial<Record<K, number>> };

/** Closes the open span at `at` and counts it for `key`. */
export function closeSpan<K extends string>(spent: Spent<K>, key: K, at: string): Spent<K> {
  return { since: at, ms: { ...spent.ms, [key]: (spent.ms[key] ?? 0) + Date.parse(at) - Date.parse(spent.since) } };
}

/** A task's wall time by state until `now`: the open span counts for its state, for `blocked` when its runner died, for none once final. */
export function spentUntil(snapshot: Snapshot, interrupted: boolean, now: string): Spent<State | "gates">["ms"] {
  return isFinal(snapshot.state) ? snapshot.spent.ms : closeSpan(snapshot.spent, interrupted ? "blocked" : snapshot.state, now).ms;
}

/** The shape of `Snapshot` in a cached session summary (`cache/sessions`): a cache of another version is read again. Raise it with every change of Snapshot or of the summary. */
export const SNAPSHOT_VERSION = 11;

/** What the extension knows about its task: rebuilt from the session's entries, updated with every entry it writes. */
export interface Snapshot {
  task: Task;
  state: State;
  round: number;
  /**
   * First round of the current run charged against `maxRounds`. `start`, `message` and `retry` each open a run with a
   * fresh budget, so does a `conflict` round opened on a task at rest (in place of the `message` or `retry` round). A
   * conflict round is never charged: the conflict came from work merged first, not from the task's code.
   */
  runFirstRound: number;
  /** The conflict rounds in a row up to the current round; at `CONFLICT_TASKS` the next conflict blocks the task. */
  conflictRounds: number;
  reason: string;
  /** The timestamp of the last `factory-state` entry, null before one. */
  at: string | null;
  /** Written by a merge that has not recorded its `factory-merge` entry yet. */
  mergeIntent: MergeIntentData | null;
  /** Why the current round failed: its failed gate (`<argv> (exit N)` and output tail) or failed merge; a new round clears it. */
  failure: string | null;
  /** The last review, null before one. */
  review: Pick<ReviewData, "round" | "status" | "approved" | "findings"> | null;
  /** The minor findings of every review, oldest first. */
  minors: MinorFinding[];
  /** The `flaky` names of the gate records, in order, each once. */
  flaky: string[];
  /** The selection of the latest gate step that printed one (`GateStep.selection`). */
  testSelection?: TestSelection;
  /** The commit the last successful merge landed for the task (`MergeData.commit`). */
  mergedCommit: string | null;
  /** The last successful merge's `MergeData.files` and `MergeData.config`. */
  mergedFiles?: number;
  mergedConfig?: boolean;
  /** What the last landing's push did (`factory-push`). */
  push?: string;
  /** The coder's commit message for the next merge (`factory-commit-message`), null when the task title is used; a successful merge clears it. */
  commitMessage: CommitMessage | null;
  /** The coder's open question while the task is `waiting_answer`, else absent. */
  question?: string;
  /** The structured fields of that question, absent for a free-text one; cleared with `question`. */
  ask?: DecisionAsk;
  /** The wall time spent so far (`Spent`). */
  spent: Spent<State | "gates">;
  /** The coder's notes (`factory_note`), oldest first; absent before the first. */
  notes?: NoteData[];
  /** The limits its steps ran into (`factory-timeout`), oldest first; absent before the first. */
  timeouts?: Timeout[];
  /** Set once a round of the task had trigger `map`: its map gaps are asked for once. */
  mapReturned?: true;
}

export const FEEDBACK_TYPE = "factory-feedback";
/** The `custom_message` that asks the coder for the commit message once the last round passed. */
export const COMMIT_ASK_TYPE = "factory-commit-ask";
/** The prompt of `/factory retry`. */
export const RETRY_PROMPT = "Continue the task. If a problem was reported above, fix it. Then stop.";
const MERGE_FAILED_PROMPT_START = "The merge of the task failed: ";
export const OUTPUT_TAIL_CHARS = 4000;

/** The data of each `custom` entry the extension writes, by its `customType`. */
export interface EntryData {
  "factory-task": Task;
  "factory-round": RoundData;
  "factory-gate": GateData;
  "factory-review": ReviewData;
  "factory-merge-intent": MergeIntentData;
  "factory-merge": MergeData;
  "factory-state": StateData;
  "factory-commit-message": CommitMessage;
  "factory-question": QuestionData;
  "factory-timeout": Timeout;
  "factory-note": NoteData;
  /** A lone task's landing: what the push of its target did (`land-hook.ts` `PushOutcome.line`). */
  "factory-push": { line: string };
}

export type EntryType = keyof EntryData;

export interface CustomEntry<K extends EntryType> {
  type: "custom";
  customType: K;
  data: EntryData[K];
}

export type EntryDraft = { [K in EntryType]: CustomEntry<K> }[EntryType];

export interface FeedbackDraft {
  type: "custom_message";
  customType: typeof FEEDBACK_TYPE;
  content: string;
  display: true;
  details: { round: number; trigger: Trigger };
}

export interface CommitAskDraft {
  type: "custom_message";
  customType: typeof COMMIT_ASK_TYPE;
  content: string;
  display: true;
  details: { round: number };
}

export type Draft = EntryDraft | FeedbackDraft | CommitAskDraft;

const RUN_TRIGGERS: readonly RoundTrigger[] = ["start", "message", "retry"];

type Reducer<K extends EntryType> = (snapshot: Snapshot | undefined, data: EntryData[K], at: string) => Snapshot | undefined;

/** A failed gate as `<argv> (exit N)` and its output tail; null for a passed one. */
function failedGateText(gate: GateData): string | null {
  if (gate.exitCode === 0 && !gate.killed) return null;
  const tail = gate.outputTail.trimEnd();
  return `${gate.argv.join(" ")} (${gate.killed ? "killed" : `exit ${String(gate.exitCode)}`})${tail === "" ? "" : `\n${tail}`}`;
}

const REDUCERS: { [K in EntryType]: Reducer<K> } = {
  "factory-task": (_snapshot, task, at) => ({ task, state: "running", round: 0, runFirstRound: 1, conflictRounds: 0, reason: "", at: null, mergeIntent: null, failure: null, review: null, minors: [], flaky: [], mergedCommit: null, commitMessage: null, spent: { since: at, ms: {} } }),
  "factory-round": (snapshot, { round, trigger }) => {
    if (!snapshot) return undefined;
    const isConflict = trigger === "conflict";
    const opensRun = RUN_TRIGGERS.includes(trigger) || (isConflict && snapshot.state !== "running" && snapshot.state !== "merging");
    const runFirstRound = opensRun ? round : snapshot.runFirstRound;
    const mapReturned = trigger === "map" ? { mapReturned: true as const } : {};
    return { ...snapshot, round, runFirstRound: isConflict ? runFirstRound + 1 : runFirstRound, conflictRounds: isConflict ? snapshot.conflictRounds + 1 : 0, failure: null, ...mapReturned };
  },
  "factory-gate": (snapshot, gate) => {
    if (!snapshot) return undefined;
    const { since, ms } = snapshot.spent;
    const spent = { since, ms: { ...ms, [snapshot.state]: (ms[snapshot.state] ?? 0) - gate.durationMs, gates: (ms.gates ?? 0) + gate.durationMs } };
    const testSelection = gate.selection ?? snapshot.testSelection;
    return { ...snapshot, failure: failedGateText(gate) ?? snapshot.failure, flaky: [...new Set([...snapshot.flaky, ...(gate.flaky ?? [])])], spent, ...(testSelection ? { testSelection } : {}) };
  },
  "factory-review": (snapshot, { round, status, approved, findings }) =>
    snapshot && { ...snapshot, review: { round, status, approved, findings }, minors: [...snapshot.minors, ...minorFindings(round, findings)] },
  "factory-merge-intent": (snapshot, mergeIntent) => snapshot && { ...snapshot, mergeIntent },
  "factory-merge": (snapshot, { ok, error, commit, files, config }) =>
    snapshot && {
      ...snapshot,
      mergeIntent: null,
      failure: ok ? null : (snapshot.failure ?? error),
      mergedCommit: ok && commit ? commit : snapshot.mergedCommit,
      // A message is the merge's own: a follow-up run on the done task gets asked for a new one.
      commitMessage: ok ? null : snapshot.commitMessage,
      ...(ok ? { mergedFiles: files, mergedConfig: config } : {}),
    },
  "factory-state": (snapshot, { state, round, reason }, at) =>
    snapshot && { ...snapshot, state, round, reason, at, mergeIntent: null, question: state === "waiting_answer" ? snapshot.question : undefined, ask: state === "waiting_answer" ? snapshot.ask : undefined, spent: closeSpan(snapshot.spent, snapshot.state, at) },
  "factory-commit-message": (snapshot, commitMessage) => snapshot && { ...snapshot, commitMessage },
  "factory-question": (snapshot, { text, ask }) => snapshot && { ...snapshot, question: text, ask },
  "factory-note": (snapshot, note) => snapshot && { ...snapshot, notes: [...(snapshot.notes ?? []), note] },
  "factory-push": (snapshot, { line }) => snapshot && { ...snapshot, push: line },
  "factory-timeout": (snapshot, timeout) => snapshot && { ...snapshot, timeouts: [...(snapshot.timeouts ?? []), timeout] },
};

export function isEntryType(value: string): value is EntryType {
  return Object.hasOwn(REDUCERS, value);
}

export function applyEntry<K extends EntryType>(snapshot: Snapshot | undefined, customType: K, data: EntryData[K], at = new Date().toISOString()): Snapshot | undefined {
  const reduce: Reducer<K> = REDUCERS[customType];
  return reduce(snapshot, data, at);
}

/** The task of a session branch, or undefined when the branch holds no `factory-task` entry. Unknown `factory-*` entries are skipped. */
export function rebuild(entries: Iterable<{ type?: unknown }>): Snapshot | undefined {
  let snapshot: Snapshot | undefined;
  for (const entry of entries) {
    if (entry.type !== "custom") continue;
    const { customType, data, timestamp } = entry as { customType?: unknown; data?: unknown; timestamp?: string };
    if (typeof customType === "string" && isEntryType(customType)) snapshot = applyEntry(snapshot, customType, data as EntryData[EntryType], timestamp ?? "");
  }
  return snapshot;
}

/** The prompt of `/factory retry` after a failed merge: no message the coder saw holds the merge's error. */
export function mergeFailedPrompt(error: string): string {
  return `${MERGE_FAILED_PROMPT_START}${error}\nFix the cause, then stop.`;
}

/** The text parts of a message's content (a string, or parts of which only `text` ones count), joined by newlines. */
export function messageText(message: { content?: unknown }): string {
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return "";
  return message.content.flatMap((part) => (part?.type === "text" && typeof part.text === "string" ? [part.text] : [])).join("\n");
}

/** A user message the plugin sent itself: a `/factory` command or the prompt of `/factory retry`. */
export function isFactoryPrompt(text: string): boolean {
  return text.trimStart().startsWith("/factory") || text === RETRY_PROMPT || text.startsWith(MERGE_FAILED_PROMPT_START);
}

/**
 * The user's messages to the task of a session branch after its request, in order: the user `message` entries after
 * the `factory-task` entry but the first (the request `/factory start` sends), `/factory` commands and the prompts of
 * `/factory retry`. Feedback is a `custom_message` entry and never one of them.
 */
export function followUpMessages(entries: Iterable<{ type: string }>): string[] {
  let messages: string[] | undefined;
  let requestSeen = false;
  for (const entry of entries) {
    const { customType, message } = entry as { customType?: unknown; message?: { role?: unknown; content?: unknown } };
    if (entry.type === "custom" && customType === "factory-task") {
      messages = [];
      requestSeen = false;
    }
    if (!messages || entry.type !== "message" || message?.role !== "user") continue;
    const text = messageText(message);
    if (!requestSeen) {
      requestSeen = true;
      continue;
    }
    if (isFactoryPrompt(text)) continue;
    messages.push(text);
  }
  return messages ?? [];
}

export function roundsUsed(snapshot: Snapshot): number {
  return snapshot.round - snapshot.runFirstRound + 1;
}

export function customDraft<K extends EntryType>(customType: K, data: EntryData[K]): CustomEntry<K> {
  return { type: "custom", customType, data };
}

export function stateDraft(state: State, round: number, reason: string): CustomEntry<"factory-state"> {
  return customDraft("factory-state", { state, round, reason });
}

export function feedbackDraft(round: number, trigger: Trigger, content: string): FeedbackDraft {
  return { type: "custom_message", customType: FEEDBACK_TYPE, content, display: true, details: { round, trigger } };
}

/** How many conflict rounds in a row a task gets, and conflict tasks (`conflict-<n>`) a wave; the next conflict blocks it. */
export const CONFLICT_TASKS = 2;

/** Exit code of a hook or gate whose environment is broken (missing packages, tools, services): not the coder's to fix. */
export const INFRA_EXIT = 75;

export function passed(result: CommandResult): boolean {
  return result.exitCode === 0 && !result.killed;
}

/** `approved` is never the reviewer's own claim: it follows from the severities. Only a blocker or major finding rejects. */
export function approvedFrom(status: ReviewStatus, findings: Finding[]): boolean {
  return status === "ok" && findings.every((finding) => finding.severity === "minor");
}

const FEEDBACK_TAIL_LINES = 20;
const FEEDBACK_TAIL_CHARS = 1500;

const pathList = (paths: readonly string[]): string => paths.map((path) => `- ${path}`).join("\n");

const SHELL_SAFE_WORD = /^[\w@%+=:,./-]+$/;
const shellWord = (word: string): string => (SHELL_SAFE_WORD.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);

/** A failed gate: its command, exit and the last lines of its output; the rerun through a test slot shows the rest. */
export function commandFeedback(round: number, argv: string[], result: Pick<CommandResult, "exitCode" | "output">): string {
  const command = argv.join(" ");
  const how = result.exitCode === null ? "was killed" : `failed (exit ${result.exitCode})`;
  const tail = result.output.trimEnd().split("\n").slice(-FEEDBACK_TAIL_LINES).join("\n").slice(-FEEDBACK_TAIL_CHARS);
  return `Round ${round}: \`${command}\` ${how}. Fix the cause, then stop. Full output: \`factory slot -- ${argv.map(shellWord).join(" ")}\`.\n\n${tail}`;
}

export function protectedFeedback(round: number, paths: string[]): string {
  return `Round ${round}: the change touches protected paths:\n${pathList(paths)}\nRestore them, then stop.`;
}

export function missingTestsFeedback(round: number, files: string[]): string {
  return `Round ${round}: named test files missing from the change; write each in exactly that file (a wrong name: ask the supervisor):\n${pathList(files)}`;
}

/** The map gaps of the change (`mapGaps`): the files to give a header comment and the overviews and notes to confirm or replace. */
export function mapGapsFeedback(round: number, { headerless, staleOverviews, staleNotes }: MapGaps): string {
  const parts = [`Round ${round}: map gaps; fix them, then stop.`];
  if (headerless.length > 0) parts.push(`Add a header comment (what the file does, traps, invariants):\n${pathList(headerless)}`);
  if (staleOverviews.length > 0) {
    const directoryName = (directory: string) => (directory === "" ? "the root" : directory);
    const reasonText = (reason: StaleReason) => `${reason.kind} ${reason.path}`;
    const overviews = staleOverviews.map(({ directory, reasons }) => `- ${directoryName(directory)}: ${reasons.map(reasonText).join(", ")}`).join("\n");
    parts.push(`Stale overviews: map_read each, then map_write with its base (alone confirms, new summary replaces):\n${overviews}`);
  }
  if (staleNotes.length > 0) parts.push(`Stale notes, which block the merge: map_read each, then map_write a new note or confirm it:\n${pathList(staleNotes)}`);
  return parts.join("\n");
}

/**
 * The task branch does not rebase cleanly onto `branch`: the conflicting files and how to resolve them. `leftOpen`: a
 * rebase is still in progress in the task worktree, the coder finishes it.
 */
export function conflictFeedback(round: number, branch: string, files: string[], leftOpen: boolean, stack: string | null = null): string {
  const rebase = stack ? `git rebase --onto refs/heads/${branch} ${stack}` : `git rebase refs/heads/${branch}`;
  const start = leftOpen ? "A rebase is in progress: resolve" : `Run \`${rebase}\`, resolve`;
  const steps = `${start}, \`git add\`, \`GIT_EDITOR=true git rebase --continue\` until done, then stop.`;
  return `Round ${round}: the task branch conflicts with ${branch}. ${steps}\n${pathList(files) || "- (none listed)"}`;
}

export function conflictMarkersFeedback(round: number, files: string[]): string {
  return `Round ${round}: merge conflict markers left; resolve each keeping both sides' intent, remove the markers, then stop:\n${pathList(files)}`;
}

/**
 * The next round's feedback: the blocker and major findings only, minor ones never reach the coder as a round. Each
 * finding is cut to its first line; `tasks.get` answers them whole (`review.findings`).
 */
export function reviewFeedback(round: number, findings: Finding[]): string {
  const firstLines = findings.map((finding) => ({ ...finding, text: finding.text.trim().split("\n")[0] ?? "" }));
  return `Round ${round}: fix every finding, then stop. In full: \`tasks.get\` of your task, review.findings.\n${rejectingLines(firstLines)}`;
}

/** The blocker and major findings, one line each. */
export function rejectingLines(findings: readonly Finding[]): string {
  return findings
    .filter((finding) => finding.severity !== "minor")
    .map((finding) => `- [${finding.severity}] ${finding.file}${finding.line === null ? "" : `:${finding.line}`}: ${finding.text}`)
    .join("\n");
}

/** The payload of `/factory start <json>`, which `launchTask` wrote from resolved settings. Throws on a wrong one. */
export function parseStartPayload(text: string): StartPayload {
  const raw = JSON.parse(text) as Partial<StartPayload> | null;
  if (typeof raw?.request !== "string" || raw.request.trim() === "" || typeof raw.title !== "string" || raw.title.trim() === "" || !raw.settings || !raw.agents) throw new Error("the payload needs a request, a title, settings and agents");
  const { request, title, settings, agents, prefix, files, baseSha, plan, role } = raw;
  return { request, title, settings, agents, ...(prefix?.trim() ? { prefix } : {}), ...(files?.length ? { files } : {}), ...(baseSha ? { baseSha } : {}), ...(plan ? { plan } : {}), ...(role ? { role } : {}) };
}
