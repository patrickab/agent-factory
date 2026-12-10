/**
 * A plan's store: its memory store with its central branch and worktree, its specifications, its sync with its target
 * and its landing (`plans.finish`, `actions-plans.ts`). Its identity lives in the store's plan log and fold
 * (`plan-state.ts`); nothing lives in the factory home. Gate proofs read `planBranch`.
 * - `syncPlanBranch` is the one home of bringing the plan's target into its central branch: `waves.start`, `waves.retry`
 *   and `plans.finish` run it before they prove or retry anything on the central branch
 * - A landing stop (conflict, worktree changes that do not apply, red proof or merge gate) declares the plan's fix wave
 *   `<plan name>/fix-<n>` instead of failing (`declareFixWave`, fix texts and markers commits in `wave-fixes.ts`)
 * - Approval (`startApprovedPlan`, idempotent): a store per repository, a wave per specification once those it builds on
 *   have theirs, changed goals to waves that still take one; an edit of a specification whose wave reviews, merges or
 *   merged is refused (`requireSpecificationEditable`)
 */
import { nonEmpty, primaryOf, type ActionContext } from "../actions/action.ts";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { card } from "../views/cards.ts";
import { loadTaskFiles } from "../base/config.ts";
import { findBrainstorm, lookBrainstorm, type Brainstorm } from "./brainstorm.ts";
import { architectContracts, architectPending, startArchitect } from "./architect.ts";
import { recordGraph } from "./brainstorm-graph.ts";
import { isConventionalTitle } from "../task/commitmsg.ts";
import { planCard, writePlanReport } from "../stats/plan-report.ts";
import type { Item } from "memory-store";
import { lookWave, waveTaskViews } from "../wave/wave-views.ts";
import { baseProof, failingProof, proofView, redProof } from "../task/gates-prove.ts";
import { checkedOutBranch, git, nulList } from "../base/git.ts";
import { createWorktree, localBranchExists, requireTarget, type RunnerEnv } from "../task/launch.ts";
import { pushLanded, startLandHook } from "../task/land-hook.ts";
import { CHECKOUT_RESET_EXIT, MERGE_ATTEMPTS, mergeCommit, mergeTask, moveBranch, TARGET_MOVED_EXIT, type FailedGateRun, type MergeResult } from "../task/merge.ts";
import { withLock } from "../base/lock.ts";
import { runCommand, type CommandResult } from "../base/run.ts";
import { factoryHome } from "../base/settings.ts";
import { create, ls } from "../base/store.ts";
import type { GraphNode, PlanAnswer, PlanSpecification, PlanStageFields, PlanState, SpecificationContracts, SpecificationState, Unknown, WaveStage, WaveState } from "../answers.ts";
import { passed } from "../task/state.ts";
import { errorText, FactoryError, outputTail, short } from "../base/util.ts";
import { cost, sumKnown, unknownRuns } from "../stats/metrics.ts";
import { waveClosed, waveFinal, type WaveFile, type WaveFold } from "../wave/wave-record.ts";
import { listWaves, noteToSupervisor } from "../wave/wave-store.ts";
import { appendPlanEvent, readPlanState } from "./plan-state.ts";
import { gateFailureFix, targetConflictFix, worktreeConflictFix, type LandingFix } from "../wave/wave-fixes.ts";
import { declareWave } from "../wave/wave-start.ts";
import { updateWave } from "../wave/wave-update.ts";

export async function planBranch(store: string): Promise<string | undefined> {
  return (await readPlanState(store))?.branch;
}

/** The plan name of a store `<repo dir>/<plan name>`. */
export function planNameOf(store: string): string {
  return store.slice(store.indexOf("/") + 1);
}

/** The plan name each store in the plan records' `factory_plans` belongs to: that of the first record claiming it. */
export function planNamesByStore(planRecords: readonly Item[]): Map<string, string> {
  const planNames = new Map<string, string>();
  for (const record of planRecords) {
    for (const store of record.factory_plans as string[]) if (!planNames.has(store)) planNames.set(store, String(record.plan_name));
  }
  return planNames;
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
async function specificationRepo(brainstorm: Brainstorm, item: Item): Promise<string> {
  const repo = item.repo as string;
  return primaryOf(repo === "" ? brainstorm.repo : repo, undefined).catch(() => {
    throw new FactoryError("invalid", `the repository ${repo} of ${item.id} is no git repository`);
  });
}

/** The specification item of `brainstorm` as a `PlanSpecification`. */
async function planSpecificationOf(brainstorm: Brainstorm, item: Item): Promise<PlanSpecification> {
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
      const merge = await mergeCommit(runCommand, repo, central, targetTip, `Merge ${target} into ${branch}`);
      if (merge.commit === null) return { tip: central, conflicts: merge.conflicts, resetMove: null };
      synced = merge.commit;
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
 * first (`baseProof`). A central branch holding the target fast-forwards it; one behind gets the target merged in, which
 * the merge gates then run on. Then removes the waves' review worktrees.
 */
export async function finishPlan(store: string, context: ActionContext): Promise<PlanLanding> {
  const plan = nonEmpty(store);
  if (plan === undefined) throw new FactoryError("not_found", "plans.finish: (none) is no plan store; give the plan store <repo dir>/<plan name>");
  // Waves of one plan ending together each call plans.finish from their own runner: one landing at a time, across processes.
  const lock = join(factoryHome(), "locks", `plan-${plan.replaceAll("/", "-")}`);
  return withLock(lock, `plan ${plan} is being landed`, Infinity, async () => {
    // Read under the lock: a landing that held it before changed the plan.
    const state = await readPlanState(plan);
    if (state === null) throw new FactoryError("not_found", `plans.finish: ${plan} is no plan store; give the plan store <repo dir>/<plan name>`);
    return landPlan(state, context);
  });
}

/** What `plans.finish` answers: landed (`alreadyLanded`, `push`), waiting for its `proof`, or handed to its `fixWave`. */
export interface PlanLanding {
  plan: string;
  branch: string;
  target: string;
  commit: string;
  alreadyLanded?: boolean;
  push?: string | null;
  proof?: string;
  fixWave?: { id: string; tag: string };
}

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
async function landPlan(plan: PlanState, context: ActionContext): Promise<PlanLanding> {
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
  // Synced, the central branch holds the target: its base is the target's tip, no stack commit.
  const baseSha = await git(runCommand, plan.repo, ["merge-base", tip, `refs/heads/${target}`]);
  const task = { title: `merge plan ${plan.plan}`, request: "", settings, branch: plan.branch, mainBranch: target, baseSha };
  const { result } = await mergeTask({ exec: runCommand, cleanup: runCommand, root: plan.worktree, round: 0, task, config, intent: () => undefined, asIs: true, gated: tip });
  if (result.kind === "conflict" && slot !== null) return declareFixWave(plan, slot, await targetConflictFix(plan, tip, await tipOf(plan, target), result.files), context);
  if (result.kind === "gate_failed" && slot !== null) return declareFixWave(plan, slot, gateFailureFix(plan, tip, await gateFailure(plan, slot, result.run.failing)), context);
  if (result.kind !== "merged") return failLanding(plan, landingFailure(plan, result));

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
async function declareFixWave(plan: PlanState, slot: FixSlot, fix: LandingFix, { env, origin }: ActionContext) {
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
  const declared = await declareWave(params, { cwd: undefined, env: env ?? process.env, origin });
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
async function reportLanding(plan: PlanState, waves: WaveFile[], landed: { target: string; commit: string }, { env, origin }: ActionContext): Promise<void> {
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

/** The plan of the store `store` and its waves, oldest first; `not_found` when the store is no plan. */
export async function planWaves(action: string, store: string): Promise<{ plan: PlanState; waves: WaveFile[] }> {
  const given = nonEmpty(store);
  const plan = given === undefined ? null : await readPlanState(given);
  if (plan === null) throw new FactoryError("not_found", `${action}: ${given ?? "(none)"} is no plan store; give the plan store <repo dir>/<plan name>`);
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
export function specificationState(specification: PlanSpecification, waves: readonly { tag: string; cost: number | null; specifications: string[] }[]): SpecificationState {
  const serving = waves.filter((wave) => wave.specifications.includes(specification.id));
  return { cost: sumKnown(serving.map((wave) => wave.cost)), waves: serving.map((wave) => wave.tag) };
}

/** The plan's specifications with their state and every wave of the plan with its tasks, computed from the waves' logs. */
export async function planAnswer(store: string): Promise<PlanAnswer> {
  const { plan, waves } = await planWaves("plans.get", store);
  const specifications = await planSpecifications(plan.plan);
  const unknown: Unknown[] = [];
  const states = await Promise.all(
    waves.map(async ({ declaration, fold }): Promise<WaveState> => {
      const look = await lookWave(declaration.id);
      const { view } = look;
      // A final wave's numbers are its kept record's.
      const runs = fold.kept?.runs ?? look.runs;
      unknown.push(...unknownRuns(runs));
      const { views } = await waveTaskViews(fold);
      const declaredFiles = new Map(fold.tasks.map((task) => [task.key, task.files ?? []]));
      const tasks = view.tasks.map(({ key, title, state }) => ({ key, title, state, commit: views.get(key)?.merged ?? null, files: declaredFiles.get(key) ?? [] }));
      return { id: declaration.id, tag: declaration.tag, title: declaration.title, stage: view.stage, specifications: servedSpecifications(declaration.specifications, specifications), cost: cost(runs), tasks };
    }),
  );
  const specificationStates = specifications.map((specification) => ({ ...specification, ...specificationState(specification, states) }));
  return { plan: plan.plan, ...planStageFields(plan), specifications: specificationStates, waves: states, unknown };
}

function landingFailure(plan: PlanState, result: Exclude<MergeResult, { kind: "merged" }>): string {
  switch (result.kind) {
    case "conflict":
      return syncConflictText(plan, result.files);
    case "gate_failed":
      return `the merge gate ${result.run.failing.argv.join(" ")} failed`;
    case "dirty":
      return "the central worktree holds uncommitted changes; commit or remove them";
    case "failed":
      return `${result.merge.error}`;
  }
}

// ---- approval: an approved plan's stores and waves ----

const RESERVED_PLAN_NAMES = ["map", "brainstorm"];

/** One specification as approval sees it, with the ids of the plan's specifications it builds on. */
type ApprovedSpecification = PlanSpecification & { buildsOn: string[] };
type ApprovedPlan = { plan: Item; specifications: ApprovedSpecification[]; openQuestions: GraphNode[]; missingLinks: string[] };

/**
 * The approved plan record `planName` and its specifications, highest priority first; null when it is not approved.
 * `openQuestions`: open questions under the specifications' ideas; `missingLinks`: their links to no live record.
 */
async function approvedSpecifications(brainstorm: Brainstorm, planName: string): Promise<ApprovedPlan | null> {
  const { logs } = await lookBrainstorm(brainstorm);
  const plan = logs.plan.items.find((item) => item.plan_name === planName && item.approved === "yes");
  if (plan === undefined) return null;
  const items = logs.specification.items.filter((item) => item.plan_name === planName);
  const graph = recordGraph(logs);
  const specificationIds = new Set(items.map((item) => item.id));
  const ideaIds = new Set(items.flatMap((item) => (item.from as string[]).filter((id) => id.startsWith("idea-"))));
  const isOpenQuestionOnIdeas = (node: GraphNode) => node.kind === "question" && node.status === "open" && node.from.some((id) => ideaIds.has(id));
  const openQuestions = graph.nodes.filter(isOpenQuestionOnIdeas);
  const missingLinks = graph.nodes.filter((node) => specificationIds.has(node.id)).flatMap((node) => node.missing);
  const specifications = await Promise.all(
    items.map(async (item) => {
      const specification = await planSpecificationOf(brainstorm, item);
      return { ...specification, buildsOn: specification.from.filter((id) => specificationIds.has(id)) };
    }),
  );
  return { plan, specifications, openQuestions, missingLinks };
}

/** The first cycle among the specifications' builds-on links, as ids; null when there is none. */
function buildsOnCycle(specifications: ApprovedSpecification[]): string[] | null {
  const byId = new Map(specifications.map((specification) => [specification.id, specification]));
  const done = new Set<string>();
  const visit = (id: string, path: string[]): string[] | null => {
    if (path.includes(id)) return [...path.slice(path.indexOf(id)), id];
    if (done.has(id)) return null;
    for (const next of byId.get(id)?.buildsOn ?? []) {
      const cycle = visit(next, [...path, id]);
      if (cycle !== null) return cycle;
    }
    done.add(id);
    return null;
  };
  for (const id of byId.keys()) {
    const cycle = visit(id, []);
    if (cycle !== null) return cycle;
  }
  return null;
}

const storeOf = (repo: string, planName: string) => `${basename(repo)}/${planName}`;

/** Whether a wave in `stage` takes a new goal: the rule `waves.update` refuses a goal by. */
const takesGoal = (stage: WaveStage) => !waveFinal(stage) && !waveClosed(stage) && stage !== "reviewing";

/** Throws unless the approved plan may start: every refusal is checked before anything is created. */
async function requireStartable(planName: string, approved: ApprovedPlan): Promise<void> {
  const refused = (message: string) => new FactoryError("refused", `the plan ${planName} ${message}`);
  if (RESERVED_PLAN_NAMES.includes(planName)) throw new FactoryError("invalid", `the plan name ${planName} is reserved; choose another`);
  const { specifications, openQuestions, missingLinks } = approved;
  if (specifications.length === 0) throw refused("has no specification");
  if (openQuestions.length > 0) throw refused(`has open questions: ${openQuestions.map((question) => `${question.id} (${question.title})`).join(", ")}`);
  if (missingLinks.length > 0) throw refused(`has specifications linking to ${missingLinks.join(", ")}, which name no live brainstorm record`);
  const unconventional = specifications.filter((specification) => !isConventionalTitle(specification.title));
  if (unconventional.length > 0) {
    const named = unconventional.map((specification) => `${specification.id} (${JSON.stringify(specification.title)})`).join(", ");
    throw new FactoryError("invalid", `the plan ${planName}: the titles of ${named} are no conventional commit titles like "feat: text"`);
  }
  const cycle = buildsOnCycle(specifications);
  if (cycle !== null) throw refused(`has specifications building on each other in a cycle: ${cycle.join(" -> ")}`);
  const factoryPlans = approved.plan.factory_plans as string[];
  for (const repo of new Set(specifications.map((specification) => specification.repo))) {
    const store = storeOf(repo, planName);
    if (!factoryPlans.includes(store) && (await ls(store)) !== null) throw refused(`needs the store ${store}, which exists and is no store of this plan`);
  }
}

/** Per repository: its plan store, created when missing and recorded in `factory_plans`. */
async function writePlanStores(brainstorm: Brainstorm, planName: string, approved: ApprovedPlan, origin: string | undefined): Promise<void> {
  let plan = approved.plan;
  for (const repo of new Set(approved.specifications.map((specification) => specification.repo))) {
    const store = storeOf(repo, planName);
    const factoryPlans = plan.factory_plans as string[];
    if (!factoryPlans.includes(store)) {
      if ((await ls(store)) === null) await createPlanStore(repo, planName, brainstorm.repo, origin);
      plan = await brainstorm.logs.plan.edit(plan.id, { factory_plans: [...factoryPlans, store] }, "factory", plan.seq, `the approval created ${store}`);
    }
  }
}

/** The waves of `store` in `repo` by the specification ids they serve, in any stage. */
async function storeWaves(repo: string, store: string): Promise<Map<string, WaveFold>> {
  const waves = new Map<string, WaveFold>();
  for (const { declaration, fold } of await listWaves({ repo, plan: store })) {
    for (const id of declaration.specifications ?? []) waves.set(id, fold);
  }
  return waves;
}

/** Each specification's wave: the wave of its store that serves it, in any stage. */
async function specificationWaves(planName: string, specifications: ApprovedSpecification[]): Promise<Map<string, WaveFold>> {
  const waves = new Map<string, WaveFold>();
  for (const repo of new Set(specifications.map((specification) => specification.repo))) {
    for (const [id, wave] of await storeWaves(repo, storeOf(repo, planName))) waves.set(id, wave);
  }
  return waves;
}

/** Throws `refused` when the specification `id` has a wave that takes no new goal any more (reviewing, merging, merged). */
export async function requireSpecificationEditable(brainstorm: Brainstorm, id: string): Promise<void> {
  const item = (await brainstorm.logs.specification.state()).find((candidate) => candidate.id === id);
  if (item === undefined) return;
  // A repository that does not resolve has no wave, and an edit must stay possible to correct it.
  const repo = await specificationRepo(brainstorm, item).catch(() => null);
  if (repo === null) return;
  const wave = (await storeWaves(repo, storeOf(repo, item.plan_name as string))).get(id);
  if (wave === undefined || wave.stage === "cancelled" || takesGoal(wave.stage)) return;
  throw new FactoryError("refused", `${id}'s wave ${wave.tag} is ${wave.stage} and takes no new goal: add a new specification for the change`);
}

/** Whether the wave of a specification another one builds on lets it start: same repository by `after`, else merged and landed. */
async function isDependencyReady(dependency: WaveFold | undefined, repo: string, planName: string): Promise<boolean> {
  if (dependency === undefined) return false;
  if (dependency.repo === repo) return dependency.stage !== "cancelled";
  return dependency.stage === "merged" && (await isPlanLanded(storeOf(dependency.repo, planName)));
}

/**
 * Each store's architect contracts, its specifications ready to declare; a store whose architect is pending is missing
 * and its architect is started (it runs the approval again after its done turn).
 */
async function architectedStores(planName: string, specifications: ApprovedSpecification[], origin: string | undefined): Promise<Map<string, SpecificationContracts[]>> {
  const contracts = new Map<string, SpecificationContracts[]>();
  for (const repo of new Set(specifications.map((specification) => specification.repo))) {
    const store = storeOf(repo, planName);
    if (await architectPending(store)) await startArchitect(store, origin ?? null);
    else contracts.set(store, await architectContracts(store));
  }
  return contracts;
}

/** The architect's provides and consumes of a specification, deduped; empty when it named none. */
function specificationContracts(architected: SpecificationContracts[], id: string): string[] {
  const entry = architected.find((candidate) => candidate.specification === id);
  return entry === undefined ? [] : [...new Set([...entry.provides, ...entry.consumes])];
}

/** Whether a builds-on path leads from the specification `fromId` to `toId`, directly or through others of the plan. */
function buildsOnPath(byId: Map<string, ApprovedSpecification>, fromId: string, toId: string): boolean {
  const visited = new Set<string>();
  const reaches = (id: string): boolean => {
    if (id === toId) return true;
    if (visited.has(id)) return false;
    visited.add(id);
    return (byId.get(id)?.buildsOn ?? []).some(reaches);
  };
  return reaches(fromId);
}

/** Tells the supervisor on the new wave `waveId` which specifications with a wave of the same repository `specification` has no builds-on path to or from. */
async function noteUnlinkedSpecifications(planName: string, specification: ApprovedSpecification, unlinked: ApprovedSpecification[], waveId: string): Promise<void> {
  const named = unlinked.map((other) => `${other.id} (${other.title})`).join(", ");
  const title = `${specification.id} of plan ${planName} has no builds-on link to ${unlinked.map((other) => other.id).join(", ")}`;
  const advice = "Their waves may change the same code side by side; a from link orders them when one builds on the other.";
  const rows = [
    { label: "plan", text: planName },
    { label: "repository", text: specification.repo },
    { label: "specification", text: `${specification.id} (${specification.title})` },
    { label: "unlinked", text: named },
  ];
  const noteCard = card("plan", "quiet", title, { rows, text: advice });
  await noteToSupervisor(waveId, `${title} in ${specification.repo}: ${named}. ${advice}`, null, "plan", noteCard);
}

/**
 * Declares the waves of the specifications that may start; answers the tags declared. A new wave gets a plan note
 * naming the specifications of its repository that have a wave, yet no builds-on path to or from its specification.
 */
async function declareReadyWaves(planName: string, specifications: ApprovedSpecification[], architected: Map<string, SpecificationContracts[]>, context: { origin?: string; env?: RunnerEnv }): Promise<string[]> {
  const waves = await specificationWaves(planName, specifications);
  const byId = new Map(specifications.map((specification) => [specification.id, specification]));
  const withWave = new Set(waves.keys());
  const declared: string[] = [];
  for (const specification of specifications) {
    if (waves.has(specification.id)) continue;
    const store = storeOf(specification.repo, planName);
    const storeContracts = architected.get(store);
    if (storeContracts === undefined) continue;
    const readiness = await Promise.all(specification.buildsOn.map((id) => isDependencyReady(waves.get(id), specification.repo, planName)));
    if (!readiness.every(Boolean)) continue;
    const after = specification.buildsOn.map((id) => waves.get(id)!).filter((wave) => wave.repo === specification.repo).map((wave) => wave.id);
    const tag = `${planName}/${specification.id}`;
    const goal = specificationMarkdown(specification);
    // DECISION GATE: Wave thinking level of an approved specification: high, since its orchestrator designs a whole specification
    const contracts = specificationContracts(storeContracts, specification.id);
    const params = { repo: specification.repo, tag, title: specification.title, plan: store, specifications: [specification.id], goal, after, thinking: "high" as const, ...(contracts.length > 0 ? { contracts } : {}) };
    const started = await declareWave(params, { cwd: undefined, env: context.env, origin: context.origin });
    declared.push(tag);
    const isUnlinked = (other: ApprovedSpecification) =>
      other.repo === specification.repo && withWave.has(other.id) && !buildsOnPath(byId, specification.id, other.id) && !buildsOnPath(byId, other.id, specification.id);
    const unlinked = specifications.filter(isUnlinked);
    if (unlinked.length > 0) await noteUnlinkedSpecifications(planName, specification, unlinked, started.wave.id);
    withWave.add(specification.id);
  }
  return declared;
}

/** Gives each specification's wave that still takes a goal its specification's goal and title; answers the tags changed. */
async function updateSpecificationGoals(specifications: ApprovedSpecification[], waves: Map<string, WaveFold>, context: { origin?: string; env?: RunnerEnv }): Promise<string[]> {
  const updated: string[] = [];
  for (const specification of specifications) {
    const wave = waves.get(specification.id);
    if (wave === undefined || !takesGoal(wave.stage)) continue;
    const goal = specificationMarkdown(specification);
    const title = specification.title;
    if (wave.goal === goal && wave.title === title) continue;
    await updateWave({ id: wave.id, goal, title }, context.env);
    updated.push(wave.tag);
  }
  return updated;
}

/**
 * Starts the approved plan `planName` of `brainstormRepo`'s brainstorm: its plan stores, the waves its specifications
 * may have now, and their changed goals on the waves they have. Idempotent; `updated`: the tags of the waves whose goal
 * changed; `waiting`: the specifications still without a wave.
 */
export async function startApprovedPlan(brainstormRepo: string, planName: string, context: { origin?: string; env?: RunnerEnv }): Promise<{ declared: string[]; updated: string[]; waiting: string[] }> {
  const lock = join(factoryHome(), "locks", `approval-${basename(brainstormRepo)}-${planName}`);
  return withLock(lock, `the plan ${planName} is being started`, Infinity, async () => {
    const brainstorm = findBrainstorm(brainstormRepo);
    const approved = brainstorm === null ? null : await approvedSpecifications(brainstorm, planName);
    if (brainstorm === null || approved === null) return { declared: [], updated: [], waiting: [] };
    await requireStartable(planName, approved);
    await writePlanStores(brainstorm, planName, approved, context.origin);
    const architected = await architectedStores(planName, approved.specifications, context.origin);
    const declared: string[] = [];
    // A wave declared in one pass lets the specifications building on it follow in the next.
    for (;;) {
      const pass = await declareReadyWaves(planName, approved.specifications, architected, context);
      if (pass.length === 0) break;
      declared.push(...pass);
    }
    const waves = await specificationWaves(planName, approved.specifications);
    const updated = await updateSpecificationGoals(approved.specifications, waves, context);
    const waiting = approved.specifications.map((specification) => specification.id).filter((id) => !waves.has(id));
    return { declared, updated, waiting };
  });
}

/** The plan name a written plan or specification item belongs to; undefined for any other record or a purge. */
export function approvalPlanName(record: string, item: Item | null): string | undefined {
  const isPlanWrite = (record === "plan" || record === "specification") && item !== null;
  return isPlanWrite ? (item.plan_name as string) : undefined;
}
