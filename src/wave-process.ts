/**
 * What the wave runner process's steps share: its `CommandRunner` and stop flag, the log, stage changes and the review
 * worktree. Imported only by the runner's modules: its state is the process's.
 * - A stage change is a compare-and-append on the stage it left: a `waves.add` that came first wins
 */
import { existsSync, realpathSync } from "node:fs";
import { rm } from "node:fs/promises";
import { withoutPaths } from "./agent-view.ts";
import { loadTaskFiles } from "./config.ts";
import { abortLeftoverRebase, dropPackageSnapshots, git, worktreeChanges } from "./git.ts";
import { runAfterCreate } from "./launch.ts";
import { waveReviewWorktree } from "./core-waves.ts";
import { type ReviewEachDeps } from "./review-each.ts";
import { CommandRunner } from "./run.ts";
import { outputTail } from "./util.ts";
import { appendWaveEvents, type NewWaveEvent, type WaveDeclaration, type WaveFold, type WaveReason, type WaveStage } from "./waves.ts";

/** How often the wait looks for the poke marker. */
export const MARKER_POLL_MS = 200;

/** What one look at the wave asks for next: another look now, a wait for a poke, or the end (the wave rests). */
export type Next = "again" | "wait" | "rest";

export const runner = new CommandRunner();

export let stopping = false;

/** Aborted when the runner stops: the launch of a task in progress is undone, no further one starts. */
export const stopped = new AbortController();

export function log(id: string, text: string): void {
  console.error(`${new Date().toISOString()} wave ${id.slice(0, 8)}: ${text}`);
}

/** A stage change: where to, why, and the events that go before its `stage` event. */
export type StageChoice = { to: WaveStage; reason: WaveReason | null; detail: string | null; events: NewWaveEvent[] };

/** Chooses a stage change from the wave's fold read under its log lock. */
export type Chooser = (now: WaveFold) => StageChoice;

export function choice(to: WaveStage, reason: WaveReason | null, detail: string | null = null, events: NewWaveEvent[] = []): Chooser {
  return () => ({ to, reason, detail, events });
}

/** Whether `choose` lands the merge of the step at `fold`; `merge`'s choosers do not look at the fold they get. */
export const landed = (fold: WaveFold, choose: Chooser | null) => fold.stage === "merging" && choose?.(fold).to === "merged";

/**
 * The one stage change of the runner: a compare-and-append on `from` (`appendWaveEvents`), the change chosen under the
 * log lock so nothing appended meanwhile makes it stale. Resolves with the recorded choice, null when none (no
 * chooser, the wave left `from`, the runner stops). Its two rules:
 * - a stopping runner records nothing but a landed merge: a step the stop cut short (a killed gate, an aborted
 *   reviewer or launch) says nothing about the wave
 * - the detail is stored without paths (`pathFree`, invariant 10)
 */
export async function moveStage(fold: WaveFold, from: WaveStage, choose: Chooser | null): Promise<StageChoice | null> {
  if (choose === null) return null;
  const { id } = fold;
  if (stopping && !landed(fold, choose)) {
    log(id, `stopping: leaving ${from} is not recorded, the wave stays ${from}`);
    return null;
  }
  let chosen: StageChoice | null = null;
  const written = await appendWaveEvents(id, (now) => {
    if (now.stage !== from) return null;
    const made = choose(now);
    chosen = { ...made, detail: made.detail === null ? null : pathFree(fold, made.detail) };
    const { to, reason, detail, events } = chosen;
    return [...events, { kind: "stage", stage: to, reason, ...(detail === null ? {} : { detail }) }];
  });
  const recorded = written === null ? null : (chosen as StageChoice | null);
  if (recorded === null) log(id, `left ${from} meanwhile: the stage change is not recorded`);
  else log(id, `${from} -> ${recorded.to}${recorded.reason ? ` (${recorded.reason})` : ""}${recorded.detail === null ? "" : `: ${recorded.detail}`}`);
  return recorded;
}

/**
 * `detail` as the stage event stores it: no path (invariant 10). The review worktree is named by its wave, a path in
 * the repository is made relative, any other absolute path is `<path>`; the text with its paths goes to the log.
 */
function pathFree(declaration: WaveDeclaration, detail: string): string {
  const relative = detail
    .split(waveReviewWorktree(declaration))
    .join(`the review worktree of wave ${declaration.id.slice(0, 8)}`)
    .split(`${declaration.repo}/`)
    .join("")
    .split(declaration.repo)
    .join("the repository");
  // The wave log has no slash commands: a single-segment path (`/workspace`) goes too.
  const named = withoutPaths(relative).replace(/(^|[\s'"`(=])\/[^\s'"`),;/]+(?=$|[\s'"`),;])/g, "$1<path>");
  if (named !== detail) log(declaration.id, `with its paths: ${detail}`);
  return named;
}

/** The rules of the target's tip. */
export async function targetConfig(declaration: WaveDeclaration, root: string) {
  const tip = await git(runner.cleanup, root, ["rev-parse", `refs/heads/${declaration.target}`]);
  return loadTaskFiles(runner.cleanup, root, tip);
}

/**
 * The review worktree on the wave's branch: the existing one (a run before this one left it), else a new one with the
 * `after_create` hooks of the target's tip. A new one whose hooks fail is removed again (as `launchTask` does for a
 * task): a later run prepares a fresh one rather than reuse one the hooks never finished. A rebase a dead run left in
 * progress is aborted. A directory at its path that is no valid worktree of the repository (a runner killed while git
 * added or removed it left it without a usable `.git`) is removed first and the worktree list pruned.
 */
export async function ensureWorktree(declaration: WaveFold): Promise<string> {
  const path = waveReviewWorktree(declaration);
  if (existsSync(path) && !(await validWorktree(declaration.repo, path))) {
    log(declaration.id, `the review worktree ${path} is no valid worktree of the repository: removed`);
    await rm(path, { recursive: true, force: true });
    await git(runner.cleanup, declaration.repo, ["worktree", "prune"]);
  }
  if (!existsSync(path)) {
    await git(runner.cleanup, declaration.repo, ["worktree", "prune"]);
    await git(runner.cleanup, declaration.repo, ["worktree", "add", "--quiet", path, declaration.branch]);
    try {
      const { config } = await targetConfig(declaration, path);
      await runAfterCreate(runner.run, path, config.hooks.after_create);
    } catch (error) {
      await dropPackageSnapshots(runner.cleanup, path);
      await runner.cleanup(["git", "worktree", "remove", "--force", path], { cwd: declaration.repo });
      await runner.cleanup(["git", "worktree", "prune"], { cwd: declaration.repo });
      throw error;
    }
  }
  await abortLeftoverRebase(runner.cleanup, path);
  return path;
}

/** Whether `path` is a worktree git lists for `repo` (not prunable) and whose top level git resolves to `path`. */
async function validWorktree(repo: string, path: string): Promise<boolean> {
  const real = realpathSync(path);
  const list = await git(runner.cleanup, repo, ["worktree", "list", "--porcelain"]);
  const entry = list.split("\n\n").find((block) => {
    const listed = block.split("\n")[0].replace(/^worktree /, "");
    return existsSync(listed) && realpathSync(listed) === real;
  });
  if (entry === undefined || entry.split("\n").some((line) => line.startsWith("prunable"))) return false;
  const top = await git(runner.cleanup, path, ["rev-parse", "--show-toplevel"]).catch(() => null);
  return top !== null && top !== "" && existsSync(top) && realpathSync(top) === real;
}

/**
 * Removes the review worktree unless it holds anything uncommitted: then it stays, nothing is deleted. (A stopping
 * runner's steps leave it to the resume.)
 */
export async function removeWorktree(declaration: WaveDeclaration): Promise<void> {
  const path = waveReviewWorktree(declaration);
  if (!existsSync(path)) return;
  // Only a worktree git will remove: one that stays keeps its packages.
  if (!(await worktreeChanges(runner.cleanup, path, true).catch(() => true))) await dropPackageSnapshots(runner.cleanup, path);
  const result = await runner.cleanup(["git", "worktree", "remove", path], { cwd: declaration.repo });
  if (result.exitCode !== 0) log(declaration.id, `the review worktree ${path} stays: ${outputTail(result.output)}`);
}

/** Stops the process's steps: the stop flag, the running agents' signal and the running commands. */
export function stopRunner(): void {
  stopping = true;
  stopped.abort();
  runner.cancel();
}

/** The review queue's process-wide part (`review-each.ts`). */
export const reviewEachDeps: Omit<ReviewEachDeps, "log" | "env"> = {
  exec: (argv, options) => runner.run(argv, options),
  cancelled: () => stopping || runner.cancelled,
  delivered: new Map(),
};
