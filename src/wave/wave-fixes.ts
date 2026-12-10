/**
 * The fix tasks the factory adds itself: a wave's conflict tasks and the reviewer's `fix:` tasks, and the fix task of a
 * plan's landing stop (`landPlan` in `plan-store.ts` declares its fix wave).
 * - A markers commit holds both sides of a conflict between markers; its fix task resolves them on a branch started there
 */
import { git, mergeTrees, taskBase } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import type { PlanState, Tier } from "../answers.ts";
import { CONFLICT_TASKS } from "../task/state.ts";
import { FactoryError } from "../base/util.ts";
import type { NewWaveEvent, WaveConflict, WaveFold, WaveTaskEntry } from "./wave-record.ts";
import { validateTaskSpecs, waveTaskState, type TaskStates } from "./wave-tasks.ts";

/** How many commit subjects of each side a conflict task's request names. */
const SUBJECTS_SHOWN = 20;

/**
 * The events that send a wave whose rebase onto its target conflicted back to building: a
 * `conflict` event (the branch's tip `head`, the target's tip `onto`, the conflicting files of their merge, else
 * `rebaseFiles`) and the task `conflict-<n>` that resolves it, its request naming the files and the subjects of both
 * sides' commits. Null once the wave had `CONFLICT_TASKS`: the conflict blocks it.
 */
export async function conflictTask(fold: WaveFold, phase: "review" | "merge", rebaseFiles: readonly string[]): Promise<{ key: string; events: NewWaveEvent[] } | null> {
  const count = fold.conflicts.length;
  if (count >= CONFLICT_TASKS) return null;
  const { repo, branch, target } = fold;
  const head = await git(runCommand, repo, ["rev-parse", `refs/heads/${branch}`]);
  const onto = await git(runCommand, repo, ["rev-parse", `refs/heads/${target}`]);
  const base = await taskBase(runCommand, repo, { mainBranch: target, baseSha: fold.base }, head);
  const merged = await mergeTrees(runCommand, repo, base, onto, head);
  const files = merged.conflicts.length > 0 ? merged.conflicts : [...rebaseFiles];
  const subjects = (tip: string) => commitSubjects(repo, base, tip, files);
  let n = count + 1;
  while (fold.tasks.some((task) => task.key === `conflict-${n}`)) n++;
  const key = `conflict-${n}`;
  // A file one side deleted holds no markers: the merge keeps the other side's version.
  const has = async (rev: string, file: string) => (await runCommand(["git", "cat-file", "-e", `${rev}:${file}`], { cwd: repo })).exitCode === 0;
  const marked: string[] = [];
  const deleted: string[] = [];
  for (const file of files) {
    const [inOnto, inHead] = [await has(onto, file), await has(head, file)];
    if (inOnto && inHead) marked.push(`- ${file}`);
    else if (inHead) deleted.push(`- ${file}: ${target} deleted it, the wave changed it; your worktree holds the wave's version`);
    else if (inOnto) deleted.push(`- ${file}: the wave deleted it, ${target} changed it; your worktree holds ${target}'s version`);
    else marked.push(`- ${file}`);
  }
  const request = [
    `The wave's branch ${branch} conflicts with ${target}. Your worktree is on ${target}'s tip ${onto.slice(0, 12)} with the wave's whole change (${head.slice(0, 12)}) and its conflict markers committed on it as one commit.`,
    ...(marked.length === 0 ? [] : [`These files hold both versions between conflict markers (<<<<<<< ${onto.slice(0, 12)}… is ${target}, >>>>>>> ${head.slice(0, 12)}… is the wave):\n${marked.join("\n")}`]),
    ...(deleted.length === 0 ? [] : [`One side deleted these files, the other changed them (no markers): keep, delete or move what the change meant:\n${deleted.join("\n")}`]),
    `Commits of ${target} on them since the wave branched off:\n${await subjects(onto)}`,
    `Commits of the wave on them:\n${await subjects(head)}`,
    "Resolve every conflict keeping what both sides meant, remove the markers, leave the rest of the wave's change as it is.",
  ].join("\n\n");
  const spec: WaveTaskEntry = { key, title: `fix: resolve the conflict of ${fold.tag} with ${target}`, request, after: [], id: crypto.randomUUID() };
  return { key, events: [{ kind: "conflict", phase, key, head, onto, files }, { kind: "tasks", tasks: [spec] }] };
}

/**
 * Puts the wave's branch on the target's tip the conflict recorded (from the tip it recorded; there already: nothing),
 * so its conflict task's commit lands on it. Any other tip, or the branch checked out somewhere: `failed`.
 */
export async function conflictBranch(fold: WaveFold, conflict: WaveConflict): Promise<void> {
  const tip = await git(runCommand, fold.repo, ["rev-parse", `refs/heads/${fold.branch}`]);
  if (tip === conflict.onto) return;
  if (tip !== conflict.head) throw new FactoryError("failed", `its branch ${fold.branch} moved since the conflict of ${conflict.key} (${tip.slice(0, 12)}, not ${conflict.head.slice(0, 12)}): waves.cancel, or merge it by hand and waves.retry`);
  const worktrees = await git(runCommand, fold.repo, ["worktree", "list", "--porcelain"]);
  if (worktrees.split("\n").includes(`branch refs/heads/${fold.branch}`)) throw new FactoryError("failed", `its branch ${fold.branch} is checked out in a worktree: remove that worktree, then waves.retry`);
  await git(runCommand, fold.repo, ["update-ref", "-m", `factory: ${fold.branch} onto ${fold.target} for ${conflict.key}`, `refs/heads/${fold.branch}`, conflict.onto, conflict.head]);
}

/**
 * The latest conflict's task was cancelled or removed while the wave's branch sits on the target's tip `conflictBranch`
 * moved it to: the branch goes back to the tip the conflict recorded (`update-ref` from that tip only), so no review
 * sees an empty diff and records `merged` without the wave's change. The detail of the block, or null when nothing
 * is to undo.
 */
export async function undoConflictBranch(fold: WaveFold, states: TaskStates): Promise<string | null> {
  const conflict = fold.conflicts.at(-1);
  if (conflict === undefined) return null;
  const task = fold.tasks.find((candidate) => candidate.key === conflict.key);
  if (task !== undefined && waveTaskState(task, states) !== "cancelled") return null;
  const tip = await git(runCommand, fold.repo, ["rev-parse", `refs/heads/${fold.branch}`]);
  if (tip !== conflict.onto) return null;
  const why = `its conflict task ${conflict.key} was cancelled`;
  const worktrees = await git(runCommand, fold.repo, ["worktree", "list", "--porcelain"]);
  if (worktrees.split("\n").includes(`branch refs/heads/${fold.branch}`)) {
    return `${why} and its branch ${fold.branch} is still on ${fold.target}'s ${conflict.onto.slice(0, 12)}, checked out in a worktree: remove that worktree, put it back on ${conflict.head.slice(0, 12)}, then waves.retry`;
  }
  await git(runCommand, fold.repo, ["update-ref", "-m", `factory: ${fold.branch} back from ${fold.target}, ${conflict.key} cancelled`, `refs/heads/${fold.branch}`, conflict.head, conflict.onto]);
  return `${why}: its branch ${fold.branch} is back on ${conflict.head.slice(0, 12)}; waves.retry rebases it again, or waves.cancel`;
}

/**
 * The commit a conflict task's branch starts on: the wave's change (`head`) merged onto the target's tip `onto` with the
 * conflict markers left, one parent `onto`. Made in the repository, so no folder is needed.
 */
export async function markersCommit(fold: WaveFold, conflict: WaveConflict): Promise<string> {
  const base = await taskBase(runCommand, fold.repo, { mainBranch: fold.target, baseSha: fold.base }, conflict.head);
  const merged = await mergeTrees(runCommand, fold.repo, base, conflict.onto, conflict.head);
  const subject = `chore: ${fold.tag}'s change on ${fold.target} with its conflict markers`;
  return git(runCommand, fold.repo, ["commit-tree", merged.tree, "-p", conflict.onto, "-m", subject]);
}

/** The subjects of `base..tip`'s commits on `files` as bullets, at most `SUBJECTS_SHOWN`. */
async function commitSubjects(repo: string, base: string, tip: string, files: readonly string[]): Promise<string> {
  const lines = (await git(runCommand, repo, ["log", "--no-merges", "--format=%s", `${base}..${tip}`, "--", ...files])).split("\n").filter(Boolean);
  const shown = lines.slice(0, SUBJECTS_SHOWN).map((subject) => `- ${subject}`);
  if (lines.length > SUBJECTS_SHOWN) shown.push(`- and ${lines.length - SUBJECTS_SHOWN} more`);
  return shown.length === 0 ? "- (none on these files)" : shown.join("\n");
}

/** A landing stop's fix: what its task does, the commit the central branch moves to first (none: it stays), its request. */
export type LandingFix = { stop: string; markers: string | null; request: string };

const RESOLVE_MARKERS = "Resolve every conflict keeping what both sides meant, remove the markers, leave the rest as it is.";

/**
 * The plan's target `targetTip` merged into its central branch at `central` with the conflict markers left, parents
 * [central, target]; the files are those of the merge, else `rebaseFiles` (a landing rebase that conflicted).
 */
export async function targetConflictFix(plan: PlanState, central: string, targetTip: string, rebaseFiles: readonly string[] = []): Promise<LandingFix> {
  const { repo, branch, target } = plan;
  const base = await git(runCommand, repo, ["merge-base", central, targetTip]);
  const merged = await mergeTrees(runCommand, repo, base, central, targetTip);
  const files = merged.conflicts.length > 0 ? merged.conflicts : [...rebaseFiles];
  const subject = `chore: ${target} merged into ${branch} with its conflict markers`;
  const markers = await git(runCommand, repo, ["commit-tree", "--no-gpg-sign", merged.tree, "-p", central, "-p", targetTip, "-m", subject]);
  const request = [
    `Merging ${target} into the plan's central branch ${branch} conflicts. Your worktree is on the merge of ${target}'s tip ${targetTip.slice(0, 12)} into ${branch}'s ${central.slice(0, 12)}, committed with its conflict markers (<<<<<<< is ${branch}, >>>>>>> is ${target}; a file one side deleted holds the other side's version).`,
    `The conflicting files:\n${files.map((file) => `- ${file}`).join("\n")}`,
    `Commits of ${target} on them since ${branch} branched off:\n${await commitSubjects(repo, base, targetTip, files)}`,
    `Commits of ${branch} on them:\n${await commitSubjects(repo, base, central, files)}`,
    RESOLVE_MARKERS,
  ].join("\n\n");
  return { stop: `resolve the conflict of ${target} merged into ${branch}`, markers, request };
}

/**
 * The plan worktree's uncommitted changes, kept as commit `kept` (`git stash create`: first parent the commit they were
 * made on) under `ref`, merged onto the synced central tip `synced` with the conflict markers left, one parent `synced`.
 */
export async function worktreeConflictFix(plan: PlanState, synced: string, kept: string, ref: string, files: readonly string[]): Promise<LandingFix> {
  const { repo, branch, target, worktree } = plan;
  const madeOn = await git(runCommand, repo, ["rev-parse", `${kept}^1`]);
  const merged = await mergeTrees(runCommand, repo, madeOn, synced, kept);
  const subject = `chore: the uncommitted changes of ${worktree} on ${branch} with their conflict markers`;
  const markers = await git(runCommand, repo, ["commit-tree", "--no-gpg-sign", merged.tree, "-p", synced, "-m", subject]);
  const conflicting = merged.conflicts.length > 0 ? merged.conflicts : files;
  const request = [
    `The plan's worktree ${worktree} held uncommitted changes that conflict with ${branch} once ${target} was merged into it. They are kept as commit ${kept.slice(0, 12)} under ${ref}, the worktree was reset clean.`,
    `Your worktree is on ${branch}'s synced tip ${synced.slice(0, 12)} with those changes merged in, committed with their conflict markers (<<<<<<< is ${branch}, >>>>>>> is the uncommitted changes) in:\n${conflicting.map((file) => `- ${file}`).join("\n")}`,
    `${RESOLVE_MARKERS} A change the synced tip already covers is dropped.`,
  ].join("\n\n");
  return { stop: `resolve the uncommitted changes of ${worktree} on ${branch}`, markers, request };
}

/** The fix of a red gate on the central branch's tip `commit`: the central branch stays. */
export function gateFailureFix(plan: PlanState, commit: string, failure: { step: string; tail: string; log: string }): LandingFix {
  const request = [
    `The merge gate \`${failure.step}\` fails on the plan's central branch ${plan.branch} at ${commit.slice(0, 12)}, so the plan cannot land on ${plan.target}. Its full output: ${failure.log}`,
    `The end of its output:\n\n${failure.tail}`,
    "Make the gate pass: fix the code it finds broken, not the gate.",
  ].join("\n\n");
  return { stop: `make the merge gate ${failure.step} pass on ${plan.branch}`, markers: null, request };
}

/** How many `fix:` tasks the factory adds from a wave's fit findings; past it the wave blocks, `rejected`. */
export const REVIEWER_FIX_CAP = 3;

/**
 * The events of a fit pass's `fix:` task: a pending task `fix-<n>` titled `fix: ...` (a `tasks` event
 * `by: "reviewer"`); null once the wave has its `REVIEWER_FIX_CAP` of them. `fold` is the wave under its log lock.
 */
export function reviewerFixEvents(fold: WaveFold, fix: { title: string; request: string; model?: Tier }): { key: string; events: NewWaveEvent[] } | null {
  const bare = fix.title.trim().replace(/^fix:\s*/i, "");
  const started = fold.fixes;
  if (started >= REVIEWER_FIX_CAP) return null;
  const keys = new Set(fold.tasks.map((task) => task.key));
  let n = started + 1;
  while (keys.has(`fix-${n}`)) n++;
  const key = `fix-${n}`;
  const tasks = validateTaskSpecs([{ key, title: `fix: ${bare}`, request: fix.request, model: fix.model ?? "small" }], fold.tasks);
  return { key, events: [{ kind: "tasks", tasks, by: "reviewer" }] };
}
