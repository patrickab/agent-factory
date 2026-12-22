/**
 * The merge step of a passed task or wave: commit, bring the target in, merge gates, then the target's guarded move
 * (`moveBranch`: under the merge lock, the fast-forward where the target is checked out, else a compare-and-swap
 * `update-ref`). A plan's sync of its central branch (`plan-store.ts`) moves that branch the same way.
 * - A branch holding the target lands as it is; one with merge commits of its own gets the target merged in
 *   (`mergeCommit`, as the plan's sync), never rebased: a rebase drops the merges and their resolved conflicts return
 * - `keepCommits` (a plan's landing) always merges a moved target in: other repositories pin the branch's commits
 * - A cancel ends the wait for the merge lock or the merge queue, never the update
 * - The merge queue is a one-slot pool (`pool.ts`) under the git common dir: one merge at a time runs
 *   its gates and moves the target; its directory is named apart from older releases' so they never misread it
 * - `mergeTask` never throws: a failure is a `failed` result; a conflict, a failing gate or a stale note is a result of its own
 * - A move refused by the target checkout's colliding uncommitted changes (`CHECKOUT_RESET_EXIT`) is a `failed` result
 *   naming them (`checkoutCollides`): a plan's landing waits on it, other callers fail as on any refused move; a target
 *   that moved on each of the `MERGE_ATTEMPTS` is a `failed` result marked `movedEveryAttempt`
 * - Stale notes are checked after each rebase, before the merge gates (contract map-notes), unless `ignoreStaleNotes`
 *   (a workspace's landing); a throw of that check fails the merge
 * - No change whose added lines hold a merge's conflict markers lands (`conflict_markers`), whoever made the merge
 * - No git step leaves a checkout half merged: uncommitted changes that do not apply back after a move or a rebase
 *   reset the checkout to its commit before the step, the changes restored, no stash entry left; the step fails
 * - Reports the step that cannot be undone (`intent`) right before it, so a resume can tell whether it happened
 * - `saveDeadTaskWork` is what the pi-slot pool runs (`acquireSlot`) on the folder of a task that died holding it
 * - The factory's own commits run no commit hooks and are not signed (`--no-verify --no-gpg-sign`)
 * - Its gate runs are recorded for `recordAs`; a landed merge of a task (`recordAs.taskId` set) records one merge fact
 *   (contract run-facts) with the per-file lines of the one numstat its changed files come from
 * - A landing on the repository's target (`renderFailed` set: a plan's landing, a task outside a wave) gets the module
 *   map rendered into its commit (`renderMapInto`) after its merge gates passed, before the target fast-forwards; it
 *   adds only rendered pages, so no gate runs again. A retry or a stop drops the render, a failed render lands without it.
 *   With `keepCommits` the render is a child commit, so the pinned tip stays reachable; else it replaces the tip
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { isRenderedPath, renderMap, repoStoreName } from "memory-store/repo-map";
import { commitMessageFallback, commitText, type CommitMessage } from "./commitmsg.ts";
import { hookTimeoutMs, loadTaskFiles, type FactoryConfig } from "../base/config.ts";
import { gateStep, runGates, type GateRecord, type GateRun } from "./gates.ts";
import { recordRunFact, type MergeFact } from "../base/run-facts.ts";
import { staleNotes } from "./map-gaps.ts";
import {
  addAllArgs,
  assertCheckoutReady,
  conflictMarkerFiles,
  git,
  LOCKFILES,
  mergeTrees,
  nulList,
  primaryCheckout,
  rebaseInProgress,
  targetMoved,
  stackBase,
  taskBase,
  worktreeChanges,
} from "../base/git.ts";
import { STACK_SUBJECT } from "./launch.ts";
import { pool } from "../pool/pool.ts";
import type { PiSlot, SlotOwner } from "../pool/pi-slots.ts";
import { runCommand, timedOut, type CommandResult, type Exec } from "../base/run.ts";
import type { MergeData } from "../answers.ts";
import { sessionFile } from "../agents/agent-runs.ts";
import { sessionEntries } from "./session-inbox.ts";
import { passed, rebuild, type GateData, type MergeIntentData, type Task } from "./state.ts";
import { readTask } from "./tasks.ts";
import { ERROR_TAIL_CHARS, errorText, FactoryError, outputTail } from "../base/util.ts";

/** A task as `mergeTask` takes it, also a wave or a plan landing: its agents play no part in a merge. */
export type MergedTask = Omit<Task, "agents">;

/** How long a merge waits for the merge lock, polling once a second. */
const LOCK_WAIT_MS = 60_000;
/** `flock -n -E` exit code of a lock someone else holds. */
const LOCK_BUSY_EXIT = 75;
/** How often a queued merge looks whether it is its turn, or the target moved. */
const QUEUE_POLL_MS = 2_000;
/** The merge queue's directory under the git common dir. */
const MERGE_QUEUE_DIR = "factory-merge-pool";
/** The merge queue's one slot. */
const MERGE_SLOT = 1;
/** Exit code of `move-target.sh` when the branch moved past the base of the commit it was to move to: read again and retry. */
export const TARGET_MOVED_EXIT = 4;
/** Exit code of `move-target.sh` when the checkout's uncommitted changes did not apply back: it was reset, nothing moved. */
export const CHECKOUT_RESET_EXIT = 5;
/** How often a merge rebases again after the main branch moved during its merge gates. */
export const MERGE_ATTEMPTS = 3;
/** The shell program that moves the main branch (arguments and exit codes in its header); a release holds it beside this file. */
const MOVE_TARGET_SCRIPT = join(import.meta.dirname, "move-target.sh");

/** Whose merge it is: its gate runs' record, and the task's id for its merge fact (null: no merge fact, a wave or plan landing). */
export type MergeRecord = GateRecord & { taskId: string | null };

export interface MergeInput {
  recordAs: MergeRecord;
  exec: Exec;
  /** Runs what a cancel must not stop or prevent. */
  cleanup: Exec;
  root: string;
  round: number;
  /** What a merge reads of a task: its agents play no part. */
  task: MergedTask;
  config: FactoryConfig;
  /** Called with the intent right before the merge's irreversible step, which waits for it. */
  intent: (data: MergeIntentData) => void | Promise<void>;
  /** Land whatever the map's notes say: a workspace's outside agent has no map tools to refresh them. */
  ignoreStaleNotes?: boolean;
  /** Called with what the merge does next. */
  status?: (text: string) => void;
  /** The merge commit's message. Default: the task title. */
  message?: CommitMessage;
  /** Merge the branch's commits as they are: no commit, no squash, the worktree must be clean (a wave's branch). */
  asIs?: boolean;
  /** Merge a moved target in, never rebase: every commit of the branch stays reachable from the target (a plan's landing). */
  keepCommits?: boolean;
  /** Removed in a commit of their own before the merge gates, those of them the branch added: a wave's acceptance tests. */
  acceptanceTests?: readonly string[];
  /** The gates of the merge queue. Default `config.merge_gates` (a task: its `gates` and `task_gates`; a wave task's merge may run `task_gates` alone). */
  gates?: string[][];
  /** The gates the task's rounds ran: merge gates equal to them on an unmoved base would only repeat them. Default `config.gates`. */
  roundGates?: string[][];
  /** Run the gates as task gates: `FACTORY_BASE` = the commit the rebased branch sits on, and `FACTORY_CHANGED` (contract task-gate-env). */
  baseEnv?: boolean;
  /** A commit these gates already passed on (a wave's review): they are skipped when the rebased HEAD is that commit. */
  gated?: string | null;
  /** Ends a wait for a test slot (a cancel, a stopping runner). */
  stop?: () => boolean;
  /**
   * Land an `asIs` branch as one commit (every wave's landing): `ref` is set to the gated tip first, `message` gets
   * the subjects of its commits in order (called on every landing attempt, only for two or more commits).
   */
  squash?: SquashLanding;
  /**
   * Set for a landing on the repository's target: the module map is rendered into the landing commit (`render_map`).
   * Called with why a render failed; that attempt lands without it.
   */
  renderFailed?: (reason: string) => void;
}

export interface SquashLanding {
  ref: string;
  message: (subjects: string[]) => string;
  /** Earlier tips of the branch whose commits a conflict task replaced: the ref keeps them beside the head. */
  replaced: string[];
}

/** The gate run of a failed merge gate: its `failing` step is set. */
export type FailedGateRun = GateRun & { failing: NonNullable<GateRun["failing"]> };

/**
 * How a merge ended. `merged`: the main branch is at the task's commit (`merge.ok`). `failed`: nothing was merged, the
 * `factory-merge` data says why. `conflict`: bringing the main branch in (`integrateTarget`) conflicted on `files` and was aborted.
 * `gate_failed`: a merge gate failed on the rebased branch. `stale_notes`: files of the rebased change whose note is
 * stale (`staleNotes`), never for an `asIs` branch. `dirty`: an `asIs` worktree held more than HEAD's
 * tree before its merge, or its tracked files differ from HEAD after its merge gates, which then passed on a tree the
 * target would not get. Nothing was merged after any of these. A `failed` move that collided with the target checkout's
 * uncommitted changes names their files (`checkoutCollides`); that checkout is as it was. One whose target moved on each
 * attempt is marked `movedEveryAttempt`. `conflict_markers`: the
 * change's added lines hold a merge's conflict markers in `files`.
 */
export type MergeResult =
  | { kind: "merged"; merge: MergeData }
  | { kind: "failed"; merge: MergeData; checkoutCollides?: string[]; movedEveryAttempt?: true }
  | { kind: "conflict"; files: string[]; stack: string | null }
  | { kind: "gate_failed"; run: FailedGateRun }
  | { kind: "dirty" }
  | { kind: "stale_notes"; files: string[] }
  | { kind: "conflict_markers"; files: string[] };

export interface MergeOutcome {
  gates: GateData[];
  result: MergeResult;
}

/** The files `onto..head` changed whose note is stale at `head`: a rebase can change a file's content. */
async function staleNotesOfChange(exec: Exec, root: string, onto: string, head: string): Promise<string[]> {
  const changed = nulList(await git(exec, root, ["diff", "--no-renames", "--name-only", "-z", onto, head]));
  return staleNotes(root, changed, { store: await repoStoreName(root), commit: head });
}

/** Commits the task's worktree (`commitWorktree`) and squashes its branch onto its base (`squashOntoBase`). */
export async function prepareTaskBranch(exec: Exec, root: string, task: MergedTask, protectedGlobs: string[], message = task.title): Promise<void> {
  await commitWorktree(exec, root, message, protectedGlobs);
  await squashOntoBase(exec, root, task, message);
}

/**
 * Commits a stopped task's work in `root` on its branch, but its protected paths. Null when committed or nothing to
 * commit; the reason, and no commit, when the checkout is not ready: such a folder is left for the next run.
 */
export async function commitRestingWork(exec: Exec, root: string, task: MergedTask): Promise<string | null> {
  try {
    await assertCheckoutReady(exec, root, task.branch);
  } catch (error) {
    return errorText(error);
  }
  const { config } = await loadTaskFiles(exec, root, await taskBase(exec, root, task));
  await commitWorktree(exec, root, "chore: the task's work at rest", config.protected);
  return null;
}

/**
 * Commits a dead task holder's work on its branch (contract task-branch) before the pool resets or removes its folder.
 * A missing task, session or entry, or a checkout not ready, is logged and the changes stay uncommitted.
 */
export async function saveDeadTaskWork(slot: PiSlot, deadHolder: SlotOwner): Promise<void> {
  if (deadHolder.kind !== "task") return;
  try {
    const record = await readTask(deadHolder.id).catch(() => undefined);
    const session = record === undefined ? null : await sessionFile({ dir: record.sessionDir, id: record.sessionId });
    const task = rebuild(await sessionEntries(session, "factory-task"))?.task;
    if (task === undefined) {
      console.error(`pi-slot ${slot.id}: no factory-task entry of task ${deadHolder.id}; its work stays uncommitted`);
      return;
    }
    const reason = await commitRestingWork(runCommand, slot.dir, task);
    if (reason !== null) console.error(`pi-slot ${slot.id}: the work of task ${deadHolder.id} stays uncommitted: ${reason}`);
  } catch (error) {
    throw new FactoryError("failed", `pi-slot folder, commit the dead task holder's work: ${errorText(error)}`);
  }
}

/**
 * Rebases the branch of `root` onto `mainBranch`. A conflicting rebase is aborted with `cleanup` and its conflicting
 * files returned, else null. Any other failure throws. `--autostash` carries what is not committed (protected paths)
 * over the rebase; when it does not apply back, the branch is reset to its commit before with them restored, and throws.
 */
export async function rebaseWorktree(exec: Exec, cleanup: Exec, root: string, mainBranch: string, stack: string | null = null): Promise<string[] | null> {
  // From a stack commit only the task's own commits are replayed: the predecessors' land on the target in their own form.
  const ontoArgs = stack === null ? [`refs/heads/${mainBranch}`] : ["--onto", `refs/heads/${mainBranch}`, stack];
  const headBefore = await git(exec, root, ["rev-parse", "HEAD"]);
  const started = await exec(["git", "rebase", "--autostash", ...ontoArgs], { cwd: root });
  const rebase = await continueResolved(exec, cleanup, root, stack ?? `refs/heads/${mainBranch}`, mainBranch, started);
  if (passed(rebase)) {
    // An autostash that did not apply cleanly leaves conflict markers and the stash: on the commit before it applies.
    const unmerged = nulList(await git(exec, root, ["diff", "--name-only", "--diff-filter=U", "-z"]));
    if (unmerged.length === 0) return null;
    await git(cleanup, root, ["reset", "-q", "--hard", headBefore]);
    await git(cleanup, root, ["stash", "pop", "-q", "--index"]);
    const branch = await git(cleanup, root, ["branch", "--show-current"]);
    throw new Error(
      `the autostash did not apply after the rebase onto ${mainBranch}: ${branch} in ${root} was reset to ${headBefore} with its uncommitted changes restored, they conflict on ${unmerged.join(", ")}`,
    );
  }
  const open = await rebaseInProgress(cleanup, root);
  const conflicts = open ?? [];
  if (open !== null || rebase.killed) await cleanup(["git", "rebase", "--abort"], { cwd: root });
  if (conflicts.length > 0 && !rebase.killed) return conflicts;
  throw new Error(`rebase onto ${mainBranch} failed: ${outputTail(rebase.output)}`);
}

/** The commit merging `theirs` into `ours` (first parent `ours`), built without a worktree; null with the conflicting paths. */
export async function mergeCommit(exec: Exec, cwd: string, ours: string, theirs: string, message: string): Promise<{ commit: string | null; conflicts: string[] }> {
  const base = await git(exec, cwd, ["merge-base", ours, theirs]);
  const { tree, conflicts } = await mergeTrees(exec, cwd, base, ours, theirs);
  if (conflicts.length > 0) return { commit: null, conflicts };
  return { commit: await git(exec, cwd, ["commit-tree", "--no-gpg-sign", tree, "-p", ours, "-p", theirs, "-m", message]), conflicts: [] };
}

/**
 * Brings the target into the branch of `root`; the conflicting files, else null. A stack commit always rebases (only the
 * task's own commits replay); a branch holding the target stays as it is; one to keep (`keepCommits`) or with merge
 * commits of its own gets the target merged in; any other is rebased.
 */
async function integrateTarget(exec: Exec, cleanup: Exec, root: string, task: MergedTask, stack: string | null, keepCommits: boolean): Promise<string[] | null> {
  if (stack !== null) return rebaseWorktree(exec, cleanup, root, task.mainBranch, stack);
  if (!(await targetMoved(exec, root, task))) return null;
  const target = `refs/heads/${task.mainBranch}`;
  const hasMergeCommits = Number(await git(exec, root, ["rev-list", "--merges", "--count", `${target}..HEAD`])) > 0;
  if (!keepCommits && !hasMergeCommits) return rebaseWorktree(exec, cleanup, root, task.mainBranch);
  const head = await git(exec, root, ["rev-parse", "HEAD"]);
  const { commit, conflicts } = await mergeCommit(exec, root, head, target, `Merge ${task.mainBranch} into ${task.branch}`);
  if (commit === null) return conflicts;
  await git(exec, root, ["merge", "--ff-only", "--quiet", commit]);
  return null;
}

/**
 * A rebase that stopped although git's rerere staged a recorded resolution for every conflict: no unmerged path, no
 * conflict marker in what is staged. Continues it, once per commit of the branch at most, while it stops that way, and
 * logs the files so resolved. Answers the last rebase command's result; any other state is left as it is for the
 * caller (a stop on unmerged paths, a killed command, a failure), which aborts the rebase as before.
 */
async function continueResolved(exec: Exec, cleanup: Exec, root: string, upstream: string, mainBranch: string, rebase: CommandResult): Promise<CommandResult> {
  try {
    let left: number | null = null;
    while (!passed(rebase) && !rebase.killed) {
      const open = await rebaseInProgress(cleanup, root);
      if (open === null || open.length > 0) return rebase;
      const staged = nulList(await git(cleanup, root, ["diff", "--cached", "--name-only", "-z"]));
      if (staged.length === 0) return rebase;
      const check = await cleanup(["git", "diff", "--cached", "--check"], { cwd: root });
      if (check.output.includes("leftover conflict marker")) return rebase;
      left ??= Number(await git(cleanup, root, ["rev-list", "--count", `${upstream}..ORIG_HEAD`]));
      if (!(left > 0)) return rebase;
      left--;
      console.error(`merge: the rebase onto ${mainBranch} in ${root} stopped on conflicts git's rerere resolved, continuing: ${staged.join(", ")}`);
      rebase = await exec(["git", "rebase", "--continue"], { cwd: root, env: { GIT_EDITOR: "true" } });
    }
  } catch (error) {
    console.error(`merge: looking at the stopped rebase onto ${mainBranch} in ${root}: ${errorText(error)}`);
  }
  return rebase;
}

/**
 * Makes the task branch one commit on top of its base (`taskBase`), of the tree it holds now. A rebase then conflicts
 * only on what the task changes in net, and a merge of the main branch the coder made is folded in.
 */
async function squashOntoBase(exec: Exec, root: string, task: MergedTask, message: string): Promise<void> {
  const head = await git(exec, root, ["rev-parse", "HEAD"]);
  const base = await taskBase(exec, root, task);
  if (head === base) return;
  const oneCommit = (await git(exec, root, ["rev-list", "--parents", "-n", "1", "HEAD"])) === `${head} ${base}`;
  if (oneCommit && (await git(exec, root, ["show", "-s", "--format=%B", "HEAD"])) === message) return;
  const commit = await git(exec, root, ["commit-tree", "--no-gpg-sign", `${head}^{tree}`, "-p", base, "-m", message]);
  await git(exec, root, ["update-ref", "-m", `factory: squash ${task.branch}`, "HEAD", commit, head]);
}

/** 0 means nothing staged, 1 something. Any other exit is a git failure, never "nothing to commit". */
async function hasStagedChanges(exec: Exec, root: string): Promise<boolean> {
  const staged = await exec(["git", "diff", "--cached", "--quiet"], { cwd: root });
  if (staged.killed || (staged.exitCode !== 0 && staged.exitCode !== 1)) throw new Error(`git diff --cached: ${outputTail(staged.output)}`);
  return staged.exitCode === 1;
}

/** Commits everything in the task worktree but protected paths with `message`. Returns HEAD, also when there was nothing to commit. */
async function commitWorktree(exec: Exec, root: string, message: string, protectedGlobs: string[]): Promise<string> {
  await git(exec, root, [...(await addAllArgs(exec, root)), ...protectedGlobs.map((glob) => `:(exclude,glob)${glob}`)]);
  if (await hasStagedChanges(exec, root)) await git(exec, root, ["commit", "--quiet", "--no-verify", "--no-gpg-sign", "-m", message]);
  return git(exec, root, ["rev-parse", "HEAD"]);
}

/** The subjects a squash lists: `onto..head` oldest first, without merges and stack commits (a conflict task's replaced head sits on one). */
export async function squashSubjects(exec: Exec, root: string, onto: string, head: string): Promise<string[]> {
  const log = await git(exec, root, ["log", "--reverse", "--no-merges", "--format=%s", `${onto}..${head}`]);
  return log.split("\n").filter((subject) => subject !== "" && !subject.startsWith(STACK_SUBJECT));
}

/**
 * The commit a squash lands for the gated `head` on `onto` (`MergeInput.squash`): `ref` set to `head`, then
 * one commit of `head`'s tree on `onto`. `head` itself when it is one commit on `onto` or `onto` (then no ref is set).
 * Never on the target's tip of now: a target that moved during the gates fails the move (`TARGET_MOVED_EXIT`).
 */
export async function squashCommit(exec: Exec, root: string, head: string, onto: string, squash: SquashLanding): Promise<string> {
  if (head === onto) return head;
  // A conflict task's one commit replaced the task commits: a merge of every tip keeps them all under the ref.
  const parents = [...squash.replaced, head].flatMap((tip) => ["-p", tip]);
  const kept = squash.replaced.length === 0 ? head : await git(exec, root, ["commit-tree", "--no-gpg-sign", `${head}^{tree}`, ...parents, "-m", `factory: the commits of ${squash.ref}`]);
  await git(exec, root, ["update-ref", "-m", "factory: the wave's commits", squash.ref, kept]);
  const subjects = await squashSubjects(exec, root, onto, kept);
  // A merge of the target into the branch is no single commit on `onto`: it is squashed too.
  const isOneCommitOnOnto = (await git(exec, root, ["rev-list", "--parents", "-n", "1", head])) === `${head} ${onto}`;
  if (kept === head && subjects.length === 1 && isOneCommitOnOnto) return head;
  const commit = await git(exec, root, ["commit-tree", "--no-gpg-sign", `${head}^{tree}`, "-p", onto, "-m", squash.message(subjects)]);
  const [landing, gated] = await Promise.all([git(exec, root, ["rev-parse", `${commit}^{tree}`]), git(exec, root, ["rev-parse", `${head}^{tree}`])]);
  if (landing !== gated) throw new Error(`the squash commit ${commit} has the tree ${landing}, not the gated ${gated}`);
  return commit;
}

/** Commit the removal of those `acceptanceTests` that `onto..HEAD` added (they prove the wave, they do not stay); the new HEAD. */
async function deleteAcceptanceTests(exec: Exec, root: string, onto: string, acceptanceTests: readonly string[]): Promise<string> {
  const added = await git(exec, root, ["diff", "--name-only", "--diff-filter=A", onto, "HEAD"]);
  const files = added.split("\n").filter((path) => acceptanceTests.includes(path));
  if (files.length > 0) {
    await git(exec, root, ["rm", "-q", "--", ...files]);
    await git(exec, root, ["commit", "-q", "--no-gpg-sign", "-m", "chore: remove the acceptance tests"]);
  }
  return git(exec, root, ["rev-parse", "HEAD"]);
}

const RENDERED_DIR = ".docs";
/** The message of a plan landing's render commit on top of its central tip. */
const RENDER_COMMIT_MESSAGE = "docs: render the module map";

/** The tree of `commit` with its rendered paths replaced by `renderedFiles` (relative to `.docs`) under `worktree`, built on a scratch index. */
async function renderedTree(exec: Exec, root: string, commit: string, worktree: string, renderedFiles: string[]): Promise<string> {
  const scratch = await mkdtemp(join(tmpdir(), "factory-render-index-"));
  const env = { GIT_INDEX_FILE: join(scratch, "index") };
  try {
    await git(exec, root, ["read-tree", commit], env);
    const committedPaths = (await git(exec, root, ["ls-files"], env)).split("\n").filter(isRenderedPath);
    const rendered = renderedFiles.map((file) => `${RENDERED_DIR}/${file}`);
    // Committed pages the render no longer writes are absent from the worktree, so `add -A` removes them.
    const pathspecs = [...new Set([...committedPaths, ...rendered])];
    if (pathspecs.length > 0) await git(exec, root, [`--work-tree=${worktree}`, "add", "-A", "-f", "--", ...pathspecs], env);
    return await git(exec, root, ["write-tree"], env);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** A commit of `tree` with `head`'s parents, author and message. */
async function foldedCommit(exec: Exec, root: string, head: string, tree: string): Promise<string> {
  const fields = await git(exec, root, ["show", "-s", "--date=raw", "--format=%P%x00%an%x00%ae%x00%ad%x00%B", head]);
  const [parents, name, email, date, message] = fields.split("\0");
  const parentArgs = parents.split(" ").flatMap((parent) => ["-p", parent]);
  const author = { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_AUTHOR_DATE: date };
  return git(exec, root, ["commit-tree", "--no-gpg-sign", tree, ...parentArgs, "-m", message], author);
}

/**
 * Renders the module map of `head` (the HEAD of `root`) into a commit checked out in `root` (`reset --keep`, so
 * uncommitted protected paths stay); `head` itself when the render changes nothing.
 * - `keepCommits`: a child commit of `head`, since another repository may pin `head` itself
 * - else `head` folded: the rendered tree with `head`'s parents, author and message
 */
async function renderMapInto(exec: Exec, root: string, head: string, keepCommits: boolean): Promise<string> {
  const worktree = await mkdtemp(join(tmpdir(), "factory-render-"));
  try {
    const render = await renderMap(root, { store: await repoStoreName(root), commit: head, out: join(worktree, RENDERED_DIR) });
    const tree = await renderedTree(exec, root, head, worktree, render.files);
    if (tree === (await git(exec, root, ["rev-parse", `${head}^{tree}`]))) return head;
    const commit = keepCommits ? await git(exec, root, ["commit-tree", "--no-gpg-sign", tree, "-p", head, "-m", RENDER_COMMIT_MESSAGE]) : await foldedCommit(exec, root, head, tree);
    await git(exec, root, ["reset", "-q", "--keep", commit]);
    return commit;
  } finally {
    await rm(worktree, { recursive: true, force: true });
  }
}

async function mergeWorktree(input: MergeInput, gates: GateData[]): Promise<MergeResult> {
  const { exec, cleanup, root, round, task, config, intent } = input;
  const asIs = input.asIs === true;
  const keepCommits = input.keepCommits === true;
  const status = input.status ?? (() => undefined);
  const message = input.message ?? commitMessageFallback(task.title);
  const text = commitText(message);
  type Failed = Extract<MergeResult, { kind: "failed" }>;
  const fail = (error: string, checkoutCollides?: string[]): Failed => ({ kind: "failed", merge: { ok: false, commit: null, error, depsSynced: false }, ...(checkoutCollides && { checkoutCollides }) });
  // Unlike `outputTail`, no "killed" for an empty output: these commands ran to their exit code.
  const tail = (output: string) => output.trim().slice(-ERROR_TAIL_CHARS);

  const { primary, gitDir } = await primaryCheckout(exec, root);
  const lock = join(gitDir, "factory-merge.lock");
  // A rebase in progress may hold the coder's resolution: it fails the merge here, it is never aborted.
  await assertCheckoutReady(exec, root, task.branch);

  // A branch merged as it is gets its commits and nothing else: what lies uncommitted stays so. Its review left the
  // worktree clean, so anything in it now (since the review) is somebody's work, which the merge gates must not
  // see and their cleanup must not delete.
  if (asIs) {
    if (await worktreeChanges(exec, root, true)) return { kind: "dirty" };
  } else {
    status("commit");
    await prepareTaskBranch(exec, root, task, config.protected, text);
  }
  let ontoBefore = await taskBase(exec, root, task);
  const mergeGates = input.gates ?? config.merge_gates;
  const sameGates = JSON.stringify(mergeGates) === JSON.stringify(input.roundGates ?? config.gates);

  // Brought in before it queues: a conflict goes to the coder at once, without a place in the queue.
  status(`bring ${task.mainBranch} in`);
  const stack = await stackBase(exec, root, task);
  const conflicts = await integrateTarget(exec, cleanup, root, task, stack, keepCommits);
  if (conflicts) return { kind: "conflict", files: conflicts, stack };

  /** The landing commit before the module map was rendered into it, while the branch holds the render that did not land. */
  let unrendered: string | null = null;
  /** Checks the unrendered commit out again: a retry brings the target into it, a stop leaves no render on the branch. */
  const dropRender = async () => {
    if (unrendered === null) return;
    await git(cleanup, root, ["reset", "-q", "--keep", unrendered]);
    unrendered = null;
  };
  const withRenderedMap = async (head: string, renderFailed: (reason: string) => void): Promise<string> => {
    try {
      const rendered = await renderMapInto(exec, root, head, keepCommits);
      if (rendered !== head) unrendered = head;
      return rendered;
    } catch (error) {
      renderFailed(`rendering the module map failed: ${errorText(error)}`);
      return head;
    }
  };

  /** The ticket's turn: rebase, merge gates, move the target. Again from the rebase when the target moved anyway. */
  const turn = async (): Promise<MergeResult> => {
    // Rebase, gates, move: again from the rebase while another merge lands on the main branch during the gates.
    let moveResult: CommandResult;
    let head: string;
    let landing: string;
    for (let attempt = 1; ; attempt++) {
      await dropRender();
      // The first attempt brings the target in only when it moved since that before the queue.
      if (attempt > 1 || (await targetMoved(exec, root, task))) {
        status(attempt === 1 ? `bring ${task.mainBranch} in` : `bring ${task.mainBranch} in again, it moved (attempt ${attempt})`);
        const stack = await stackBase(exec, root, task);
        const conflicts = await integrateTarget(exec, cleanup, root, task, stack, keepCommits);
        if (conflicts) return { kind: "conflict", files: conflicts, stack };
      }
      // The rebase brings the target's .gitignore: a file it stopped ignoring is somebody's work, not merge gate output.
      if (asIs && (await worktreeChanges(exec, root, true))) return { kind: "dirty" };
      const onto = await taskBase(exec, root, task);
      const unpruned = await git(exec, root, ["rev-parse", "HEAD"]);
      if (!asIs && !input.ignoreStaleNotes) {
        const stale = await staleNotesOfChange(exec, root, onto, unpruned);
        if (stale.length > 0) return { kind: "stale_notes", files: stale };
      }
      const marked = await conflictMarkerFiles(exec, root, onto, unpruned);
      if (marked.length > 0) return { kind: "conflict_markers", files: marked };
      // Removed before the gates so the gated tree is the landed one; a retry's rebase keeps the removal commit and finds
      // nothing left to remove.
      head = input.acceptanceTests ? await deleteAcceptanceTests(exec, root, onto, input.acceptanceTests) : unpruned;
      const removedAcceptanceTests = head !== unpruned;
      // Merge gates that are the round's gates, on the base the round passed them on (the squash keeps the tree), would
      // only repeat that run.
      const isRoundTree = onto === ontoBefore && sameGates && !removedAcceptanceTests;
      const skip = isRoundTree || (input.gated != null && head === input.gated);
      if (!skip && mergeGates.length > 0) status("merge gates");
      const gateRun = await runGates(skip ? [] : mergeGates, {
        root,
        exec,
        cleanup,
        ...(input.baseEnv ? { base: async () => onto } : {}),
        recordAs: { kind: input.recordAs.kind, wave: input.recordAs.wave, plan: input.recordAs.plan, task: input.recordAs.task },
        // A type check of `gates` must not queue behind test runs: it takes the gates queue, every other command a test slot.
        gatesQueue: config.gates,
        // Checked clean above: what lies untracked after the gates is their output, which a retry must not see.
        clean: asIs,
        stop: input.stop ?? (() => false),
      });
      gates.push(...gateRun.steps.map((step): GateData => ({ ...step, round, phase: "merge_gates" })));
      const { failing } = gateRun;
      if (failing !== null) return { kind: "gate_failed", run: { ...gateRun, failing } };
      ontoBefore = onto;
      // The fast-forward moves the target to HEAD: an `asIs` working tree must be what was gated.
      if (asIs && (await worktreeChanges(exec, root, false))) return { kind: "dirty" };
      // After the gates: the render adds only rendered pages, which no gate judges.
      const { renderFailed } = input;
      if (renderFailed && config.render_map && head !== onto) head = await withRenderedMap(head, renderFailed);

      status("fast-forward");
      await assertCheckoutReady(exec, root, task.branch);
      const target = await git(exec, primary, ["rev-parse", `refs/heads/${task.mainBranch}`]);
      landing = input.squash === undefined ? head : await squashCommit(exec, root, head, onto, input.squash);
      // A squash commit is no branch tip: the move fast-forwards to the commit itself.
      await intent({ commit: landing, before: target });
      moveResult = await moveBranch({ exec, cleanup, cwd: root, branch: task.mainBranch, commit: landing, before: target, name: landing === head ? task.branch : landing, status });
      if (moveResult.exitCode === TARGET_MOVED_EXIT && attempt < MERGE_ATTEMPTS) continue;
      const refused = `update of ${task.mainBranch} refused: ${tail(moveResult.output)}`;
      if (moveResult.exitCode === CHECKOUT_RESET_EXIT) return fail(refused, nulList(moveResult.stdout));
      if (moveResult.exitCode === TARGET_MOVED_EXIT) return { ...fail(refused), movedEveryAttempt: true };
      if (!passed(moveResult)) return fail(refused);
      break;
    }
    // Landed: the render stays.
    unrendered = null;
    const [before, moved] = moveResult.stdout.trim().split(" ");
    const commit = await git(cleanup, primary, ["rev-parse", `refs/heads/${task.mainBranch}`]);
    if (commit !== landing) return fail(`${task.mainBranch} is at ${commit} after the update, not at the task's commit ${landing}`);
    const files = numstat(await git(cleanup, primary, ["diff", "--numstat", "--no-renames", "-z", before, commit]));
    const changed = files.map((file) => file.path);
    const { taskId, task: taskKey, wave, plan } = input.recordAs;
    if (taskId !== null && taskKey !== null) await recordRunFact({ fact: "merge", at: new Date().toISOString(), wave, plan, task: taskKey, taskId, commit, files });
    const merged = (commit: string, error: string | null, depsSynced: boolean): MergeResult => ({
      kind: "merged",
      merge: { ok: true, commit, error, depsSynced, files: changed.length, config: changed.includes("factory.yaml") },
    });

    // Hooks install into the primary only: another worktree, or a target checked out nowhere, gets none.
    if (moved !== "primary") return merged(commit, null, false);
    if (!changed.some((path) => LOCKFILES.includes(basename(path)))) return merged(commit, null, false);
    for (const argv of config.hooks.after_merge) {
      status(`after_merge ${argv.join(" ")}`);
      // Under the merge lock, so two tasks never install into the primary checkout at once; its wait counts in the
      // hook's limit. `-o`: a process the hook leaves behind does not hold the lock.
      const limit = hookTimeoutMs();
      const hook = await exec(["flock", "-o", lock, ...argv], { cwd: primary, timeoutMs: limit });
      gates.push({ ...gateStep(argv, hook), round, phase: "after_merge" });
      if (hook.timedOut) return merged(commit, `after_merge failed: ${timedOut(`hooks.after_merge ${argv.join(" ")}`, limit)}: ${tail(hook.output)}`, false);
      if (!passed(hook)) return merged(commit, `after_merge failed: ${argv.join(" ")}: ${tail(hook.output)}`, false);
    }
    return merged(commit, null, true);
  };

  // Owners are unique per merge: two merges of one process queue as two takers.
  const queue = pool<string>({ dir: join(gitDir, MERGE_QUEUE_DIR), size: 1, pollMs: QUEUE_POLL_MS });
  const owner = crypto.randomUUID();
  let queuedConflict: MergeResult | null = null;
  /** Between looks: report the place, sleep (a cancelled `exec` ends it), bring in a merge ahead that landed. */
  const waitInQueue = async (): Promise<boolean> => {
    const waiters = await queue.look();
    const waitersAhead = waiters.findIndex((waiter) => waiter.owner === owner);
    const holders = (await queue.isHeld(MERGE_SLOT)) ? 1 : 0;
    status(`queued for merge, ${waitersAhead + holders} ahead`);
    if ((await exec(["sleep", String(QUEUE_POLL_MS / 1000)], { cwd: root })).killed) return true;
    // A merge ahead landed: bring it in now, a conflict leaves the queue and goes to the coder.
    if (!(await targetMoved(exec, root, task))) return false;
    status(`bring ${task.mainBranch} in, a merge ahead landed`);
    const stack = await stackBase(exec, root, task);
    const moved = await integrateTarget(exec, cleanup, root, task, stack, keepCommits);
    if (moved) queuedConflict = { kind: "conflict", files: moved, stack };
    return moved !== null;
  };
  const slot = await queue.take(owner, { choose: () => queue.holdFree(), stop: input.stop ?? (() => false), wait: waitInQueue });
  if (slot === null) return queuedConflict ?? fail("cancelled while queued for merge");
  try {
    return await turn();
  } finally {
    await queue.release(slot);
    await dropRender();
  }
}

/** `git diff --numstat --no-renames -z` as a merge fact's files: a binary file's `-` counts are null. */
function numstat(output: string): MergeFact["files"] {
  return nulList(output).map((record) => {
    const [added, removed, ...pathParts] = record.split("\t");
    const count = (text: string) => (text === "-" ? null : Number(text));
    return { path: pathParts.join("\t"), added: count(added), removed: count(removed) };
  });
}

interface BranchMove {
  exec: Exec;
  /** Runs the move itself, which a cancel must not cut in half. */
  cleanup: Exec;
  /** Inside the repository: its merge lock and primary checkout are found from here. */
  cwd: string;
  branch: string;
  /** Where `branch` moves to; it must descend from `before`. */
  commit: string;
  /** `branch`'s tip as the caller read it. */
  before: string;
  /** A commit-ish of `commit` for the fast-forward and the reflog (a branch name or the commit itself). */
  name: string;
  status?: (text: string) => void;
}

/**
 * Moves `branch` to `commit` under the merge lock (`MOVE_TARGET_SCRIPT`); exit `TARGET_MOVED_EXIT` when the branch
 * moved meanwhile, `CHECKOUT_RESET_EXIT` when its checkout's uncommitted changes conflict with it, nothing moved. Each
 * try takes the lock or gives up at once. The update is not killed by a cancel: a fast-forward cut in half leaves the
 * branch's checkout partly updated. The wait between tries is, and a lock that stays taken ends in a timeout.
 */
export async function moveBranch(move: BranchMove): Promise<CommandResult> {
  const { exec, cleanup, cwd, branch, commit, before, name } = move;
  const { primary, gitDir } = await primaryCheckout(exec, cwd);
  const lock = join(gitDir, "factory-merge.lock");
  const argv = [
    "flock", "-n", "-E", String(LOCK_BUSY_EXIT), lock, "sh", MOVE_TARGET_SCRIPT,
    primary, branch, name, commit, before, String(TARGET_MOVED_EXIT), String(CHECKOUT_RESET_EXIT),
  ];
  for (const deadline = Date.now() + LOCK_WAIT_MS; ; ) {
    const result = await cleanup(argv, { cwd, maxStdoutChars: 100_000 });
    if (result.exitCode !== LOCK_BUSY_EXIT) return result;
    if (Date.now() > deadline) throw new Error(timedOut(`the wait for the merge lock ${lock}`, LOCK_WAIT_MS));
    move.status?.("wait for the merge lock");
    if ((await exec(["sleep", "1"], { cwd })).killed) throw new Error("cancelled while waiting for the merge lock");
  }
}

export async function mergeTask(input: MergeInput): Promise<MergeOutcome> {
  const gates: GateData[] = [];
  try {
    return { gates, result: await mergeWorktree(input, gates) };
  } catch (error) {
    return { gates, result: { kind: "failed", merge: { ok: false, commit: null, error: errorText(error), depsSynced: false } } };
  }
}
