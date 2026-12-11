/**
 * The queue of waves that wait for others (`after`): resolving the names `after` gives, the look at the waves a wave
 * waits for or stacks on, a stalled or never-starting queued wave, the start of a queued wave and the pokes of the
 * waves after one that moved on.
 * - A queued wave starts on the target's tip, or on a stack commit of the waves it names that are not merged yet
 * - `cutWaveBranch` moves only a still empty wave branch; `wave-proof-gate.ts` uses it to prove a wave's base again
 */
import { git, taskBase } from "../base/git.ts";
import { type RunnerEnv, stackCommit } from "../task/launch.ts";
import { runCommand } from "../base/run.ts";
import type { WaveReason } from "../answers.ts";
import { errorText, FactoryError, oneLine, short } from "../base/util.ts";
import { waveTasksMerged, type WaveFile, type WaveFold } from "./wave-record.ts";
import { appendWaveEvents, listWaves, readWave, liveWaveRunners, pokeWave } from "./wave-store.ts";
import { wavesAfter } from "./wave-views.ts";

type AfterLook = { waiting: string[]; stackedOn: string[]; never: string | null };

/**
 * A queued wave that can start and that nothing starts: every wave it names is merged, and neither its
 * runner nor one of theirs lives (a merged wave's runner died before it poked). It counts as interrupted; `waves.retry`
 * pokes it. One it would stack on waits for that wave's runner, which pokes it (a stack that conflicts waits for the merge).
 */
export async function queueStalled(fold: WaveFold, look: AfterLook, running: boolean): Promise<boolean> {
  const isWaiting = look.waiting.length > 0 || look.stackedOn.length > 0;
  if (fold.stage !== "queued" || running || look.never !== null || isWaiting) return false;
  for (const id of fold.after) if ((await liveWaveRunners(id)).length > 0) return false;
  return true;
}

/**
 * One walk over the waves `fold` names, in `after` order. `waiting`: those that keep a wave not started from starting
 * (tasks not merged); `stackedOn`: those it would start on, or for a started wave every one not merged (its stack);
 * `never`: why it can never start or merge (a named wave cancelled, or removed before it started), else null. A
 * removed wave counts as merged for a started wave: the removal guard lets only a merged wave go under it. `all`: the
 * waves read already (else each is read).
 */
export async function afterLook(fold: WaveFold, all?: readonly WaveFile[]): Promise<AfterLook> {
  const waiting: string[] = [];
  const stackedOn: string[] = [];
  for (const id of fold.after) {
    const shown = short(id);
    let file = all?.find((candidate) => candidate.declaration.id === id);
    if (file === undefined) {
      try {
        file = await readWave(id);
      } catch (error) {
        if (!(error instanceof FactoryError && error.code === "not_found")) throw error;
        if (fold.started) continue;
        return { waiting, stackedOn, never: `it waits for wave ${shown}, which was removed: it can never start; waves.cancel or waves.remove it` };
      }
    }
    const named = file.fold;
    if (named.stage === "cancelled") {
      const never = fold.started
        ? `it is stacked on wave ${named.tag} (${shown}), which was cancelled: its branch holds that wave's change, which never merges`
        : `it waits for wave ${named.tag} (${shown}), which was cancelled: it can never start; waves.cancel or waves.remove it`;
      return { waiting, stackedOn, never };
    }
    if (named.stage === "merged") continue;
    if (fold.started || waveTasksMerged(named.stage)) stackedOn.push(id);
    else waiting.push(id);
  }
  return { waiting, stackedOn, never: null };
}

/** Records why the queued wave can never start (one `stage` event, still `queued`, once). True when it never can. */
export async function recordNeverStart(fold: WaveFold): Promise<boolean> {
  const { never } = await afterLook(fold);
  if (never === null) return false;
  await appendWaveEvents(fold.id, (now) => (now.stage === "queued" && now.detail !== never ? [{ kind: "stage", stage: "queued", reason: null, detail: never }] : null));
  return true;
}

/**
 * The wave's runner on a queued wave: when every wave it names has its tasks merged it starts (its branch moved to the
 * target's tip, or to a stack commit of the changes of the waves not merged yet, then a `start` event with that commit
 * as `base`), else it rests, recording why when it never can. Its branch holding commits of its own, or the move
 * failing: `blocked`. A stack that cannot be built (a conflict, a stacked branch gone) rests until the next poke.
 * Resolves with whether the wave moved on (look again).
 */
export async function startQueuedWave(id: string): Promise<boolean> {
  const { fold } = await readWave(id);
  if (fold.stage !== "queued") return true;
  if (await recordNeverStart(fold)) return false;
  const { waiting, stackedOn } = await afterLook(fold);
  if (waiting.length > 0) return false;
  const block = async (detail: string, reason: WaveReason = "infra") =>
    (await appendWaveEvents(id, (now) => (now.stage === "queued" ? [{ kind: "stage", stage: "blocked", reason, detail }] : null))) !== null;
  let base: string | null;
  try {
    base = await cutWaveBranch(fold, stackedOn);
  } catch (error) {
    return block(`its branch ${fold.branch} cannot start on ${fold.target}: ${oneLine(errorText(error))}; waves.retry`);
  }
  if (base === null) return false;
  await appendWaveEvents(id, (now) => (now.stage === "queued" ? [{ kind: "start", base }] : null));
  return true;
}

/**
 * Moves the wave's still empty branch (at its base, or on the target) to the target's tip, or to a stack commit of
 * the changes of the waves `stackedOn` on it; resolves with that commit, null when the stack cannot be built yet.
 * Throws when the branch holds commits of its own or the move fails.
 */
export async function cutWaveBranch(fold: WaveFold, stackedOn: readonly string[]): Promise<string | null> {
  const { repo, branch, target } = fold;
  const tip = await git(runCommand, repo, ["rev-parse", "--verify", `refs/heads/${target}^{commit}`]);
  // Still empty: its tip is its base (a stacked start's commit) or on the target.
  const isAtBase = (await git(runCommand, repo, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`])) === fold.base;
  const isOnTarget = isAtBase || (await runCommand(["git", "merge-base", "--is-ancestor", branch, tip], { cwd: repo })).exitCode === 0;
  if (!isOnTarget) throw new Error(`it holds commits ${target} lacks`);
  const base = stackedOn.length === 0 ? tip : await waveStackCommit(repo, target, stackedOn);
  if (base === null) return null;
  await git(runCommand, repo, ["branch", "--force", branch, base]);
  return base;
}

/** The stack commit on `target` of the changes of the waves `ids`, in order; null when they conflict or a branch is gone. */
async function waveStackCommit(repo: string, target: string, ids: readonly string[]): Promise<string | null> {
  const changes: { base: string; tree: string }[] = [];
  for (const stackedId of ids) {
    const stacked = (await readWave(stackedId)).fold;
    const read = await runCommand(["git", "rev-parse", "--verify", `refs/heads/${stacked.branch}^{commit}`], { cwd: repo });
    // A squash landing deletes the branch: the wave merges now, the next poke starts on the target.
    if (read.exitCode !== 0) return null;
    const tip = read.output.trim();
    const base = await taskBase(runCommand, repo, { mainBranch: stacked.target, baseSha: stacked.base }, tip);
    changes.push({ base, tree: await git(runCommand, repo, ["rev-parse", `${tip}^{tree}`]) });
  }
  return stackCommit(runCommand, repo, target, changes);
}

/**
 * Pokes every wave not final that names the wave `id`: a queued one whose last named wave this was starts. A poke
 * that fails is left to the next one (`waves.retry`); the error is returned for the runner's log.
 */
export async function pokeQueuedAfter(id: string, env?: RunnerEnv): Promise<string[]> {
  const failures: string[] = [];
  for (const fold of wavesAfter(id, await listWaves({ scope: "open" }))) {
    await pokeWave(fold.id, env).catch((error: unknown) => failures.push(`wave ${short(fold.id)}: ${oneLine(errorText(error))}`));
  }
  return failures;
}

/**
 * The ids of the waves `after` names among `waves` (the repository's) on `wave.target`: an id or a unique prefix of
 * one, or a tag (the newest wave carrying it that is not cancelled). `wave`: the wave that waits (`id: ""` for one
 * being declared). The wave itself, a wave waiting for it (a cycle), a name no wave of the target carries, a
 * cancelled wave: `invalid`, the text starting with `action`.
 */
export function resolveAfter(raw: string[] | undefined, waves: readonly WaveFile[], wave: { id: string; tag: string; target: string }, action: string): string[] {
  if (raw === undefined) return [];
  const folds = waves.map((file) => file.fold).filter((fold) => fold.target === wave.target);
  const afterOf = (id: string) => folds.find((fold) => fold.id === id)?.after ?? [];
  const waitsForWave = (id: string, seen: Set<string>): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    return afterOf(id).some((name) => name === wave.id || waitsForWave(name, seen));
  };
  const ids: string[] = [];
  for (const item of raw) {
    const name = item.trim();
    if (name === "") throw new FactoryError("invalid", `${action}: after must name waves by tag or id, not by an empty string`);
    if (name === wave.tag) throw new FactoryError("invalid", `${action}: after names ${name}, the wave itself`);
    let found = folds.find((fold) => fold.id === name);
    if (found === undefined) found = folds.filter((fold) => fold.tag === name && fold.stage !== "cancelled").at(-1);
    if (found === undefined) {
      const matches = folds.filter((fold) => fold.id.startsWith(name));
      if (matches.length > 1) throw new FactoryError("invalid", `${action}: after names "${name}", which matches ${matches.length} waves, give more of the id`);
      found = matches[0];
    }
    if (found === undefined) throw new FactoryError("invalid", `${action}: after names "${name}", no wave of this repository on ${wave.target}`);
    if (found.id === wave.id) throw new FactoryError("invalid", `${action}: after names ${name}, the wave itself`);
    if (found.stage === "cancelled") throw new FactoryError("invalid", `${action}: after names wave ${found.tag} (${short(found.id)}), which is cancelled: the wave could never start`);
    const isCycle = wave.id !== "" && waitsForWave(found.id, new Set());
    if (isCycle) throw new FactoryError("invalid", `${action}: after names wave ${found.tag} (${short(found.id)}), which waits for this wave: they would wait for each other`);
    if (!ids.includes(found.id)) ids.push(found.id);
  }
  return ids;
}
