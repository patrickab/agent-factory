/**
 * The operations of a factory task (start, retry, cancel, init) and the run bookkeeping they share with the
 * event handlers in `index.ts`, over an explicit `OpsDeps`. An operation reports an expected failure (no task, wrong
 * state, invalid payload, not a worktree) as `{ ok: false }` and never throws for it; showing it is the caller's job.
 * - A task outside a wave whose merge lands (also found landed on resume) pushes its target and starts
 *   `hooks.after_land` (`land-hook.ts`, once per landing); a wave's task does neither. A hook that does not start leaves the task `done`, its reason says why
 * - Its merge renders the module map into the landing commit (`MergeInput.renderFailed`); a failed render lands without it, the reason says why
 * - The start records the main checkout's `git status`: a round without a change compares against it, so work a coder
 *   left in the main checkout blocks the task instead of ending it done
 * - The start adds the role part and first message to the session's launch: in its context record and as a
 *   `launch_parts` run fact (the runner recorded the `launch` before the agent started)
 * - Both coder paths run on these: the factory Pi extension (`pi/task-session.ts`) and a t3 thread steered by the task
 *   runner (`thread-task.ts`); a run's end is `endRound`, then `settleRun`
 */
import { existsSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { repoStoreName } from "memory-store/repo-map";
import { commitMessageFallback, isConventionalTitle, parseCommitMessage } from "./commitmsg.ts";
import { loadTaskFiles, type TaskFiles } from "../base/config.ts";
import { initDraft } from "../base/draft.ts";
import { coderFirstMessage } from "./launch.ts";
import { contextPart, recordContext } from "../agents/agent-contexts.ts";
import { deliveredUses } from "../agents/context-map.ts";
import { factParts } from "../agents/context-launcher.ts";
import { recordRunFact } from "../base/run-facts.ts";
import { recordMapUse } from "../agents/map-use.ts";
import {
  abortLeftoverRebase,
  git,
  LOCKFILES,
  nulList,
  primaryCheckout,
  rebaseInProgress,
  snapshotCommit,
  snapshotTree,
  stackBase,
  taskBase,
  taskGit,
  treeDiff,
} from "../base/git.ts";
import { pushLanded, startLandHook } from "./land-hook.ts";
import { confirmCarriedNotes, mapGaps } from "./map-gaps.ts";
import { mergeTask, prepareTaskBranch, rebaseWorktree, type MergeRecord } from "./merge.ts";
import { commitAnswerDrafts, messageRoundDrafts, reviewedDrafts, runMerge, runRound, type PipelineSteps, type RoundResult } from "./pipeline.ts";
import { CommandRunner, runCommand, type Exec } from "../base/run.ts";
import type { DecisionAsk, MergeData, State } from "../answers.ts";
import { applyEntry, conflictFeedback, customDraft, FEEDBACK_TYPE, isFinal, mergeFailedPrompt, parseStartPayload, RETRY_PROMPT, stateDraft, type CustomEntry, type Draft, type EntryData, type EntryType, type FeedbackDraft, type MergeIntentData, type Snapshot, type ReviewData, type Task, type Trigger } from "./state.ts";
import { sessionTask } from "./tasks.ts";
import { errorText, outputTail } from "../base/util.ts";

/** Shows what the pipeline does: set while a round, a review or a merge runs. */
export const STATUS_KEY = "factory";
/** pi-host keeps a session with this status from idle eviction. A merge sets it: it runs without an agent run. */
export const LIVENESS_KEY = "session-liveness";

export type OpResult = { ok: true; message?: string } | { ok: false; error: string };

/** What a run opens with: `conflict`, the feedback of a rebase that conflicts (the run opens with a `conflict` round), or `failed`, why none opens. */
export type RunOpening = { conflict?: string; failed?: string };

/** A feedback message to the coder, as `pi.sendMessage` and `before_agent_start` take it. */
export type CoderMessage = Omit<FeedbackDraft, "type">;

/** The task state of one session, shared by the operations and the event handlers. */
export interface TaskSession {
  snapshot: Snapshot | undefined;
  /** `factory.yaml` and the role prompts the current run is held to, read once per run. */
  files: Promise<TaskFiles> | undefined;
  starting: boolean;
  /** Set on `session_shutdown`: Pi is stale from then on and a merge still in flight must not write through it. */
  disposed: boolean;
  /** Runs every command of the task; `cancel` kills them. */
  readonly runner: CommandRunner;
}

/** The session state and the Pi capabilities the operations use. */
export interface OpsDeps {
  session: TaskSession;
  cwd: string;
  appendEntry<K extends EntryType>(customType: K, data: EntryData[K]): void;
  sendUserMessage(text: string): void;
  sendMessage(message: CoderMessage, options: { triggerTurn: boolean }): void;
  setStatus(key: string, text: string | undefined): void;
  isIdle(): boolean;
  abort(): void;
  /** Switches the coder to `provider/id`; false when that model is not available. */
  setModel(model: string): Promise<boolean>;
  hasPendingMessages(): boolean;
  sessionId(): string;
  /** The session the task's context record belongs to: the session file's dir and the session id. */
  contextSession(): { dir: string; id: string };
  /**
   * The wave this task belongs to, null outside a wave, and why the task's merge must not land now (its wave's review
   * began: invariant 2), null when it may. A wave's task merges into the wave's branch with `gates` and `task_gates`
   * (`task_gates` only when `gates_at_task_merge` is false; env `FACTORY_BASE` and `FACTORY_CHANGED`, contract
   * task-gate-env), not `merge_gates`: the wave runs those.
   */
  wave(): Promise<{ id: string; mergeRefusal: string | null; testFiles: string[]; key: string | null; plan: string | null } | null>;
  /** Sets the task's title: its record and, for a wave's task, the wave's. */
  retitle(title: string): Promise<void>;
}

/** The commit message ask of a passed round awaiting the coder's answer: the state it passed into, the tree that passed. */
export type CommitAsk = { passedInto: State; tree: string };

/** The task's worktree section of the coder's context: where its work goes. */
export async function worktreeSection(cwd: string): Promise<string> {
  const { primary } = await primaryCheckout(runCommand, cwd);
  return `Your worktree is ${cwd}: change files only there, with paths relative to it. ${primary} is this repository's main checkout, not yours: a path into it, also in your task, means the same relative path in your worktree.`;
}

export function newTaskSession(): TaskSession {
  return { snapshot: undefined, files: undefined, starting: false, disposed: false, runner: new CommandRunner() };
}

/** The feedback message of a `conflict` round that opens a run. */
export function conflictMessage(round: number, content: string): CoderMessage {
  return { customType: FEEDBACK_TYPE, content, display: true, details: { round, trigger: "conflict" } };
}

/** Appends an entry and keeps the snapshot in step with it. */
export function record<K extends EntryType>(deps: OpsDeps, customType: K, data: EntryData[K]): void {
  deps.appendEntry(customType, data);
  deps.session.snapshot = applyEntry(deps.session.snapshot, customType, data);
}

export function endState(deps: OpsDeps, current: Snapshot, state: State, reason: string): void {
  record(deps, "factory-state", { state, round: current.round, reason });
}

export function recordDrafts(deps: OpsDeps, drafts: Draft[]): void {
  for (const draft of drafts) if (draft.type === "custom") record(deps, draft.customType, draft.data);
}

export function startRun(deps: OpsDeps, current: Snapshot, trigger: Trigger, { conflict }: RunOpening): void {
  deps.session.runner.reset();
  deps.session.files = undefined;
  const opens = conflict === undefined ? trigger : "conflict";
  record(deps, "factory-round", { round: current.round + 1, trigger: opens });
  record(deps, "factory-state", { state: "running", round: current.round + 1, reason: opens });
}

/** The coder's question to the supervisor (`factory_ask_supervisor`): the task rests in `waiting_answer` until the next message. */
export function askSupervisor(deps: OpsDeps, current: Snapshot, text: string, ask?: DecisionAsk): void {
  record(deps, "factory-question", ask ? { text, ask } : { text });
  endState(deps, current, "waiting_answer", "question");
}

/**
 * The message that answers the open question: the coder continues the same round. Unlike `startRun` it opens no round
 * (the run's budget stays spent) and `openRun` does not come first, so the worktree is neither squashed nor rebased.
 */
export function resumeAnswered(deps: OpsDeps, current: Snapshot): void {
  deps.session.runner.reset();
  record(deps, "factory-state", { state: "running", round: current.round, reason: "answer" });
}

/** The rules of the current run, read once per run from the task's base. */
export function taskFiles(deps: OpsDeps, task: Task): Promise<TaskFiles> {
  const { session, cwd } = deps;
  const exec = session.runner.cleanup;
  return (session.files ??= (async () => loadTaskFiles(exec, cwd, await taskBase(exec, cwd, task)))());
}

/**
 * The checks before a run opens on a task at rest: a rebase in progress (the coder's) is left as it is and gets a
 * `conflict` round, else the worktree is committed and rebased onto the target branch, a conflicting rebase aborted
 * into a `conflict` round, any other failure of it returned as `failed`.
 */
export async function openRun(deps: OpsDeps, current: Snapshot): Promise<RunOpening> {
  const { task } = current;
  const { runner } = deps.session;
  const open = await rebaseInProgress(runner.cleanup, deps.cwd);
  if (open) return { conflict: conflictFeedback(current.round, task.mainBranch, open, true) };
  let protectedGlobs: string[];
  try {
    protectedGlobs = (await taskFiles(deps, task)).config.protected;
  } catch (error) {
    return { failed: `infra: ${errorText(error)}` };
  }
  try {
    await prepareTaskBranch(runner.cleanup, deps.cwd, task, protectedGlobs);
    // Only its merge takes a task off its stack commit, which starts once the stack merged.
    if ((await stackBase(runner.cleanup, deps.cwd, task)) !== null) return {};
    const conflicts = await rebaseWorktree(runner.cleanup, runner.cleanup, deps.cwd, task.mainBranch);
    return conflicts ? { conflict: conflictFeedback(current.round, task.mainBranch, conflicts, false) } : {};
  } catch (error) {
    return { failed: `rebase_failed: ${errorText(error)}` };
  }
}

const STATUS_MAX_CHARS = 1_000_000;

/** The `git status --porcelain` entries (`XY path`) of the main checkout of the repository `cwd` belongs to. */
async function mainCheckoutStatus(exec: Exec, cwd: string): Promise<string[]> {
  const { primary } = await primaryCheckout(exec, cwd);
  // Not `git()`: its trim would cut the leading space of an entry like ` M path`.
  const result = await exec(
    ["git", "--no-optional-locks", "status", "--porcelain", "--no-renames", "-z"],
    { cwd: primary, maxStdoutChars: STATUS_MAX_CHARS },
  );
  if (result.exitCode !== 0 || result.killed || result.stdoutTruncated) throw new Error(`git status in ${primary}: ${outputTail(result.output)}`);
  return nulList(result.stdout);
}

/** `renderFailed`: told why the module map was not rendered into the landing of a task outside a wave; without it none is rendered. */
export function pipelineSteps(deps: OpsDeps, task: Task, taskFilesNow: TaskFiles, liveness: boolean, renderFailed?: (reason: string) => void): PipelineSteps {
  const { session, cwd: root } = deps;
  const { runner } = session;
  const status = (text: string) => {
    deps.setStatus(STATUS_KEY, text);
    if (liveness) deps.setStatus(LIVENESS_KEY, text);
  };
  /** Whose this task's gate runs and merge are in the run facts: a wave's task by its key, any other by its id. */
  const scope = async (): Promise<Omit<MergeRecord, "kind">> => {
    const [wave, record] = await Promise.all([deps.wave(), sessionTask(deps.sessionId())]);
    const taskId = record?.id ?? null;
    return { wave: wave?.id ?? null, plan: wave?.plan ?? null, task: wave?.key ?? taskId, taskId };
  };
  return {
    status,
    cancelled: () => runner.cancelled,
    pendingMessages: () => deps.hasPendingMessages(),
    config: () => taskFilesNow.config,
    checkout: { root, exec: runner.run, cleanup: runner.cleanup, base: () => taskBase(runner.run, root, task) },
    scope,
    diff: async () => treeDiff(runner.run, root, await taskBase(runner.run, root, task), await snapshotTree(runner.run, root)),
    merge: async (config) => {
      const round = session.snapshot?.round ?? 0;
      // Asked right before the merge, whatever started it: a task of a wave under review adds nothing to its branch.
      const wave = await deps.wave();
      const refusal = wave?.mergeRefusal ?? null;
      if (refusal !== null) return { gates: [], result: { kind: "failed", merge: { ok: false, commit: null, error: refusal, depsSynced: false } } };
      const mergeStatus = (text: string) => status(`round ${round}: merge, ${text}`);
      const intent = (data: MergeIntentData) => {
        if (!session.disposed) record(deps, "factory-merge-intent", data);
      };
      const message = session.snapshot?.commitMessage ?? commitMessageFallback(task.title);
      // Every task merges on the repository's `task_gates` (the tests its change reaches): a wave runs the suites once,
      // before its reviewer. `gates` (the type check) too, unless `gates_at_task_merge: false` drops them for a wave's
      // task: its rounds ran them and the wave's `merge_gates` catch what integration breaks. A task outside a wave
      // lands on its target, so it keeps them. A fast-lane task's rounds ran no gates, so none of them is skipped.
      const isGatesAtMerge = wave === null || config.gates_at_task_merge;
      const mergeGates = isGatesAtMerge ? [...config.gates, ...config.task_gates] : config.task_gates;
      const roundGates = task.settings.lane === "fast" ? { roundGates: [] } : {};
      const gates = { gates: mergeGates, baseEnv: true, ...roundGates };
      const recordAs: MergeRecord = { ...(await scope()), kind: "merge" };
      const render = wave === null && renderFailed ? { renderFailed } : {};
      return mergeTask({ recordAs, exec: runner.run, cleanup: runner.cleanup, root, round, task, config, intent, status: mergeStatus, message, stop: () => runner.cancelled, ...gates, ...render });
    },
    mainCheckoutChanges: async () => {
      const atStart = new Set(task.mainCheckoutStatus);
      const now = await mainCheckoutStatus(runner.run, root);
      return now.filter((entry) => !atStart.has(entry)).map((entry) => entry.slice("XY ".length));
    },
    openRebase: () => rebaseInProgress(runner.run, root),
    // A follow-up run on a done task is a commit of its own: the task title already named the first one.
    askCommitMessage: () => !isConventionalTitle(task.title) || session.snapshot?.mergedCommit != null,
    inWave: async () => (await deps.wave()) !== null,
    testFiles: async () => (await deps.wave())?.testFiles ?? [],
    mapGaps: async (paths) => {
      const store = await repoStoreName(root);
      const record = await sessionTask(deps.sessionId());
      if (record !== undefined) {
        const author = { role: record.role ?? "coder", id: record.id };
        // Never blocks the task: a note left carried is confirmed after the next turn, a failed log write is dropped.
        const confirmed = await confirmCarriedNotes(root, paths, { store, author }).catch(() => []);
        const uses = confirmed.map((path) => ({ kind: "note" as const, role: author.role, session: deps.sessionId(), author: author.id, path, outcome: "confirm" as const }));
        await recordMapUse(record.plan, uses).catch(() => undefined);
      }
      const commit = await snapshotCommit(runner.run, root, "factory: map gaps");
      return mapGaps(root, paths, { store, commit });
    },
  };
}

/**
 * The steps of the round a coder run ended, not aborted: `stopReason` blocks it as it is (an agent error, the output
 * limit); else the answer `answer` (the run's last text) to the open commit message ask `asked`, unless the coder
 * changed files with it, else the round's pipeline. Answers its entries and, for a passed round, its commit message ask.
 */
export async function endRound(deps: OpsDeps, current: Snapshot, run: { stopReason: string | null; answer: string }, asked: CommitAsk | undefined): Promise<{ result: RoundResult; commitAsk?: CommitAsk }> {
  const { round, task } = current;
  const stopped = (reason: string): RoundResult => {
    const entries: Draft[] = [stateDraft("blocked", round, reason)];
    // A message queued meanwhile runs right after this run: it gets its round.
    return deps.hasPendingMessages() ? { entries: [...entries, ...messageRoundDrafts(round)], continue: true } : { entries, continue: false };
  };
  if (run.stopReason !== null) return { result: stopped(run.stopReason) };
  try {
    const { runner } = deps.session;
    if (asked && (await snapshotTree(runner.run, deps.cwd)) === asked.tree) {
      // The coder's subject becomes the title of a task dropped in plain words; a follow-up run keeps the first title.
      const subject = parseCommitMessage(run.answer)?.title;
      // A title that cannot be written leaves the old one: the commit still lands.
      if (subject !== undefined && !isConventionalTitle(task.title) && current.mergedCommit == null) {
        await deps.retitle(subject).catch((error: unknown) => console.error(`factory: the commit subject did not become the task's title: ${errorText(error)}`));
      }
      return { result: commitAnswerDrafts(current, run.answer, asked.passedInto, deps.hasPendingMessages()) };
    }
    const result = await runRound(current, pipelineSteps(deps, task, await taskFiles(deps, task), false));
    if (!result.commitAsk) return { result };
    return { result, commitAsk: { passedInto: result.commitAsk, tree: await snapshotTree(runner.run, deps.cwd) } };
  } catch (error) {
    return { result: stopped(`pipeline_error: ${errorText(error)}`) };
  }
}

/**
 * Rests the task after its coder run ended for good: `ended` is the state the run's round steps left (undefined: none
 * ran or a later entry moved it), `aborted` whether the run was aborted. True when the round passed and its merge is
 * due: the caller starts `finishMerge`.
 */
export function settleRun(deps: OpsDeps, current: Snapshot, ended: State | undefined, aborted: boolean): boolean {
  // `running`: no step ended the run. `merging`: the round passed and its merge is due. An aborted run keeps neither,
  // and no wave review either: the abort may have come while the round's steps ran, which they cannot see.
  const open = current.state === "running" || ended === "merging" || (ended === "reviewing" && aborted);
  if (open && deps.session.runner.cancelled) endState(deps, current, "cancelled", "cancelled");
  else if (open && aborted) endState(deps, current, "blocked", "stopped");
  else if (ended === "merging") return true;
  else if (current.state === "running") endState(deps, current, "blocked", "interrupted");
  deps.setStatus(STATUS_KEY, undefined);
  deps.session.runner.reset();
  return false;
}

/** A `/factory` task verb (`args` without `/factory`): start, init, retry, cancel, reviewed. */
export async function runTaskVerb(deps: OpsDeps, args: string): Promise<OpResult> {
  const text = args.trim();
  const verb = text.split(/\s+/, 1)[0];
  const rest = text.slice(verb.length).trim();
  if (verb === "start") return startTask(deps, rest);
  if (verb === "init") return initConfig(deps);
  const current = deps.session.snapshot;
  if (!current) return { ok: false, error: "this session holds no task" };
  if (verb === "retry") return retryTask(deps, current);
  if (verb === "cancel") return cancelTask(deps, current);
  if (verb === "reviewed") return applyReviewed(deps, current, rest);
  return { ok: false, error: `unknown command "${verb}"` };
}

/**
 * The merge of a task in `merging`, with the entries it ends in. Started without being awaited, from `agent_settled`
 * after a passed `auto` round and from `applyReviewed`. A rebase that conflicts, or a merge gate that fails on the
 * rebased branch, sends its feedback, which starts the coder's round unless the run's rounds are used up.
 */
export async function finishMerge(deps: OpsDeps, current: Snapshot): Promise<void> {
  const { session } = deps;
  let drafts: Draft[];
  try {
    let renderFailure: string | null = null;
    const mergeSteps = pipelineSteps(deps, current.task, await taskFiles(deps, current.task), true, (reason) => {
      renderFailure = reason;
    });
    const merged = await runMerge(current, mergeSteps.config(), mergeSteps);
    drafts = await withLandHook(deps, current, merged, renderFailure);
  } catch (error) {
    drafts = [session.runner.cancelled ? stateDraft("cancelled", current.round, "cancelled") : stateDraft("blocked", current.round, `${isConfigError(error) ? "infra" : "pipeline_error"}: ${errorText(error)}`)];
  }
  // The task then stays `merging` in the file and is reconciled on `session_start`.
  if (session.disposed) return;
  recordDrafts(deps, drafts);
  deps.setStatus(STATUS_KEY, undefined);
  deps.setStatus(LIVENESS_KEY, undefined);
  session.runner.reset();
  sendFeedback(deps, drafts, session.snapshot?.state === "running");
}

/** Sends the feedback among `drafts` to the coder, if there is one. */
function sendFeedback(deps: OpsDeps, drafts: Draft[], triggerTurn: boolean): void {
  const feedback = drafts.find((draft): draft is FeedbackDraft => draft.type === "custom_message" && draft.customType === FEEDBACK_TYPE);
  if (feedback === undefined) return;
  const { type: _type, ...message } = feedback;
  deps.sendMessage(message, { triggerTurn });
}

/** The merge entries of a task found `merging` on resume whose merge landed after its intent was written, else undefined. */
async function landedMerge(deps: OpsDeps, current: Snapshot): Promise<Draft[] | undefined> {
  const intent = current.mergeIntent;
  if (!intent) return undefined;
  const exec = deps.session.runner.cleanup;
  const { primary } = await primaryCheckout(exec, deps.cwd);
  const target = `refs/heads/${current.task.mainBranch}`;
  if ((await exec(["git", "merge-base", "--is-ancestor", intent.commit, target], { cwd: primary })).exitCode !== 0) return undefined;
  const changed = nulList(await git(exec, primary, ["diff", "--no-renames", "--name-only", "-z", intent.before, intent.commit]));
  const error = changed.some((path) => LOCKFILES.includes(basename(path))) ? "after_merge did not run: the session ended during the merge" : null;
  const merge: MergeData = { ok: true, commit: intent.commit, error, depsSynced: false };
  return [customDraft("factory-merge", merge), stateDraft("done", current.round, error ? "merged, after_merge failed" : "merged")];
}

/** The commit the merge entries `drafts` landed on the target, null when they landed none. */
const isMergeDraft = (draft: Draft): draft is CustomEntry<"factory-merge"> => draft.type === "custom" && draft.customType === "factory-merge";

function landedCommit(drafts: Draft[]): string | null {
  const merge = drafts.find(isMergeDraft);
  return merge?.data.ok ? merge.data.commit : null;
}

/**
 * Pushes the target and starts `hooks.after_land` once the merge entries `drafts` of a task outside a wave landed it
 * on its target (contract after-land-hook); the push's outcome follows the merge entry (`factory-push`). A failed
 * render of the module map (`renderFailure`) or a hook that does not start never undoes the merge: the task ends
 * `done` all the same, its reason naming the cause.
 */
async function withLandHook(deps: OpsDeps, current: Snapshot, drafts: Draft[], renderFailure: string | null): Promise<Draft[]> {
  const commit = landedCommit(drafts);
  if (commit === null) return drafts;
  let landedDrafts = drafts;
  try {
    if ((await deps.wave()) !== null) return drafts;
    const { config } = await taskFiles(deps, current.task);
    const { primary } = await primaryCheckout(deps.session.runner.cleanup, deps.cwd);
    const branch = current.task.mainBranch;
    if (renderFailure !== null) landedDrafts = withDoneFailure(landedDrafts, renderFailure);
    const push = await pushLanded(primary, branch, commit, config);
    if (push !== null) landedDrafts = landedDrafts.flatMap((draft): Draft[] => (isMergeDraft(draft) ? [draft, customDraft("factory-push", { line: push.line })] : [draft]));
    const origin = (await sessionTask(deps.sessionId()))?.origin ?? null;
    await startLandHook({ repo: primary, branch, commit, plan: null, origin, commands: config.hooks.after_land, pushError: push?.error ?? null }, process.env);
    return landedDrafts;
  } catch (error) {
    return withDoneFailure(landedDrafts, `hooks.after_land did not start for the landed commit ${commit}: ${errorText(error)}`);
  }
}

/** `drafts` with `failure` appended to the reason of their `done` state. */
function withDoneFailure(drafts: Draft[], failure: string): Draft[] {
  const isDoneState = (draft: Draft): draft is CustomEntry<"factory-state"> => draft.type === "custom" && draft.customType === "factory-state" && draft.data.state === "done";
  return drafts.map((draft) => (isDoneState(draft) ? stateDraft("done", draft.data.round, `${draft.data.reason}; ${failure}`) : draft));
}

function isConfigError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith("factory.yaml:");
}

/**
 * A task the session went down under: a merge that landed is recorded, anything else ends `blocked`/`interrupted`. A
 * rebase a dead merge leaves in progress is aborted.
 */
export async function resumeTask(deps: OpsDeps, current: Snapshot): Promise<void> {
  if (current.state === "merging") {
    let landed: Draft[] | undefined;
    try {
      landed = await landedMerge(deps, current);
    } catch (error) {
      if (isConfigError(error)) return endState(deps, current, "blocked", `infra: ${errorText(error)}`);
    }
    // A render failure of the session that went down is not known: the landed commit is what it is.
    if (landed) return recordDrafts(deps, await withLandHook(deps, current, landed, null));
  }
  if (current.state === "merging") await abortLeftoverRebase(deps.session.runner.cleanup, deps.cwd).catch(() => undefined);
  endState(deps, current, "blocked", "interrupted");
}

async function guarded(body: () => Promise<OpResult>): Promise<OpResult> {
  try {
    return await body();
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
}

/** Records the task of a `{"request", "title", "settings"}` payload and starts the coder. */
export function startTask(deps: OpsDeps, json: string): Promise<OpResult> {
  const { session } = deps;
  if (session.snapshot || session.starting) return Promise.resolve({ ok: false, error: "this session already holds a task" });
  if (!deps.isIdle()) return Promise.resolve({ ok: false, error: "the session is busy" });
  session.starting = true;
  return guarded(async () => {
    try {
      session.runner.reset();
      const payload = parseStartPayload(json);
      const taskGitFacts = await taskGit(session.runner.run, deps.cwd, payload.settings.branch);
      const baseSha = payload.baseSha ?? taskGitFacts.baseSha;
      const loaded = await loadTaskFiles(session.runner.run, deps.cwd, baseSha);
      const mainCheckout = await mainCheckoutStatus(session.runner.run, deps.cwd);
      const coder = payload.agents.coder.model;
      if (!(await deps.setModel(coder))) return { ok: false, error: `model ${coder} is not available` };
      const task: Task = { title: payload.title, request: payload.request, settings: payload.settings, agents: payload.agents, ...taskGitFacts, baseSha, mainCheckoutStatus: mainCheckout };
      session.files = Promise.resolve(loaded);
      record(deps, "factory-task", task);
      record(deps, "factory-round", { round: 1, trigger: "start" });
      record(deps, "factory-state", { state: "running", round: 1, reason: "start" });
      // Everything that can fail from here on runs after this prompt: entries reach the file only once a message exists.
      // A wave task's contracts and the map go before the request in this first message only; the task records the request without them.
      const firstMessage = await coderFirstMessage(payload, deps.cwd);
      const rolePart = loaded.prompts.coder ? [contextPart("factory_role", ".factory/agents/coder.md", true, loaded.prompts.coder)] : [];
      const addedParts = [...rolePart, ...firstMessage.parts];
      await recordContext(deps.contextSession(), { type: "parts", parts: addedParts });
      await recordRunFact({ fact: "launch_parts", session: deps.sessionId(), at: new Date().toISOString(), parts: factParts(addedParts) });
      await recordMapUse(payload.plan ?? null, deliveredUses(firstMessage.delivered, payload.role ?? "coder", deps.sessionId()));
      deps.sendUserMessage(firstMessage.text);
      return { ok: true };
    } finally {
      session.starting = false;
    }
  });
}

/**
 * The wave reviewer's verdict on this task (`/factory reviewed {round, review}`, `review-each.ts`): applied only while
 * the task rests `reviewing` in that round, so a verdict delivered twice changes nothing. Approved: the merge starts
 * (`task_gates`, commit, merge into the wave's branch); a blocker or major finding: the next round, its feedback
 * starts the coder; out of rounds or no verdict: `blocked` (`reviewedDrafts`).
 */
export async function applyReviewed(deps: OpsDeps, current: Snapshot, json: string): Promise<OpResult> {
  let payload: { round?: unknown; review?: unknown };
  try {
    payload = JSON.parse(json) as typeof payload;
  } catch (error) {
    return { ok: false, error: `reviewed: ${errorText(error)}` };
  }
  const review = payload.review as ReviewData | undefined;
  if (typeof payload.round !== "number" || typeof review !== "object" || review === null || !Array.isArray(review.findings)) return { ok: false, error: "reviewed needs {round, review}" };
  if (current.state !== "reviewing" || current.round !== payload.round) return { ok: false, error: `the task is not reviewing round ${payload.round}` };
  if (!deps.isIdle()) return { ok: false, error: "the session is busy" };
  return guarded(async () => {
    deps.session.runner.reset();
    const result = reviewedDrafts(current, review);
    recordDrafts(deps, result.entries);
    const now = deps.session.snapshot ?? current;
    if (now.state === "merging") {
      void finishMerge(deps, now).catch(() => undefined);
      return { ok: true };
    }
    if (result.continue) sendFeedback(deps, result.entries, true);
    return { ok: true };
  });
}

/** Another coder turn on a blocked or cancelled task. */
export async function retryTask(deps: OpsDeps, current: Snapshot): Promise<OpResult> {
  if (current.state !== "blocked" && current.state !== "cancelled") return { ok: false, error: "retry needs a blocked or cancelled task" };
  if (!deps.isIdle()) return { ok: false, error: "the session is busy" };
  return guarded(async () => {
    const opening = await openRun(deps, current);
    if (opening.failed !== undefined) {
      endState(deps, current, "blocked", opening.failed);
      return { ok: false, error: opening.failed };
    }
    startRun(deps, current, "retry", opening);
    // A failed merge is in no message the coder sees.
    const failed = current.reason === "merge_failed" && current.failure;
    if (opening.conflict !== undefined) deps.sendMessage(conflictMessage(current.round, opening.conflict), { triggerTurn: true });
    else deps.sendUserMessage(failed ? mergeFailedPrompt(failed) : RETRY_PROMPT);
    return { ok: true };
  });
}

/** Kills the running command group. A merge or a round in flight ends itself `cancelled`, an idle task is cancelled here. */
export async function cancelTask(deps: OpsDeps, current: Snapshot): Promise<OpResult> {
  const { state } = current;
  if (isFinal(state)) return { ok: false, error: "the task is not active" };
  return guarded(async () => {
    const { runner } = deps.session;
    runner.cancel();
    if (state === "merging") return { ok: true };
    if (!deps.isIdle()) {
      deps.abort();
      return { ok: true };
    }
    endState(deps, current, "cancelled", "cancelled");
    runner.reset();
    return { ok: true };
  });
}

/** The draft `factory.yaml` into the repo's main checkout, uncommitted. Needs no task, never overwrites. */
export function initConfig(deps: OpsDeps): Promise<OpResult> {
  return guarded(async () => {
    const { primary } = await primaryCheckout(deps.session.runner.cleanup, deps.cwd);
    const path = join(primary, "factory.yaml");
    if (existsSync(path)) return { ok: false, error: `${path} exists already, init does not overwrite it` };
    const draft = initDraft(primary);
    writeFileSync(path, draft.text, { flag: "wx" });
    const found = draft.source ? `gates detected from ${draft.source}` : "nothing detected, fill the gates in";
    return { ok: true, message: `wrote ${path} (${found}). Review it, then commit it.` };
  });
}
