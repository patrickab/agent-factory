# `src/plan/plan-landing.ts`

`plans.finish`: lands a plan's proven central branch on its target, or declares a fix wave on a stop.

`finishPlan` (under a per-plan lock, state read under it) refuses while waves are open or specifications unserved, answers `alreadyLanded` when the target holds the tip, syncs the target into the central branch, requires a green proof of the tip (`baseProof` with the store's dependencies, answering `proof` while one runs), links the store's dependencies into the central worktree, then lands through the waves' `mergeTask` (keepCommits, module map rendered into the landing commit, merge gates) and records `landed`, pushes, starts the after_land hook and reports (plan report, plan card note to the supervisor, approval run again). A stop (target conflict, worktree changes that do not apply, red proof or merge gate) declares the plan's fix wave `<plan>/fix-<n>` with markers commits and a task `fix`, up to `PLAN_FIX_WAVES` (3), else records `landing_failed` and fails.

Consumes:
- plan-store.ts sync/tip helpers, WAVE_PLAN_STEPS
- plan-state.ts appendPlanEvent, readPlanState
- task/merge.ts mergeTask (with keepCommits and renderFailed), moveBranch
- task/land-hook.ts pushLanded, startLandHook
- wave/gates-prove.ts, wave-declare.ts, wave-fixes.ts
- wave-store.ts noteToSupervisor, planNameOf, storeDependencies
- base/dependency-checkouts.ts linkDependencies
- plan-approval.ts startApprovedPlan
- LandingCaller (report and card handed down: they lie above plan)

Provides:
- finishPlan(plan, caller)
- PlanLanding, LandingCaller, PLAN_FIX_WAVES
- lastEndedWave(waves)

Invariants:
- Nothing lands but through mergeTask on a proven tip
- A target that moved since the sync is merged into the central branch, never rebased onto (`keepCommits`): other repositories pin the central branch's commits
- The central branch's proof and the central worktree's merge gates see the plan store's dependencies (contract dependency-checkouts)
- The rendered map is folded into the landing commit in the plan worktree, so the central branch's tip is the target's and `alreadyLanded` still finds it
- The `landed` event, push, hook and report all name the one landed commit; a failed render is told in the landing note
- The landing's record (landed / landing_failed) is written before notes and the approval run
- A plan already landed with no wave declared since is landed again (no new landing)
- A cancelled-tail wave declared after landing that added no commit leaves the plan landed
- The landing's merge gates are recorded as gate facts of kind `plan` with the plan's id; it records no merge fact

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/dependency-checkouts.ts`](../base/dependency-checkouts.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/plan-approval.ts`](plan-approval.ts.md)
- [`src/plan/plan-state.ts`](plan-state.ts.md)
- [`src/plan/plan-store.ts`](plan-store.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-fixes.ts`](../wave/wave-fixes.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)
- [`src/plan/plan-stage.ts`](plan-stage.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`PLAN_FIX_WAVES`](#interface-PLAN_FIX_WAVES) | constant | ×1 | ×1 | How many fix waves a plan's landing stops declare; past it a stop fails the landing. | `src/plan/plan-landing.ts:81` |
| [`finishPlan`](#interface-finishPlan) | function | ×1 | ×1 | Lands the central branch into the plan's target branch with the waves' landing (`mergeTask`): its tip proven green… | `src/plan/plan-landing.ts:53-62` |
| [`lastEndedWave`](#interface-lastEndedWave) | function | ×1 | ×1 | The plan's wave whose final stage came last: the landing's notes go to it. | `src/plan/plan-landing.ts:303-307` |
| [`LandingCaller`](#interface-LandingCaller) | interface | ×0 | ×0 | What a landing needs of its caller: whom it reports to, and the plan's report and card, which lie above plan. | `src/plan/plan-landing.ts:41-46` |
| [`PlanLanding`](#interface-PlanLanding) | interface | ×0 | ×0 | What `plans.finish` answers: landed (`alreadyLanded`, `push`), waiting for its `proof`, or handed to its `fixWave`. | `src/plan/plan-landing.ts:65-74` |

<a id="interface-PLAN_FIX_WAVES"></a>

**`PLAN_FIX_WAVES`** · `src/plan/plan-landing.ts:81` · constant · ×1 files · ×1 uses

```ts
export const PLAN_FIX_WAVES
```

How many fix waves a plan's landing stops declare; past it a stop fails the landing.

<a id="interface-finishPlan"></a>

**`finishPlan`** · `src/plan/plan-landing.ts:53-62` · function · ×1 files · ×1 uses

```ts
export async function finishPlan(plan: string, caller: LandingCaller): Promise<PlanLanding>
```

Lands the central branch into the plan's target branch with the waves' landing (`mergeTask`): its tip proven green
first (`baseProof`). A central branch holding the target fast-forwards it; one behind gets the target merged in, which
the merge gates then run on. Then removes the waves' review worktrees.

<a id="interface-lastEndedWave"></a>

**`lastEndedWave`** · `src/plan/plan-landing.ts:303-307` · function · ×1 files · ×1 uses

```ts
export function lastEndedWave(waves: WaveFile[]): WaveFile | undefined
```

The plan's wave whose final stage came last: the landing's notes go to it.

<a id="interface-LandingCaller"></a>

**`LandingCaller`** · `src/plan/plan-landing.ts:41-46` · interface · ×0 files · ×0 uses

```ts
export interface LandingCaller
```

What a landing needs of its caller: whom it reports to, and the plan's report and card, which lie above plan.

<a id="interface-PlanLanding"></a>

**`PlanLanding`** · `src/plan/plan-landing.ts:65-74` · interface · ×0 files · ×0 uses

```ts
export interface PlanLanding
```

What `plans.finish` answers: landed (`alreadyLanded`, `push`), waiting for its `proof`, or handed to its `fixWave`.
