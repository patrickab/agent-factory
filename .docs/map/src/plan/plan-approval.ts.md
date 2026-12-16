# `src/plan/plan-approval.ts`

Starts an approved plan: plan stores, one wave per ready specification, goal updates; guards spec edits.

`startApprovedPlan` (idempotent, under an `approval-<repo>-<plan>` lock) takes an approved plan record and its specifications, checks it is startable (not a reserved name, has specifications, no open questions on the ideas, no missing links, conventional titles, no builds-on cycle, stores not owned by others), creates a plan store per repository (recording its spec inputs), waits for a pending architect (starting it), declares waves in passes for specifications whose builds-on waves are ready (same repo: any non-cancelled; other repo: merged and landed) with the architect's contracts and thinking `high`, notes unlinked specifications to the supervisor, and updates goals/titles of waves that still take one. `performUserCall` runs a user op on a brainstorm record as the calling session, then starts the approval with that session as the waves' origin; `requireSpecificationEditable` refuses edits of a specification whose wave is reviewing/merging/merged.

Consumes:
- brainstorm.ts findBrainstorm, lookBrainstorm, sessionsOf; brainstorm-graph.ts recordGraph
- plan-store.ts createPlanStore, planSpecificationOf, specificationMarkdown, WAVE_PLAN_STEPS, isPlanLanded
- architect.ts architectPending, startArchitect, architectContracts
- wave/wave-declare.ts declareWave, wave-update.ts updateWave, wave-store.ts listWaves, noteToSupervisor
- base/lock.ts withLock
- base/run-facts.ts recordRunFact, appendToolFailure (contract run-facts PlanSpecInputs)
- MapCoverage type from src/answers.ts
- git ls-files of the store's repository and repo-map noteStates

Provides:
- startApprovedPlan(brainstormRepo, planName, context)
- performUserCall(brainstorm, record, call, context): context.origin is required; the brainstorm must be bound to that origin
- requireSpecificationEditable(brainstorm, id)
- approvalPlanName(record, item)

Invariants:
- Every refusal is checked before anything is created
- performUserCall refuses (`refused`) an edit or purge of a record whose `sessions` names other sessions only; a record without `sessions` may be changed by any session
- A store whose architect is pending gets no wave yet; its architect runs the approval again after a done turn
- A plan that fails to start after a user write keeps the item written; the error says so
- A wave takes a new goal unless final, closed or reviewing
- One spec_inputs fact per plan store, written only when the approval creates the store; a failure to measure or write it is a factory tool failure, never a failed approval

Facts:
- spec_inputs: requirements count, goal markdown length and estimate (empty -> null) per specification of the store's repository
- Source size counts tracked regular files without a NUL byte, as read from the working tree; map coverage counts tracked files per repo-map note state

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/architect.ts`](architect.ts.md)
- [`src/plan/brainstorm-graph.ts`](brainstorm-graph.ts.md)
- [`src/plan/brainstorm.ts`](brainstorm.ts.md)
- [`src/plan/plan-store.ts`](plan-store.ts.md)
- [`src/task/commitmsg.ts`](../task/commitmsg.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)

## Imported by

- [`src/actions/actions-brainstorm.ts`](../actions/actions-brainstorm.ts.md)
- [`src/pi/brainstorm-session.ts`](../pi/brainstorm-session.ts.md)
- [`src/plan/architect-runner.ts`](architect-runner.ts.md)
- [`src/plan/plan-landing.ts`](plan-landing.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`startApprovedPlan`](#interface-startApprovedPlan) | function | ×3 | ×3 | Starts the approved plan `planName` of `brainstormRepo`'s brainstorm: its plan stores, the waves its specifications may… | `src/plan/plan-approval.ts:316-337` |
| [`approvalPlanName`](#interface-approvalPlanName) | function | ×1 | ×1 | The plan name a written plan or specification item belongs to; undefined for any other record or a purge. | `src/plan/plan-approval.ts:340-343` |
| [`performUserCall`](#interface-performUserCall) | function | ×1 | ×1 | `brainstorm.call`: one op of the user's schema on `record`, then the approval of a written plan or specification. | `src/plan/plan-approval.ts:355-383` |
| [`requireSpecificationEditable`](#interface-requireSpecificationEditable) | function | ×1 | ×1 | Throws `refused` when the specification `id` has a wave that takes no new goal any more (reviewing, merging, merged). | `src/plan/plan-approval.ts:198-207` |

<a id="interface-startApprovedPlan"></a>

**`startApprovedPlan`** · `src/plan/plan-approval.ts:316-337` · function · ×3 files · ×3 uses

```ts
export async function startApprovedPlan(brainstormRepo: string, planName: string, context: { origin?: string; env?: RunnerEnv }): Promise<{ declared: string[]; updated: string[]; waiting: string[] }>
```

Starts the approved plan `planName` of `brainstormRepo`'s brainstorm: its plan stores, the waves its specifications
may have now, and their changed goals on the waves they have. Idempotent; `updated`: the tags of the waves whose goal
changed; `waiting`: the specifications still without a wave.

<a id="interface-approvalPlanName"></a>

**`approvalPlanName`** · `src/plan/plan-approval.ts:340-343` · function · ×1 files · ×1 uses

```ts
export function approvalPlanName(record: string, item: Item | null): string | undefined
```

The plan name a written plan or specification item belongs to; undefined for any other record or a purge.

<a id="interface-performUserCall"></a>

**`performUserCall`** · `src/plan/plan-approval.ts:355-383` · function · ×1 files · ×1 uses

```ts
export async function performUserCall(
  brainstorm: Brainstorm,
  record: BrainstormRecordName,
  call: UserBrainstormCall,
  context: { origin: string; env?: RunnerEnv },
): Promise<{ item: Item | null; started: Awaited<ReturnType<typeof startApprovedPlan>> | null }>
```

`brainstorm.call`: one op of the user's schema on `record`, then the approval of a written plan or specification.
- `brainstorm` writes as the calling session `context.origin`: an add belongs to it, an edit adopts a record without owner
- An edit or purge of a record of another brainstorm session is refused before the write
- An edit of a specification whose wave takes no new goal is refused before the write
- A plan that fails to start after the write keeps the item written; the error says so

<a id="interface-requireSpecificationEditable"></a>

**`requireSpecificationEditable`** · `src/plan/plan-approval.ts:198-207` · function · ×1 files · ×1 uses

```ts
export async function requireSpecificationEditable(brainstorm: Brainstorm, id: string): Promise<void>
```

Throws `refused` when the specification `id` has a wave that takes no new goal any more (reviewing, merging, merged).
