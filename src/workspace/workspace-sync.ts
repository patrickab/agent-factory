/**
 * `workspaces.sync`: brings the target's green tip into a workspace's worktree at its agent's turn boundary (contract
 * `workspaces`, section Sync of `workspace-internals`), as a task outside a wave syncs: `syncWorktree` merges, only a
 * green tip (`targetGate`) does, and a tip that is not green merges nothing.
 * - `conflict` lists the files of the worktree holding markers (the sync's and those left from before); with none, the
 *   files where the branch's own commits conflict with the tip (`syncWorktree` merges nothing there, no markers)
 * - Neither found clears `conflict`; the state follows it unless a review runs
 * - The slot's packages are refreshed after every sync, a merge or not: the agent may have edited a lockfile
 * - The whole sync holds the record's lock, so a land or release cannot start while the worktree is merged into
 */
import type { WorkspaceState, WorkspaceSync } from "../answers.ts";
import { conflictMarkerFiles, git, mergeTrees, snapshotTree } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { FactoryError, short } from "../base/util.ts";
import { targetGate } from "../plan/sync-facts.ts";
import { refreshSlotPackages } from "../pool/pi-slots-folder.ts";
import { syncWorktree, type WorktreeSync } from "../task/worktree-sync.ts";
import { findWorkspace, restingState, withWorkspace, type WorkspaceRecord } from "./workspaces.ts";

/** States whose worktree the sync may change. */
const SYNCABLE_STATES: readonly WorkspaceState[] = ["open", "conflict", "reviewing"];

export async function syncWorkspace(id: string, env: RunnerEnv): Promise<WorkspaceSync> {
  const { id: exactId } = await findWorkspace(id);
  // Under the record's lock: a land cannot start while the worktree is merged into.
  return withWorkspace(exactId, async (record, save) => {
    if (record.state === "landing") throw new FactoryError("refused", `workspace ${short(record.id)} is landing: sync it once the land ended (tasks.wait)`);
    if (!SYNCABLE_STATES.includes(record.state) || record.path === null) {
      throw new FactoryError("refused", `workspace ${short(record.id)} is ${record.state} and holds no worktree: open a new one with workspaces.open`);
    }
    const path = record.path;
    const tip = await git(runCommand, record.repo, ["rev-parse", `refs/heads/${record.target}`]);
    const sync = await mergeGreenTip(record, path, tip, env);
    const conflictFiles = await worktreeConflict(path, tip, sync);
    const conflict = conflictFiles.length === 0 ? null : { files: conflictFiles, target: record.target };
    await save({ ...record, conflict, state: stateAfterSync(record.state, conflict) });
    const merged = sync === null ? 0 : Number(await git(runCommand, path, ["rev-list", "--count", `${sync.from}..${sync.to}`]));
    const base = await git(runCommand, path, ["merge-base", "HEAD", tip]);
    return { merged, base, conflict, reinstalled: await refreshSlotPackages(path) };
  });
}

/** `tip` merged into the worktree when it is green; null when it is not or nothing merged. */
async function mergeGreenTip(record: WorkspaceRecord, path: string, tip: string, env: RunnerEnv): Promise<WorktreeSync | null> {
  const gate = await targetGate(record.repo, record.target, tip, null, env);
  if (gate.state !== "green") return null;
  return syncWorktree(runCommand, path, { branch: record.branch, mainBranch: record.target }, tip);
}

/** The files with markers in the worktree, sorted; with none, the files where HEAD conflicts with `tip`. */
async function worktreeConflict(path: string, tip: string, sync: WorktreeSync | null): Promise<string[]> {
  const markerFiles = await conflictMarkerFiles(runCommand, path, "HEAD", await snapshotTree(runCommand, path));
  const syncConflicts = sync?.conflicts ?? [];
  if (markerFiles.length > 0 || syncConflicts.length > 0) return [...new Set([...syncConflicts, ...markerFiles])].sort();
  const mergeBase = await git(runCommand, path, ["merge-base", "HEAD", tip]);
  return (await mergeTrees(runCommand, path, mergeBase, "HEAD", tip)).conflicts.sort();
}

/** A review keeps its state; an open workspace's state follows its conflict. */
function stateAfterSync(state: WorkspaceState, conflict: WorkspaceRecord["conflict"]): WorkspaceState {
  return state === "open" || state === "conflict" ? restingState(conflict) : state;
}
