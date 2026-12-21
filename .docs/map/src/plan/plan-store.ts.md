# `src/plan/plan-store.ts`

A plan's store: central branch and worktree, specifications, landing order and the sync of a branch with its source.

Creates a plan store `<repo dir>/<plan name>` with central branch `<plan name>` off the checked-out branch, its worktree and plan log (`createPlanStore`, removing branch/worktree on failure). Resolves plan records and specifications (`planRecordOf`, `planSpecifications`, `specificationMarkdown`, which is the wave goal the approval compares) and the order a plan's stores land in (`planStoresInLandingOrder`). `syncCentral` merges a source into any branch forked from it (a plan's central, or a wave branch for target-sync): nothing, fast-forward, or a merge commit built without a worktree, through the guarded `moveBranch`, retried up to MERGE_ATTEMPTS; `syncPlanBranch` is its plan form that fails on a reset move.

Consumes:
- plan-state.ts
- brainstorm.ts requireBrainstorm
- base/git.ts, run.ts, store.ts
- task/launch.ts createWorktree, localBranchExists, requireTarget
- task/merge.ts mergeCommit, moveBranch and exit codes
- wave/wave-store.ts listWaves, planNameOf (the plan name of a store lives there); wave-record.ts waveFinal

Provides:
- planNamesByStore, planRecordOf, specificationRepo, primaryRepo, planSpecificationOf, planSpecifications, specificationMarkdown, requireSpecifications
- planStoresInLandingOrder: every store of a plan with its specification ids, in landing order
- createPlanStore, syncPlanBranch, syncMoveError, syncConflictText, WAVE_PLAN_STEPS, waveRetryBase
- syncCentral(forked, sourceCommit?): merges `sourceCommit` (default the source's tip) into any branch/source pair (ForkedBranch: repo, branch, target)
- wavesOfPlan, isPlanLanded, tipOf
- lastEndedWave(waves): the one home of 'the wave whose final stage came last' (by fold.spent.since, non-final waves first); undefined for an empty list

Invariants:
- syncPlanBranch is the one home of bringing a plan's target into its central branch; waves.start, waves.retry and plans.finish run it before proving or retrying
- syncCentral is the one merge of a source into a forked branch; target-sync reuses it for centrals and wave branches
- Plan names `map` and `brainstorm` are reserved
- A plan is landed only while no wave was declared after the landing (isPlanLanded)
- Any change of specificationMarkdown changes every open wave's goal
- Landing order: stores by their first specification in a topological order of all the plan's specifications (built-on first, ties in brainstorm order); a builds-on cycle throws invalid
- The asked store is always among the stores, last with no specification ids when no specification is in its repository
- A store's name is `<basename(specification repo)>/<plan name>`, the same rule the approval creates stores by

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/brainstorm.ts`](brainstorm.ts.md)
- [`src/plan/plan-state.ts`](plan-state.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`scripts/waves-list-sample.ts`](../../scripts/waves-list-sample.ts.md)
- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)
- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/plan/architect.ts`](architect.ts.md)
- [`src/plan/feedback.ts`](feedback.ts.md)
- [`src/plan/plan-approval.ts`](plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](plan-landing.ts.md)
- [`src/plan/plan-stage.ts`](plan-stage.ts.md)
- [`src/plan/target-sync.ts`](target-sync.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/core-test-kit.ts`](../task/core-test-kit.ts.md)
- [`src/views/brainstorm-answer.ts`](../views/brainstorm-answer.ts.md)
- [`src/views/plan-answer.ts`](../views/plan-answer.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/wave/wave-runner.ts`](../wave/wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`WAVE_PLAN_STEPS`](#interface-WAVE_PLAN_STEPS) | constant | ×4 | ×6 | The plan steps of declaring and updating a plan's wave, handed to `declareWave` and `updateWave`. | `src/plan/plan-store.ts:208-216` |
| [`isPlanLanded`](#interface-isPlanLanded) | function | ×4 | ×5 | Whether the plan landed and no wave was declared since, which would reopen it; false for a store without a plan. | `src/plan/plan-store.ts:239-244` |
| [`lastEndedWave`](#interface-lastEndedWave) | function | ×3 | ×5 | The wave whose final stage came last; undefined for no wave. | `src/plan/plan-store.ts:232-236` |
| [`planSpecifications`](#interface-planSpecifications) | function | ×3 | ×3 | The specifications of the plan store `plan` for its own repository, in brainstorm order; `not_found` without a plan… | `src/plan/plan-store.ts:63-68` |
| [`wavesOfPlan`](#interface-wavesOfPlan) | function | ×3 | ×3 | The waves of the plan, oldest first. | `src/plan/plan-store.ts:227-229` |
| [`createPlanStore`](#interface-createPlanStore) | function | ×2 | ×2 | The plan store `&lt;basename(repo)>/&lt;planName>` with its central branch `planName` off the branch checked out in `repo`,… | `src/plan/plan-store.ts:132-153` |
| [`planNamesByStore`](#interface-planNamesByStore) | function | ×2 | ×2 | The plan name each store in the plan records' `factory_plans` belongs to: that of the first record claiming it. | `src/plan/plan-store.ts:26-32` |
| [`planRecordOf`](#interface-planRecordOf) | function | ×2 | ×2 | The plan record of `plan` in the brainstorm of `plan.brainstormRepo`. | `src/plan/plan-store.ts:35-41` |
| [`specificationMarkdown`](#interface-specificationMarkdown) | function | ×2 | ×3 | What was asked of one specification as markdown, a wave's `goal`: its heading, its own id as `From`, then Today,… | `src/plan/plan-store.ts:118-122` |
| [`syncCentral`](#interface-syncCentral) | function | ×2 | ×4 | `syncPlanBranch` of any branch and its source that answers the move `CHECKOUT_RESET_EXIT` ended (`resetMove`, branch… | `src/plan/plan-store.ts:182-200` |
| [`tipOf`](#interface-tipOf) | function | ×2 | ×6 | The commit `branch` of the plan's repository points at. | `src/plan/plan-store.ts:247-249` |
| [`waveRetryBase`](#interface-waveRetryBase) | function | ×2 | ×2 | The tip of a wave's target a `waves.retry` works from: a plan's central branch synced first, `conflict` when that sync… | `src/plan/plan-store.ts:219-224` |
| [`ForkedBranch`](#interface-ForkedBranch) | type | ×1 | ×1 | A branch and its source (`target`): a plan's central branch, or a wave's branch on its central or the repository target. | `src/plan/plan-store.ts:159` |
| [`planSpecificationOf`](#interface-planSpecificationOf) | function | ×1 | ×1 | The specification item of `brainstorm` as a `PlanSpecification`. | `src/plan/plan-store.ts:57-60` |
| [`planStoresInLandingOrder`](#interface-planStoresInLandingOrder) | function | ×1 | ×1 | Every store of the plan `state` belongs to, in landing order: by each store's first specification in a topological… | `src/plan/plan-store.ts:86-95` |
| [`primaryRepo`](#interface-primaryRepo) | function | ×1 | ×2 | The primary checkout of the repository the absolute path `repo` is in. | `src/plan/plan-store.ts:52-54` |
| [`specificationRepo`](#interface-specificationRepo) | function | ×1 | ×1 | The primary checkout of a specification item's repository; its `""` names the brainstorm's own. | `src/plan/plan-store.ts:44-49` |
| [`syncConflictText`](#interface-syncConflictText) | function | ×1 | ×2 | Why a sync's conflict stops its caller, and the merge by hand that resolves it. | `src/plan/plan-store.ts:203-205` |
| [`syncMoveError`](#interface-syncMoveError) | function | ×1 | ×1 |  | `src/plan/plan-store.ts:174-176` |
| [`PlanStoreShare`](#interface-PlanStoreShare) | type | ×0 | ×0 | One store of a plan and the ids of the plan's specifications in its repository. | `src/plan/plan-store.ts:78` |
| [`requireSpecifications`](#interface-requireSpecifications) | function | ×0 | ×0 | Throws `invalid` unless every id of `ids` is a specification of `plan`; `action` starts the error's text. | `src/plan/plan-store.ts:125-129` |
| [`syncPlanBranch`](#interface-syncPlanBranch) | function | ×0 | ×0 | Brings `plan.target`'s tip into the central branch: nothing when central holds it already, a fast-forward when central… | `src/plan/plan-store.ts:168-172` |

<a id="interface-WAVE_PLAN_STEPS"></a>

**`WAVE_PLAN_STEPS`** · `src/plan/plan-store.ts:208-216` · constant · ×4 files · ×6 uses

```ts
export const WAVE_PLAN_STEPS: WavePlanSteps
```

The plan steps of declaring and updating a plan's wave, handed to `declareWave` and `updateWave`.

<a id="interface-isPlanLanded"></a>

**`isPlanLanded`** · `src/plan/plan-store.ts:239-244` · function · ×4 files · ×5 uses

```ts
export async function isPlanLanded(store: string): Promise<boolean>
```

Whether the plan landed and no wave was declared since, which would reopen it; false for a store without a plan.

<a id="interface-lastEndedWave"></a>

**`lastEndedWave`** · `src/plan/plan-store.ts:232-236` · function · ×3 files · ×5 uses

```ts
export function lastEndedWave(waves: WaveFile[]): WaveFile | undefined
```

The wave whose final stage came last; undefined for no wave.

<a id="interface-planSpecifications"></a>

**`planSpecifications`** · `src/plan/plan-store.ts:63-68` · function · ×3 files · ×3 uses

```ts
export async function planSpecifications(plan: string): Promise<PlanSpecification[]>
```

The specifications of the plan store `plan` for its own repository, in brainstorm order; `not_found` without a plan record.

<a id="interface-wavesOfPlan"></a>

**`wavesOfPlan`** · `src/plan/plan-store.ts:227-229` · function · ×3 files · ×3 uses

```ts
export async function wavesOfPlan(plan: PlanState): Promise<WaveFile[]>
```

The waves of the plan, oldest first.

<a id="interface-createPlanStore"></a>

**`createPlanStore`** · `src/plan/plan-store.ts:132-153` · function · ×2 files · ×2 uses

```ts
export async function createPlanStore(repo: string, planName: string, brainstormRepo: string, origin: string | undefined): Promise<PlanState>
```

The plan store `<basename(repo)>/<planName>` with its central branch `planName` off the branch checked out in `repo`, its worktree and plan log.

<a id="interface-planNamesByStore"></a>

**`planNamesByStore`** · `src/plan/plan-store.ts:26-32` · function · ×2 files · ×2 uses

```ts
export function planNamesByStore(planRecords: readonly Item[]): Map<string, string>
```

The plan name each store in the plan records' `factory_plans` belongs to: that of the first record claiming it.

<a id="interface-planRecordOf"></a>

**`planRecordOf`** · `src/plan/plan-store.ts:35-41` · function · ×2 files · ×2 uses

```ts
export async function planRecordOf(plan: PlanState): Promise<{ brainstorm: Brainstorm; record: Item }>
```

The plan record of `plan` in the brainstorm of `plan.brainstormRepo`.

<a id="interface-specificationMarkdown"></a>

**`specificationMarkdown`** · `src/plan/plan-store.ts:118-122` · function · ×2 files · ×3 uses

```ts
export function specificationMarkdown(specification: PlanSpecification): string
```

What was asked of one specification as markdown, a wave's `goal`: its heading, its own id as `From`, then Today,
Requirements and Constraints as bullets, each only with entries.
- The approval compares an open wave's goal with this render: any change of it changes every open wave's goal

<a id="interface-syncCentral"></a>

**`syncCentral`** · `src/plan/plan-store.ts:182-200` · function · ×2 files · ×4 uses

```ts
export async function syncCentral(forked: ForkedBranch, sourceCommit?: string): Promise<PlanSync & { resetMove: CommandResult | null }>
```

`syncPlanBranch` of any branch and its source that answers the move `CHECKOUT_RESET_EXIT` ended (`resetMove`, branch
unchanged) instead of failing. `sourceCommit` is merged instead of the source's tip (a gated commit of it).

<a id="interface-tipOf"></a>

**`tipOf`** · `src/plan/plan-store.ts:247-249` · function · ×2 files · ×6 uses

```ts
export function tipOf({ repo }: Pick<PlanState, "repo">, branch: string): Promise<string>
```

The commit `branch` of the plan's repository points at.

<a id="interface-waveRetryBase"></a>

**`waveRetryBase`** · `src/plan/plan-store.ts:219-224` · function · ×2 files · ×2 uses

```ts
export async function waveRetryBase(declaration: WaveDeclaration): Promise<{ commit: string; conflict: string | null }>
```

The tip of a wave's target a `waves.retry` works from: a plan's central branch synced first, `conflict` when that sync conflicts.

<a id="interface-ForkedBranch"></a>

**`ForkedBranch`** · `src/plan/plan-store.ts:159` · type · ×1 files · ×1 uses

```ts
export type ForkedBranch
```

A branch and its source (`target`): a plan's central branch, or a wave's branch on its central or the repository target.

<a id="interface-planSpecificationOf"></a>

**`planSpecificationOf`** · `src/plan/plan-store.ts:57-60` · function · ×1 files · ×1 uses

```ts
export async function planSpecificationOf(brainstorm: Brainstorm, item: Item): Promise<PlanSpecification>
```

The specification item of `brainstorm` as a `PlanSpecification`.

<a id="interface-planStoresInLandingOrder"></a>

**`planStoresInLandingOrder`** · `src/plan/plan-store.ts:86-95` · function · ×1 files · ×1 uses

```ts
export async function planStoresInLandingOrder(state: PlanState): Promise<PlanStoreShare[]>
```

Every store of the plan `state` belongs to, in landing order: by each store's first specification in a topological
order of all the plan's specifications (built-on first, ties in brainstorm order), which also orders repositories
that build on each other in both directions. A store is named from its repository even before the approval made it;
the store `state` is one of them, last when it has no specification.

<a id="interface-primaryRepo"></a>

**`primaryRepo`** · `src/plan/plan-store.ts:52-54` · function · ×1 files · ×2 uses

```ts
export async function primaryRepo(repo: string): Promise<string>
```

The primary checkout of the repository the absolute path `repo` is in.

<a id="interface-specificationRepo"></a>

**`specificationRepo`** · `src/plan/plan-store.ts:44-49` · function · ×1 files · ×1 uses

```ts
export async function specificationRepo(brainstorm: Brainstorm, item: Item): Promise<string>
```

The primary checkout of a specification item's repository; its `""` names the brainstorm's own.

<a id="interface-syncConflictText"></a>

**`syncConflictText`** · `src/plan/plan-store.ts:203-205` · function · ×1 files · ×2 uses

```ts
export function syncConflictText(plan: PlanState, conflicts: readonly string[]): string
```

Why a sync's conflict stops its caller, and the merge by hand that resolves it.

<a id="interface-syncMoveError"></a>

**`syncMoveError`** · `src/plan/plan-store.ts:174-176` · function · ×1 files · ×1 uses

```ts
export function syncMoveError({ branch, target }: ForkedBranch, moved: CommandResult): FactoryError
```

<a id="interface-PlanStoreShare"></a>

**`PlanStoreShare`** · `src/plan/plan-store.ts:78` · type · ×0 files · ×0 uses

```ts
export type PlanStoreShare
```

One store of a plan and the ids of the plan's specifications in its repository.

<a id="interface-requireSpecifications"></a>

**`requireSpecifications`** · `src/plan/plan-store.ts:125-129` · function · ×0 files · ×0 uses

```ts
export async function requireSpecifications(action: string, plan: string, ids: readonly string[]): Promise<void>
```

Throws `invalid` unless every id of `ids` is a specification of `plan`; `action` starts the error's text.

<a id="interface-syncPlanBranch"></a>

**`syncPlanBranch`** · `src/plan/plan-store.ts:168-172` · function · ×0 files · ×0 uses

```ts
export async function syncPlanBranch(plan: PlanState): Promise<PlanSync>
```

Brings `plan.target`'s tip into the central branch: nothing when central holds it already, a fast-forward when central
has no commits of its own, else one merge commit (first parent central, second the target) built without a worktree.
- The branch moves through the merge step's guarded move (`moveBranch`): the plan's worktree follows it
- A central branch that moved meanwhile (a wave merged into it) is read again, `MERGE_ATTEMPTS` times at most
- The plan worktree's uncommitted changes that do not apply on the synced tip fail it; the worktree was reset
