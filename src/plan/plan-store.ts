/**
 * A plan's store: its memory store with its central branch and worktree, its specifications and its sync with its
 * target. Its identity lives in the store's plan log and fold (`plan-state.ts`); nothing lives in the factory home.
 * Its landing is `plan-landing.ts`, the approval of its specifications `plan-approval.ts`.
 * - `syncPlanBranch` is the one home of bringing the plan's target into its central branch: `waves.start`, `waves.retry`
 *   and `plans.finish` run it before they prove or retry anything on the central branch
 * - `syncCentral` is the one merge of a source into a branch forked from it, also a wave branch (`target-sync.ts`)
 */
import { basename } from "node:path";
import type { Item } from "memory-store";
import { requireBrainstorm, type Brainstorm } from "./brainstorm.ts";
import { appendPlanEvent, readPlanState } from "./plan-state.ts";
import { checkedOutBranch, git, primaryCheckout } from "../base/git.ts";
import { runCommand, type CommandResult } from "../base/run.ts";
import { create, ls } from "../base/store.ts";
import { FactoryError, outputTail } from "../base/util.ts";
import type { PlanSpecification, PlanState, WaveDeclaration } from "../answers.ts";
import { createWorktree, localBranchExists, requireTarget } from "../task/launch.ts";
import { CHECKOUT_RESET_EXIT, MERGE_ATTEMPTS, mergeCommit, moveBranch, TARGET_MOVED_EXIT } from "../task/merge.ts";
import { passed } from "../task/state.ts";
import { waveFinal, type WaveFile } from "../wave/wave-record.ts";
import { listWaves, planNameOf } from "../wave/wave-store.ts";
import type { WavePlanSteps } from "../wave/wave-declare.ts";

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
  const brainstorm = requireBrainstorm(plan.brainstormRepo);
  const planName = planNameOf(plan.plan);
  const record = (await brainstorm.logs.plan.state()).find((item) => item.plan_name === planName);
  if (record === undefined) throw new FactoryError("not_found", `the brainstorm of ${plan.brainstormRepo} has no plan record ${planName}`);
  return { brainstorm, record };
}

/** The primary checkout of a specification item's repository; its `""` names the brainstorm's own. */
export async function specificationRepo(brainstorm: Brainstorm, item: Item): Promise<string> {
  const repo = item.repo as string;
  return primaryRepo(repo === "" ? brainstorm.repo : repo).catch(() => {
    throw new FactoryError("invalid", `the repository ${repo} of ${item.id} is no git repository`);
  });
}

/** The primary checkout of the repository the absolute path `repo` is in. */
export async function primaryRepo(repo: string): Promise<string> {
  return (await primaryCheckout(runCommand, repo)).primary;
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
  const specifications = await allPlanSpecifications(state);
  return specifications.filter((specification) => specification.repo === state.repo);
}

/** Every specification of the plan `state` belongs to, in every repository, in brainstorm order. */
async function allPlanSpecifications(state: PlanState): Promise<PlanSpecification[]> {
  const { brainstorm, record } = await planRecordOf(state);
  const items = (await brainstorm.logs.specification.state()).filter((item) => item.plan_name === record.plan_name);
  return Promise.all(items.map((item) => planSpecificationOf(brainstorm, item)));
}

/** One store of a plan and the ids of the plan's specifications in its repository. */
export type PlanStoreShare = { store: string; specifications: string[] };

/**
 * Every store of the plan `state` belongs to, in landing order: by each store's first specification in a topological
 * order of all the plan's specifications (built-on first, ties in brainstorm order), which also orders repositories
 * that build on each other in both directions. A store is named from its repository even before the approval made it;
 * the store `state` is one of them, last when it has no specification.
 */
export async function planStoresInLandingOrder(state: PlanState): Promise<PlanStoreShare[]> {
  const planName = planNameOf(state.plan);
  const shares = new Map<string, string[]>();
  for (const specification of buildsOnOrder(await allPlanSpecifications(state))) {
    const store = `${basename(specification.repo)}/${planName}`;
    shares.set(store, [...(shares.get(store) ?? []), specification.id]);
  }
  if (!shares.has(state.plan)) shares.set(state.plan, []);
  return [...shares].map(([store, specifications]) => ({ store, specifications }));
}

/** `specifications` in topological order of their builds-on links within them: built-on first, ties in the given order. */
function buildsOnOrder(specifications: PlanSpecification[]): PlanSpecification[] {
  const ids = new Set(specifications.map((specification) => specification.id));
  const placed = new Set<string>();
  const isReady = (specification: PlanSpecification) => !placed.has(specification.id) && specification.from.every((id) => !ids.has(id) || placed.has(id));
  const ordered: PlanSpecification[] = [];
  while (ordered.length < specifications.length) {
    const next = specifications.find(isReady);
    // The approval refuses a cycle; one written since then leaves no order to land in.
    if (next === undefined) throw new FactoryError("invalid", `the specifications ${specifications.filter((specification) => !placed.has(specification.id)).map((specification) => specification.id).join(", ")} build on each other in a cycle`);
    ordered.push(next);
    placed.add(next.id);
  }
  return ordered;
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

/** A branch and its source (`target`): a plan's central branch, or a wave's branch on its central or the repository target. */
export type ForkedBranch = Pick<PlanState, "repo" | "branch" | "target">;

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

export function syncMoveError({ branch, target }: ForkedBranch, moved: CommandResult): FactoryError {
  return new FactoryError("failed", `moving ${branch} to ${target} merged into it failed: ${outputTail(moved.output)}`);
}

/**
 * `syncPlanBranch` of any branch and its source that answers the move `CHECKOUT_RESET_EXIT` ended (`resetMove`, branch
 * unchanged) instead of failing. `sourceCommit` is merged instead of the source's tip (a gated commit of it).
 */
export async function syncCentral(forked: ForkedBranch, sourceCommit?: string): Promise<PlanSync & { resetMove: CommandResult | null }> {
  const { repo, branch, target } = forked;
  const isAncestor = async (ancestor: string, descendant: string) => (await runCommand(["git", "merge-base", "--is-ancestor", ancestor, descendant], { cwd: repo })).exitCode === 0;
  for (let attempt = 1; ; attempt++) {
    const [central, targetTip] = await Promise.all([tipOf(forked, branch), sourceCommit ?? tipOf(forked, target)]);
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
    if (!passed(moved)) throw syncMoveError(forked, moved);
    return { tip: synced, conflicts: [], resetMove: null };
  }
}

/** Why a sync's conflict stops its caller, and the merge by hand that resolves it. */
export function syncConflictText(plan: PlanState, conflicts: readonly string[]): string {
  return `merging ${plan.target} into the central branch ${plan.branch} conflicts on ${conflicts.join(", ")}; merge ${plan.target} into ${plan.branch} by hand in the plan's worktree ${plan.worktree}`;
}

/** The plan steps of declaring and updating a plan's wave, handed to `declareWave` and `updateWave`. */
export const WAVE_PLAN_STEPS: WavePlanSteps = {
  requireSpecifications,
  readPlan: readPlanState,
  // The tip a wave's proof runs on holds what landed on the plan's target meanwhile.
  syncCentralBranch: async (plan) => {
    const { conflicts } = await syncPlanBranch(plan);
    if (conflicts.length > 0) throw new FactoryError("refused", `waves.start: ${syncConflictText(plan, conflicts)}, then start the wave again`);
  },
};

/** The tip of a wave's target a `waves.retry` works from: a plan's central branch synced first, `conflict` when that sync conflicts. */
export async function waveRetryBase(declaration: WaveDeclaration): Promise<{ commit: string; conflict: string | null }> {
  const plan = declaration.plan === null ? null : await readPlanState(declaration.plan);
  if (plan === null) return { commit: await git(runCommand, declaration.repo, ["rev-parse", "--verify", `refs/heads/${declaration.target}^{commit}`]), conflict: null };
  const { tip, conflicts } = await syncPlanBranch(plan);
  return { commit: tip, conflict: conflicts.length === 0 ? null : syncConflictText(plan, conflicts) };
}

/** The waves of the plan, oldest first. */
export async function wavesOfPlan(plan: PlanState): Promise<WaveFile[]> {
  return listWaves({ plan: plan.plan });
}

/** The wave whose final stage came last; undefined for no wave. */
export function lastEndedWave(waves: WaveFile[]): WaveFile | undefined {
  // A final wave's open span began at its final stage.
  const endedAt = ({ fold }: WaveFile) => (waveFinal(fold.stage) ? fold.spent.since : "");
  return waves.toSorted((first, second) => endedAt(first).localeCompare(endedAt(second))).at(-1);
}

/** Whether the plan landed and no wave was declared since, which would reopen it; false for a store without a plan. */
export async function isPlanLanded(store: string): Promise<boolean> {
  const plan = await readPlanState(store);
  if (plan?.landed == null) return false;
  const landedAt = plan.landed.at;
  return (await wavesOfPlan(plan)).every((wave) => wave.declaration.createdAt <= landedAt);
}

/** The commit `branch` of the plan's repository points at. */
export function tipOf({ repo }: Pick<PlanState, "repo">, branch: string): Promise<string> {
  return git(runCommand, repo, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]);
}
