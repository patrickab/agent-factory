/**
 * Keeps every branch the factory forked below a repository's target up to date with its source, recursively and
 * without a model (contract target-sync): target -> open plan centrals on it -> their (or the target's) building waves.
 * - Only the target is gated (`targetGate`): centrals and wave branches move only by factory merges, merged ungated
 * - Every merge is `syncCentral`'s; a conflict or a reset move skips that branch silently (its landing handles it)
 * - Every new wave branch tip (a source merge or a task's merge moved it) gets one `WaveSync`; its message names the
 *   wave's other unmerged tasks the move affects and pokes the wave's runner, null (nobody told) when none is
 * - Runs from every wave runner's step; one sync per (repo, target) at a time, a held lock skips
 */
import { join } from "node:path";
import { changedFiles, affectedFiles, syncMessage, targetGate } from "./sync-facts.ts";
import { isPlanLanded, syncCentral, tipOf, type ForkedBranch } from "./plan-store.ts";
import { readPlanState } from "./plan-state.ts";
import { appendWaveSync, listWaves, pokeWave, readWaveSyncs } from "../wave/wave-store.ts";
import { waveTaskViews } from "../wave/wave-views.ts";
import type { FoldedTask, WaveFold } from "../wave/wave-record.ts";
import { isFinal } from "../task/state.ts";
import type { TaskView } from "../task/task-views.ts";
import { git, isAncestor, mergeTrees, primaryCheckout } from "../base/git.ts";
import { lockFile, unlockFile } from "../base/lock.ts";
import { runCommand } from "../base/run.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { isBusy, short } from "../base/util.ts";
import type { PlanState } from "../answers.ts";

/** The branches forked below the target, each with its `target` as its source. */
interface Forks {
  plans: PlanState[];
  waves: WaveFold[];
}

type AffectedTask = { key: string; files: string[]; conflicts: string[] };

/**
 * Brings every branch of `repo` forked from `target` up to date, recursively: the green target tip into open plan
 * centrals on it; each central's (or the target's) tip into its orchestrating/building waves (review not begun);
 * records a WaveSync for each new wave branch tip. Non-blocking per (repo, target): a held lock skips.
 */
export async function syncTarget(repo: string, target: string, fallbackOrigin: string | null, env: RunnerEnv): Promise<void> {
  const { gitDir } = await primaryCheckout(runCommand, repo);
  const lock = join(gitDir, `factory-sync-${encodeURIComponent(target)}.lock`);
  try {
    await lockFile(lock, `a sync of ${target} runs`);
  } catch (error) {
    if (isBusy(error)) return;
    throw error;
  }
  try {
    const forks = await forksOf(repo);
    const targetCommit = await gatedTargetCommit(repo, target, forks, fallbackOrigin, env);
    await syncForksOf(target, targetCommit, forks, env);
  } finally {
    await unlockFile(lock);
  }
}

/** The open plans of `repo` (their stores named by its waves) and its waves that take merges now. */
async function forksOf(repo: string): Promise<Forks> {
  const waves = await listWaves({ repo });
  const stores = new Set(waves.flatMap(({ declaration }) => (declaration.plan === null ? [] : [declaration.plan])));
  const plans: PlanState[] = [];
  for (const store of stores) {
    const plan = await readPlanState(store);
    if (plan !== null && plan.repo === repo && !(await isPlanLanded(store))) plans.push(plan);
  }
  return { plans, waves: waves.map(({ fold }) => fold).filter(takesSyncs) };
}

/** A started wave still building whose review has not begun: its branch may take a merge (wave-record invariant 2). */
function takesSyncs(fold: WaveFold): boolean {
  const isBuilding = fold.stage === "orchestrating" || fold.stage === "building";
  return fold.started && isBuilding && !fold.reviewBegan;
}

/** The target's tip when every fork holds it already or its gate is green; null: nothing of the target is merged. */
async function gatedTargetCommit(repo: string, target: string, forks: Forks, fallbackOrigin: string | null, env: RunnerEnv): Promise<string | null> {
  const tip = await tipOf({ repo }, target);
  const direct: ForkedBranch[] = [...forks.plans, ...forks.waves].filter((fork) => fork.target === target);
  const holdsTip = await Promise.all(direct.map((fork) => isAncestor(runCommand, repo, tip, `refs/heads/${fork.branch}`)));
  if (holdsTip.every(Boolean)) return tip;
  return (await targetGate(repo, target, tip, fallbackOrigin, env)).state === "green" ? tip : null;
}

/** Merges `sourceCommit` (null: none) into the forks of `source`, then theirs into their own forks. */
async function syncForksOf(source: string, sourceCommit: string | null, forks: Forks, env: RunnerEnv): Promise<void> {
  for (const plan of forks.plans.filter((fork) => fork.target === source)) {
    const central = sourceCommit === null ? await tipOf(plan, plan.branch) : (await syncCentral(plan, sourceCommit)).tip;
    await syncForksOf(plan.branch, central, forks, env);
  }
  for (const wave of forks.waves.filter((fork) => fork.target === source)) {
    if (sourceCommit !== null) await syncCentral(wave, sourceCommit);
    await recordWaveSync(wave, env);
  }
}

/** One WaveSync when the wave branch's tip moved since the last one (or since the wave's base); pokes the wave when it has a message. */
async function recordWaveSync(wave: WaveFold, env: RunnerEnv): Promise<void> {
  const tip = await tipOf(wave, wave.branch);
  const last = (await readWaveSyncs(wave.id)).at(-1)?.commit ?? wave.base;
  if (tip === last) return;
  const message = await orchestratorMessage(wave, last, tip);
  await appendWaveSync(wave.id, { at: new Date().toISOString(), commit: tip, message });
  if (message !== null) await pokeWave(wave.id, env);
}

/** The orchestrator's message of the wave branch's move `from..to`: its affected tasks, then the sync message; null when none is. */
async function orchestratorMessage(wave: WaveFold, from: string, to: string): Promise<string | null> {
  const changed = await changedFiles(wave.repo, from, to);
  const { views } = await waveTaskViews(wave);
  const affected: AffectedTask[] = [];
  for (const task of wave.tasks) {
    const touch = await affectedTask(wave, task, views, changed, to);
    if (touch !== null) affected.push(touch);
  }
  if (affected.length === 0) return null;
  const files = [...new Set(affected.flatMap((task) => task.files))].sort();
  const taskLines = affected.map(({ key, files, conflicts }) => {
    const conflictPart = conflicts.length === 0 ? "" : `; merging the branch would conflict on ${conflicts.join(", ")}`;
    return `- ${key}: ${files.join(", ")}${conflictPart}`;
  });
  const body = await syncMessage({ cwd: wave.repo, from, to, files, conflicts: [] });
  return `The wave branch ${wave.branch} moved to ${short(to)}. The tasks it affects (task: files; predicted conflicts):\n${taskLines.join("\n")}\n\n${body}`;
}

/**
 * What the move to `to` changes of the task's work; null when nothing or when the task is merged, merging or dropped.
 * A started task touches its branch's files since it forked and its declared ones, a pending task its declared ones.
 */
async function affectedTask(wave: WaveFold, task: FoldedTask, views: ReadonlyMap<string, TaskView>, changed: readonly string[], to: string): Promise<AffectedTask | null> {
  const declared = declaredTouches(task.files ?? [], changed);
  if (!task.started) {
    if (task.dropped) return null;
    const files = await affectedFiles(wave.repo, to, changed, declared);
    return files.length === 0 ? null : { key: task.key, files, conflicts: [] };
  }
  const view = views.get(task.key);
  if (view === undefined) return null;
  const isMergedOrMerging = view.state !== null && (view.state === "merging" || isFinal(view.state));
  if (isMergedOrMerging) return null;
  const head = await git(runCommand, wave.repo, ["rev-parse", "--verify", `refs/heads/${view.branch}^{commit}`]);
  const fork = await git(runCommand, wave.repo, ["merge-base", head, to]);
  const touched = [...new Set([...(await changedFiles(wave.repo, fork, head)), ...declared])];
  const files = await affectedFiles(wave.repo, head, changed, touched);
  if (files.length === 0) return null;
  const { conflicts } = await mergeTrees(runCommand, wave.repo, fork, head, to);
  return { key: task.key, files, conflicts };
}

/** The paths a task declared: its files, and the changed files under its declared directories (ending in `/` or holding a changed file). */
function declaredTouches(declared: readonly string[], changed: readonly string[]): string[] {
  const isDirectory = (entry: string): boolean => entry.endsWith("/") || changed.some((path) => path.startsWith(`${entry}/`));
  const directories = declared.filter(isDirectory).map((entry) => (entry.endsWith("/") ? entry : `${entry}/`));
  const underDirectory = changed.filter((path) => directories.some((directory) => path.startsWith(directory)));
  return [...declared.filter((entry) => !isDirectory(entry)), ...underDirectory];
}
