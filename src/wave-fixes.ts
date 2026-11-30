/** The tasks a wave's review and merge add: conflict tasks and the reviewer's `fix:` tasks. */
import { git, mergeTrees, taskBase } from "./git.ts";
import { type RunnerEnv } from "./launch.ts";
import { runCommand } from "./run.ts";
import { type Tier } from "./settings.ts";
import { CONFLICT_TASKS } from "./state.ts";
import { FactoryError, short } from "./util.ts";
import { appendWaveEvents, waveClosed, type NewWaveEvent, type WaveConflict, type WaveFold, type WaveTaskEntry } from "./waves.ts";
import { validateTaskSpecs, waveTaskState, type TaskStates } from "./wave-tasks.ts";
import { pokeWaveRunner } from "./core-waves.ts";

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
  const subjects = async (tip: string) => {
    const lines = (await git(runCommand, repo, ["log", "--no-merges", "--format=%s", `${base}..${tip}`, "--", ...files])).split("\n").filter(Boolean);
    const shown = lines.slice(0, SUBJECTS_SHOWN).map((subject) => `- ${subject}`);
    if (lines.length > SUBJECTS_SHOWN) shown.push(`- and ${lines.length - SUBJECTS_SHOWN} more`);
    return shown.length === 0 ? "- (none on these files)" : shown.join("\n");
  };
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
    `The wave's branch ${branch} conflicts with ${target}. Your worktree is on ${target}'s tip ${onto.slice(0, 12)} with the wave's whole change (${head.slice(0, 12)}) on it, uncommitted.`,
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
 * The conflict task's new worktree (on the target's tip `onto`): the wave's change (`head`) merged onto it with the
 * conflict markers left, uncommitted. On the files the merge changes it
 * wins over what the `after_create` hooks left there; their changes to other files stay, as in any task's worktree.
 */
export async function leaveMarkers(fold: WaveFold, worktree: string, conflict: WaveConflict): Promise<void> {
  const head = await git(runCommand, worktree, ["rev-parse", "HEAD"]);
  if (head !== conflict.onto) throw new Error(`the worktree of ${conflict.key} is on ${head.slice(0, 12)}, not on ${conflict.onto.slice(0, 12)}`);
  const base = await taskBase(runCommand, worktree, { mainBranch: fold.target, baseSha: fold.base }, conflict.head);
  const merged = await mergeTrees(runCommand, worktree, base, conflict.onto, conflict.head);
  await git(runCommand, worktree, ["read-tree", "--reset", "-u", "HEAD", merged.tree]);
  await git(runCommand, worktree, ["reset", "-q"]);
}

/** How many `fix:` tasks a wave's reviewer may start (`startReviewerFix`); more go to the supervisor. */
export const REVIEWER_FIX_CAP = 3;

/**
 * The events of a reviewer's `fix:` task: a pending task `fix-<n>` titled `fix: ...` (a `tasks` event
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

/**
 * The reviewer's `start_fix`: adds the task of `reviewerFixEvents` to the wave and pokes its runner. Refused past
 * `REVIEWER_FIX_CAP` (checked under the log lock) and in the stages `waves.add` refuses. Resolves with the task's key.
 */
export async function startReviewerFix(waveId: string, fix: { title: string; request: string; model?: Tier }, env?: RunnerEnv): Promise<string> {
  const bare = fix.title.trim().replace(/^fix:\s*/i, "");
  if (bare === "") throw new FactoryError("invalid", "start_fix needs a title");
  let key = "";
  await appendWaveEvents(waveId, (fold) => {
    const shown = short(waveId);
    if (waveClosed(fold.stage)) throw new FactoryError("refused", `wave ${shown} is ${fold.stage}, it takes no more tasks`);
    const added = reviewerFixEvents(fold, fix);
    if (added === null) throw new FactoryError("refused", `wave ${shown} has its ${REVIEWER_FIX_CAP} fix tasks already: tell the supervisor with notify_supervisor`);
    key = added.key;
    return added.events;
  });
  await pokeWaveRunner(waveId, env);
  return key;
}
