# `src/plan`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                 | Description |
| ---------------------------------------------------- | --- |
| [`architect-runner.ts`](plan/architect-runner.ts.md) | Detached runner entry for the architect job: one turn, then the plan's approval again. |
| [`architect.ts`](plan/architect.ts.md)               | The plan architect: a read-only child that writes contracts between specifications; job, log and turn runner. |
| [`brainstorm-graph.ts`](plan/brainstorm-graph.ts.md) | Pure relation graph of brainstorm records, waves, tasks and agents with status, cost, tokens and timeline. |
| [`brainstorm.ts`](plan/brainstorm.ts.md)             | A repository's brainstorm: seven memory-store Logs, role schemas, record ownership by session, marks, `from` checks. |
| [`feedback.ts`](plan/feedback.ts.md)                 | Stores and reads agents' feedback as brainstorm `feedback` records tied to a plan store's plan record. |
| [`owner-notes.ts`](plan/owner-notes.ts.md)           | The plan's owner notes (contract `owner-notes`): `owner-notes.md` in the plan's store, what the owner of the change… |
| [`plan-approval.ts`](plan/plan-approval.ts.md)       | Starts an approved plan: plan stores, one wave per ready specification, goal updates, stuck notice; guards spec edits. |
| [`plan-landing.ts`](plan/plan-landing.ts.md)         | `plans.finish`: lands a plan's proven central branch on its target, or declares a fix wave on a stop. |
| [`plan-points.ts`](plan/plan-points.ts.md)           | A plan's list of points (minors, handovers, risks, contract changes) kept as brainstorm `point` records. |
| [`plan-stage.ts`](plan/plan-stage.ts.md)             | The wave runner's plan stage: the plan's approval after each final wave, landing a finished plan, the plan document. |
| [`plan-state.ts`](plan/plan-state.ts.md)             | A plan store's own event log and kept fold: declared, landed, landing failed, minors waves declared. |
| [`plan-store.ts`](plan/plan-store.ts.md)             | A plan's store: central branch and worktree, specifications, landing order and the sync of a branch with its source. |
| [`plan-views.ts`](plan/plan-views.ts.md)             | A plan's own agents (architect turns, plan scouts) as client views, built from job and agent records. |
| [`sync-facts.ts`](plan/sync-facts.ts.md)             | The facts a target sync is built from (contract target-sync), deterministic and without a model: whether a target… |
| [`target-sync.ts`](plan/target-sync.ts.md)           | Keeps every branch the factory forked below a repository's target up to date with its source, recursively and without a… |

## Imports from

- [`src/`](../src.md)
- [`src/actions/`](actions.md)
- [`src/agents/`](agents.md)
- [`src/base/`](base.md)
- [`src/pi/`](pi.md)
- [`src/pool/`](pool.md)
- [`src/task/`](task.md)
- [`src/wave/`](wave.md)

## Imported by

- [`scripts/`](../scripts.md)
- [`src/actions/`](actions.md)
- [`src/notify/`](notify.md)
- [`src/pi/`](pi.md)
- [`src/stats/`](stats.md)
- [`src/task/`](task.md)
- [`src/views/`](views.md)
- [`src/wave/`](wave.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`readPlanState`](plan/plan-state.ts.md#interface-readPlanState) | function | ×6 | ×6 | The kept fold of `store`; null when the store is no plan. | `src/plan/plan-state.ts:60-64` |
| [`planView`](plan/plan-views.ts.md#interface-planView) | function | ×3 | ×3 | The plan's agents of `store`, null when it has neither an architect turn nor a scout. | `src/plan/plan-views.ts:16-18` |
| [`ARCHITECT_PLAN_ENV`](plan/architect.ts.md#interface-ARCHITECT_PLAN_ENV) | constant | ×2 | ×3 |  | `src/plan/architect.ts:36` |
| [`ArchitectEvent`](plan/architect.ts.md#interface-ArchitectEvent) | type | ×2 | ×2 |  | `src/plan/architect.ts:43-47` |
| [`Brainstorm`](plan/brainstorm.ts.md#interface-Brainstorm) | type | ×2 | ×4 |  | `src/plan/brainstorm.ts:236-251` |
| [`GraphAgentInput`](plan/brainstorm-graph.ts.md#interface-GraphAgentInput) | type | ×2 | ×3 | An agent's run belongs to its plan (`planName`) or to the wave or task `parentId`. `lastFact`: the time of the last… | `src/plan/brainstorm-graph.ts:37` |
| [`GraphTaskInput`](plan/brainstorm-graph.ts.md#interface-GraphTaskInput) | type | ×2 | ×2 | `span` null before the task started; `commit` once its change merged. | `src/plan/brainstorm-graph.ts:24` |
| [`Point`](plan/plan-points.ts.md#interface-Point) | interface | ×2 | ×3 | Something a reviewer or coder noted, as a plan's list keeps it. | `src/plan/plan-points.ts:18-34` |
| [`brainstormGraph`](plan/brainstorm-graph.ts.md#interface-brainstormGraph) | function | ×2 | ×2 |  | `src/plan/brainstorm-graph.ts:56-193` |
| [`isPlanLanded`](plan/plan-store.ts.md#interface-isPlanLanded) | function | ×2 | ×2 | Whether the plan landed and no wave was declared since, which would reopen it; false for a store without a plan. | `src/plan/plan-store.ts:239-244` |
| [`markBrainstormSession`](plan/brainstorm.ts.md#interface-markBrainstormSession) | function | ×2 | ×2 | Make `origin` a factory session of the brainstorm of `repo`, with each log's last seq as its baseline; a later call… | `src/plan/brainstorm.ts:330-336` |
| [`openBrainstorm`](plan/brainstorm.ts.md#interface-openBrainstorm) | function | ×2 | ×3 | The brainstorm of `repo` (its primary checkout), its store created when missing; with `origin`, each add is stamped as… | `src/plan/brainstorm.ts:304-307` |
| [`planNamesByStore`](plan/plan-store.ts.md#interface-planNamesByStore) | function | ×2 | ×2 | The plan name each store in the plan records' `factory_plans` belongs to: that of the first record claiming it. | `src/plan/plan-store.ts:26-32` |
| [`planPoints`](plan/plan-points.ts.md#interface-planPoints) | function | ×2 | ×3 | The plan's list: every point of its waves but the dropped ones, oldest first. | `src/plan/plan-points.ts:117-121` |
| [`planSpecifications`](plan/plan-store.ts.md#interface-planSpecifications) | function | ×2 | ×2 | The specifications of the plan store `plan` for its own repository, in brainstorm order; `not_found` without a plan… | `src/plan/plan-store.ts:63-68` |
| [`readArchitectLog`](plan/architect.ts.md#interface-readArchitectLog) | function | ×2 | ×2 |  | `src/plan/architect.ts:56-59` |
| [`waveFeedback`](plan/feedback.ts.md#interface-waveFeedback) | function | ×2 | ×3 | The entries of the wave `wave` of the plan store `plan`, oldest first; none without a plan. | `src/plan/feedback.ts:39-53` |
| [`ARCHITECT_DONE_TOOL`](plan/architect.ts.md#interface-ARCHITECT_DONE_TOOL) | constant | ×1 | ×3 |  | `src/plan/architect.ts:37` |
| [`BrainstormRoleName`](plan/brainstorm.ts.md#interface-BrainstormRoleName) | type | ×1 | ×1 |  | `src/plan/brainstorm.ts:170` |
| [`GraphPlanInput`](plan/brainstorm-graph.ts.md#interface-GraphPlanInput) | type | ×1 | ×1 |  | `src/plan/brainstorm-graph.ts:32` |
| [`GraphWaveInput`](plan/brainstorm-graph.ts.md#interface-GraphWaveInput) | type | ×1 | ×1 | `span` null before the wave started. | `src/plan/brainstorm-graph.ts:26` |
| [`LandingScope`](plan/plan-landing.ts.md#interface-LandingScope) | type | ×1 | ×1 | What a landing covers first: the ids of the waves no earlier landing covered, and their owner entries it appended. | `src/plan/plan-landing.ts:44` |
| [`PLAN_FIX_WAVES`](plan/plan-landing.ts.md#interface-PLAN_FIX_WAVES) | constant | ×1 | ×1 | How many fix waves a plan's landing stops declare; past it a stop fails the landing. | `src/plan/plan-landing.ts:101` |
| [`PlanStatus`](plan/brainstorm-graph.ts.md#interface-PlanStatus) | type | ×1 | ×1 | A plan's status from its stores: `planned` names none, `building` names some not all landed, `landed` all landed,… | `src/plan/brainstorm-graph.ts:31` |
| [`WAVE_PLAN_STEPS`](plan/plan-store.ts.md#interface-WAVE_PLAN_STEPS) | constant | ×1 | ×2 | The plan steps of declaring and updating a plan's wave, handed to `declareWave` and `updateWave`. | `src/plan/plan-store.ts:208-216` |
| [`affectedFiles`](plan/sync-facts.ts.md#interface-affectedFiles) | function | ×1 | ×1 | The changed files that matter to the touched ones, sorted: changed ∩ touched, plus each changed file a touched file… | `src/plan/sync-facts.ts:69-77` |
| [`approvalPlanName`](plan/plan-approval.ts.md#interface-approvalPlanName) | function | ×1 | ×1 | The plan name a written plan or specification item belongs to; undefined for any other record or a purge. | `src/plan/plan-approval.ts:465-468` |
| [`architectNoticePlans`](plan/plan-views.ts.md#interface-architectNoticePlans) | function | ×1 | ×1 | The plans whose architect's latest turn is of the Pi session `origin`. | `src/plan/plan-views.ts:95-97` |
| [`brainstormSession`](plan/brainstorm.ts.md#interface-brainstormSession) | function | ×1 | ×2 | The brainstorm `origin` opened, null for an ordinary session. | `src/plan/brainstorm.ts:339-347` |
| [`changedFiles`](plan/sync-facts.ts.md#interface-changedFiles) | function | ×1 | ×1 | Files `from..to` changes, sorted. | `src/plan/sync-facts.ts:56-58` |
| [`closePoints`](plan/plan-points.ts.md#interface-closePoints) | function | ×1 | ×1 |  | `src/plan/plan-points.ts:169-178` |
| [`createPlanStore`](plan/plan-store.ts.md#interface-createPlanStore) | function | ×1 | ×1 | The plan store `&lt;basename(repo)>/&lt;planName>` with its central branch `planName` off the branch checked out in `repo`,… | `src/plan/plan-store.ts:132-153` |
| [`findBrainstorm`](plan/brainstorm.ts.md#interface-findBrainstorm) | function | ×1 | ×1 | The brainstorm of `repo`, or null when it has no brainstorm store. | `src/plan/brainstorm.ts:310-312` |
| [`finishPlan`](plan/plan-landing.ts.md#interface-finishPlan) | function | ×1 | ×1 | Lands the central branch into the plan's target branch with the waves' landing (`mergeTask`): its tip proven green… | `src/plan/plan-landing.ts:69-78` |
| [`fromParam`](plan/brainstorm.ts.md#interface-fromParam) | function | ×1 | ×1 | The checked `from` ids: each a live idea or decision of the brainstorm the caller's session has open (else the task… | `src/plan/brainstorm.ts:378-390` |
| [`landFinishedPlan`](plan/plan-stage.ts.md#interface-landFinishedPlan) | function | ×1 | ×1 | Runs the plan's approval first, so a dependent it declares keeps the plan open; a failed approval is noted and the… | `src/plan/plan-stage.ts:40-90` |
| [`lookBrainstorm`](plan/brainstorm.ts.md#interface-lookBrainstorm) | function | ×1 | ×1 | Every log of the brainstorm as the user sees it. | `src/plan/brainstorm.ts:363-367` |
| [`ownerNotesPath`](plan/owner-notes.ts.md#interface-ownerNotesPath) | constant | ×1 | ×1 |  | `src/plan/owner-notes.ts:25` |
| [`performUserCall`](plan/plan-approval.ts.md#interface-performUserCall) | function | ×1 | ×1 | `brainstorm.call`: one op of the user's schema on `record`, then the approval of a written plan or specification. | `src/plan/plan-approval.ts:480-508` |
| [`planLook`](plan/plan-views.ts.md#interface-planLook) | function | ×1 | ×1 | `planView` and the time of the last fact its records hold of each agent's run, by handle: the architect's last ended… | `src/plan/plan-views.ts:24-37` |
| [`recordGraph`](plan/brainstorm-graph.ts.md#interface-recordGraph) | function | ×1 | ×1 | The graph of the brainstorm records alone, without the work they reached. | `src/plan/brainstorm-graph.ts:196-198` |
| [`recordWavePoints`](plan/plan-points.ts.md#interface-recordWavePoints) | function | ×1 | ×1 | Appends the wave's points to its plan's list and settles the points its minors task was given; for a wave with a plan… | `src/plan/plan-points.ts:157-164` |
| [`requireBrainstorm`](plan/brainstorm.ts.md#interface-requireBrainstorm) | function | ×1 | ×1 | The brainstorm of `repo`, its writes as `origin`'s like `openBrainstorm`'s; `not_found` when it has no brainstorm store. | `src/plan/brainstorm.ts:315-318` |
| [`requireSpecificationEditable`](plan/plan-approval.ts.md#interface-requireSpecificationEditable) | function | ×1 | ×1 | Throws `refused` when the specification `id` has a wave that takes no new goal any more (reviewing, merging, merged). | `src/plan/plan-approval.ts:209-218` |
| [`sessionBrainstormLook`](plan/brainstorm.ts.md#interface-sessionBrainstormLook) | function | ×1 | ×1 | The brainstorm of the session's mark; null for an ordinary session or a brainstorm without store (never creates one). | `src/plan/brainstorm.ts:370-375` |
| [`sessionPlanViews`](plan/plan-views.ts.md#interface-sessionPlanViews) | function | ×1 | ×1 | The plans whose architect had a turn of the Pi session `origin`. | `src/plan/plan-views.ts:100-102` |
| [`sessionsOf`](plan/brainstorm.ts.md#interface-sessionsOf) | function | ×1 | ×2 | The sessions a record's values name; none for a record older than the field. | `src/plan/brainstorm.ts:74-76` |
| [`specificationMarkdown`](plan/plan-store.ts.md#interface-specificationMarkdown) | function | ×1 | ×1 | What was asked of one specification as markdown, a wave's `goal`: its heading, its own id as `From`, then Today,… | `src/plan/plan-store.ts:118-122` |
| [`startApprovedPlan`](plan/plan-approval.ts.md#interface-startApprovedPlan) | function | ×1 | ×1 | Starts the approved plan `planName` of `brainstormRepo`'s brainstorm: its plan stores, the waves its specifications may… | `src/plan/plan-approval.ts:410-434` |
| [`storeFeedback`](plan/feedback.ts.md#interface-storeFeedback) | function | ×1 | ×1 | Adds the entry to the brainstorm of `plan`'s plan record: true when it landed, false when there is no plan to keep it. | `src/plan/feedback.ts:29-36` |
| [`syncMessage`](plan/sync-facts.ts.md#interface-syncMessage) | function | ×1 | ×1 | The message of an affected sync: `conflicts` first (resolving them comes before one's own work), the waves merged in… | `src/plan/sync-facts.ts:92-104` |
| [`syncTarget`](plan/target-sync.ts.md#interface-syncTarget) | function | ×1 | ×1 | Brings every branch of `repo` forked from `target` up to date, recursively: the green target tip into open plan… | `src/plan/target-sync.ts:39-55` |
| [`targetGate`](plan/sync-facts.ts.md#interface-targetGate) | function | ×1 | ×1 | Whether `commit` of `target` may be synced. A commit no plan landed is proven (`baseProof`, which skips a wave's merge… | `src/plan/sync-facts.ts:33-44` |
| [`touchedFiles`](plan/sync-facts.ts.md#interface-touchedFiles) | function | ×1 | ×1 | Files changed since `base` in `root`: committed plus uncommitted (tracked and untracked), sorted. | `src/plan/sync-facts.ts:61-63` |
| [`wavePlanDocument`](plan/plan-stage.ts.md#interface-wavePlanDocument) | function | ×1 | ×1 | The wave's plan as one document (`plans.get`'s full card text); null for a store without a plan record. | `src/plan/plan-stage.ts:126-134` |
| [`waveRetryBase`](plan/plan-store.ts.md#interface-waveRetryBase) | function | ×1 | ×1 | The tip of a wave's target a `waves.retry` works from: a plan's central branch synced first, `conflict` when that sync… | `src/plan/plan-store.ts:219-224` |
| [`wavesOfPlan`](plan/plan-store.ts.md#interface-wavesOfPlan) | function | ×1 | ×1 | The waves of the plan, oldest first. | `src/plan/plan-store.ts:227-229` |

**`readPlanState`** · `src/plan/plan-state.ts:60-64` · function · ×6 files · ×6 uses

```ts
export async function readPlanState(store: string): Promise<PlanState | null>
```

The kept fold of `store`; null when the store is no plan.

**`planView`** · `src/plan/plan-views.ts:16-18` · function · ×3 files · ×3 uses

```ts
export async function planView(store: string): Promise<PlanView | null>
```

The plan's agents of `store`, null when it has neither an architect turn nor a scout.

**`ARCHITECT_PLAN_ENV`** · `src/plan/architect.ts:36` · constant · ×2 files · ×3 uses

```ts
export const ARCHITECT_PLAN_ENV
```

**`ArchitectEvent`** · `src/plan/architect.ts:43-47` · type · ×2 files · ×2 uses

```ts
export type ArchitectEvent
```

**`Brainstorm`** · `src/plan/brainstorm.ts:236-251` · type · ×2 files · ×4 uses

```ts
export type Brainstorm
```

**`GraphAgentInput`** · `src/plan/brainstorm-graph.ts:37` · type · ×2 files · ×3 uses

```ts
export type GraphAgentInput
```

An agent's run belongs to its plan (`planName`) or to the wave or task `parentId`. `lastFact`: the time of the last
fact its records hold of its run, null when they hold none.

**`GraphTaskInput`** · `src/plan/brainstorm-graph.ts:24` · type · ×2 files · ×2 uses

```ts
export type GraphTaskInput
```

`span` null before the task started; `commit` once its change merged.

**`Point`** · `src/plan/plan-points.ts:18-34` · interface · ×2 files · ×3 uses

```ts
export interface Point
```

Something a reviewer or coder noted, as a plan's list keeps it.

**`brainstormGraph`** · `src/plan/brainstorm-graph.ts:56-193` · function · ×2 files · ×2 uses

```ts
export function brainstormGraph(input: BrainstormGraphInput): BrainstormGraph
```

**`isPlanLanded`** · `src/plan/plan-store.ts:239-244` · function · ×2 files · ×2 uses

```ts
export async function isPlanLanded(store: string): Promise<boolean>
```

Whether the plan landed and no wave was declared since, which would reopen it; false for a store without a plan.

**`markBrainstormSession`** · `src/plan/brainstorm.ts:330-336` · function · ×2 files · ×2 uses

```ts
export async function markBrainstormSession(origin: string, repo: string): Promise<BrainstormMark & { seqs: Record<BrainstormRecordName, number> }>
```

Make `origin` a factory session of the brainstorm of `repo`, with each log's last seq as its baseline; a later call overwrites: a session works with the brainstorm it opened last.

**`openBrainstorm`** · `src/plan/brainstorm.ts:304-307` · function · ×2 files · ×3 uses

```ts
export async function openBrainstorm(repo: string, origin?: string): Promise<Brainstorm>
```

The brainstorm of `repo` (its primary checkout), its store created when missing; with `origin`, each add is stamped as that session's.

**`planNamesByStore`** · `src/plan/plan-store.ts:26-32` · function · ×2 files · ×2 uses

```ts
export function planNamesByStore(planRecords: readonly Item[]): Map<string, string>
```

The plan name each store in the plan records' `factory_plans` belongs to: that of the first record claiming it.

**`planPoints`** · `src/plan/plan-points.ts:117-121` · function · ×2 files · ×3 uses

```ts
export async function planPoints(store: string): Promise<Point[]>
```

The plan's list: every point of its waves but the dropped ones, oldest first.

**`planSpecifications`** · `src/plan/plan-store.ts:63-68` · function · ×2 files · ×2 uses

```ts
export async function planSpecifications(plan: string): Promise<PlanSpecification[]>
```

The specifications of the plan store `plan` for its own repository, in brainstorm order; `not_found` without a plan record.

**`readArchitectLog`** · `src/plan/architect.ts:56-59` · function · ×2 files · ×2 uses

```ts
export async function readArchitectLog(store: string): Promise<ArchitectEvent[]>
```

**`waveFeedback`** · `src/plan/feedback.ts:39-53` · function · ×2 files · ×3 uses

```ts
export async function waveFeedback(plan: string | null, wave: string): Promise<FeedbackEntry[]>
```

The entries of the wave `wave` of the plan store `plan`, oldest first; none without a plan.

**`ARCHITECT_DONE_TOOL`** · `src/plan/architect.ts:37` · constant · ×1 files · ×3 uses

```ts
export const ARCHITECT_DONE_TOOL
```

**`BrainstormRoleName`** · `src/plan/brainstorm.ts:170` · type · ×1 files · ×1 uses

```ts
export type BrainstormRoleName
```

**`GraphPlanInput`** · `src/plan/brainstorm-graph.ts:32` · type · ×1 files · ×1 uses

```ts
export type GraphPlanInput
```

**`GraphWaveInput`** · `src/plan/brainstorm-graph.ts:26` · type · ×1 files · ×1 uses

```ts
export type GraphWaveInput
```

`span` null before the wave started.

**`LandingScope`** · `src/plan/plan-landing.ts:44` · type · ×1 files · ×1 uses

```ts
export type LandingScope
```

What a landing covers first: the ids of the waves no earlier landing covered, and their owner entries it appended.

**`PLAN_FIX_WAVES`** · `src/plan/plan-landing.ts:101` · constant · ×1 files · ×1 uses

```ts
export const PLAN_FIX_WAVES
```

How many fix waves a plan's landing stops declare; past it a stop fails the landing.

**`PlanStatus`** · `src/plan/brainstorm-graph.ts:31` · type · ×1 files · ×1 uses

```ts
export type PlanStatus
```

A plan's status from its stores: `planned` names none, `building` names some not all landed, `landed` all landed,
`cancelled` every store has waves, all cancelled, and none landed.

**`WAVE_PLAN_STEPS`** · `src/plan/plan-store.ts:208-216` · constant · ×1 files · ×2 uses

```ts
export const WAVE_PLAN_STEPS: WavePlanSteps
```

The plan steps of declaring and updating a plan's wave, handed to `declareWave` and `updateWave`.

**`affectedFiles`** · `src/plan/sync-facts.ts:69-77` · function · ×1 files · ×1 uses

```ts
export async function affectedFiles(repo: string, commit: string | null, changed: readonly string[], touched: readonly string[]): Promise<string[]>
```

The changed files that matter to the touched ones, sorted: changed ∩ touched, plus each changed file a touched file
imports (repo-map's imports, read at `commit` of `repo`, null = its working tree). Empty = unaffected.

**`approvalPlanName`** · `src/plan/plan-approval.ts:465-468` · function · ×1 files · ×1 uses

```ts
export function approvalPlanName(record: string, item: Item | null): string | undefined
```

The plan name a written plan or specification item belongs to; undefined for any other record or a purge.

**`architectNoticePlans`** · `src/plan/plan-views.ts:95-97` · function · ×1 files · ×1 uses

```ts
export async function architectNoticePlans(origin: string): Promise<PlanView[]>
```

The plans whose architect's latest turn is of the Pi session `origin`.

**`brainstormSession`** · `src/plan/brainstorm.ts:339-347` · function · ×1 files · ×2 uses

```ts
export function brainstormSession(origin: string): BrainstormMark | null
```

The brainstorm `origin` opened, null for an ordinary session.

**`changedFiles`** · `src/plan/sync-facts.ts:56-58` · function · ×1 files · ×1 uses

```ts
export async function changedFiles(cwd: string, from: string, to: string): Promise<string[]>
```

Files `from..to` changes, sorted.

**`closePoints`** · `src/plan/plan-points.ts:169-178` · function · ×1 files · ×1 uses

```ts
export async function closePoints(store: string, pointIds: readonly string[], dropped: boolean): Promise<ClosedPoints>
```

**`createPlanStore`** · `src/plan/plan-store.ts:132-153` · function · ×1 files · ×1 uses

```ts
export async function createPlanStore(repo: string, planName: string, brainstormRepo: string, origin: string | undefined): Promise<PlanState>
```

The plan store `<basename(repo)>/<planName>` with its central branch `planName` off the branch checked out in `repo`, its worktree and plan log.

**`findBrainstorm`** · `src/plan/brainstorm.ts:310-312` · function · ×1 files · ×1 uses

```ts
export function findBrainstorm(repo: string): Brainstorm | null
```

The brainstorm of `repo`, or null when it has no brainstorm store.

**`finishPlan`** · `src/plan/plan-landing.ts:69-78` · function · ×1 files · ×1 uses

```ts
export async function finishPlan(plan: string, caller: LandingCaller): Promise<PlanLanding>
```

Lands the central branch into the plan's target branch with the waves' landing (`mergeTask`): its tip proven green
first (`baseProof`). A central branch holding the target fast-forwards it; one behind gets the target merged in, which
the merge gates then run on. Then removes the waves' review worktrees.

**`fromParam`** · `src/plan/brainstorm.ts:378-390` · function · ×1 files · ×1 uses

```ts
export async function fromParam(repo: string, value: string[] | undefined, origin: string | null): Promise<string[] | undefined>
```

The checked `from` ids: each a live idea or decision of the brainstorm the caller's session has open (else the task repo's); undefined when absent or empty.

**`landFinishedPlan`** · `src/plan/plan-stage.ts:40-90` · function · ×1 files · ×1 uses

```ts
export async function landFinishedPlan(fold: WaveFold, callTool: FactoryToolCall): Promise<boolean>
```

Runs the plan's approval first, so a dependent it declares keeps the plan open; a failed approval is noted and the
landing is still decided. The plan lands once every wave of each of its stores is final, one merged, and every
specification of the plan, in every repository, has a merged wave.
Landing: `plans.finish` lands each store not landed yet, in builds-on order, which notes its landing and runs the
approval again. A failure stops the sequence and reaches the supervisor as a note. A landing that waits for its
proof or declared the store's fix wave pauses it without a note: the proof's runner or the fix wave's final stage
pokes the plan stage again, which goes on from that store.
Before the first store lands, each store's open minor findings get one minors wave; the plan lands once they are final.
Once every store has landed, the plan's dependency checkouts are removed.
Answers whether a store's landing waits on uncommitted files of its target's checkout: nothing pokes it, the caller
tries again.

**`lookBrainstorm`** · `src/plan/brainstorm.ts:363-367` · function · ×1 files · ×1 uses

```ts
export async function lookBrainstorm(brainstorm: Brainstorm): Promise<BrainstormLook>
```

Every log of the brainstorm as the user sees it.

**`ownerNotesPath`** · `src/plan/owner-notes.ts:25` · constant · ×1 files · ×1 uses

```ts
export const ownerNotesPath
```

**`performUserCall`** · `src/plan/plan-approval.ts:480-508` · function · ×1 files · ×1 uses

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

**`planLook`** · `src/plan/plan-views.ts:24-37` · function · ×1 files · ×1 uses

```ts
export async function planLook(store: string): Promise<{ view: PlanView; lastFacts: Map<string, string> } | null>
```

`planView` and the time of the last fact its records hold of each agent's run, by handle: the architect's last ended
turn, each scout's end; an agent without one is absent.

**`recordGraph`** · `src/plan/brainstorm-graph.ts:196-198` · function · ×1 files · ×1 uses

```ts
export function recordGraph(logs: BrainstormLook["logs"]): BrainstormGraph
```

The graph of the brainstorm records alone, without the work they reached.

**`recordWavePoints`** · `src/plan/plan-points.ts:157-164` · function · ×1 files · ×1 uses

```ts
export async function recordWavePoints(view: WaveView, events: readonly WaveEvent[]): Promise<PointsSummary>
```

Appends the wave's points to its plan's list and settles the points its minors task was given; for a wave with a plan only.

**`requireBrainstorm`** · `src/plan/brainstorm.ts:315-318` · function · ×1 files · ×1 uses

```ts
export function requireBrainstorm(repo: string, origin?: string): Brainstorm
```

The brainstorm of `repo`, its writes as `origin`'s like `openBrainstorm`'s; `not_found` when it has no brainstorm store.

**`requireSpecificationEditable`** · `src/plan/plan-approval.ts:209-218` · function · ×1 files · ×1 uses

```ts
export async function requireSpecificationEditable(brainstorm: Brainstorm, id: string): Promise<void>
```

Throws `refused` when the specification `id` has a wave that takes no new goal any more (reviewing, merging, merged).

**`sessionBrainstormLook`** · `src/plan/brainstorm.ts:370-375` · function · ×1 files · ×1 uses

```ts
export async function sessionBrainstormLook(origin: string): Promise<BrainstormLook | null>
```

The brainstorm of the session's mark; null for an ordinary session or a brainstorm without store (never creates one).

**`sessionPlanViews`** · `src/plan/plan-views.ts:100-102` · function · ×1 files · ×1 uses

```ts
export async function sessionPlanViews(origin: string): Promise<PlanView[]>
```

The plans whose architect had a turn of the Pi session `origin`.

**`sessionsOf`** · `src/plan/brainstorm.ts:74-76` · function · ×1 files · ×2 uses

```ts
export function sessionsOf(values: Record<string, unknown> | undefined): string[]
```

The sessions a record's values name; none for a record older than the field.

**`specificationMarkdown`** · `src/plan/plan-store.ts:118-122` · function · ×1 files · ×1 uses

```ts
export function specificationMarkdown(specification: PlanSpecification): string
```

What was asked of one specification as markdown, a wave's `goal`: its heading, its own id as `From`, then Today,
Requirements and Constraints as bullets, each only with entries.
- The approval compares an open wave's goal with this render: any change of it changes every open wave's goal

**`startApprovedPlan`** · `src/plan/plan-approval.ts:410-434` · function · ×1 files · ×1 uses

```ts
export async function startApprovedPlan(brainstormRepo: string, planName: string, context: { origin?: string; env?: RunnerEnv }): Promise<{ declared: string[]; updated: string[]; waiting: string[] }>
```

Starts the approved plan `planName` of `brainstormRepo`'s brainstorm: its plan stores, the waves its specifications
may have now, and their changed goals on the waves they have. Idempotent; `updated`: the tags of the waves whose goal
changed; `waiting`: the specifications still without a wave.

**`storeFeedback`** · `src/plan/feedback.ts:29-36` · function · ×1 files · ×1 uses

```ts
export async function storeFeedback(plan: string | null, entry: FeedbackEntry): Promise<boolean>
```

Adds the entry to the brainstorm of `plan`'s plan record: true when it landed, false when there is no plan to keep it.

**`syncMessage`** · `src/plan/sync-facts.ts:92-104` · function · ×1 files · ×1 uses

```ts
export async function syncMessage({ cwd, from, to, files, conflicts }: SyncMessageInput): Promise<string>
```

The message of an affected sync: `conflicts` first (resolving them comes before one's own work), the waves merged
in `from..to` with the specifications they served, the subjects of the commits touching `files`, then each file's
diff, cut at `SYNC_DIFF_LINES` in total; a file cut or left out is named with the `git diff` that shows it.

**`syncTarget`** · `src/plan/target-sync.ts:39-55` · function · ×1 files · ×1 uses

```ts
export async function syncTarget(repo: string, target: string, fallbackOrigin: string | null, env: RunnerEnv): Promise<void>
```

Brings every branch of `repo` forked from `target` up to date, recursively: the green target tip into open plan
centrals on it; each central's (or the target's) tip into its orchestrating/building waves (review not begun);
records a WaveSync for each new wave branch tip. Non-blocking per (repo, target): a held lock skips.

**`targetGate`** · `src/plan/sync-facts.ts:33-44` · function · ×1 files · ×1 uses

```ts
export async function targetGate(repo: string, target: string, commit: string, fallbackOrigin: string | null, env: RunnerEnv): Promise<TargetGate>
```

Whether `commit` of `target` may be synced. A commit no plan landed is proven (`baseProof`, which skips a wave's merge commit; a
passed, flaky or running proof reused) with `fallbackOrigin` told of its end: every commit the factory authored is
green already, so the author of an unproven commit is outside it.

**`touchedFiles`** · `src/plan/sync-facts.ts:61-63` · function · ×1 files · ×1 uses

```ts
export async function touchedFiles(root: string, base: string): Promise<string[]>
```

Files changed since `base` in `root`: committed plus uncommitted (tracked and untracked), sorted.

**`wavePlanDocument`** · `src/plan/plan-stage.ts:126-134` · function · ×1 files · ×1 uses

```ts
export async function wavePlanDocument(fold: WaveFold, callTool: FactoryToolCall): Promise<string | null>
```

The wave's plan as one document (`plans.get`'s full card text); null for a store without a plan record.

**`waveRetryBase`** · `src/plan/plan-store.ts:219-224` · function · ×1 files · ×1 uses

```ts
export async function waveRetryBase(declaration: WaveDeclaration): Promise<{ commit: string; conflict: string | null }>
```

The tip of a wave's target a `waves.retry` works from: a plan's central branch synced first, `conflict` when that sync conflicts.

**`wavesOfPlan`** · `src/plan/plan-store.ts:227-229` · function · ×1 files · ×1 uses

```ts
export async function wavesOfPlan(plan: PlanState): Promise<WaveFile[]>
```

The waves of the plan, oldest first.
