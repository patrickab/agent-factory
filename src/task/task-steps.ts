/**
 * The steps of a task that need nothing of its wave: what removing it drops, a command to it at rest, and its diff.
 * - A command to a resting task goes through a new runner, once the last one has ended
 * - The steps that read or change a task's wave (its lookup, its checked actions, pokes): `wave/wave-task-steps.ts`
 */
import { sendCommand, liveRunners, localBranchExists, unmergedWork, type RunnerEnv, type UnmergedWork } from "./launch.ts";
import { taskMainBranch } from "./session-inbox.ts";
import type { TaskRecord } from "./tasks.ts";
import { diffFileCounts, git, treeDiff } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import { FactoryError, plural, short } from "../base/util.ts";

/** `tasks.diff`: the patch of the task's branch against where it branched off its target, and its files' counts. */
export async function taskDiff(record: TaskRecord): Promise<{ diff: string; files: Awaited<ReturnType<typeof diffFileCounts>> }> {
  const target = await taskMainBranch(record.sessionDir, record.sessionId);
  if (target === undefined) throw new FactoryError("refused", `task ${short(record.id)} has not started yet, so it has no diff`);
  if (!(await localBranchExists(record.repo, record.branch))) throw new FactoryError("refused", `the branch ${record.branch} of task ${short(record.id)} does not exist`);
  const base = await git(runCommand, record.repo, ["merge-base", `refs/heads/${record.branch}`, `refs/heads/${target}`]);
  const tree = await git(runCommand, record.repo, ["rev-parse", `refs/heads/${record.branch}^{tree}`]);
  const diff = await treeDiff(runCommand, record.repo, base, tree);
  const files = await diffFileCounts(runCommand, record.repo, base, tree);
  return { diff: diff.patch, files };
}

async function requireNoRunner(record: TaskRecord): Promise<void> {
  if ((await liveRunners(record)).length > 0) throw new FactoryError("busy", `the runner of task ${short(record.id)} is still ending, try again in a few seconds`);
}

/** A command for a task at rest goes through a new runner; the last one must have ended first. */
export async function sendToRestingTask(record: TaskRecord, message: string, env: RunnerEnv | undefined): Promise<void> {
  await requireNoRunner(record);
  await sendCommand(record, message, env);
}

/** `1 unmerged commit (not on main)`, the count always named. */
function unmergedText(work: UnmergedWork, target: string | undefined): string {
  return `${plural(work.commits, "unmerged commit")} (not on ${target ?? "any other branch"})`;
}

/**
 * What removing the task would drop; refused (detail `force`) without `force` when that is anything. `landed`: its
 * commits are merged whatever its branch holds (a done task of a merged wave: squashed or rebased, they are copies there).
 */
export async function droppedWork(record: TaskRecord, force: boolean, landed = false): Promise<string | null> {
  const target = await taskMainBranch(record.sessionDir, record.sessionId);
  const work = await unmergedWork(record, target);
  if (landed) work.commits = 0;
  const dropsWork = work.commits > 0;
  if (dropsWork && !force) {
    throw new FactoryError("refused", `task ${short(record.id)} has ${unmergedText(work, target)}, give force: true to remove it anyway`, { force: true });
  }
  return dropsWork ? unmergedText(work, target) : null;
}
