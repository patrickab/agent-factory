# `src/plan/plan-landing.ts`

`plans.finish`: lands a plan's proven central branch on its target, or declares a fix wave on a stop.

`finishPlan` (under a per-plan lock, state read under it) refuses while waves are open or specifications unserved, answers `alreadyLanded` when the target holds the tip, syncs the target into the central branch, requires a green proof of the tip, then lands through the waves' `mergeTask` and records `landed`, pushes, starts the after_land hook and reports: plan report, owner notes of the waves this landing covers first, the lean plan card as a note to the supervisor, approval run again. A stop (target conflict, worktree changes that do not apply, red proof or merge gate) declares the plan's fix wave `<plan>/fix-<n>`, up to `PLAN_FIX_WAVES` (3), else records `landing_failed` and fails. A move refused by uncommitted files of the target's checkout (the owner's) waits instead (`checkoutCollides`).

Consumes:
- plan-store.ts sync/tip helpers, lastEndedWave, primaryRepo, WAVE_PLAN_STEPS
- plan-state.ts appendPlanEvent, readPlanState
- owner-notes.ts appendOwnerNotes
- task/merge.ts mergeTask (with keepCommits and renderFailed; its failed result's checkoutCollides), moveBranch
- task/land-hook.ts pushLanded, startLandHook
- wave/gates-prove.ts, wave-declare.ts, wave-fixes.ts
- wave-store.ts noteToSupervisor, planNameOf, storeDependencies
- base/dependency-checkouts.ts linkDependencies
- plan-approval.ts startApprovedPlan
- LandingCaller (report and card handed down: they lie above plan)

Provides:
- finishPlan(plan, caller)
- newlyCoveredWaves(plan state before the landing, waves): the waves declared after the previous landing
- PlanLanding (checkoutCollides: the landing waits on those files), LandingCaller, LandingScope (covered wave ids, owner entries appended), PLAN_FIX_WAVES

Invariants:
- Nothing lands but through mergeTask on a proven tip
- A target that moved since the sync is merged into the central branch, never rebased onto (`keepCommits`): other repositories pin the central branch's commits
- The central branch's proof and the central worktree's merge gates see the plan store's dependencies (contract dependency-checkouts)
- The rendered map lands as a child commit of the central tip in the plan worktree, so the central branch's tip is the target's and `alreadyLanded` still finds it
- The `landed` event, push, hook and report all name the one landed commit; a failed render is told in the landing note
- A failed report or owner-notes write is told in the landing note, it never fails a landing that happened
- Which waves a landing covers first derives from the plan state read before it (its `landed.at`) and the waves' createdAt: no stored format of its own
- The landing's record (landed / landing_failed) is written before notes and the approval run
- A plan already landed with no wave declared since is landed again (no new landing)
- A landing colliding with the target checkout's uncommitted files records nothing and moves nothing; its plan_failed note on the last ended wave is written once per central tip (found by the note text's prefix naming the tip)

Facts:
- An `alreadyLanded` re-landing (cancelled waves only) writes no owner notes or card: the waves it covers are counted by no later landing
- Nothing pokes a landing waiting on the checkout: the ended wave's runner retries it (plan-stage.ts)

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
- [`src/plan/owner-notes.ts`](owner-notes.ts.md)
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
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`LandingScope`](#interface-LandingScope) | type | ×1 | ×1 | What a landing covers first: the ids of the waves no earlier landing covered, and their owner entries it appended. | `src/plan/plan-landing.ts:44` |
| [`PLAN_FIX_WAVES`](#interface-PLAN_FIX_WAVES) | constant | ×1 | ×1 | How many fix waves a plan's landing stops declare; past it a stop fails the landing. | `src/plan/plan-landing.ts:101` |
| [`PlanLanding`](#interface-PlanLanding) | interface | ×1 | ×2 | What `plans.finish` answers: landed (`alreadyLanded`, `push`), waiting for its `proof` or for the target checkout's… | `src/plan/plan-landing.ts:84-94` |
| [`finishPlan`](#interface-finishPlan) | function | ×1 | ×1 | Lands the central branch into the plan's target branch with the waves' landing (`mergeTask`): its tip proven green… | `src/plan/plan-landing.ts:69-78` |
| [`LandingCaller`](#interface-LandingCaller) | interface | ×0 | ×0 | What a landing needs of its caller: whom it reports to, and the plan's report and card, which lie above plan. | `src/plan/plan-landing.ts:57-62` |
| [`newlyCoveredWaves`](#interface-newlyCoveredWaves) | function | ×0 | ×0 | The waves a landing covers first: those declared after the plan's landing before. `plan` is the state read before this… | `src/plan/plan-landing.ts:51-54` |

<a id="interface-LandingScope"></a>

**`LandingScope`** · `src/plan/plan-landing.ts:44` · type · ×1 files · ×1 uses

```ts
export type LandingScope
```

What a landing covers first: the ids of the waves no earlier landing covered, and their owner entries it appended.

<a id="interface-PLAN_FIX_WAVES"></a>

**`PLAN_FIX_WAVES`** · `src/plan/plan-landing.ts:101` · constant · ×1 files · ×1 uses

```ts
export const PLAN_FIX_WAVES
```

How many fix waves a plan's landing stops declare; past it a stop fails the landing.

<a id="interface-PlanLanding"></a>

**`PlanLanding`** · `src/plan/plan-landing.ts:84-94` · interface · ×1 files · ×2 uses

```ts
export interface PlanLanding
```

What `plans.finish` answers: landed (`alreadyLanded`, `push`), waiting for its `proof` or for the target checkout's
uncommitted files it collides with (`checkoutCollides`), or handed to its `fixWave`.

<a id="interface-finishPlan"></a>

**`finishPlan`** · `src/plan/plan-landing.ts:69-78` · function · ×1 files · ×1 uses

```ts
export async function finishPlan(plan: string, caller: LandingCaller): Promise<PlanLanding>
```

Lands the central branch into the plan's target branch with the waves' landing (`mergeTask`): its tip proven green
first (`baseProof`). A central branch holding the target fast-forwards it; one behind gets the target merged in, which
the merge gates then run on. Then removes the waves' review worktrees.

<a id="interface-LandingCaller"></a>

**`LandingCaller`** · `src/plan/plan-landing.ts:57-62` · interface · ×0 files · ×0 uses

```ts
export interface LandingCaller
```

What a landing needs of its caller: whom it reports to, and the plan's report and card, which lie above plan.

<a id="interface-newlyCoveredWaves"></a>

**`newlyCoveredWaves`** · `src/plan/plan-landing.ts:51-54` · function · ×0 files · ×0 uses

```ts
export function newlyCoveredWaves(plan: PlanState, waves: readonly WaveFile[]): WaveFile[]
```

The waves a landing covers first: those declared after the plan's landing before. `plan` is the state read before
this landing; a landing waits for all of the plan's waves to be final, so the one before covered each wave declared
until then.
