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
 * The task session (`pi/task-session.ts`) calls it at a Pi turn boundary, never while a tool runs.
 */
import { assertCheckoutReady, git, isAncestor, mergeTrees, snapshotCommit } from "../base/git.ts";
import type { Exec } from "../base/run.ts";
import type { Task } from "./state.ts";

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

/** Makes `tree` the working tree and moves the checked-out branch to `commit`, whose tree becomes the index. */
async function placeTree(exec: Exec, root: string, commit: string, tree: string): Promise<void> {
  await git(exec, root, ["read-tree", "-u", "--reset", tree]);
  await git(exec, root, ["update-ref", "HEAD", commit]);
  await git(exec, root, ["reset", "-q", commit]);
}
