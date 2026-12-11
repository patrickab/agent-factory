/**
 * `waves.remove`: a wave's record deleted with its tasks (`removeWaveWithTasks`), and its branch when nothing of it
 * can be lost.
 * - Holds the wave runner's lock for the whole removal: no poke starts a runner meanwhile
 * - Every refusal comes before anything is deleted; a task is removed as `tasks.remove` removes it (`droppedWork`)
 * - Deletes only a branch the target has all of and no open wave holds
 */
import { deleteTask, localBranchExists } from "../task/launch.ts";
import { unlockFile } from "../base/lock.ts";
import { runCommand } from "../base/run.ts";
import { droppedWork } from "../task/task-steps.ts";
import { refusal, type TaskView } from "../task/task-views.ts";
import { FactoryError, isBusy, oneLine, short } from "../base/util.ts";
import { detachOrphanedBranch } from "./wave-cancel.ts";
import { findWave, liveWaveRunners, listWaves, lockWave, readWave, removeWave, waveLockPath, waveRecords } from "./wave-store.ts";
import { withTaskLock } from "./wave-task-steps.ts";
import { removalBlockers, taskView } from "./wave-views.ts";

/** `waves.remove` removes a done task with its wave: it refuses only a running task or one waiting for its answer. */
function requireRemovable(view: TaskView): void {
  const refused = refusal(view, "tasks.remove", null);
  if (refused !== null) throw refused;
}

export async function removeWaveWithTasks(waveId: string, force: boolean): Promise<{ removed: string }> {
  const { declaration } = await findWave(waveId);
  const { id, repo } = declaration;
  const shown = short(id);
  try {
    await lockWave(id);
  } catch (error) {
    if (isBusy(error)) throw new FactoryError("refused", `wave ${shown} has a runner, cancel it first`);
    throw error;
  }
  try {
    if ((await liveWaveRunners(id)).length > 0) throw new FactoryError("refused", `wave ${shown} has a runner, cancel it first`);
    const removed = (await readWave(id)).fold;
    const { stage, branch, started, target } = removed;
    const blockers = removalBlockers(removed, await listWaves({ scope: "open" }));
    if (blockers.length > 0) {
      const names = blockers.map((fold) => `${fold.tag} (${short(fold.id)}, ${fold.stage}, ${fold.started ? "started on its change" : "not started"})`).join(", ");
      const one = blockers.length === 1;
      throw new FactoryError("refused", `wave ${shown}: the ${one ? "wave" : "waves"} ${names} ${one ? "comes" : "come"} after it, cancel or remove ${one ? "that" : "those"} first`);
    }
    const records = await waveRecords(id);
    for (const record of records) {
      try {
        const view = await taskView(record);
        requireRemovable(view);
        await droppedWork(record, force, stage === "merged" && view.state === "done");
      } catch (error) {
        if (error instanceof FactoryError) throw new FactoryError(error.code, `wave ${shown}: ${error.message}`, error.detail);
        throw error;
      }
    }
    for (const record of records) {
      await withTaskLock(
        record,
        async (view) => requireRemovable(view),
        async (view) => {
          await droppedWork(record, force, stage === "merged" && view.state === "done");
          await deleteTask(record);
        },
      );
    }
    // Before the branch: `git branch -D` refuses a branch a worktree has checked out.
    await detachOrphanedBranch(repo, declaration.branch);
    // Only a branch the target has all of: a merged wave's (a `squash` wave's runner deleted it already, its commits
    // stay under their ref, which the factory never deletes), or an empty one of a wave that never started. Any other
    // branch may hold work nobody merged.
    const empty = async () => (await runCommand(["git", "merge-base", "--is-ancestor", branch, target], { cwd: repo })).exitCode === 0;
    const isHeldByOpenWave = (await listWaves({ repo, scope: "open" })).some(({ fold }) => fold.id !== id && fold.branch === branch && fold.stage !== "merged" && fold.stage !== "cancelled");
    if (!isHeldByOpenWave && (await localBranchExists(repo, branch)) && (stage === "merged" || (!started && (await empty())))) {
      const deleted = await runCommand(["git", "branch", "-D", branch], { cwd: repo });
      if (deleted.exitCode !== 0) throw new FactoryError("failed", `wave ${shown}: deleting its branch ${branch} failed: ${oneLine(deleted.output)}`);
    }
    await removeWave(id);
    return { removed: id };
  } finally {
    await unlockFile(waveLockPath(id)).catch(() => undefined);
  }
}
