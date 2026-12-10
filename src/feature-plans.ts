/**
 * Plans: a plan's memory store with its central branch and worktree. Its identity lives in the store's plan log and
 * fold (`plan-state.ts`); nothing lives in the factory home. Gate proofs read `planBranch`.
 * - `syncPlanBranch` is the one home of bringing the plan's target into its central branch: `waves.start`, `waves.retry`
 *   and `plans.finish` run it before they prove or retry anything on the central branch
 * - A landing stop (conflict, worktree changes that do not apply, red proof or merge gate) declares the plan's fix wave
 *   `<plan name>/fix-<n>` instead of failing (`declareFixWave`, fix texts and markers commits in `wave-fixes.ts`)
 */
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { card, lineNotice, notice } from "./cards.ts";
import { loadTaskFiles } from "./config.ts";
import { nonEmpty, primaryOf, type CallContext, type Handler } from "./core-shared.ts";
import { findBrainstorm, type Brainstorm } from "./brainstorm.ts";
import { startApprovedPlan } from "./feature-brainstorm.ts";
import { planCard, writePlanReport } from "./feature-report.ts";
import type { Item } from "memory-store";
import { noteToSupervisor, waveTaskViews } from "./core-waves.ts";
import { lookWave } from "./wave-views.ts";
import { feature, repair, spec, type Handlers } from "./feature.ts";
import { baseProof, failingProof, proofView, redProof } from "./gates-prove.ts";
import { checkedOutBranch, git, mergeTrees, nulList } from "./git.ts";
import { createWorktree, localBranchExists, requireTarget } from "./launch.ts";
import { pushLanded, startLandHook, type LandHookEnd } from "./land-hook.ts";
import { CHECKOUT_RESET_EXIT, MERGE_ATTEMPTS, mergeTask, moveBranch, TARGET_MOVED_EXIT, type FailedGateRun, type MergeResult } from "./merge.ts";
import type { Notice } from "./notify.ts";
import { withLock } from "./lock.ts";
import { runCommand, type CommandResult } from "./run.ts";
import { factoryHome } from "./settings.ts";
import { create, ls } from "./store.ts";
import type { PlanAnswer, PlanSpecification, PlanStageFields, PlanState, SpecificationState, WaveStage, WaveState, WaveTaskState } from "./answers.ts";
import { passed } from "./state.ts";
import { errorText, FactoryError, outputTail, roundDollars, short } from "./util.ts";
import { listWaves, waveFinal, type WaveFile } from "./waves.ts";
import { appendPlanEvent, readPlanState } from "./plan-state.ts";
import { gateFailureFix, targetConflictFix, worktreeConflictFix, type LandingFix } from "./wave-fixes.ts";
import { WAVE_START_HANDLERS } from "./wave-start.ts";

export async function planBranch(store: string): Promise<string | undefined> {
  return (await readPlanState(store))?.branch;
}

/** The plan name of a store `<repo dir>/<plan name>`. */
export function planNameOf(store: string): string {
  return store.slice(store.indexOf("/") + 1);
}

/** The plan record of `plan` in the brainstorm of `plan.brainstormRepo`. */
export async function planRecordOf(plan: PlanState): Promise<{ brainstorm: Brainstorm; record: Item }> {
  const brainstorm = findBrainstorm(plan.brainstormRepo);
  if (brainstorm === null) throw new FactoryError("not_found", `${plan.brainstormRepo} has no brainstorm store`);
  const planName = planNameOf(plan.plan);
  const record = (await brainstorm.logs.plan.state()).find((item) => item.plan_name === planName);
  if (record === undefined) throw new FactoryError("not_found", `the brainstorm of ${plan.brainstormRepo} has no plan record ${planName}`);
  return { brainstorm, record };
}

/** The primary checkout of a specification item's repository; its `""` names the brainstorm's own. */
export async function specificationRepo(brainstorm: Brainstorm, item: Item): Promise<string> {
  const repo = item.repo as string;
  return primaryOf(repo === "" ? brainstorm.repo : repo, undefined).catch(() => {
    throw new FactoryError("invalid", `the repository ${repo} of ${item.id} is no git repository`);
  });
}

/** The specification item of `brainstorm` as a `PlanSpecification`. */
export async function planSpecificationOf(brainstorm: Brainstorm, item: Item): Promise<PlanSpecification> {
  const { id, title, today, requirements, constraints, from } = item as Item & Omit<PlanSpecification, "repo">;
  return { id, title, repo: await specificationRepo(brainstorm, item), today, requirements, constraints, from };
}

/** The specifications of the plan store `plan` for its own repository, in brainstorm order; `not_found` without a plan record. */
export async function planSpecifications(plan: string): Promise<PlanSpecification[]> {
  const state = await readPlanState(plan);
  if (state === null) throw new FactoryError("not_found", `${plan} is no plan store; give the plan store <repo dir>/<plan name>`);
  const { brainstorm, record } = await planRecordOf(state);
  const items = (await brainstorm.logs.specification.state()).filter((item) => item.plan_name === record.plan_name);
  const specifications = await Promise.all(items.map((item) => planSpecificationOf(brainstorm, item)));
  return specifications.filter((specification) => specification.repo === state.repo);
}

/**
 * What was asked of one specification as markdown, a wave's `goal`: its heading, its own id as `From`, then Today,
 * Requirements and Constraints as bullets, each only with entries.
 * - The approval compares an open wave's goal with this render: any change of it changes every open wave's goal
 */
export function specificationMarkdown(specification: PlanSpecification): string {
  const section = (heading: string, entries: string[]) => (entries.length === 0 ? [] : [`### ${heading}`, ...entries.map((entry) => `- ${entry}`), ""]);
  const { id, title, today, requirements, constraints } = specification;
  return [`## ${id}: ${title}`, "", `From: ${id}`, "", ...section("Today", today), ...section("Requirements", requirements), ...section("Constraints", constraints)].join("\n");
}

/** Throws `invalid` unless every id of `ids` is a specification of `plan`; `action` starts the error's text. */
export async function requireSpecifications(action: string, plan: string, ids: readonly string[]): Promise<void> {
  const known = (await planSpecifications(plan)).map((specification) => specification.id);
  const unknown = ids.filter((id) => !known.includes(id));
  if (unknown.length > 0) throw new FactoryError("invalid", `${action}: no specification ${unknown.join(", ")} in the plan ${plan} (its specifications: ${known.join(", ") || "none"})`);
}

/** The plan store `<basename(repo)>/<planName>` with its central branch `planName` off the branch checked out in `repo`, its worktree and plan log. */
export async function createPlanStore(repo: string, planName: string, brainstormRepo: string, origin: string | undefined): Promise<PlanState> {
  if (planName === "map") throw new FactoryError("invalid", "the plan name map is the repository's map; choose another name");
  if (planName === "brainstorm") throw new FactoryError("invalid", "the plan name brainstorm is the repository's brainstorm store; choose another name");
  const plan = `${basename(repo)}/${planName}`;
  const branch = planName;
  if ((await ls(plan)) !== null) throw new FactoryError("refused", `the store ${plan} exists already; choose another name`);
  if (await localBranchExists(repo, branch)) throw new FactoryError("refused", `${repo} has a branch ${branch} already`);
  const target = await checkedOutBranch(runCommand, repo);
  await requireTarget(repo, target);
  const worktree = await createWorktree(runCommand, repo, branch, target);
  try {
    await create(plan, ["run"]);
    // A declared event always folds to a state.
    const declared = { kind: "declared", repo, planName, branch, worktree, target, brainstormRepo, origin: origin ?? null } as const;
    return (await appendPlanEvent(plan, declared)) as PlanState;
  } catch (error) {
    // Leave no branch behind: a retry would be refused because it exists.
    await runCommand(["git", "worktree", "remove", "--force", worktree], { cwd: repo });
    await runCommand(["git", "branch", "-D", branch], { cwd: repo });
    throw error;
  }
}

/** The central tip after a sync, unchanged when `conflicts` (the paths the target's merge conflicts on) is not empty. */
type PlanSync = { tip: string; conflicts: string[] };

/**
 * Brings `plan.target`'s tip into the central branch: nothing when central holds it already, a fast-forward when central
 * has no commits of its own, else one merge commit (first parent central, second the target) built without a worktree.
 * - The branch moves through the merge step's guarded move (`moveBranch`): the plan's worktree follows it
 * - A central branch that moved meanwhile (a wave merged into it) is read again, `MERGE_ATTEMPTS` times at most
 * - The plan worktree's uncommitted changes that do not apply on the synced tip fail it; the worktree was reset
 */
export async function syncPlanBranch(plan: PlanState): Promise<PlanSync> {
  const { tip, conflicts, resetMove } = await syncCentral(plan);
  if (resetMove !== null) throw syncMoveError(plan, resetMove);
  return { tip, conflicts };
}

function syncMoveError(plan: PlanState, moved: CommandResult): FactoryError {
  return new FactoryError("failed", `moving ${plan.branch} to ${plan.target} merged into it failed: ${outputTail(moved.output)}`);
}

/** `syncPlanBranch` that answers the move `CHECKOUT_RESET_EXIT` ended (`resetMove`, central unchanged) instead of failing. */
async function syncCentral(plan: PlanState): Promise<PlanSync & { resetMove: CommandResult | null }> {
  const { repo, branch, target } = plan;
  const isAncestor = async (ancestor: string, descendant: string) => (await runCommand(["git", "merge-base", "--is-ancestor", ancestor, descendant], { cwd: repo })).exitCode === 0;
  for (let attempt = 1; ; attempt++) {
    const [central, targetTip] = await Promise.all([tipOf(plan, branch), tipOf(plan, target)]);
    if (await isAncestor(targetTip, central)) return { tip: central, conflicts: [], resetMove: null };
    let synced = targetTip;
    if (!(await isAncestor(central, targetTip))) {
      const base = await git(runCommand, repo, ["merge-base", central, targetTip]);
      const { tree, conflicts } = await mergeTrees(runCommand, repo, base, central, targetTip);
      if (conflicts.length > 0) return { tip: central, conflicts, resetMove: null };
      synced = await git(runCommand, repo, ["commit-tree", "--no-gpg-sign", tree, "-p", central, "-p", targetTip, "-m", `Merge ${target} into ${branch}`]);
    }
    const moved = await moveBranch({ exec: runCommand, cleanup: runCommand, cwd: repo, branch, commit: synced, before: central, name: synced });
    if (moved.exitCode === TARGET_MOVED_EXIT && attempt < MERGE_ATTEMPTS) continue;
    if (moved.exitCode === CHECKOUT_RESET_EXIT) return { tip: central, conflicts: [], resetMove: moved };
    if (!passed(moved)) throw syncMoveError(plan, moved);
    return { tip: synced, conflicts: [], resetMove: null };
  }
}

/** Why a sync's conflict stops its caller, and the merge by hand that resolves it. */
export function syncConflictText(plan: PlanState, conflicts: readonly string[]): string {
  return `merging ${plan.target} into the central branch ${plan.branch} conflicts on ${conflicts.join(", ")}; merge ${plan.target} into ${plan.branch} by hand in the plan's worktree ${plan.worktree}`;
}

/**
 * Lands the central branch into the plan's target branch with the waves' landing (`mergeTask`): its tip proven green
 * first (`baseProof`), so the merge gates run only when the rebase moved it. Then removes the waves' review worktrees.
 */
const finishPlan: Handler = async (params, context) => {
  const store = nonEmpty(params.plan);
  if (store === undefined) throw new FactoryError("not_found", "plans.finish: (none) is no plan store; give the plan store <repo dir>/<plan name>");
  // Waves of one plan ending together each call plans.finish from their own runner: one landing at a time, across processes.
  const lock = join(factoryHome(), "locks", `plan-${store.replaceAll("/", "-")}`);
  return withLock(lock, `plan ${store} is being landed`, Infinity, async () => {
    // Read under the lock: a landing that held it before changed the plan.
    const plan = await readPlanState(store);
    if (plan === null) throw new FactoryError("not_found", `plans.finish: ${store} is no plan store; give the plan store <repo dir>/<plan name>`);
    return landPlan(plan, context);
  });
};

async function isTipOnTarget({ repo, target }: PlanState, tip: string): Promise<boolean> {
  return (await runCommand(["git", "merge-base", "--is-ancestor", tip, `refs/heads/${target}`], { cwd: repo })).exitCode === 0;
}

/** The waves of the plan, oldest first. */
export async function wavesOfPlan(plan: PlanState): Promise<WaveFile[]> {
  return listWaves({ plan: plan.plan });
}

/** Whether the plan landed and no wave was declared since, which would reopen it; false for a store without a plan. */
export async function isPlanLanded(store: string): Promise<boolean> {
  const plan = await readPlanState(store);
  if (plan?.landed == null) return false;
  const landedAt = plan.landed.at;
  return (await wavesOfPlan(plan)).every((wave) => wave.declaration.createdAt <= landedAt);
}

/** How many fix waves a plan's landing stops declare; past it a stop fails the landing. */
export const PLAN_FIX_WAVES = 3;

/** The next fix wave of a plan: `<plan name>/fix-<n>`, after the plan's merged wave that ended last. */
type FixSlot = { n: number; tag: string; after: string };

/** The plan's next fix wave; null past `PLAN_FIX_WAVES` or without a merged wave to start after. */
function nextFixSlot(plan: PlanState, waves: WaveFile[]): FixSlot | null {
  const prefix = `${planNameOf(plan.plan)}/fix-`;
  const n = waves.filter((wave) => wave.declaration.tag.startsWith(prefix)).length + 1;
  const lastMerged = lastEndedWave(waves.filter((wave) => wave.fold.stage === "merged"));
  if (n > PLAN_FIX_WAVES || lastMerged === undefined) return null;
  return { n, tag: `${prefix}${n}`, after: lastMerged.declaration.id };
}

/** A landing that did not land and declared no fix wave: recorded, then thrown. */
async function failLanding(plan: PlanState, why: string): Promise<never> {
  const reason = `plans.finish: ${plan.branch} did not land on ${plan.target}: ${why}`;
  await appendPlanEvent(plan.plan, { kind: "landing_failed", reason });
  throw new FactoryError("failed", reason);
}

/**
 * `alreadyLanded` when the target holds the central tip: an earlier caller landed it, nothing runs again. Else the
 * target is synced into the central branch first (`syncPlanBranch`). `proof` (with the synced `commit`) while that
 * tip's proof runs: its runner pokes the plan's last wave when it ends, whose runner lands the plan then.
 * - A stop (a conflict with the target, worktree changes that do not apply, a red proof or merge gate) declares the
 *   plan's fix wave (`declareFixWave`) and answers `fixWave`; past `PLAN_FIX_WAVES` it fails the landing
 */
async function landPlan(plan: PlanState, context: CallContext) {
  const { env, origin } = context;
  const waves = await wavesOfPlan(plan);
  const open = waves.filter((wave) => !waveFinal(wave.fold.stage)).map((wave) => wave.declaration.tag);
  if (open.length > 0) throw new FactoryError("refused", `plans.finish: the waves ${open.join(", ")} are not merged or cancelled; wait for them or cancel them`);
  const unserved = await unservedSpecifications(plan, waves);
  if (unserved.length > 0) {
    const reason = `plans.finish: the specifications ${unserved.join(", ")} of ${plan.plan} have no merged wave; merge a wave serving each or remove it from the plan`;
    await appendPlanEvent(plan.plan, { kind: "landing_failed", reason });
    throw new FactoryError("refused", reason);
  }

  const { target } = plan;
  const landedTip = await git(runCommand, plan.repo, ["rev-parse", `refs/heads/${plan.branch}`]);
  if (await isTipOnTarget(plan, landedTip)) {
    // A wave declared after the landing that brought no commit (cancelled) leaves the tip landed: the plan is landed again.
    // Judged from the waves checked above: a wave declared since is still open, the landing must not cover it.
    const landedAt = plan.landed?.at;
    const isLandedAlready = landedAt !== undefined && waves.every((wave) => wave.declaration.createdAt <= landedAt);
    if (!isLandedAlready) await appendPlanEvent(plan.plan, { kind: "landed", target, commit: landedTip });
    return { plan: plan.plan, branch: plan.branch, target, commit: landedTip, alreadyLanded: true };
  }
  const slot = nextFixSlot(plan, waves);
  const sync = await syncCentral(plan);
  if (sync.conflicts.length > 0) {
    if (slot === null) return failLanding(plan, syncConflictText(plan, sync.conflicts));
    return declareFixWave(plan, slot, await targetConflictFix(plan, sync.tip, await tipOf(plan, target)), context);
  }
  if (sync.resetMove !== null) {
    if (slot === null) throw syncMoveError(plan, sync.resetMove);
    return declareFixWave(plan, slot, await worktreeChangesFix(plan, slot, sync.resetMove), context);
  }
  const { tip } = sync;
  const red = (await redProof(plan.repo, tip))?.failing;
  if (red && slot !== null) return declareFixWave(plan, slot, gateFailureFix(plan, tip, red), context);
  // Without an origin: a failing proof is the fix wave's to handle, not a supervisor notice.
  // baseProof answers a passed proof of the tip or a running one; a failed one is never reused, so a new proof runs.
  const proofId = await baseProof(plan.repo, plan.branch, tip, null, env ?? process.env);
  // Recorded, so the failing re-proof's poke finds this plan end handled (`landFinishedPlan`) and lands nothing again.
  if (red && proofId !== null) return failLanding(plan, `the last proof of ${plan.branch} at ${tip} failed at ${red.step}: ${red.tail} (full output ${red.log}); proof ${proofId.slice(0, 8)} proves it again, plans.finish lands it once it passes`);
  if (proofId !== null && (await proofView(proofId)).state === "running") {
    const failed = (await failingProof(plan.repo, tip))?.failing;
    if (failed) {
      const proving = `proof ${proofId.slice(0, 8)} proves it again and the plan lands by itself once it passes`;
      throw new FactoryError("failed", `plans.finish: the last proof of ${plan.branch} at ${tip} failed at ${failed.step}: ${failed.tail} (full output ${failed.log}); ${proving}`);
    }
    return { plan: plan.plan, branch: plan.branch, target, commit: tip, proof: proofId };
  }

  const { config } = await loadTaskFiles(runCommand, plan.worktree, tip);
  const settings = { branch: target, merge: "auto" as const, maxRounds: 1, review: true };
  // The plan branched off its target: its base is on the target, so the landing replays every commit of the plan.
  const baseSha = await git(runCommand, plan.repo, ["merge-base", tip, `refs/heads/${target}`]);
  const task = { title: `merge plan ${plan.plan}`, request: "", settings, branch: plan.branch, mainBranch: target, baseSha };
  const { result } = await mergeTask({ exec: runCommand, cleanup: runCommand, root: plan.worktree, round: 0, task, config, intent: () => undefined, asIs: true, gated: tip });
  if (result.kind === "conflict" && slot !== null) return declareFixWave(plan, slot, await targetConflictFix(plan, tip, await tipOf(plan, target), result.files), context);
  if (result.kind === "gate_failed" && slot !== null) return declareFixWave(plan, slot, gateFailureFix(plan, tip, await gateFailure(plan, slot, result.run.failing)), context);
  if (result.kind !== "merged") return failLanding(plan, landingFailure(result));

  // A `merged` result always carries the landed commit (`merge.ts` reads it from the target); `MergeData` types it for every outcome.
  const commit = result.merge.commit as string;
  await appendPlanEvent(plan.plan, { kind: "landed", target, commit });
  const push = await pushLanded(plan.repo, target, commit, config);
  const hook = { repo: plan.repo, branch: target, commit, plan: plan.plan, origin: origin ?? null, commands: config.hooks.after_land, pushError: push?.error ?? null };
  await startLandHook(hook, env ?? process.env).catch((error: unknown) => {
    throw new FactoryError("failed", `plans.finish: ${plan.branch} landed on ${target} at ${commit} (${push?.line ?? "push: false"}), but hooks.after_land did not start: ${errorText(error)}`);
  });
  await reportLanding(plan, waves, { target, commit }, context);
  return { plan: plan.plan, branch: plan.branch, target, commit, alreadyLanded: false, push: push?.line ?? null };
}

function tipOf({ repo }: PlanState, branch: string): Promise<string> {
  return git(runCommand, repo, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]);
}

/**
 * The fix of worktree changes the sync's move could not carry: they are kept as a commit under
 * `refs/factory/plans/<plan name>/worktree-<n>`, the worktree is reset clean and synced again, then they are merged
 * onto the synced tip with their markers (`worktreeConflictFix`).
 */
async function worktreeChangesFix(plan: PlanState, slot: FixSlot, resetMove: CommandResult): Promise<LandingFix> {
  const files = nulList(resetMove.stdout);
  const kept = await git(runCommand, plan.worktree, ["stash", "create"]);
  const ref = `refs/factory/plans/${planNameOf(plan.plan)}/worktree-${slot.n}`;
  await git(runCommand, plan.repo, ["update-ref", "-m", `factory: the uncommitted changes of ${plan.worktree}`, ref, kept]);
  await git(runCommand, plan.worktree, ["reset", "-q", "--hard"]);
  const resynced = await syncCentral(plan);
  const isSynced = resynced.conflicts.length === 0 && resynced.resetMove === null;
  if (!isSynced) throw new FactoryError("failed", `plans.finish: ${plan.branch} did not sync with ${plan.target} after its worktree's changes were kept under ${ref}; merge ${plan.target} into ${plan.branch} by hand`);
  return worktreeConflictFix(plan, resynced.tip, kept, ref, files);
}

/** A failed merge gate of the landing, its whole output written to a log of its own. */
async function gateFailure(plan: PlanState, slot: FixSlot, failing: FailedGateRun["failing"]): Promise<{ step: string; tail: string; log: string }> {
  const log = join(factoryHome(), "landings", `${plan.plan.replaceAll("/", "-")}-fix-${slot.n}.log`);
  await mkdir(dirname(log), { recursive: true });
  await writeFile(log, failing.output, "utf8");
  return { step: failing.argv.join(" "), tail: outputTail(failing.output), log };
}

/**
 * Declares the plan's fix wave `slot` for a landing stop: the central branch moves to the fix's markers commit first
 * (guarded `moveBranch`), then `waves.start` with one task `fix` after the plan's last merged wave (no sync, no proof),
 * reporting to the landing caller's origin. Records `landing_failed` naming the wave; answers `fixWave`.
 */
async function declareFixWave(plan: PlanState, slot: FixSlot, fix: LandingFix, { env, origin }: CallContext) {
  const { repo, branch, target } = plan;
  const central = await tipOf(plan, branch);
  if (fix.markers !== null) {
    const moved = await moveBranch({ exec: runCommand, cleanup: runCommand, cwd: repo, branch, commit: fix.markers, before: central, name: fix.markers });
    if (!passed(moved)) throw new FactoryError("failed", `plans.finish: moving ${branch} to the markers commit ${fix.markers} of its fix wave ${slot.tag} failed: ${outputTail(moved.output)}`);
  }
  const title = `fix: ${fix.stop}`;
  const params = {
    repo,
    tag: slot.tag,
    title,
    request: `Fix of a stop of plan ${plan.plan}'s landing on ${target}: approve once it is resolved; reject only for a blocker or major finding.`,
    plan: plan.plan,
    after: [slot.after],
    tasks: [{ key: "fix", title, request: fix.request }],
  };
  const declared = (await WAVE_START_HANDLERS["waves.start"](params, { cwd: undefined, signal: undefined, env: env ?? process.env, origin })) as { wave: { id: string } };
  const reason = `plans.finish: ${branch} did not land on ${target}: ${fix.stop}; its fix wave ${slot.tag} owns it, the plan lands again once it is final`;
  await appendPlanEvent(plan.plan, { kind: "landing_failed", reason });
  return { plan: plan.plan, branch, target, commit: fix.markers ?? central, fixWave: { id: declared.wave.id, tag: slot.tag } };
}

/** The ids of the plan's specifications of its repository that no merged wave of the plan serves. */
async function unservedSpecifications(plan: PlanState, waves: WaveFile[]): Promise<string[]> {
  const merged = waves.filter((wave) => wave.fold.stage === "merged");
  const served = new Set(merged.flatMap((wave) => wave.fold.specifications ?? []));
  return (await planSpecifications(plan.plan)).map((specification) => specification.id).filter((id) => !served.has(id));
}

/** The plan's wave whose final stage came last: the landing's notes go to it. */
export function lastEndedWave(waves: WaveFile[]): WaveFile | undefined {
  // A final wave's open span began at its final stage.
  const endedAt = ({ fold }: WaveFile) => (waveFinal(fold.stage) ? fold.spent.since : "");
  return waves.toSorted((first, second) => endedAt(first).localeCompare(endedAt(second))).at(-1);
}

/**
 * After a fresh landing: the plan's report is rewritten, the plan's card reaches the supervisor as a note on its last
 * ended wave, then the approval runs again, so specifications of other repositories that waited on this store get their wave.
 */
async function reportLanding(plan: PlanState, waves: WaveFile[], landed: { target: string; commit: string }, { env, origin }: CallContext): Promise<void> {
  const wave = lastEndedWave(waves);
  const landing = `plan ${plan.plan} landed on ${landed.target} at ${landed.commit}`;
  // The plan landed already: a report that cannot be written is told in the note, it does not fail the landing.
  const reportFailure = await writePlanReport(plan.plan).then(
    () => "",
    (error: unknown) => `; writing its report failed: ${errorText(error)}`,
  );
  if (wave !== undefined) {
    const landingCard = await planCard(plan.plan).catch((error: unknown) => card("plan", "quiet", landing, { text: `summary failed: ${errorText(error)}` }));
    await noteToSupervisor(wave.declaration.id, `${landing}${reportFailure}`, null, "plan", landingCard);
  }
  try {
    await startApprovedPlan(plan.brainstormRepo, planNameOf(plan.plan), { origin, env });
  } catch (error) {
    const failure = `plan ${plan.plan} landed, but its approval did not start the waiting specifications: ${errorText(error)}`;
    if (wave === undefined) throw new FactoryError("failed", failure);
    await noteToSupervisor(wave.declaration.id, failure, null, "plan_failed");
  }
}

/** An ended landing's push and `hooks.after_land` of a Pi session, told once: key `land-hook:<id>:ended`. */
function landHookNotice(hook: LandHookEnd): Notice {
  const landing = hook.plan === null ? `${hook.branch} at ${short(hook.commit)}` : `plan ${hook.plan}`;
  const failedPush = hook.pushError === null ? [] : [`push of ${hook.branch} in ${hook.repo} failed: ${hook.pushError}`];
  const ranCommands = hook.commands.length === 0 ? [] : [`hooks.after_land of ${landing} exited ${hook.exitCode}`];
  const title = [...failedPush, ...ranCommands].join("; ") || `${landing} pushed`;
  const isSuccess = hook.exitCode === 0 && hook.pushError === null;
  const tone = isSuccess ? "quiet" : "attention";
  const rows = [
    { label: "landed", text: `${hook.branch} at ${short(hook.commit)}` },
    { label: "log", text: hook.log },
  ];
  const key = `land-hook:${hook.id}:ended`;
  const build = () => card("action", tone, title, { text: hook.tail, rows });
  return isSuccess ? lineNotice(key, hook.origin, title, build) : { ...notice(key, hook.origin, title, build), needsAnswer: true };
}

/** The plan of the store `params.plan` and its waves, oldest first; `not_found` when the store is no plan. */
export async function planWaves(action: string, params: Record<string, unknown>): Promise<{ plan: PlanState; waves: WaveFile[] }> {
  const store = nonEmpty(params.plan);
  const plan = store === undefined ? null : await readPlanState(store);
  if (plan === null) throw new FactoryError("not_found", `${action}: ${store ?? "(none)"} is no plan store; give the plan store <repo dir>/<plan name>`);
  const waves = await wavesOfPlan(plan);
  return { plan, waves };
}

export function planStageFields({ stage, landed, landingFailure, minorsWaves }: PlanState): PlanStageFields {
  return { stage, landed, landingFailure, minorsWaves };
}

/** The plan's stage in one line, alike in `plans.get`, `plans.report` and `run/report.md`. */
export function planStageText({ stage, landed, landingFailure }: PlanStageFields): string {
  if (stage === "landed" && landed !== null) return `landed ${short(landed.commit)} on ${landed.target}`;
  if (stage === "landing_failed" && landingFailure !== null) return `landing failed: ${landingFailure.reason}`;
  return "open";
}

/** The ids of `declared` that are specifications of the plan: an id removed from the brainstorm since serves none. */
export function servedSpecifications(declared: string[] | undefined, specifications: readonly { id: string }[]): string[] {
  const known = new Set(specifications.map((specification) => specification.id));
  return (declared ?? []).filter((id) => known.has(id));
}

/** A wave counts whole in every specification it serves, so their costs need not add up to the plan's total. */
export function specificationState(specification: PlanSpecification, waves: readonly { tag: string; cost: number; specifications: string[] }[]): SpecificationState {
  const serving = waves.filter((wave) => wave.specifications.includes(specification.id));
  return { cost: roundDollars(serving.reduce((sum, wave) => sum + wave.cost, 0)), waves: serving.map((wave) => wave.tag) };
}

/** The plan's specifications with their state and every wave of the plan with its tasks, computed from the waves' logs. */
const getPlan: Handler = async (params): Promise<PlanAnswer> => {
  const { plan, waves } = await planWaves("plans.get", params);
  const specifications = await planSpecifications(plan.plan);
  const states = await Promise.all(
    waves.map(async ({ declaration, fold }): Promise<WaveState> => {
      const { view } = await lookWave(declaration.id);
      const { views } = await waveTaskViews(fold);
      const declaredFiles = new Map(fold.tasks.map((task) => [task.key, task.files ?? []]));
      const tasks = view.tasks.map(({ key, title, state }) => ({ key, title, state, commit: views.get(key)?.merged ?? null, files: declaredFiles.get(key) ?? [] }));
      return { id: declaration.id, tag: declaration.tag, title: declaration.title, stage: view.stage, specifications: servedSpecifications(declaration.specifications, specifications), cost: view.usage?.cost ?? 0, tasks };
    }),
  );
  const specificationStates = specifications.map((specification) => ({ ...specification, ...specificationState(specification, states) }));
  return { plan: plan.plan, ...planStageFields(plan), specifications: specificationStates, waves: states };
};

function waveMarkdown(wave: WaveState): string[] {
  const taskLine = (task: WaveTaskState) => {
    const files = task.files.length > 0 ? ` (${task.files.join(", ")})` : "";
    return `  - ${task.key}: ${task.state}${task.commit === null ? "" : ` ${short(task.commit)}`}, ${task.title}${files}`;
  };
  return [`- ${wave.tag}: ${wave.stage}, $${wave.cost}`, ...wave.tasks.map(taskLine)];
}

/** The plan as one markdown document: per specification what was asked, then where it stands. */
function planMarkdown(state: PlanAnswer): string {
  const specificationStateMarkdown = (specification: PlanSpecification & SpecificationState) => [
    specificationMarkdown(specification),
    "### State",
    `cost: $${specification.cost}`,
    ...state.waves.filter((wave) => specification.waves.includes(wave.tag)).flatMap(waveMarkdown),
    "",
  ];
  const unserved = state.waves.filter((wave) => wave.specifications.length === 0);
  const unservedMarkdown = unserved.length === 0 ? [] : ["## Waves serving no specification", "", ...unserved.flatMap(waveMarkdown)];
  return [...state.specifications.flatMap(specificationStateMarkdown), ...unservedMarkdown].join("\n").trimEnd();
}

export function specificationRow(specification: { id: string; title: string } & SpecificationState, stages: Map<string, WaveStage> = new Map()) {
  const waves = specification.waves.map((tag) => (stages.has(tag) ? `${tag} (${stages.get(tag)})` : tag));
  return { label: specification.id, text: `${specification.title}: $${specification.cost}${waves.length > 0 ? `, ${waves.join(", ")}` : ""}` };
}

function landingFailure(result: Exclude<MergeResult, { kind: "merged" }>): string {
  switch (result.kind) {
    case "conflict":
      return `the rebase conflicts on ${result.files.join(", ")}; resolve it in the central worktree`;
    case "gate_failed":
      return `the merge gate ${result.run.failing.argv.join(" ")} failed`;
    case "dirty":
      return "the central worktree holds uncommitted changes; commit or remove them";
    case "failed":
      return `${result.merge.error}`;
  }
}

export const PLANS = feature({
  name: "plans",
  actions: {
    "plans.finish": repair(spec(
      {
        summary: "Land a finished plan's central branch on its target, after merging the target into it",
        help: [
          "- Call once the owner approved the merge",
          "- Brings the target into the central branch first (fast-forward or one merge commit), proves that tip green, then lands it on the target: rebase onto a moved target, autostash of a dirty checkout",
          "- The store and the central worktree stay",
          "- Answers {plan, branch, target, commit, alreadyLanded, push}; alreadyLanded: the target held the tip, nothing ran; push: what the push of the target to its upstream did (pushed, not pushed: no upstream, push refused: git's error line), null with push: false; a refused push also comes as a notice",
          "- Answers {plan, branch, target, commit, proof} while the proof of commit (the synced tip) runs: the plan lands by itself once it passes",
          "- A landing notes the plan's card on its last ended wave and starts the specifications that waited on it",
          "- Refused while a wave of the plan is not merged or cancelled",
          "- Refused while a specification of the plan's repository has no merged wave serving it; records the landing as failed, naming them: merge a wave for each or remove it from the plan",
          "- A stop declares the plan's fix wave <plan name>/fix-<n> (one `fix:` task, after the plan's last merged wave), records the landing as failed naming it and answers {plan, branch, target, commit, fixWave: {id, tag}}; the plan lands again once that wave is final. The stops:",
          "  - a conflict merging the target into the central branch, or of the landing's rebase: central moves to the target merged in with its conflict markers (commit)",
          "  - uncommitted changes of the plan's worktree that do not apply on the synced tip: kept under refs/factory/plans/<plan name>/worktree-<n>, the worktree reset clean and synced, central moves to them merged onto the synced tip with their markers",
          "  - a failed proof of the tip (none passes or runs) or a failed merge gate of the landing: central stays",
          `- Past ${PLAN_FIX_WAVES} fix waves, or without a merged wave, a stop fails: a failed proof is answered with its commit, gate and log while a new proof runs; a conflict, a failed merge gate or uncommitted changes in the central worktree fail the landing`,
        ].join("\n"),
      },
      { plan: { type: "string", description: "The plan's store" } },
      ["plan"],
      true,
      (_params, finished: { plan: string; branch: string; target: string; commit: string; proof?: string; fixWave?: { id: string; tag: string } }) =>
        finished.fixWave !== undefined
          ? card("action", "quiet", `plan ${finished.plan} waits for its fix wave ${finished.fixWave.tag}`, {
              rows: [
                { label: "fix wave", text: `${finished.fixWave.tag} (${short(finished.fixWave.id)}): the plan lands again once it is final` },
                { label: "commit", text: `${finished.branch} at ${short(finished.commit)}` },
              ],
            })
          : finished.proof !== undefined
          ? card("action", "quiet", `plan ${finished.plan} waits for its proof`, {
              rows: [
                { label: "proof", text: `lands by itself once proof ${short(finished.proof)} passes` },
                { label: "commit", text: `${finished.branch} at ${short(finished.commit)}` },
              ],
            })
          : card("action", "quiet", `finished plan ${finished.plan}`, {
              rows: [
                { label: "landed", text: `${finished.branch} on ${finished.target}` },
                { label: "commit", text: finished.commit },
              ],
            }),
    )),
    "plans.get": spec(
      {
        summary: "Read a plan by specification: its specifications with their state and its waves",
        help: [
          "- Answers {plan, stage, landed, landingFailure, minorsWaves, specifications, waves}:",
          "  - stage: open, landed or landing_failed; landed {target, commit, at} | null: the last landing; landingFailure {reason, at} | null: the last failed landing, cleared by a landing; minorsWaves: ids of the minors waves the plan declared",
          "  - specifications: the brainstorm specifications of the plan for its repository in order, each as stored {id, title, repo, today, requirements, constraints, from} plus cost and waves (tags naming it, oldest first); a wave serving several counts whole in each",
          "  - waves: every wave of the plan once: {id, tag, title, stage, specifications, cost (its orchestrator's turns included), tasks: {key, title, state, commit (of its last merge) | null, files (declared)}[]}",
        ].join("\n"),
      },
      { plan: { type: "string", description: "The plan's store" } },
      ["plan"],
      false,
      (_params, state: PlanAnswer) => {
        const stages = new Map(state.waves.map((wave) => [wave.tag, wave.stage]));
        const unserved = state.waves.filter((wave) => wave.specifications.length === 0).map((wave) => ({ label: wave.tag, text: `${wave.stage}, $${wave.cost}, serves no specification` }));
        const stageRow = { label: "stage", text: planStageText(state) };
        const specificationRows = state.specifications.map((specification) => specificationRow(specification, stages));
        return card("action", "quiet", `plan ${state.plan}`, { rows: [stageRow, ...specificationRows, ...unserved], text: planMarkdown(state) });
      },
    ),
  },
  get handlers(): Handlers {
    return { "plans.get": getPlan, "plans.finish": finishPlan };
  },
  notices: (items) => (items as readonly LandHookEnd[]).map(landHookNotice),
});
