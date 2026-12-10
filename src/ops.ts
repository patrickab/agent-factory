/**
 * The operations of a factory task (start, approve, retry, cancel, init) and the run bookkeeping they share with the
 * event handlers in `index.ts`, over an explicit `OpsDeps`. An operation reports an expected failure (no task, wrong
 * state, invalid payload, not a worktree) as `{ ok: false }` and never throws for it; showing it is the caller's job.
 * - A task outside a wave whose merge lands (also found landed on resume) pushes its target and starts
 *   `hooks.after_land` (`land-hook.ts`, once per landing); a wave's task does neither. A hook that does not start leaves the task `done`, its reason says why
 */
import { existsSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { repoStoreName } from "repo-map";
import { commitMessageFallback, isConventionalTitle } from "./commitmsg.ts";
import { loadTaskFiles, type TaskFiles } from "./config.ts";
import { initDraft } from "./draft.ts";
import { failingOnBase } from "./flaky-rerun.ts";
import { coderFirstMessage } from "./launch.ts";
import { contextPart, deliveredUses, recordContext } from "./context-launcher.ts";
import { recordMapUse } from "./map-use.ts";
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
} from "./git.ts";
import { pushLanded, startLandHook } from "./land-hook.ts";
import { mapGaps } from "./map-gaps.ts";
import { mergeTask, prepareTaskBranch, rebaseWorktree } from "./merge.ts";
import { reviewedDrafts, runMerge, type PipelineSteps } from "./pipeline.ts";
import { runReview, taskReviewsDir } from "./review.ts";
import { CommandRunner } from "./run.ts";
import type { MergeData, State } from "./answers.ts";
import { applyEntry, conflictFeedback, customDraft, FEEDBACK_TYPE, isFinal, mergeFailedPrompt, parseStartPayload, RETRY_PROMPT, stateDraft, type CustomEntry, type Draft, type EntryData, type EntryType, type FeedbackDraft, type MergeIntentData, type Snapshot, type ReviewData, type Task, type Trigger } from "./state.ts";
import { sessionTask } from "./tasks.ts";
import { errorText } from "./util.ts";

/** Shows what the pipeline does: set while a round, a review or a merge runs. */
export const STATUS_KEY = "factory";
/** pi-host keeps a session with this status from idle eviction. A merge sets it: `/factory approve` starts no agent run. */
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
  /** The user's messages after the request, for the reviewer. */
  followUps(): string[];
  sessionId(): string;
  /** The session the task's context record belongs to: the session file's dir and the session id. */
  contextSession(): { dir: string; id: string };
  /**
   * The wave this task belongs to, null outside a wave, and why the task's merge must not land now (its wave's review
   * began: invariant 2), null when it may. A wave's task merges into the wave's branch with `gates` and `task_gates`
   * (env `FACTORY_BASE`), not `merge_gates`: the wave runs those.
   */
  wave(): Promise<{ id: string; mergeRefusal: string | null; testFiles: string[] } | null>;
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
export function askSupervisor(deps: OpsDeps, current: Snapshot, question: string): void {
  record(deps, "factory-question", { text: question });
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

export function pipelineSteps(deps: OpsDeps, task: Task, taskFilesNow: TaskFiles, liveness: boolean): PipelineSteps {
  const { session, cwd: root } = deps;
  const { runner } = session;
  const status = (text: string) => {
    deps.setStatus(STATUS_KEY, text);
    if (liveness) deps.setStatus(LIVENESS_KEY, text);
  };
  return {
    status,
    cancelled: () => runner.cancelled,
    pendingMessages: () => deps.hasPendingMessages(),
    config: () => taskFilesNow.config,
    runCommand: (argv, env) => runner.run(argv, { cwd: root, ...(env ? { env } : {}) }),
    diff: async () => treeDiff(runner.run, root, await taskBase(runner.run, root, task), await snapshotTree(runner.run, root)),
    review: (round, diff, gates) =>
      runReview({
        exec: runner.run,
        root,
        round,
        task,
        followUps: deps.followUps(),
        diff,
        gates,
        agent: task.agents.reviewer,
        rolePrompt: taskFilesNow.prompts.reviewer,
        reviewsDir: taskReviewsDir(deps.sessionId()),
        cancelled: () => runner.cancelled,
      }),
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
      // A wave's task: the type check and the repository's `task_gates` (the tests its change reaches); the wave runs
      // the suites once, before its reviewer. A fast-lane task merges on the same, its rounds having run no gates.
      const changeGates = { gates: [...config.gates, ...config.task_gates], baseEnv: true };
      const isFastLane = task.settings.lane === "fast";
      const gates = wave !== null ? changeGates : isFastLane ? { ...changeGates, roundGates: [] } : {};
      return mergeTask({ exec: runner.run, cleanup: runner.cleanup, root, round, task, config, intent, status: mergeStatus, message, stop: () => runner.cancelled, ...gates });
    },
    // A standard standalone task's rounds ran the gates on its own tree: a red merge gate is its coder's to fix.
    failingOnBase: async (argv, output) => {
      const isRerunOnBase = (await deps.wave()) !== null || task.settings.lane === "fast";
      return isRerunOnBase ? failingOnBase(runner, root, task, argv, output, taskFilesNow.config.hooks.after_create, () => runner.cancelled) : [];
    },
    openRebase: () => rebaseInProgress(runner.run, root),
    // A follow-up run on a done task is a commit of its own: the task title already named the first one.
    askCommitMessage: () => !isConventionalTitle(task.title) || session.snapshot?.mergedCommit != null,
    inWave: async () => (await deps.wave()) !== null,
    testFiles: async () => (await deps.wave())?.testFiles ?? [],
    mapGaps: async (paths) => {
      const commit = await snapshotCommit(runner.run, root, "factory: map gaps");
      return mapGaps(root, paths, { store: await repoStoreName(root), commit });
    },
  };
}

/**
 * The merge of a task in `merging`, with the entries it ends in. Started without being awaited, from `agent_settled`
 * after a passed `auto` round and from `approveTask`. A rebase that conflicts, or a merge gate that fails on the
 * rebased branch, sends its feedback, which starts the coder's round unless the run's rounds are used up.
 */
export async function finishMerge(deps: OpsDeps, current: Snapshot): Promise<void> {
  const { session } = deps;
  let drafts: Draft[];
  try {
    const mergeSteps = pipelineSteps(deps, current.task, await taskFiles(deps, current.task), true);
    drafts = await withLandHook(deps, current, await runMerge(current, mergeSteps.config(), mergeSteps));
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
 * Pushes the target and starts `hooks.after_land` once the merge entries `drafts` of a task outside a wave landed it on
 * its target (contract after-land-hook); the push's outcome follows the merge entry (`factory-push`). A hook that does
 * not start never undoes the merge: the task ends `done` all the same, its reason naming the landed commit and the cause.
 */
async function withLandHook(deps: OpsDeps, current: Snapshot, drafts: Draft[]): Promise<Draft[]> {
  const commit = landedCommit(drafts);
  if (commit === null) return drafts;
  let landedDrafts = drafts;
  try {
    if ((await deps.wave()) !== null) return drafts;
    const { config } = await taskFiles(deps, current.task);
    const { primary } = await primaryCheckout(deps.session.runner.cleanup, deps.cwd);
    const branch = current.task.mainBranch;
    const push = await pushLanded(primary, branch, commit, config);
    if (push !== null) landedDrafts = drafts.flatMap((draft): Draft[] => (isMergeDraft(draft) ? [draft, customDraft("factory-push", { line: push.line })] : [draft]));
    const origin = (await sessionTask(deps.sessionId()))?.origin ?? null;
    await startLandHook({ repo: primary, branch, commit, plan: null, origin, commands: config.hooks.after_land, pushError: push?.error ?? null }, process.env);
    return landedDrafts;
  } catch (error) {
    const failure = `hooks.after_land did not start for the landed commit ${commit}: ${errorText(error)}`;
    const isDoneState = (draft: Draft): draft is CustomEntry<"factory-state"> => draft.type === "custom" && draft.customType === "factory-state" && draft.data.state === "done";
    return landedDrafts.map((draft) => (isDoneState(draft) ? stateDraft("done", draft.data.round, `${draft.data.reason}; ${failure}`) : draft));
  }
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
    if (landed) return recordDrafts(deps, await withLandHook(deps, current, landed));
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
      const coder = payload.agents.coder.model;
      if (!(await deps.setModel(coder))) return { ok: false, error: `model ${coder} is not available` };
      const task: Task = { title: payload.title, request: payload.request, settings: payload.settings, agents: payload.agents, ...taskGitFacts, baseSha };
      session.files = Promise.resolve(loaded);
      record(deps, "factory-task", task);
      record(deps, "factory-round", { round: 1, trigger: "start" });
      record(deps, "factory-state", { state: "running", round: 1, reason: "start" });
      // Everything that can fail from here on runs after this prompt: entries reach the file only once a message exists.
      // A wave task's contracts and the map go before the request in this first message only; the task records the request without them.
      const firstMessage = await coderFirstMessage(payload, deps.cwd);
      const rolePart = loaded.prompts.coder ? [contextPart("factory_role", ".factory/agents/coder.md", true, loaded.prompts.coder)] : [];
      await recordContext(deps.contextSession(), { type: "parts", parts: [...rolePart, ...firstMessage.parts] });
      await recordMapUse(payload.plan ?? null, deliveredUses(firstMessage.delivered, payload.role ?? "coder", deps.sessionId()));
      deps.sendUserMessage(firstMessage.text);
      return { ok: true };
    } finally {
      session.starting = false;
    }
  });
}

/** Merges a task that waits for approve. Answers at once: the merge runs in the background. */
export async function approveTask(deps: OpsDeps, current: Snapshot): Promise<OpResult> {
  if (current.state !== "waiting_approve") return { ok: false, error: "the task is not waiting for approve" };
  if (!deps.isIdle()) return { ok: false, error: "the session is busy" };
  return guarded(async () => {
    deps.session.runner.reset();
    record(deps, "factory-state", { state: "merging", round: current.round, reason: "approved" });
    void finishMerge(deps, deps.session.snapshot ?? current).catch(() => undefined);
    return { ok: true };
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
