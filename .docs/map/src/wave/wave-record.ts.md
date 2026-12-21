# `src/wave/wave-record.ts`

Wave record: event union, WaveFold, the pure fold (`applyWaveEvent`), stage table and readers of events.

Pure, no I/O. Defines every wave event kind, the stage table (rests/final/attention/closed/keepsReview/tasksMerged), the active-stage list views show, `initialFold`, `applyWaveEvent`, and event readers (untold messages, contract changes, task handoffs and sync messages, open orchestrator question, rulings, orchestrator turn at a time). `wave-store.ts` keeps the log and folds it with this.

Consumes:
- answers.ts wave types, DecisionAsk
- task/state closeSpan, isFinal, Spent
- task/gates GateStep, task-shape TaskBody

Provides:
- WaveEvent, NewWaveEvent, WaveFold, FoldedTask, WaveFile, WaveTaskEntry, WaveConflict, WaveTaskReview, TaskHandoff
- OwnerNote, OwnerNoteSection (can_do, differs, limits, open; contract owner-notes)
- applyWaveEvent, initialFold, waveRests/Final/Attention/Closed/TasksMerged, activeStages
- isBlockedByGates: stage blocked with reason gates (failed base proof or failed suite)
- awaitsWaveRuling, awaitsRuling, awaitsOrchestratorAnswer, isRoundsBlock
- untoldMessages, untoldContractChanges, untoldHandoffs, untoldSyncMessages, openOrchestratorQuestionIndex, orchestratorTurnAt, orchestratedGoal
- DEFAULT_THINKING (medium), gateStepPassed

Invariants:
- A change to applyWaveEvent or WaveFold raises WAVE_FOLD.version in wave-store.ts
- A wave never waits silently: a `stage` event may carry `detail`
- An `update` with `after` re-queues the wave (started=false) — only legal before any task started
- Entering building/orchestrating clears reviewBegan; entering a stage without keepsReview sets it
- Orchestrator rulings are capped at 2 per task (or wave rejection) before the supervisor rules
- `told` counts messages and contract events by number, handoffs by task key (optional `handoffs`), non-null sync messages by number (optional `syncs`); absent: none
- Syncs are never wave events: untoldSyncMessages takes the syncs read from their own file
- An `orchestrated` event's string lists hold every entry's text (owner and internal); its optional `limits` and `owner_notes` are additive, and an event without `owner_notes` holds no owner entry
- A task `update` with `message` queues it in FoldedTask.messages (field `message` shown as updated); one with `delivered` drops that many from the front and records no update entry; both fields are additive

Facts:
- A repeated task key in a hand-edited log keeps its first declaration
- An unknown event kind throws
- A `note` event's optional `ask` holds a structured ask (contract decision-ask), set only by the orchestrator's ask_supervisor; its `text` then holds the ask rendered
- A `note` with `by: retry` records the factory's automatic retry of a gates-blocked wave on a green target tip; the fold ignores notes

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/task/output-limits.ts`](../task/output-limits.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/wave/contracts.ts`](contracts.ts.md)

## Imported by

- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/pi/task-detail-tui.ts`](../pi/task-detail-tui.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/plan/owner-notes.ts`](../plan/owner-notes.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-points.ts`](../plan/plan-points.ts.md)
- [`src/plan/plan-stage.ts`](../plan/plan-stage.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/sync-facts.ts`](../plan/sync-facts.ts.md)
- [`src/plan/target-sync.ts`](../plan/target-sync.ts.md)
- [`src/stats/cold-resumes.ts`](../stats/cold-resumes.ts.md)
- [`src/stats/insights.ts`](../stats/insights.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/views/brainstorm-answer.ts`](../views/brainstorm-answer.ts.md)
- [`src/views/plan-answer.ts`](../views/plan-answer.ts.md)
- [`src/views/task-detail.ts`](../views/task-detail.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/views/view-fixtures.ts`](../views/view-fixtures.ts.md)
- [`src/views/view-rows.ts`](../views/view-rows.ts.md)
- [`src/views/wave-answers.ts`](../views/wave-answers.ts.md)
- [`src/wave/gates-prove.ts`](gates-prove.ts.md)
- [`src/wave/orchestrator-session.ts`](orchestrator-session.ts.md)
- [`src/wave/orchestrator.ts`](orchestrator.ts.md)
- [`src/wave/review-each.ts`](review-each.ts.md)
- [`src/wave/role-figures.ts`](role-figures.ts.md)
- [`src/wave/scout-caller.ts`](scout-caller.ts.md)
- [`src/wave/wave-build.ts`](wave-build.ts.md)
- [`src/wave/wave-cancel.ts`](wave-cancel.ts.md)
- [`src/wave/wave-declare.ts`](wave-declare.ts.md)
- [`src/wave/wave-fixes.ts`](wave-fixes.ts.md)
- [`src/wave/wave-message.ts`](wave-message.ts.md)
- [`src/wave/wave-process.ts`](wave-process.ts.md)
- [`src/wave/wave-proof-gate.ts`](wave-proof-gate.ts.md)
- [`src/wave/wave-queue.ts`](wave-queue.ts.md)
- [`src/wave/wave-retry.ts`](wave-retry.ts.md)
- [`src/wave/wave-review.ts`](wave-review.ts.md)
- [`src/wave/wave-runner.ts`](wave-runner.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-table.ts`](wave-table.ts.md)
- [`src/wave/wave-task-steps.ts`](wave-task-steps.ts.md)
- [`src/wave/wave-tasks.ts`](wave-tasks.ts.md)
- [`src/wave/wave-test-kit.ts`](wave-test-kit.ts.md)
- [`src/wave/wave-update.ts`](wave-update.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)
- [`src/wave/wave-wait.ts`](wave-wait.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`waveFinal`](#interface-waveFinal) | constant | ×22 | ×43 |  | `src/wave/wave-record.ts:67` |
| [`WaveFile`](#interface-WaveFile) | interface | ×21 | ×52 |  | `src/wave/wave-record.ts:203-207` |
| [`WaveFold`](#interface-WaveFold) | interface | ×21 | ×133 | Everything of a `WaveView` that needs no task state, and the last stage event's `detail`. | `src/wave/wave-record.ts:234-276` |
| [`NewWaveEvent`](#interface-NewWaveEvent) | type | ×11 | ×27 | An event to append; `at` defaults to now. | `src/wave/wave-record.ts:201` |
| [`WaveEvent`](#interface-WaveEvent) | type | ×11 | ×28 | One line after the declaration. | `src/wave/wave-record.ts:107-167` |
| [`WaveTaskReview`](#interface-WaveTaskReview) | type | ×5 | ×6 | One review of a task of a wave (`review-each.ts`): `key`/`taskId` the task, `round` the task's round judged, `tree` the… | `src/wave/wave-record.ts:93` |
| [`FoldedTask`](#interface-FoldedTask) | type | ×4 | ×9 | A wave's task as the log knows it: `started` and `sessionId` set by the `task` event that started it. `dropped`: never… | `src/wave/wave-record.ts:213-231` |
| [`waveClosed`](#interface-waveClosed) | constant | ×4 | ×4 |  | `src/wave/wave-record.ts:69` |
| [`EndedFold`](#interface-EndedFold) | type | ×3 | ×8 | An ended wave's fold with its kept record. | `src/wave/wave-record.ts:279` |
| [`openOrchestratorQuestionIndex`](#interface-openOrchestratorQuestionIndex) | function | ×3 | ×3 | The index of the orchestrator's last own question that no `message` event follows; -1 when none. | `src/wave/wave-record.ts:473-476` |
| [`orchestratorTurnAt`](#interface-orchestratorTurnAt) | function | ×3 | ×3 | The turn recorded by the wave's latest orchestrator launch at or before `at`; null: none, or one launched without a… | `src/wave/wave-record.ts:445-449` |
| [`waveTasksMerged`](#interface-waveTasksMerged) | constant | ×3 | ×3 | A wave whose tasks are all merged into its branch: a wave after it may start on its change (`afterLook`). | `src/wave/wave-record.ts:71` |
| [`OrchestratorTurn`](#interface-OrchestratorTurn) | type | ×2 | ×2 | What an orchestrator turn works on, recorded at its launch: orchestrating, a ruling, a relay, or a coder's question… | `src/wave/wave-record.ts:442` |
| [`OwnerNote`](#interface-OwnerNote) | type | ×2 | ×2 | An entry of a wave's closing that the owner sees, uses or must decide. | `src/wave/wave-record.ts:104` |
| [`OwnerNoteSection`](#interface-OwnerNoteSection) | type | ×2 | ×4 | The owner-notes section an orchestrator's entry marked `owner` goes to: owner_changes, deviations, limits, follow_ups… | `src/wave/wave-record.ts:102` |
| [`WaveTaskEntry`](#interface-WaveTaskEntry) | type | ×2 | ×3 | A task spec as the `tasks` event stores it, its body (`TaskBody`) flat on it. `key` unique in the wave,… | `src/wave/wave-record.ts:24` |
| [`awaitsOrchestratorAnswer`](#interface-awaitsOrchestratorAnswer) | function | ×2 | ×2 | Whether an orchestrating wave without a task waits on its orchestrator's open question (`waves.message` answers it):… | `src/wave/wave-record.ts:482-484` |
| [`awaitsRuling`](#interface-awaitsRuling) | function | ×2 | ×2 | Whether the orchestrator of an orchestrated wave rules on the block of task `key` (null: the rejection) since `since`. | `src/wave/wave-record.ts:173-176` |
| [`awaitsWaveRuling`](#interface-awaitsWaveRuling) | function | ×2 | ×2 | Whether an orchestrated wave still awaits its orchestrator's ruling on the wave: its rejection, or its own suites… | `src/wave/wave-record.ts:184-192` |
| [`isBlockedByGates`](#interface-isBlockedByGates) | constant | ×2 | ×3 | Blocked by a failed gate proof of its base or a failed suite: a green target tip may cure it (`retryOnGreenTarget`). | `src/wave/wave-record.ts:46` |
| [`isRoundsBlock`](#interface-isRoundsBlock) | function | ×2 | ×2 | A wave task's block its orchestrator rules on: its rounds used up (`max_rounds: &lt;gates or review>`) or stopped at the… | `src/wave/wave-record.ts:195-197` |
| [`untoldContractChanges`](#interface-untoldContractChanges) | function | ×2 | ×3 | The contract changes no turn of the wave's orchestrator was told yet; never its own writes. | `src/wave/wave-record.ts:487-493` |
| [`untoldMessages`](#interface-untoldMessages) | function | ×2 | ×3 | The supervisor's messages no turn of the orchestrator was told yet, each with the orchestrator's question it answers… | `src/wave/wave-record.ts:452-464` |
| [`waveRests`](#interface-waveRests) | constant | ×2 | ×3 |  | `src/wave/wave-record.ts:43` |
| [`DEFAULT_THINKING`](#interface-DEFAULT_THINKING) | constant | ×1 | ×1 | The level of a wave whose declaration names none. | `src/wave/wave-record.ts:85` |
| [`WaveConflict`](#interface-WaveConflict) | type | ×1 | ×2 | A rebase onto the target that conflicted (`wave-review.ts`): the wave builds again with the task `key`, whose worktree… | `src/wave/wave-record.ts:99` |
| [`activeStages`](#interface-activeStages) | function | ×1 | ×1 |  | `src/wave/wave-record.ts:64-66` |
| [`applyWaveEvent`](#interface-applyWaveEvent) | function | ×1 | ×1 | Applies one event to `fold` in place. | `src/wave/wave-record.ts:320-432` |
| [`gateStepPassed`](#interface-gateStepPassed) | function | ×1 | ×1 | Whether a gate step passed: exit 0, not killed. | `src/wave/wave-record.ts:300-302` |
| [`initialFold`](#interface-initialFold) | function | ×1 | ×1 | A declared wave's state: `building` (`orchestrating` with a goal), `queued` with `after`. | `src/wave/wave-record.ts:287-292` |
| [`isAnsweredAt`](#interface-isAnsweredAt) | constant | ×1 | ×1 | Whether a `message` event follows the event at `index`. | `src/wave/wave-record.ts:470` |
| [`milestoneEnded`](#interface-milestoneEnded) | function | ×1 | ×1 | Whether a milestone with its waves at `stages` has ended: every one final and one merged (a milestone with nothing… | `src/wave/wave-record.ts:79-81` |
| [`orchestratedGoal`](#interface-orchestratedGoal) | function | ×1 | ×1 | The goal the orchestrator's last finished turn was given, null before any. | `src/wave/wave-record.ts:435-439` |
| [`tagPrefix`](#interface-tagPrefix) | function | ×1 | ×1 | A milestone's tag prefix: the tag up to and including its last `/`; a one-segment tag: "". | `src/wave/wave-record.ts:74-76` |
| [`untoldHandoffs`](#interface-untoldHandoffs) | function | ×1 | ×1 | The handoffs of `tasks` no turn of the wave's orchestrator was told yet; never an absent one. | `src/wave/wave-record.ts:505-508` |
| [`untoldSyncMessages`](#interface-untoldSyncMessages) | function | ×1 | ×1 | The messages of `syncs` (the wave's, oldest first) no turn of its orchestrator was told yet; a silent sync (null) is… | `src/wave/wave-record.ts:496-499` |
| [`waveAttention`](#interface-waveAttention) | constant | ×1 | ×1 |  | `src/wave/wave-record.ts:68` |
| [`waveSpentUntil`](#interface-waveSpentUntil) | function | ×1 | ×1 | The wave's wall time by stage until `now`: the open span counts for its stage, for `blocked` when its runner died, for… | `src/wave/wave-record.ts:282-284` |
| [`StageFacts`](#interface-StageFacts) | type | ×0 | ×0 | What the active stages are judged on: the stored stage, its tasks' states, whether its scouts and its orchestrator work… | `src/wave/wave-record.ts:49` |
| [`TaskHandoff`](#interface-TaskHandoff) | type | ×0 | ×0 | A wave task's handoff (contract coder-handoffs): null when its report holds none and it is not `done`, or it is… | `src/wave/wave-record.ts:502` |

<a id="interface-waveFinal"></a>

**`waveFinal`** · `src/wave/wave-record.ts:67` · constant · ×22 files · ×43 uses

```ts
export const waveFinal
```

<a id="interface-WaveFile"></a>

**`WaveFile`** · `src/wave/wave-record.ts:203-207` · interface · ×21 files · ×52 uses

```ts
export interface WaveFile
```

<a id="interface-WaveFold"></a>

**`WaveFold`** · `src/wave/wave-record.ts:234-276` · interface · ×21 files · ×133 uses

```ts
export interface WaveFold extends WaveDeclaration
```

Everything of a `WaveView` that needs no task state, and the last stage event's `detail`.

<a id="interface-NewWaveEvent"></a>

**`NewWaveEvent`** · `src/wave/wave-record.ts:201` · type · ×11 files · ×27 uses

```ts
export type NewWaveEvent
```

An event to append; `at` defaults to now.

<a id="interface-WaveEvent"></a>

**`WaveEvent`** · `src/wave/wave-record.ts:107-167` · type · ×11 files · ×28 uses

```ts
export type WaveEvent
```

One line after the declaration.

<a id="interface-WaveTaskReview"></a>

**`WaveTaskReview`** · `src/wave/wave-record.ts:93` · type · ×5 files · ×6 uses

```ts
export type WaveTaskReview
```

One review of a task of a wave (`review-each.ts`): `key`/`taskId` the task, `round` the task's round
judged, `tree` the worktree's tree it judged on `base` (the next review's diff starts there while the base stays),
`contracts` the hash of the contracts' text in its prompt (null: none), `change` the patch id of `tree` against
`base`: a later round with the same change takes an approval over unreviewed.

<a id="interface-FoldedTask"></a>

**`FoldedTask`** · `src/wave/wave-record.ts:213-231` · type · ×4 files · ×9 uses

```ts
export type FoldedTask
```

A wave's task as the log knows it: `started` and `sessionId` set by the `task` event that started it. `dropped`: never
started, and a later `tasks` event dropped it (it could never start, or `tasks.cancel` cancelled it pending); it counts as cancelled.

<a id="interface-waveClosed"></a>

**`waveClosed`** · `src/wave/wave-record.ts:69` · constant · ×4 files · ×4 uses

```ts
export const waveClosed
```

<a id="interface-EndedFold"></a>

**`EndedFold`** · `src/wave/wave-record.ts:279` · type · ×3 files · ×8 uses

```ts
export type EndedFold
```

An ended wave's fold with its kept record.

<a id="interface-openOrchestratorQuestionIndex"></a>

**`openOrchestratorQuestionIndex`** · `src/wave/wave-record.ts:473-476` · function · ×3 files · ×3 uses

```ts
export function openOrchestratorQuestionIndex(events: readonly { kind: string }[]): number
```

The index of the orchestrator's last own question that no `message` event follows; -1 when none.

<a id="interface-orchestratorTurnAt"></a>

**`orchestratorTurnAt`** · `src/wave/wave-record.ts:445-449` · function · ×3 files · ×3 uses

```ts
export function orchestratorTurnAt(events: readonly WaveEvent[], at: string): OrchestratorTurn | null
```

The turn recorded by the wave's latest orchestrator launch at or before `at`; null: none, or one launched without a turn.

<a id="interface-waveTasksMerged"></a>

**`waveTasksMerged`** · `src/wave/wave-record.ts:71` · constant · ×3 files · ×3 uses

```ts
export const waveTasksMerged
```

A wave whose tasks are all merged into its branch: a wave after it may start on its change (`afterLook`).

<a id="interface-OrchestratorTurn"></a>

**`OrchestratorTurn`** · `src/wave/wave-record.ts:442` · type · ×2 files · ×2 uses

```ts
export type OrchestratorTurn
```

What an orchestrator turn works on, recorded at its launch: orchestrating, a ruling, a relay, or a coder's question (`task`: its key).

<a id="interface-OwnerNote"></a>

**`OwnerNote`** · `src/wave/wave-record.ts:104` · type · ×2 files · ×2 uses

```ts
export type OwnerNote
```

An entry of a wave's closing that the owner sees, uses or must decide.

<a id="interface-OwnerNoteSection"></a>

**`OwnerNoteSection`** · `src/wave/wave-record.ts:102` · type · ×2 files · ×4 uses

```ts
export type OwnerNoteSection
```

The owner-notes section an orchestrator's entry marked `owner` goes to: owner_changes, deviations, limits, follow_ups in turn.

<a id="interface-WaveTaskEntry"></a>

**`WaveTaskEntry`** · `src/wave/wave-record.ts:24` · type · ×2 files · ×3 uses

```ts
export type WaveTaskEntry
```

A task spec as the `tasks` event stores it, its body (`TaskBody`) flat on it. `key` unique in the wave,
`[A-Za-z0-9._-]+`; `after` = keys of the same wave; `model`: which tier this task's coder runs on, absent: the last
of the wave's `roles.coder`, resolved against the wave's stored settings when the task starts. `id`: the task's id,
given when it is declared and taken by its launch.

<a id="interface-awaitsOrchestratorAnswer"></a>

**`awaitsOrchestratorAnswer`** · `src/wave/wave-record.ts:482-484` · function · ×2 files · ×2 uses

```ts
export function awaitsOrchestratorAnswer(fold: Pick<WaveFold, "stage" | "tasks">, events: readonly WaveEvent[]): boolean
```

Whether an orchestrating wave without a task waits on its orchestrator's open question (`waves.message` answers it):
its runner takes no turn and rests, and the wave is not interrupted.

<a id="interface-awaitsRuling"></a>

**`awaitsRuling`** · `src/wave/wave-record.ts:173-176` · function · ×2 files · ×2 uses

```ts
export function awaitsRuling(events: readonly WaveEvent[], key: string | null, since: string): boolean
```

Whether the orchestrator of an orchestrated wave rules on the block of task `key` (null: the rejection) since `since`.

<a id="interface-awaitsWaveRuling"></a>

**`awaitsWaveRuling`** · `src/wave/wave-record.ts:184-192` · function · ×2 files · ×2 uses

```ts
export function awaitsWaveRuling(stage: WaveStage, isOrchestrated: boolean, events: readonly WaveEvent[]): boolean
```

Whether an orchestrated wave still awaits its orchestrator's ruling on the wave: its rejection, or its own suites
failing (blocked `gates` right after a failed `gate` event). A failed gate proof blocks `building` with no `gate`
event before its stage event and stays the supervisor's, as does `infra`.

<a id="interface-isBlockedByGates"></a>

**`isBlockedByGates`** · `src/wave/wave-record.ts:46` · constant · ×2 files · ×3 uses

```ts
export const isBlockedByGates
```

Blocked by a failed gate proof of its base or a failed suite: a green target tip may cure it (`retryOnGreenTarget`).

<a id="interface-isRoundsBlock"></a>

**`isRoundsBlock`** · `src/wave/wave-record.ts:195-197` · function · ×2 files · ×2 uses

```ts
export function isRoundsBlock(task: { state: State | null; reason: string | null; running: boolean; interrupted: boolean }): boolean
```

A wave task's block its orchestrator rules on: its rounds used up (`max_rounds: <gates or review>`) or stopped at the output limit (`output limit`), its runner gone.

<a id="interface-untoldContractChanges"></a>

**`untoldContractChanges`** · `src/wave/wave-record.ts:487-493` · function · ×2 files · ×3 uses

```ts
export function untoldContractChanges(events: readonly WaveEvent[], waveId: string): Extract<WaveEvent, { kind: "contract" }>[]
```

The contract changes no turn of the wave's orchestrator was told yet; never its own writes.

<a id="interface-untoldMessages"></a>

**`untoldMessages`** · `src/wave/wave-record.ts:452-464` · function · ×2 files · ×3 uses

```ts
export function untoldMessages(events: readonly WaveEvent[]): { text: string; question: string | null }[]
```

The supervisor's messages no turn of the orchestrator was told yet, each with the orchestrator's question it answers (null: none).

<a id="interface-waveRests"></a>

**`waveRests`** · `src/wave/wave-record.ts:43` · constant · ×2 files · ×3 uses

```ts
export const waveRests
```

<a id="interface-DEFAULT_THINKING"></a>

**`DEFAULT_THINKING`** · `src/wave/wave-record.ts:85` · constant · ×1 files · ×1 uses

```ts
export const DEFAULT_THINKING: ThinkingLevel
```

The level of a wave whose declaration names none.

<a id="interface-WaveConflict"></a>

**`WaveConflict`** · `src/wave/wave-record.ts:99` · type · ×1 files · ×2 uses

```ts
export type WaveConflict
```

A rebase onto the target that conflicted (`wave-review.ts`): the wave builds again with the task `key`,
whose worktree holds the wave's branch `head` merged onto the target's tip `onto` with the markers left
(`wave-fixes.ts`). `files`: the conflicting paths.

<a id="interface-activeStages"></a>

**`activeStages`** · `src/wave/wave-record.ts:64-66` · function · ×1 files · ×1 uses

```ts
export function activeStages(facts: StageFacts): string[]
```

<a id="interface-applyWaveEvent"></a>

**`applyWaveEvent`** · `src/wave/wave-record.ts:320-432` · function · ×1 files · ×1 uses

```ts
export function applyWaveEvent(fold: WaveFold, declaration: WaveDeclaration, event: WaveEvent): void
```

Applies one event to `fold` in place.

<a id="interface-gateStepPassed"></a>

**`gateStepPassed`** · `src/wave/wave-record.ts:300-302` · function · ×1 files · ×1 uses

```ts
export function gateStepPassed(step: GateStep): boolean
```

Whether a gate step passed: exit 0, not killed.

<a id="interface-initialFold"></a>

**`initialFold`** · `src/wave/wave-record.ts:287-292` · function · ×1 files · ×1 uses

```ts
export function initialFold(declaration: WaveDeclaration): WaveFold
```

A declared wave's state: `building` (`orchestrating` with a goal), `queued` with `after`.

<a id="interface-isAnsweredAt"></a>

**`isAnsweredAt`** · `src/wave/wave-record.ts:470` · constant · ×1 files · ×1 uses

```ts
export const isAnsweredAt
```

Whether a `message` event follows the event at `index`.

<a id="interface-milestoneEnded"></a>

**`milestoneEnded`** · `src/wave/wave-record.ts:79-81` · function · ×1 files · ×1 uses

```ts
export function milestoneEnded(stages: readonly WaveStage[]): boolean
```

Whether a milestone with its waves at `stages` has ended: every one final and one merged (a milestone with nothing merged was given up).

<a id="interface-orchestratedGoal"></a>

**`orchestratedGoal`** · `src/wave/wave-record.ts:435-439` · function · ×1 files · ×1 uses

```ts
export function orchestratedGoal(file: Pick<WaveFile, "declaration" | "events">): string | null
```

The goal the orchestrator's last finished turn was given, null before any.

<a id="interface-tagPrefix"></a>

**`tagPrefix`** · `src/wave/wave-record.ts:74-76` · function · ×1 files · ×1 uses

```ts
export function tagPrefix(tag: string): string
```

A milestone's tag prefix: the tag up to and including its last `/`; a one-segment tag: "".

<a id="interface-untoldHandoffs"></a>

**`untoldHandoffs`** · `src/wave/wave-record.ts:505-508` · function · ×1 files · ×1 uses

```ts
export function untoldHandoffs(events: readonly WaveEvent[], tasks: readonly TaskHandoff[]): (TaskHandoff & { handoff: string })[]
```

The handoffs of `tasks` no turn of the wave's orchestrator was told yet; never an absent one.

<a id="interface-untoldSyncMessages"></a>

**`untoldSyncMessages`** · `src/wave/wave-record.ts:496-499` · function · ×1 files · ×1 uses

```ts
export function untoldSyncMessages(events: readonly WaveEvent[], syncs: readonly { message: string | null }[]): string[]
```

The messages of `syncs` (the wave's, oldest first) no turn of its orchestrator was told yet; a silent sync (null) is never told.

<a id="interface-waveAttention"></a>

**`waveAttention`** · `src/wave/wave-record.ts:68` · constant · ×1 files · ×1 uses

```ts
export const waveAttention
```

<a id="interface-waveSpentUntil"></a>

**`waveSpentUntil`** · `src/wave/wave-record.ts:282-284` · function · ×1 files · ×1 uses

```ts
export function waveSpentUntil(fold: WaveFold, interrupted: boolean, now: string): Spent<WaveStage>["ms"]
```

The wave's wall time by stage until `now`: the open span counts for its stage, for `blocked` when its runner died, for none once final.

<a id="interface-StageFacts"></a>

**`StageFacts`** · `src/wave/wave-record.ts:49` · type · ×0 files · ×0 uses

```ts
export type StageFacts
```

What the active stages are judged on: the stored stage, its tasks' states, whether its scouts and its orchestrator work for it.

<a id="interface-TaskHandoff"></a>

**`TaskHandoff`** · `src/wave/wave-record.ts:502` · type · ×0 files · ×0 uses

```ts
export type TaskHandoff
```

A wave task's handoff (contract coder-handoffs): null when its report holds none and it is not `done`, or it is cancelled or not started.
