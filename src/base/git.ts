/**
 * Git facts a factory task needs, as thin calls over the command runner (`Exec`).
 * - Nothing here but `removeUntracked` writes the checkout's own index or its files: staging goes through a scratch
 *   index. `removeUntracked` leaves ignored files alone
 */
import { existsSync, realpathSync } from "node:fs";
import { copyFile, mkdtemp, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { Exec } from "./run.ts";
import { onPath } from "./spawn.ts";
import { FactoryError, outputTail } from "./util.ts";

/** Upper bound of what one git call may print: path lists and file contents, never a whole patch. */
const GIT_STDOUT_MAX_CHARS = 4_000_000;
/** What a diff keeps of its patch. The review caps it again, far lower. */
const PATCH_KEEP_CHARS = 1_000_000;
/** `git patch-id` prints the id (40 hex), a space and a commit id. */
const PATCH_ID_CHARS = 40;

/** Lockfiles: their bodies are noise in a review and go last in a patch. A change to one makes a merge run `hooks.after_merge`. */
export const LOCKFILES = ["uv.lock", "package-lock.json", "bun.lock", "bun.lockb"];

/** Stdout of `git <args>` in `cwd`, trimmed. Throws with the end of the output when git fails. */
export async function git(exec: Exec, cwd: string, args: string[], env?: Record<string, string>): Promise<string> {
  const result = await exec(["git", ...args], { cwd, env, maxStdoutChars: GIT_STDOUT_MAX_CHARS });
  if (result.exitCode !== 0 || result.killed) {
    throw new Error(`git ${args.join(" ")}: ${outputTail(result.output)}`);
  }
  if (result.stdoutTruncated) throw new Error(`git ${args.join(" ")}: more than ${GIT_STDOUT_MAX_CHARS} characters of output`);
  return result.stdout.trim();
}

/** The names of the repository's local branches. */
export async function localBranches(exec: Exec, cwd: string): Promise<string[]> {
  const refs = (await git(exec, cwd, ["for-each-ref", "--format=%(refname:short)", "refs/heads"])).split("\n");
  return refs.filter((name) => name !== "");
}

/** Git's own limit on a ref name's length is far below this. */
const BRANCH_NAME_MAX_CHARS = 1000;

/** The short name of the branch checked out in `cwd`: a linked worktree answers its own. */
export async function checkedOutBranch(exec: Exec, cwd: string | undefined): Promise<string> {
  if (cwd === undefined) throw new FactoryError("invalid", "the call has no cwd to read the checked-out branch from");
  const result = await exec(["git", "symbolic-ref", "--quiet", "--short", "HEAD"], { cwd, maxStdoutChars: BRANCH_NAME_MAX_CHARS });
  if (result.exitCode !== 0) throw new FactoryError("refused", `${cwd} has no branch checked out; check out the branch the work lands on`);
  return result.stdout.trim();
}

export function nulList(text: string): string[] {
  return text.split("\0").filter((path) => path !== "");
}

/** `git merge-tree --write-tree` of `theirs` onto `ours` from `base`: the tree and the conflicting paths. */
export async function mergeTrees(exec: Exec, cwd: string, base: string, ours: string, theirs: string): Promise<{ tree: string; conflicts: string[] }> {
  const result = await exec(["git", "merge-tree", "--write-tree", "-z", "--name-only", "--no-messages", `--merge-base=${base}`, ours, theirs], { cwd, maxStdoutChars: 4_000_000 });
  if (result.killed || (result.exitCode !== 0 && result.exitCode !== 1)) throw new Error(`git merge-tree: ${result.output.trim()}`);
  const [tree = "", ...paths] = nulList(result.stdout);
  return { tree, conflicts: result.exitCode === 1 ? [...new Set(paths)] : [] };
}

export type TaskGit = { branch: string; mainBranch: string; baseSha: string };

/** Primary checkout of the repository `cwd` belongs to, and its git directory (where the merge lock lives). */
export async function primaryCheckout(exec: Exec, cwd: string): Promise<{ primary: string; gitDir: string }> {
  const gitDir = await git(exec, cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  return { primary: dirname(gitDir), gitDir };
}

/**
 * `git add -A` arguments that leave out untracked nested repositories: one without a commit makes `add` fail, one
 * with a commit would be staged as a gitlink. Git lists both with a trailing slash.
 */
export async function addAllArgs(exec: Exec, root: string, env?: Record<string, string>): Promise<string[]> {
  const nested = nulList(await git(exec, root, ["ls-files", "--others", "--exclude-standard", "-z"], env)).filter((path) => path.endsWith("/"));
  return ["add", "-A", "--", ".", ...nested.map((path) => `:(exclude,literal)${path.slice(0, -1)}`)];
}

/**
 * Tree id of the working tree of `root` as it is now: tracked and untracked files, ignored ones left out. Staged in a
 * scratch copy of its index: the checkout's own index stays as it is.
 */
export async function snapshotTree(exec: Exec, root: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "factory-index-"));
  try {
    const index = await git(exec, root, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
    const env = { GIT_INDEX_FILE: join(dir, "index") };
    // The copy keeps the index's mtime: git re-reads a file whose stat time is not older than the index ("racily
    // clean"); with a fresh mtime a same-size edit within that time slips through as unchanged.
    if (existsSync(index)) {
      await copyFile(index, env.GIT_INDEX_FILE);
      const { atime, mtime } = await stat(index);
      await utimes(env.GIT_INDEX_FILE, atime, mtime);
    }
    await git(exec, root, await addAllArgs(exec, root, env), env);
    return await git(exec, root, ["write-tree"], env);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The working tree of `root` (`snapshotTree`) as a commit on HEAD; no branch, index or file is touched. */
export async function snapshotCommit(exec: Exec, root: string, message: string): Promise<string> {
  const tree = await snapshotTree(exec, root);
  const head = await git(exec, root, ["rev-parse", "HEAD"]);
  return await git(exec, root, ["commit-tree", "--no-gpg-sign", tree, "-p", head, "-m", message]);
}

/**
 * The task's git identity. Throws when `cwd` is not the root of a linked git worktree on a branch with at least one
 * commit, or the branch it merges into (`target`, `settings.branch`) does not exist. A task never runs in the
 * repository's main checkout: that tree is the user's.
 */
export async function taskGit(exec: Exec, cwd: string, target: string): Promise<TaskGit> {
  const lines = await git(exec, cwd, ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-dir", "--git-common-dir", "HEAD"]);
  const [toplevel, gitDir, commonDir, baseSha] = lines.split("\n");
  if (realpathSync(toplevel) !== realpathSync(cwd)) throw new Error(`${cwd} is not the root of its git checkout (${toplevel})`);
  if (gitDir === commonDir) throw new Error(`${cwd} is the repository's main checkout: a factory task runs in a git worktree of its own`);
  const branch = await git(exec, cwd, ["symbolic-ref", "--short", "HEAD"]);
  if ((await exec(["git", "rev-parse", "--verify", "--quiet", `refs/heads/${target}`], { cwd })).exitCode !== 0) {
    throw new Error(`the branch ${target} does not exist`);
  }
  if (branch === target) throw new Error(`the worktree is on ${target} itself: a task works on a branch of its own`);
  return { branch, mainBranch: target, baseSha };
}

/** Whether `ancestor` is an ancestor of (or is) `commit`. Throws when git fails otherwise. */
export async function isAncestor(exec: Exec, root: string, ancestor: string, commit: string): Promise<boolean> {
  const result = await exec(["git", "merge-base", "--is-ancestor", ancestor, commit], { cwd: root });
  if (result.exitCode === 0 || result.exitCode === 1) return result.exitCode === 0 && !result.killed;
  throw new Error(`git merge-base --is-ancestor ${ancestor} ${commit}: ${outputTail(result.output)}`);
}

type TaskBaseInput = Pick<TaskGit, "mainBranch" | "baseSha">;

/**
 * The stack commit the task started on (`baseSha`): set while HEAD still descends from it and it is not on the target,
 * i.e. it holds predecessors' changes that are not the task's. Null otherwise, also once rebased off it or pruned.
 */
export async function stackBase(exec: Exec, root: string, task: TaskBaseInput, head = "HEAD"): Promise<string | null> {
  if (!task.baseSha) return null;
  // A stack commit a rebase left behind is unreachable and may be pruned.
  const isCommit = (await exec(["git", "cat-file", "-e", `${task.baseSha}^{commit}`], { cwd: root })).exitCode === 0;
  if (!isCommit) return null;
  const isOnTarget = await isAncestor(exec, root, task.baseSha, `refs/heads/${task.mainBranch}`);
  if (isOnTarget) return null;
  return (await isAncestor(exec, root, task.baseSha, head)) ? task.baseSha : null;
}

/**
 * The commit the task's own change sits on: its stack commit, else the merge base of HEAD and its target branch. What
 * is in it is not the task's. The diff is taken against it, and `factory.yaml` and the role prompts are read from it.
 */
export async function taskBase(exec: Exec, root: string, task: TaskBaseInput, head = "HEAD"): Promise<string> {
  return (await stackBase(exec, root, task, head)) ?? git(exec, root, ["merge-base", head, `refs/heads/${task.mainBranch}`]);
}

/** Whether the target branch holds commits the task branch does not build on yet. */
export async function targetMoved(exec: Exec, root: string, task: Pick<TaskGit, "mainBranch">): Promise<boolean> {
  return !(await isAncestor(exec, root, `refs/heads/${task.mainBranch}`, "HEAD"));
}

const GIT_OPERATIONS = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"];

/** The git operations (merge, cherry-pick, revert, rebase) that are in progress in `root`, by their state path. */
async function operationsInProgress(exec: Exec, root: string): Promise<string[]> {
  const paths = await git(exec, root, ["rev-parse", "--path-format=absolute", ...GIT_OPERATIONS.flatMap((name) => ["--git-path", name])]);
  return GIT_OPERATIONS.filter((_name, index) => existsSync(paths.split("\n")[index]));
}

/** Throws unless `root` is on `branch` with no merge, cherry-pick, revert or rebase in progress. */
export async function assertCheckoutReady(exec: Exec, root: string, branch: string): Promise<void> {
  // First: a rebase in progress also detaches HEAD, and the operation is the useful thing to name.
  const operations = await operationsInProgress(exec, root);
  if (operations.length > 0) throw new Error(`a git operation is in progress in the task checkout (${operations.join(", ")})`);
  const current = await git(exec, root, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (current !== branch) throw new Error(`the task checkout is on ${current === "HEAD" ? "a detached HEAD" : current}, not on ${branch}`);
}

/** The conflicting (unmerged) files of a rebase in progress in `root`, or null when no rebase is in progress. */
export async function rebaseInProgress(exec: Exec, root: string): Promise<string[] | null> {
  const operations = await operationsInProgress(exec, root);
  if (!operations.some((name) => name.startsWith("rebase-"))) return null;
  return nulList(await git(exec, root, ["diff", "--name-only", "--diff-filter=U", "-z"]));
}

/**
 * True when tracked files in `root` differ from HEAD, staged or not; with `untracked`, also untracked files that are not
 * ignored (explicit: porcelain follows `status.showUntrackedFiles` and `git clean` does not).
 */
export async function worktreeChanges(exec: Exec, root: string, untracked: boolean): Promise<boolean> {
  return (await git(exec, root, ["status", "--porcelain", `--untracked-files=${untracked ? "normal" : "no"}`])) !== "";
}

/** Deletes the untracked files of `root` that are not ignored. Never `-x`: ignored files (caches, deps) stay. */
export async function removeUntracked(exec: Exec, root: string): Promise<void> {
  await git(exec, root, ["clean", "-fdq"]);
}

/** Aborts a rebase that a killed merge left behind in `root`. `exec` must be one a cancel does not stop. */
export async function abortLeftoverRebase(exec: Exec, root: string): Promise<void> {
  const operations = await operationsInProgress(exec, root);
  if (operations.some((name) => name.startsWith("rebase-"))) await git(exec, root, ["rebase", "--abort"]);
}

export interface TaskDiff {
  /** What the diff is taken against, a commit or a tree. */
  base: string;
  /** Changed paths relative to the repo root. A rename lists both of its paths. */
  paths: string[];
  /** Source first, lockfiles last. Cut at a size no review reads. */
  patch: string;
}

/** The tree `tree` (`snapshotTree`: untracked files included) against `base`. `LOCKFILES` go last in the patch. */
export async function treeDiff(exec: Exec, root: string, base: string, tree: string): Promise<TaskDiff> {
  const paths = await diffPaths(exec, root, base, tree);
  // Fixed prefixes and no external diff tool: the patch must not depend on the user's git config.
  const patchOf = async (pathspecs: string[]) => {
    const argv = ["git", "diff", "--no-color", "--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/", base, tree, "--", ...pathspecs];
    const result = await exec(argv, { cwd: root, maxStdoutChars: PATCH_KEEP_CHARS });
    if (result.exitCode !== 0 || result.killed) throw new Error(`git diff: ${outputTail(result.output)}`);
    return result.stdout;
  };
  const source = await patchOf([".", ...LOCKFILES.map((name) => `:(exclude,glob)**/${name}`)]);
  const locks = await patchOf(LOCKFILES.map((name) => `:(glob)**/${name}`));
  return { base, paths, patch: source + locks };
}

/** The paths that differ between `base` and `tree`, in git's (byte-sorted) order. A rename lists both of its paths. */
async function diffPaths(exec: Exec, root: string, base: string, tree: string): Promise<string[]> {
  return nulList(await git(exec, root, ["diff", "--no-renames", "--name-only", "-z", base, tree]));
}

/** The paths that differ between `base` and the working tree of `root` (`snapshotTree`: untracked files included). */
export async function worktreeChangedPaths(exec: Exec, root: string, base: string): Promise<string[]> {
  return diffPaths(exec, root, base, await snapshotTree(exec, root));
}

/** A line `git diff --check` reports for a conflict marker it finds in an added line. */
const CONFLICT_MARKER_REPORT = /^(.+):\d+: leftover conflict marker$/;

/**
 * The files of `base..head` whose added lines hold a merge's conflict markers, sorted: `git diff --check` reports a
 * marker line and the file at `head` opens a conflict (`<<<<<<<`). A lone `=======` (a setext heading) is no conflict.
 */
export async function conflictMarkerFiles(exec: Exec, root: string, base: string, head: string): Promise<string[]> {
  const check = await exec(["git", "-c", "core.quotePath=false", "diff", "--check", "--no-color", base, head], { cwd: root, maxStdoutChars: GIT_STDOUT_MAX_CHARS });
  // Exit 2: the check found problems, whitespace ones included.
  const isCheckRun = check.exitCode === 0 || check.exitCode === 2;
  if (check.killed || !isCheckRun || check.stdoutTruncated) throw new Error(`git diff --check ${base} ${head}: ${outputTail(check.output)}`);
  const reported = check.stdout.split("\n").flatMap((line) => CONFLICT_MARKER_REPORT.exec(line)?.[1] ?? []);
  if (reported.length === 0) return [];
  const grep = await exec(["git", "--literal-pathspecs", "grep", "-l", "-z", "-E", "^<<<<<<<( |$)", head, "--", ...new Set(reported)], { cwd: root, maxStdoutChars: GIT_STDOUT_MAX_CHARS });
  // Exit 1: no file matched.
  if (grep.killed || (grep.exitCode !== 0 && grep.exitCode !== 1)) throw new Error(`git grep in ${head}: ${outputTail(grep.output)}`);
  return nulList(grep.stdout).map((match) => match.slice(`${head}:`.length)).sort();
}

/**
 * The patch id of `tree` against `base` (`git patch-id --stable`): the same for the same change whatever `base` is,
 * so a rebase without conflict keeps it.
 */
export async function changeId(exec: Exec, root: string, base: string, tree: string): Promise<string> {
  const script = 'git diff --no-color --no-ext-diff --full-index "$1" "$2" | git patch-id --stable';
  const result = await exec(["sh", "-c", script, "sh", base, tree], { cwd: root, maxStdoutChars: PATCH_ID_CHARS });
  if (result.exitCode !== 0 || result.killed) throw new Error(`git patch-id: ${outputTail(result.output)}`);
  return result.stdout;
}

export interface FileCounts {
  path: string;
  /** Lines; 0 for a binary file. */
  added: number;
  removed: number;
}

/** Added and removed lines per changed path of `tree` against `base`, no renames. */
export async function diffFileCounts(exec: Exec, root: string, base: string, tree: string): Promise<FileCounts[]> {
  const fields = nulList(await git(exec, root, ["diff", "--no-renames", "--no-ext-diff", "--numstat", "-z", base, tree]));
  return fields.map((field) => {
    const [added = "", removed = "", ...path] = field.split("\t");
    return { path: path.join("\t"), added: Number(added) || 0, removed: Number(removed) || 0 };
  });
}

const MISSING_OBJECT_ERROR = /bad object|bad revision|unknown revision|not a valid object name/;

/** What `read` answers, or null when an object it names is no longer in the repository (gc, deleted branch). */
async function ifPresent<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof Error && MISSING_OBJECT_ERROR.test(error.message)) return null;
    throw error;
  }
}

/** `diffFileCounts`, or null when `base` or `tree` is no longer in the repository. */
export async function diffFileCountsIfPresent(exec: Exec, root: string, base: string, tree: string): Promise<FileCounts[] | null> {
  return ifPresent(diffFileCounts(exec, root, base, tree));
}

/** The short hash and subject line of each of `commits` (full hashes) still in the repository, by full hash: one git spawn. */
export async function commitTitlesIfPresent(exec: Exec, root: string, commits: readonly string[]): Promise<Map<string, { hash: string; title: string }>> {
  if (commits.length === 0) return new Map();
  const output = await git(exec, root, ["log", "--no-walk", "--ignore-missing", "--format=%H%x00%h%x00%s", ...commits]);
  const lines = output.split("\n").filter((line) => line !== "");
  return new Map(lines.map((line) => {
    const [full = "", hash = "", title = ""] = line.split("\0");
    return [full, { hash, title }] as const;
  }));
}

/**
 * Deletes the package snapshots of the worktree `path` (btrfs subvolumes, `agent-subvol` when on PATH), for a caller
 * that removes the worktree next: one call each, where `git worktree remove` deletes every file of them.
 */
export async function dropPackageSnapshots(exec: Exec, path: string): Promise<void> {
  if (existsSync(path) && onPath("agent-subvol") !== null) await exec(["agent-subvol", "drop", path], { cwd: dirname(path) });
}

/** Where a worktree named `name` of `repo` lies when `agent-worktree` does not choose. */
export function worktreePath(repo: string, name: string): string {
  return resolve(repo, "..", "worktrees", basename(repo), name);
}
