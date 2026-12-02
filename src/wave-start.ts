/**
 * Declaring a wave (`waves.start`), adding its tasks (`waves.add`), starting a queued wave and the wave's tasks.
 * - `waves.start` declares a wave in full or not at all: a step that fails leaves no branch, no record, no task
 */
import { existsSync } from "node:fs";
import { realpath, rm } from "node:fs/promises";
import { baseProof, proofNeedsAttention, proofRests, proofView } from "./gates-prove.ts";
import { waveContracts } from "./core-contracts.ts";
import { planBranch } from "./feature-plans.ts";
import { launchSpec } from "./core-plan.ts";
import { nonEmpty, oneLine, primaryOf, tagParam, type Handler } from "./core-shared.ts";
import { coderModels } from "./core-settings.ts";
import { cancelTask, findTask, taskView } from "./core-tasks.ts";
import { checkedOutBranch, dropPackageSnapshots, git, taskBase } from "./git.ts";
import { deleteTask, launchTask, localBranchExists, type RunnerEnv, requireTarget, stackCommit } from "./launch.ts";
import { runCommand } from "./run.ts";
import { requireModels } from "./models.ts";
import { checkSettings, loadSettings, registeredRepos, resolveSettings, roleModel, type StoredSettings } from "./settings.ts";
import { listTasks, type TaskRecord } from "./tasks.ts";
import { requireConventionalTitle } from "./commitmsg.ts";
import { taskMarkdown } from "./task-shape.ts";
import { errorText, FactoryError, isRecord, short } from "./util.ts";
import { appendWaveEvent, appendWaveEvents, createWave, listWaves, readWave, removeWave, waveFinal, waveTasksMerged, waveClosed, isThinkingLevel, type NewWaveEvent, type WaveDeclaration, type WaveFile, type WaveFold, type WaveOverrides, type WaveReason, type WaveStage } from "./waves.ts";
import { passedReview, stackOf, startableKeys, startsTasks, unreachableKeys, validateTaskSpecs, checkFileOverlaps, fileHolders, type TaskStates } from "./wave-tasks.ts";
import { liveWaveRunners, pokeWave, stopWaveRunners, waveDir } from "./wave-poke.ts";
import { requireGoals } from "./plan-file.ts";
import { findWave, pokeWaveRunner, waveRecords, waveReviewWorktree, waveTaskViews, wavesAfter } from "./core-waves.ts";
import { lookWave } from "./wave-views.ts";
import { conflictBranch, conflictTask, markersCommit } from "./wave-fixes.ts";

/** The wave branch of `tag` on `target`: `<target>-<tag with "/" as "-">`. */
export function waveBranchName(target: string, tag: string): string {
  return `${target}-${tag.replaceAll("/", "-")}`;
}

/** Free an existing wave branch that only cancelled waves name, so `waves.start` may declare its tag again.
 *  An empty branch is deleted; one with commits the target lacks is renamed after the newest of those waves. */
async function freeCancelledWavesBranch(repo: string, branch: string, target: string, tag: string): Promise<void> {
  const holders = (await listWaves(repo)).filter(({ fold }) => fold.branch === branch);
  if (holders.length === 0 || holders.some(({ fold }) => fold.stage !== "cancelled")) {
    throw new FactoryError("refused", `${repo}: the wave branch ${branch} exists already (another wave of tag ${tag} on ${target}?)`);
  }
  for (const { declaration } of holders) {
    const review = waveReviewWorktree(declaration);
    if (!existsSync(review)) continue;
    await dropPackageSnapshots(runCommand, review);
    const removed = await runCommand(["git", "worktree", "remove", review], { cwd: repo });
    if (removed.exitCode !== 0) {
      throw new FactoryError("refused", `${repo}: the cancelled wave ${short(declaration.id)} keeps its review worktree ${review} (${oneLine(removed.output)}), give waves.remove of it force: true first`);
    }
  }
  const isEmpty = (await runCommand(["git", "merge-base", "--is-ancestor", branch, target], { cwd: repo })).exitCode === 0;
  const newest = holders.reduce((latest, wave) => (wave.fold.createdAt > latest.fold.createdAt ? wave : latest)).declaration.id;
  const command = isEmpty ? ["git", "branch", "-D", branch] : ["git", "branch", "-m", branch, `${branch}-${newest.slice(0, 8)}`];
  const freed = await runCommand(command, { cwd: repo });
  if (freed.exitCode !== 0) throw new FactoryError("failed", `${repo}: freeing the wave branch ${branch} failed: ${oneLine(freed.output)}`);
}

type AfterLook = { waiting: string[]; stackedOn: string[]; providing: string[]; never: string | null };

/**
 * A queued wave that can start and that nothing starts: every wave it names is merged, its proof rests, and neither its
 * runner nor one of theirs lives (a merged wave's runner died before it poked). It counts as interrupted; `waves.retry`
 * pokes it. One it would stack on waits for that wave's runner, which pokes it (a stack that conflicts waits for the merge).
 */
export async function queueStalled(fold: WaveFold, look: AfterLook, running: boolean): Promise<boolean> {
  const isWaiting = look.waiting.length > 0 || look.stackedOn.length > 0;
  if (fold.stage !== "queued" || running || look.never !== null || isWaiting) return false;
  for (const id of fold.after) if (!fold.mergeOnly?.includes(id) && (await liveWaveRunners(id)).length > 0) return false;
  return fold.proof === undefined || proofRests(await proofView(fold.proof));
}

/**
 * One walk over the waves `fold` names, in `after` order. `waiting`: those that keep a wave not started from starting
 * (tasks not merged); `stackedOn`: those it would start on, or for a started wave every one not merged (its stack,
 * or a merge-only wave it reviews after). A merge-only wave (`mergeOnly`) is in neither for a wave not started;
 * `providing`: the merge-only waves whose tasks are not merged yet (no task of `fold` starts before they are);
 * `never`: why it can never start or merge (a named wave cancelled, or removed before it started), else null. A
 * removed wave counts as merged for a started wave: the removal guard lets only a merged wave go under it. `all`: the
 * waves read already (else each is read).
 */
export async function afterLook(fold: WaveFold, all?: readonly WaveFile[]): Promise<AfterLook> {
  const waiting: string[] = [];
  const stackedOn: string[] = [];
  const providing: string[] = [];
  for (const id of fold.after) {
    const shown = short(id);
    let file = all?.find((candidate) => candidate.declaration.id === id);
    if (file === undefined) {
      try {
        file = await readWave(id);
      } catch (error) {
        if (!(error instanceof FactoryError && error.code === "not_found")) throw error;
        if (fold.started) continue;
        return { waiting, stackedOn, providing, never: `it waits for wave ${shown}, which was removed: it can never start; waves.cancel or waves.remove it` };
      }
    }
    const named = file.fold;
    const isMergeOnly = fold.mergeOnly?.includes(id) ?? false;
    if (named.stage === "cancelled") {
      const startedNever = isMergeOnly
        ? `it merges after wave ${named.tag} (${shown}), which was cancelled: it can never merge`
        : `it is stacked on wave ${named.tag} (${shown}), which was cancelled: its branch holds that wave's change, which never merges`;
      const never = fold.started
        ? startedNever
        : `it waits for wave ${named.tag} (${shown}), which was cancelled: it can never start; waves.cancel or waves.remove it`;
      return { waiting, stackedOn, providing, never };
    }
    if (named.stage === "merged") continue;
    if (isMergeOnly && !waveTasksMerged(named.stage)) providing.push(id);
    if (!fold.started && isMergeOnly) continue;
    if (fold.started || waveTasksMerged(named.stage)) stackedOn.push(id);
    else waiting.push(id);
  }
  return { waiting, stackedOn, providing, never: null };
}

/** Records why the queued wave can never start (one `stage` event, still `queued`, once). True when it never can. */
export async function recordNeverStart(fold: WaveFold): Promise<boolean> {
  const { never } = await afterLook(fold);
  if (never === null) return false;
  await appendWaveEvents(fold.id, (now) => (now.stage === "queued" && now.detail !== never ? [{ kind: "stage", stage: "queued", reason: null, detail: never }] : null));
  return true;
}

/**
 * The wave's runner on a queued wave: when every wave it names (merge-only ones aside) has its tasks merged it starts (its branch moved to the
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
  if (fold.proof !== undefined) {
    const proof = await proofView(fold.proof);
    if (!proofRests(proof)) return false;
    if (proofNeedsAttention(proof)) {
      const failure = proof.failing === null ? "was interrupted" : `failed at ${proof.failing.step}: ${proof.failing.tail}\n(full output: ${proof.failing.log})`;
      return block(`the gate proof ${short(proof.id)} of ${fold.target} ${failure}; fix the target, then waves.cancel and start the wave again`, "gates");
    }
  }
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
async function cutWaveBranch(fold: WaveFold, stackedOn: readonly string[]): Promise<string | null> {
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
  for (const fold of wavesAfter(id, await listWaves())) {
    await pokeWave(fold.id, env).catch((error: unknown) => failures.push(`wave ${short(fold.id)}: ${oneLine(errorText(error))}`));
  }
  return failures;
}

/**
 * Whether a wave with merge-only waves may start tasks: not before each has merged its tasks. Before its first task
 * its branch is cut again on a stack commit of the waves it comes after not merged (the target's tip when all are),
 * so its coders start on the code they consume; not while it orchestrates, the orchestrator's worktree holding the
 * branch. A branch that cannot move: `failed`.
 */
async function mergeOnlyWaveStarts(fold: WaveFold, isFirstTask: boolean): Promise<boolean> {
  const { providing, stackedOn } = await afterLook(fold);
  if (providing.length > 0) return false;
  if (!isFirstTask) return true;
  if (fold.stage !== "building") return false;
  let base: string | null;
  try {
    base = await cutWaveBranch(fold, stackedOn);
  } catch (error) {
    throw new FactoryError("failed", `its branch ${fold.branch} cannot move onto the waves it merges after: ${oneLine(errorText(error))}`);
  }
  if (base === null) return false;
  if (base !== fold.base) await appendWaveEvent(fold.id, { kind: "recut", base });
  return true;
}

/**
 * The scheduler: starts every pending task of the wave whose stack (`stackOf`) has passed its review, through
 * `launchTask` with the wave's branch as target; a stacked task on a `stackCommit` of its stack's reviewed changes
 * (skipped this step when they conflict), the others on the branch's tip; its tag, plan and id, and records a `task` event for each. Only the wave's runner calls
 * it, holding the runner's lock: no task starts twice. A record of this wave no `task` event names (a runner died
 * between the launch and its event) is adopted for the first pending task of its title instead of a second launch.
 * Nothing starts unless the wave is `building`. The launches run together; resolves with the started keys, or, once all
 * ended, throws (`refused` or `failed`) naming every key whose launch failed, the others recorded.
 * `signal` (the runner stops): every launch in flight is undone (`launchTask`), and it resolves with the keys started.
 * A conflict task (`conflictTask`) starts on the wave's branch moved to the target's tip it
 * recorded, its branch on a commit of the wave's change merged onto that tip with the markers left (`markersCommit`),
 * its change taken against that tip. A wave with merge-only
 * waves starts none before they merged their tasks (`mergeOnlyWaveStarts`).
 */
export async function startWaveTasks(id: string, env?: RunnerEnv, signal?: AbortSignal): Promise<string[]> {
  const { declaration, fold } = await readWave(id);
  if (!startsTasks(fold.stage)) return [];
  const { states } = await waveTaskViews(fold);
  // The wave's resolved models and roles: stored settings changed since never reach its tasks.
  const { models, roles, maxRounds, review } = declaration.overrides;
  // A wave's task always merges into the wave branch by itself; `merge` of the overrides is the wave's.
  const overrides: StoredSettings = { models, roles, maxRounds, review, merge: "auto" };
  const named = new Set(fold.tasks.map((task) => task.taskId));
  const orphans = (await listTasks()).filter((record) => record.wave === id && !named.has(record.id));
  const isFirstTask = !fold.tasks.some((task) => task.taskId !== null) && orphans.length === 0;
  if (fold.mergeOnly !== undefined && !(await mergeOnlyWaveStarts(fold, isFirstTask && startableKeys(fold, states).length > 0))) return [];
  // Prepared one after another (a conflict task's branch move must not race a worktree branching off it), then launched together.
  const launches: { key: string; launch: () => Promise<TaskRecord> }[] = [];
  const failures: { key: string; error: unknown }[] = [];
  for (const key of startableKeys(fold, states)) {
    if (signal?.aborted) break;
    const found = fold.tasks.find((candidate) => candidate.key === key);
    if (found === undefined) continue;
    const orphan = orphans.findIndex((record) => record.id === found.id);
    if (orphan >= 0) {
      // A runner that died after the launch: its record is adopted, no second launch.
      const [record] = orphans.splice(orphan, 1);
      launches.push({ key, launch: async () => record });
      continue;
    }
    // Launched with its spec as the log holds it now (`tasks.update` may have changed it since the fold above).
    const spec = await launchSpec(id, key, found.after);
    if (spec === null) continue;
    // A conflict task: the wave's branch on the target's tip, its worktree the wave's change merged onto it.
    const conflict = fold.conflicts.find((candidate) => candidate.key === key);
    const stack = stackOf(fold, key, states);
    let base: string | undefined;
    if (conflict === undefined && stack.length > 0) {
      // startableKeys vouches that every stacked task passed its review.
      const reviews = stack.map((stackedKey) => passedReview(fold, fold.tasks.find((task) => task.key === stackedKey)!, states)!);
      const stackTip = await stackCommit(runCommand, declaration.repo, fold.branch, reviews);
      // The reviewed changes conflict: a later step tries again, at the latest once the stack is merged.
      if (stackTip === null) continue;
      base = stackTip;
    }
    let conflictStart = {};
    try {
      if (conflict !== undefined) {
        await conflictBranch(fold, conflict);
        conflictStart = { base: await markersCommit(fold, conflict), baseSha: conflict.onto };
      }
    } catch (error) {
      failures.push({ key, error });
      continue;
    }
    launches.push({ key, launch: () => launchTask({ repo: declaration.repo, title: spec.title, request: taskMarkdown(spec), overrides, target: fold.branch, tier: spec.model, role: spec.role, id: spec.id, tag: declaration.tag, plan: declaration.plan, wave: id, origin: declaration.origin, env, signal, ...(base === undefined ? {} : { base }), ...conflictStart, ...("change" in spec ? { references: { contracts: spec.contracts, facts: spec.facts } } : {}), ...(fold.contracts === undefined ? {} : { contracts: fold.contracts }) }) });
  }
  const settled = await Promise.allSettled(
    launches.map(async ({ key, launch }) => {
      let record: TaskRecord;
      try {
        record = await launch();
      } catch (error) {
        failures.push({ key, error });
        return [];
      }
      await appendWaveEvent(id, { kind: "task", key, taskId: record.id, sessionId: record.sessionId });
      return [key];
    }),
  );
  for (const result of settled) if (result.status === "rejected") throw result.reason;
  if (failures.length > 0 && !signal?.aborted) {
    const why = `starting its task ${failures.map(({ key }) => key).join(", ")} failed: ${[...new Set(failures.map(({ error }) => oneLine(errorText(error))))].join("; ")}`;
    throw new FactoryError(failures.every(({ error }) => error instanceof FactoryError && error.code === "refused") ? "refused" : "failed", why);
  }
  return settled.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
}

/**
 * The tasks the new `specs` replace (the orchestrator's `add_task` with `replaces`), by the old key the new one: each old
 * one a task of the wave not done, which `waves.add` cancels. Throws a `FactoryError` `refused`.
 */
function replacements(specs: unknown, fold: WaveFold, states: TaskStates): Map<string, string> {
  const replacing = new Map<string, string>();
  for (const spec of Array.isArray(specs) ? specs : []) {
    if (!isRecord(spec) || spec.replaces === undefined) continue;
    const old = String(spec.replaces);
    if (!fold.tasks.some((task) => task.key === old) || states.get(old) === "done") throw new FactoryError("refused", `task ${String(spec.key)} replaces ${old}, which is no task of the wave that is not done`);
    replacing.set(old, String(spec.key));
  }
  return replacing;
}

/** The new task takes each replaced one's place in every `after`. */
function retargetEvents(fold: WaveFold, replacing: ReadonlyMap<string, string>): NewWaveEvent[] {
  const waiting = fold.tasks.filter((task) => (task.after ?? []).some((key) => replacing.has(key)));
  return waiting.map((task) => ({ kind: "update", key: task.key, after: (task.after ?? []).map((key) => replacing.get(key) ?? key) }));
}

/** A `goals` param: goal ids, duplicates dropped, order kept; undefined when not given. */
export function goalIds(action: string, goals: unknown): string[] | undefined {
  if (goals === undefined) return undefined;
  if (!(Array.isArray(goals) && goals.every((id) => typeof id === "string"))) throw new FactoryError("invalid", `${action}: goals must be an array of goal ids`);
  return [...new Set(goals)];
}

export const WAVE_START_HANDLERS = {
  "waves.start": async (params, { cwd, env, origin }) => {
    const tag = tagParam("waves.start", params.tag);
    const title = nonEmpty(params.title);
    const request = nonEmpty(params.request);
    if (tag === undefined) throw new FactoryError("invalid", "waves.start needs a tag");
    if (title === undefined) throw new FactoryError("invalid", "waves.start needs a title that is not empty");
    requireConventionalTitle("waves.start: title", title);
    if (request === undefined) throw new FactoryError("invalid", "waves.start needs a request (the reviewer's instructions) that is not empty");
    if (params.plan !== undefined && nonEmpty(params.plan) === undefined) throw new FactoryError("invalid", "waves.start: plan must not be empty");
    const goal = nonEmpty(params.goal);
    if (goal === undefined && params.tasks === undefined) throw new FactoryError("invalid", "waves.start needs tasks, a goal (its orchestrator writes the tasks) or both");
    if (goal !== undefined && params.plan === undefined) throw new FactoryError("invalid", "waves.start: a wave with a goal needs a plan");
    const goals = goalIds("waves.start", params.goals);
    if (goals !== undefined && params.plan === undefined) throw new FactoryError("invalid", "waves.start: goals need a plan");
    // DECISION GATE: Wave thinking level: the caller of waves.start (planner entry or supervisor); stored on the declaration, absent = DEFAULT_THINKING
    if (params.thinking !== undefined && !isThinkingLevel(params.thinking)) throw new FactoryError("invalid", "waves.start: thinking must be one of low, medium, high");
    const specs = params.tasks === undefined ? [] : validateTaskSpecs(params.tasks);
    if (goals !== undefined && goals.length > 0) await requireGoals("waves.start", params.plan as string, goals);
    const contracts = await waveContracts(params.plan as string | undefined, params.contracts as string[] | undefined);
    const given = checkSettings(params.overrides, "wave", "waves.start: overrides.");
    const repo = await primaryOf(params.repo as string, cwd);
    if (!(await registeredRepos()).includes(repo)) throw new FactoryError("not_found", `${repo} is not registered, add it with repos.add first`);
    const stored = await loadSettings(repo);
    // Resolved once, here: the wave's tasks, review and merge read only the declaration.
    // DECISION GATE: Wave rounds limit, review and models: factory, from repo settings over the caller's overrides, copied to the wave
    const { merge, maxRounds, review, models, roles, squash } = resolveSettings([stored, given]);
    // `squash` stored only when on: a wave that does not squash keeps the declaration it had, byte for byte.
    const overrides: WaveOverrides = { merge, maxRounds, review, models, roles, ...(squash ? { squash } : {}) };
    const tiers = { models, roles };
    // DECISION GATE: Models a wave needs: factory, reviewer, a coder per task spec tier, an orchestrator only when the wave has a goal
    await requireModels({ reviewer: roleModel(tiers, "reviewer"), ...coderModels(tiers, specs), ...(goal === undefined ? {} : { orchestrator: roleModel(tiers, "orchestrator") }) });
    // The planner declares from a runner whose cwd is no session's: a plan's wave reads its target from the plan alone.
    const centralBranch = params.plan === undefined ? undefined : await planBranch(params.plan as string);
    const target = centralBranch ?? (await checkedOutBranch(runCommand, cwd));
    await requireTarget(repo, target);
    const branch = waveBranchName(target, tag);
    if ((await runCommand(["git", "check-ref-format", "--branch", branch], { cwd: repo })).exitCode !== 0) {
      throw new FactoryError("invalid", `waves.start: ${branch} (target and tag) is no valid branch name`);
    }
    const after = resolveAfter(params.after as string[] | undefined, await listWaves(repo), { id: "", tag, target }, "waves.start");
    const mergeOnly = resolveAfter(params.mergeOnly as string[] | undefined, await listWaves(repo), { id: "", tag, target }, "waves.start: mergeOnly");
    const unknownMergeOnly = mergeOnly.filter((mergeOnlyId) => !after.includes(mergeOnlyId));
    if (unknownMergeOnly.length > 0) throw new FactoryError("invalid", `waves.start: mergeOnly names waves not in after: ${unknownMergeOnly.map(short).join(", ")}`);
    checkFileOverlaps(specs, unorderedOpenWaves(await listWaves(repo), { id: "", repo, target, after }));
    // Last of the checks: freeing changes git state, so a refused start leaves it as it was.
    if (await localBranchExists(repo, branch)) await freeCancelledWavesBranch(repo, branch, target, tag);
    // A queued wave's branch moves to the target's tip when it starts (`startQueuedWave`).
    const base = await git(runCommand, repo, ["rev-parse", "--verify", `refs/heads/${target}^{commit}`]);
    // A wave after others starts on a tip their merge produced: known green.
    const proof = after.length > 0 ? null : await baseProof(repo, target, base, origin ?? null, env ?? process.env);
    await git(runCommand, repo, ["branch", branch, base]);
    const declaration: WaveDeclaration = {
      id: crypto.randomUUID(),
      repo,
      tag,
      plan: (params.plan as string | undefined) ?? null,
      title,
      request,
      ...(goal === undefined ? {} : { goal }),
      ...(goals === undefined || goals.length === 0 ? {} : { goals }),
      ...(params.thinking === undefined ? {} : { thinking: params.thinking }),
      branch,
      target,
      base,
      ...(after.length > 0 ? { after } : {}),
      ...(mergeOnly.length > 0 ? { mergeOnly } : {}),
      ...(proof === null ? {} : { proof }),
      ...(contracts === undefined ? {} : { contracts }),
      origin: origin ?? null,
      createdAt: new Date().toISOString(),
      overrides,
    };
    // Declared in full or not at all: a step that fails leaves no branch, no record (and no task a runner started).
    try {
      await createWave(declaration);
      if (specs.length > 0) await appendWaveEvent(declaration.id, { kind: "tasks", tasks: specs });
      await pokeWaveRunner(declaration.id, env);
    } catch (error) {
      await undoWaveStart(declaration).catch(() => undefined);
      throw error;
    }
    return { wave: (await lookWave(declaration.id)).view };
  },

  "waves.add": async (params, { env }) => {
    const file = await findWave(params.id);
    const { id } = file.declaration;
    // Task states only move on: pending tasks that can never start now never will (a cancel is final).
    const current = file.fold;
    const { states } = await waveTaskViews(current);
    // The models list is read before the log lock; the specs are checked again under it. `waves.start` checked the
    // default coder tier; only a task naming its tier can bring a model the wave has not checked.
    const tieredSpecs = validateTaskSpecs(params.tasks, current.tasks).filter((spec) => spec.model !== undefined);
    if (tieredSpecs.length > 0) await requireModels(coderModels(resolveSettings([file.declaration.overrides]), tieredSpecs));
    const others = unorderedOpenWaves(await listWaves(file.declaration.repo), current);
    let replaced: string[] = [];
    // Checked and appended under the log lock: a runner's stage change after it loses, never the added tasks.
    await appendWaveEvents(id, (fold) => {
      if (waveClosed(fold.stage)) throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage}, it takes no more tasks`);
      const tasks = validateTaskSpecs(params.tasks, fold.tasks);
      const replacing = replacements(params.tasks, fold, states);
      // Done and cancelled tasks change no file any more; a replaced one is cancelled below.
      const isOpen = (task: WaveFold["tasks"][number]) => !replacing.has(task.key) && !task.dropped && states.get(task.key) !== "done" && states.get(task.key) !== "cancelled";
      checkFileOverlaps([...fold.tasks.filter(isOpen), ...tasks], others);
      // The supervisor acts on a wave whose pending tasks can never start: they leave it (count as cancelled).
      // A replaced task that never started is dropped with them; one that started is cancelled after the append.
      replaced = [...replacing.keys()];
      const replacedPending = fold.tasks.filter((task) => replacing.has(task.key) && task.taskId === null).map((task) => task.key);
      const dropped = [...unreachableKeys(fold, states), ...replacedPending];
      const events: NewWaveEvent[] = [{ kind: "tasks", tasks, ...(dropped.length > 0 ? { dropped } : {}) }, ...retargetEvents(fold, replacing)];
      // A wave that never started (queued, or blocked at its start) waits for its waves again.
      const builds: WaveStage = fold.started ? "building" : "queued";
      // The orchestrator's `add_task` leaves the wave orchestrating: it builds once the orchestrator is done.
      if (fold.stage !== builds && fold.stage !== "orchestrating") events.push({ kind: "stage", stage: builds, reason: null });
      return events;
    });
    // After the append: the new task stands before the old one goes, so a failed cancel leaves no gap.
    const startedReplaced = (await readWave(id)).fold.tasks.filter((task) => replaced.includes(task.key) && task.taskId !== null);
    for (const task of startedReplaced) {
      const record = await findTask(task.taskId);
      if ((await taskView(record)).state === "cancelled") continue;
      await cancelTask(record, env);
    }
    await pokeWaveRunner(id, env);
    return { wave: (await lookWave(id)).view };
  },

  /** Answers `contracts`, and `request` and `files` of each task: only this action does. */
} satisfies Record<string, Handler>;

/** Undoes a `waves.start` that failed midway: its runner, any task it started, its home, its record and its branch. */
async function undoWaveStart(declaration: WaveDeclaration): Promise<void> {
  await stopWaveRunners(declaration.id).catch(() => undefined);
  for (const record of await waveRecords(declaration.id)) await deleteTask(record).catch(() => undefined);
  await rm(await realpath(waveDir(declaration.id)), { recursive: true, force: true }).catch(() => undefined);
  await removeWave(declaration.id);
  await runCommand(["git", "branch", "-D", declaration.branch], { cwd: declaration.repo });
}

/** The open waves of the wave's repository and target that neither wait for it nor it for them, transitively. */
export function unorderedOpenWaves(waves: readonly WaveFile[], wave: { id: string; repo: string; target: string; after: readonly string[] }): WaveFold[] {
  const open = waves.map((file) => file.fold).filter((fold) => fold.repo === wave.repo && fold.target === wave.target && !waveFinal(fold.stage));
  const afterOf = (id: string) => (id === wave.id ? wave.after : (open.find((fold) => fold.id === id)?.after ?? []));
  const waitsFor = (id: string, other: string): boolean => afterOf(id).some((name) => name === other || waitsFor(name, other));
  return open.filter((fold) => fold.id !== wave.id && !waitsFor(wave.id, fold.id) && !waitsFor(fold.id, wave.id));
}

/** The open waves not ordered with the wave `id` whose tasks hold a path of `files`. */
export async function wavesHolding(id: string, files: readonly string[]): Promise<{ id: string; tag: string }[]> {
  const { fold } = await readWave(id);
  const others = unorderedOpenWaves(await listWaves(fold.repo), fold);
  const holders = new Set(fileHolders(files, others));
  return others.filter((other) => holders.has(other.id)).map((other) => ({ id: other.id, tag: other.tag }));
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
