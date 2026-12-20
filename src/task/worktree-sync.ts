/**
 * Brings a running coder's worktree up to a commit of its mainBranch (contract target-sync, task side). A merge, never
 * a rebase: the task's base (merge-base of HEAD and mainBranch) becomes the synced commit, so its squash stays its own work.
 * - HEAD becomes a merge commit of HEAD and the commit, built without the worktree (`mergeTrees`). A commit never holds
 *   markers: when HEAD itself (the coder's earlier rounds) conflicts with the commit, nothing is synced, and the task's
 *   merge hands that conflict to the coder
 * - The working tree gets the commit merged into its snapshot (tracked and untracked files; ignored ones untouched):
 *   uncommitted work is kept, a file both sides changed holds conflict markers. The index is HEAD's afterwards
 * - All or nothing: a failing step puts back the snapshot and the HEAD before
 * - A git operation in progress (the coder's own rebase or merge) is left alone
 * - `boundarySync` is the sync at a coder's turn or run boundary, never while a tool runs, for both coder paths: the
 *   Pi task session (`pi/task-session.ts`) and a thread coder's run end (`thread-task.ts`). Outside a wave the
 *   mainBranch is the repository's target and only a green tip (`targetGate`) merges. The coder is told only of a
 *   conflict, or, outside a wave, of an affected sync: a wave's orchestrator hears of the rest from the wave's sync record
 * - `worktreeRefusal`: the one check that a file-writing tool call stays inside the task's worktree, for both paths
 */
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { assertCheckoutReady, git, isAncestor, mergeTrees, primaryCheckout, snapshotCommit } from "../base/git.ts";
import type { Exec } from "../base/run.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { errorText } from "../base/util.ts";
import type { Task } from "./state.ts";
import type { TaskRecord } from "./tasks.ts";

/** Custom type of the message that tells the coder of a sync of its worktree. */
export const SYNC_MESSAGE_TYPE = "factory-sync";

/** The plan's sync facts (`plan/sync-facts.ts`), handed in by the caller: this tier may not import them. */
export interface SyncFacts {
  targetGate(repo: string, target: string, commit: string, fallbackOrigin: string | null, env: RunnerEnv): Promise<{ state: string }>;
  changedFiles(cwd: string, from: string, to: string): Promise<string[]>;
  touchedFiles(root: string, base: string): Promise<string[]>;
  affectedFiles(repo: string, commit: string | null, changed: readonly string[], touched: readonly string[]): Promise<string[]>;
  syncMessage(input: { cwd: string; from: string; to: string; files: string[]; conflicts: string[] }): Promise<string>;
}

export interface WorktreeSync {
  /** The task's base before the sync: the merge-base of HEAD and the synced commit. */
  from: string;
  /** The synced commit: the task's base now. */
  to: string;
  /** Files of the working tree left with conflict markers, sorted. */
  conflicts: string[];
}

/** Merges `commit` into the worktree `root` of `task`; null when HEAD holds it already, conflicts with it or a git operation is in progress. */
export async function syncWorktree(exec: Exec, root: string, task: Pick<Task, "branch" | "mainBranch">, commit: string): Promise<WorktreeSync | null> {
  if (await isAncestor(exec, root, commit, "HEAD")) return null;
  const isCheckoutReady = await assertCheckoutReady(exec, root, task.branch).then(() => true, () => false);
  if (!isCheckoutReady) return null;
  const head = await git(exec, root, ["rev-parse", "HEAD"]);
  const from = await git(exec, root, ["merge-base", head, commit]);
  const headMerge = await mergeTrees(exec, root, from, head, commit);
  if (headMerge.conflicts.length > 0) return null;
  const work = await snapshotCommit(exec, root, "chore: the coder's working tree before the sync");
  const workMerge = await mergeTrees(exec, root, from, work, commit);
  const message = `Merge ${task.mainBranch} into ${task.branch}`;
  const merged = await git(exec, root, ["commit-tree", "--no-gpg-sign", headMerge.tree, "-p", head, "-p", commit, "-m", message]);
  try {
    await placeTree(exec, root, merged, workMerge.tree);
  } catch (error) {
    await placeTree(exec, root, head, `${work}^{tree}`);
    throw error;
  }
  return { from, to: commit, conflicts: workMerge.conflicts.sort() };
}

/**
 * Merges the mainBranch's tip into the worktree `cwd` of a running coder's `task`; the text the coder must read of it,
 * null when none. A failure is logged and leaves the coder's turn as it is.
 */
export async function boundarySync(exec: Exec, cwd: string, task: Pick<Task, "branch" | "mainBranch">, record: Pick<TaskRecord, "wave" | "repo" | "origin"> | undefined, facts: SyncFacts): Promise<string | null> {
  try {
    return await syncNotice(exec, cwd, task, record, facts);
  } catch (error) {
    console.error(`factory: the sync of the worktree ${cwd} failed: ${errorText(error)}`);
    return null;
  }
}

async function syncNotice(exec: Exec, cwd: string, task: Pick<Task, "branch" | "mainBranch">, record: Pick<TaskRecord, "wave" | "repo" | "origin"> | undefined, facts: SyncFacts): Promise<string | null> {
  // Outside a wave the mainBranch is the repository's target: no orchestrator decides, and only a green tip merges.
  const isLone = record?.wave == null;
  const tip = await git(exec, cwd, ["rev-parse", `refs/heads/${task.mainBranch}`]);
  if (isLone) {
    if (await isAncestor(exec, cwd, tip, "HEAD")) return null;
    const repo = record?.repo ?? (await primaryCheckout(exec, cwd)).primary;
    if ((await facts.targetGate(repo, task.mainBranch, tip, record?.origin ?? null, process.env)).state !== "green") return null;
  }
  const sync = await syncWorktree(exec, cwd, task, tip);
  if (sync === null) return null;
  if (sync.conflicts.length === 0 && !isLone) return null;
  const changed = await facts.changedFiles(cwd, sync.from, sync.to);
  const files = await facts.affectedFiles(cwd, null, changed, await facts.touchedFiles(cwd, sync.to));
  if (sync.conflicts.length === 0 && files.length === 0) return null;
  return facts.syncMessage({ cwd, ...sync, files });
}

/** `path` resolved from `cwd` as Pi's tools resolve it (`@` and `~` prefixes), symlinks of its existing part followed. */
function realTarget(path: string, cwd: string): string {
  const expanded = path.replace(/^@/, "").replace(/^~(?=$|\/)/, homedir());
  const missingParts: string[] = [];
  let existing = resolve(cwd, expanded);
  while (!existsSync(existing)) {
    missingParts.unshift(basename(existing));
    existing = dirname(existing);
  }
  return join(realpathSync(existing), ...missingParts);
}

function isInside(root: string, path: string): boolean {
  const fromRoot = relative(root, path);
  return fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot);
}

/** Why the call of `tool` writing `paths` must not run: one lies outside the worktree `cwd`; null when it may. */
export function worktreeRefusal(tool: string, paths: readonly string[], cwd: string): string | null {
  const worktree = realpathSync(cwd);
  const outside = paths.filter((path) => !isInside(worktree, realTarget(path, cwd)));
  if (outside.length === 0) return null;
  return `${tool} refused: ${outside.join(", ")} lies outside your worktree ${worktree}. Write with paths relative to the worktree; a path into the repository's main checkout means the same relative path in the worktree`;
}

/** Makes `tree` the working tree and moves the checked-out branch to `commit`, whose tree becomes the index. */
async function placeTree(exec: Exec, root: string, commit: string, tree: string): Promise<void> {
  await git(exec, root, ["read-tree", "-u", "--reset", tree]);
  await git(exec, root, ["update-ref", "HEAD", commit]);
  await git(exec, root, ["reset", "-q", commit]);
}
