# `src/wave/wave-views.ts`

The wave as clients see it: lookWave, task views, agent rows, rest/attention checks and allowed actions.

`lookWave` builds a `WaveView` plus its log, orchestrator, agent rows and runs from the fold, the tasks' looks, runner liveness, the queue look and scouts. `agentRow` is the one row builder for every agent. Also `waveTaskViews` (reads task records once per listing via `ListingReads`), `taskWave`/`taskView`, `wavesAfter`, `removalBlockers`, and the `waveLookRests`/`waveNeedsAttention` checks the runner, plugin and notifier ask. Imports nothing above wave/.

Consumes:
- wave-store, wave-record (openOrchestratorQuestionIndex among others), wave-tasks, wave-queue (afterLook, queueStalled)
- task/task-views (taskLook, readScouts, sessionSummary, taskLastFacts, scoutLastFacts), task/reviewer lastReviewerWrite
- agents/agent-runs, agents/metrics, orchestrator-session readWaveOrchestrator
- pool/pi-slots, pool/test-slots

Provides:
- lookWave, WaveLook, waveTaskViews, taskView, taskWave, wavesAfter, removalBlockers
- waveLookRests, waveNeedsAttention, agentRow, sessionPart, coderRow, scoutAgentRow, byStarted, RunPlace
- WaveView.ask and WaveView.tasks[].ask (contract decision-ask)
- WaveLook.taskLooks (started tasks' looks by key) and WaveLook.lastFacts (last recorded fact per agent handle), internal only

Invariants:
- Runner liveness is read before the log: a runner writes its last stage before exiting, so a dead runner's log is its last
- A poke's lock held before the runner exists counts as held (starting, not interrupted)
- A started task whose record is gone counts as `cancelled` and its run has unknown usage
- `actions` (waves.add/retry/cancel/remove) are computed here as the single list clients read
- A queued wave that can still start does not rest
- Last facts: orchestrator's last turn write, reviewer's latest review pass, each scout's end, each task's (coder's last state entry)
- WaveLook.began is null while the wave has not started; ended is set once its stage is final
- WaveView.ask comes from the open orchestrator note (openOrchestratorQuestionIndex): its text, its event time, its stored `ask` or null; never parsed from text
- A task row's ask is its TaskView.ask; null for a pending or missing task

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/pool/test-slots.ts`](../pool/test-slots.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/orchestrator-session.ts`](orchestrator-session.ts.md)
- [`src/wave/wave-queue.ts`](wave-queue.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-tasks.ts`](wave-tasks.ts.md)

## Imported by

- [`scripts/backfill-wave-tables.ts`](../../scripts/backfill-wave-tables.ts.md)
- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/plan/target-sync.ts`](../plan/target-sync.ts.md)
- [`src/stats/insights.ts`](../stats/insights.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/views/brainstorm-answer.ts`](../views/brainstorm-answer.ts.md)
- [`src/views/plan-answer.ts`](../views/plan-answer.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/views/view-rows.ts`](../views/view-rows.ts.md)
- [`src/views/wave-answers.ts`](../views/wave-answers.ts.md)
- [`src/wave/wave-build.ts`](wave-build.ts.md)
- [`src/wave/wave-cancel.ts`](wave-cancel.ts.md)
- [`src/wave/wave-declare.ts`](wave-declare.ts.md)
- [`src/wave/wave-kept.ts`](wave-kept.ts.md)
- [`src/wave/wave-message.ts`](wave-message.ts.md)
- [`src/wave/wave-queue.ts`](wave-queue.ts.md)
- [`src/wave/wave-remove.ts`](wave-remove.ts.md)
- [`src/wave/wave-retry.ts`](wave-retry.ts.md)
- [`src/wave/wave-review.ts`](wave-review.ts.md)
- [`src/wave/wave-table.ts`](wave-table.ts.md)
- [`src/wave/wave-task-start.ts`](wave-task-start.ts.md)
- [`src/wave/wave-task-steps.ts`](wave-task-steps.ts.md)
- [`src/wave/wave-update.ts`](wave-update.ts.md)
- [`src/wave/wave-wait.ts`](wave-wait.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`lookWave`](#interface-lookWave) | function | ×18 | ×27 | The wave `id` as clients see it: its fold, its tasks' states and usage, whether its runner lives, its agents and runs.… | `src/wave/wave-views.ts:156-216` |
| [`waveTaskViews`](#interface-waveTaskViews) | function | ×10 | ×12 | The looks of the wave's started tasks by key (`taskLook`), with their views and wall time by state as maps of their… | `src/wave/wave-views.ts:57-81` |
| [`taskView`](#interface-taskView) | function | ×9 | ×20 |  | `src/wave/wave-views.ts:42-44` |
| [`WaveLook`](#interface-WaveLook) | type | ×6 | ×8 | A wave's view and the log it was folded from (a notice keys on it), its agents, when it left the queue and when it… | `src/wave/wave-views.ts:120` |
| [`taskWave`](#interface-taskWave) | function | ×3 | ×3 | What the task's view reads of its wave (`TaskWave`): null outside one, `removed` when its wave is gone. `known`: the… | `src/wave/wave-views.ts:30-40` |
| [`ListingReads`](#interface-ListingReads) | type | ×2 | ×2 | What a listing reads once for all its waves: every task record by id. | `src/wave/wave-views.ts:50` |
| [`byStarted`](#interface-byStarted) | function | ×2 | ×2 |  | `src/wave/wave-views.ts:148-150` |
| [`scoutAgentRow`](#interface-scoutAgentRow) | function | ×2 | ×3 |  | `src/wave/wave-views.ts:291-297` |
| [`waveNeedsAttention`](#interface-waveNeedsAttention) | function | ×2 | ×2 | It waits for the supervisor (invariant 8): resting `blocked` or interrupted, or stuck (building, whether or not its… | `src/wave/wave-views.ts:109-111` |
| [`wavesAfter`](#interface-wavesAfter) | function | ×2 | ×2 | The waves among `files` not final that name the wave `id` in `after`, started or not: a merge or a passed review pokes… | `src/wave/wave-views.ts:87-89` |
| [`RunPlace`](#interface-RunPlace) | type | ×1 | ×2 | Where a run belongs (contract wave-metrics-specification-39/runs). | `src/wave/wave-views.ts:141` |
| [`agentRow`](#interface-agentRow) | function | ×1 | ×1 | The one row builder of every agent, its run (`AgentRun`, contract `metrics`) included: `handle` (`&lt;type>:&lt;id>`, the… | `src/wave/wave-views.ts:131-135` |
| [`coderRow`](#interface-coderRow) | function | ×1 | ×1 | A started task's agent (coder or documenter), named by its key: its own usage and its time in state `running`. | `src/wave/wave-views.ts:285-289` |
| [`removalBlockers`](#interface-removalBlockers) | function | ×1 | ×1 | The waves after `fold` that keep it from being removed: those not started, and every one while it is not merged. | `src/wave/wave-views.ts:92-94` |
| [`sessionPart`](#interface-sessionPart) | constant | ×1 | ×1 | What a row takes from a session file it has: its own calls, a session without a call has zero usage. | `src/wave/wave-views.ts:138` |
| [`waveLookRests`](#interface-waveLookRests) | function | ×1 | ×1 | No runner lives and nothing moves the wave on by itself: its stage is a resting one, it is interrupted, or it is stuck… | `src/wave/wave-views.ts:101-103` |

<a id="interface-lookWave"></a>

**`lookWave`** · `src/wave/wave-views.ts:156-216` · function · ×18 files · ×27 uses

```ts
export async function lookWave(id: string, all?: readonly WaveFile[], read: ListingReads = {}): Promise<WaveLook>
```

The wave `id` as clients see it: its fold, its tasks' states and usage, whether its runner lives, its agents and
runs. `all`: every wave, read already (else they are read); `read`: a listing's shared reads.

<a id="interface-waveTaskViews"></a>

**`waveTaskViews`** · `src/wave/wave-views.ts:57-81` · function · ×10 files · ×12 uses

```ts
export async function waveTaskViews(
  fold: WaveFold,
  read: ListingReads = {},
): Promise<{ states: TaskStates; looks: Map<string, TaskLook>; views: Map<string, TaskView>; spents: Map<string, Spent<State | "gates">["ms"]>; missing: WaveFold["tasks"] }>
```

The looks of the wave's started tasks by key (`taskLook`), with their views and wall time by state as maps of their
own. A started task whose record is gone (removed) counts as `cancelled`, it never finishes, and is listed in
`missing`: its agent's usage is unknown.

<a id="interface-taskView"></a>

**`taskView`** · `src/wave/wave-views.ts:42-44` · function · ×9 files · ×20 uses

```ts
export async function taskView(record: TaskRecord): Promise<TaskView>
```

<a id="interface-WaveLook"></a>

**`WaveLook`** · `src/wave/wave-views.ts:120` · type · ×6 files · ×8 uses

```ts
export type WaveLook
```

A wave's view and the log it was folded from (a notice keys on it), its agents, when it left the queue and when it
reached its final stage. `orchestrator`: its session read once for the look, null before its first turn. `runs`: its
agents' runs and the unknown runs of tasks whose record is gone; `unknown`: the runs of unknown usage. `taskLooks`:
its started tasks' looks by key. `lastFacts`: the time of the last fact its records hold of each agent's run, by
handle (`waveLastFacts`); an agent without one is absent.

<a id="interface-taskWave"></a>

**`taskWave`** · `src/wave/wave-views.ts:30-40` · function · ×3 files · ×3 uses

```ts
export async function taskWave(record: TaskRecord, known?: WaveFold): Promise<TaskWave>
```

What the task's view reads of its wave (`TaskWave`): null outside one, `removed` when its wave is gone. `known`: the
fold the caller read already (`waveTaskViews`).

<a id="interface-ListingReads"></a>

**`ListingReads`** · `src/wave/wave-views.ts:50` · type · ×2 files · ×2 uses

```ts
export type ListingReads
```

What a listing reads once for all its waves: every task record by id.

<a id="interface-byStarted"></a>

**`byStarted`** · `src/wave/wave-views.ts:148-150` · function · ×2 files · ×2 uses

```ts
export function byStarted<Row extends AgentRow>(rows: Row[]): Row[]
```

<a id="interface-scoutAgentRow"></a>

**`scoutAgentRow`** · `src/wave/wave-views.ts:291-297` · function · ×2 files · ×3 uses

```ts
export function scoutAgentRow({ view, usage, context, firstTurn, sessionIds }: ScoutRead, place: RunPlace, tag: string | null): AgentRow
```

<a id="interface-waveNeedsAttention"></a>

**`waveNeedsAttention`** · `src/wave/wave-views.ts:109-111` · function · ×2 files · ×2 uses

```ts
export function waveNeedsAttention(look: { view: WaveView }): boolean
```

It waits for the supervisor (invariant 8): resting `blocked` or interrupted, or stuck
(building, whether or not its runner has rested yet, or queued after a cancelled wave).

<a id="interface-wavesAfter"></a>

**`wavesAfter`** · `src/wave/wave-views.ts:87-89` · function · ×2 files · ×2 uses

```ts
export function wavesAfter(id: string, files: readonly WaveFile[]): WaveFold[]
```

The waves among `files` not final that name the wave `id` in `after`, started or not: a merge or a passed review
pokes them, a cancel makes those not started never start, and the wave is not removed under them.

<a id="interface-RunPlace"></a>

**`RunPlace`** · `src/wave/wave-views.ts:141` · type · ×1 files · ×2 uses

```ts
export type RunPlace
```

Where a run belongs (contract wave-metrics-specification-39/runs).

<a id="interface-agentRow"></a>

**`agentRow`** · `src/wave/wave-views.ts:131-135` · function · ×1 files · ×1 uses

```ts
export function agentRow(handle: string, caller: CallerPart, sessions: SessionPart): AgentRow
```

The one row builder of every agent, its run (`AgentRun`, contract `metrics`) included: `handle` (`<type>:<id>`, the
handle of its agent records) names it and its type; `cacheHit` from its usage.

<a id="interface-coderRow"></a>

**`coderRow`** · `src/wave/wave-views.ts:285-289` · function · ×1 files · ×1 uses

```ts
export function coderRow(key: string, { view, ownUsage, firstTurnUsage, spent }: TaskLook, place: RunPlace, tag: string | null): AgentRow
```

A started task's agent (coder or documenter), named by its key: its own usage and its time in state `running`.

<a id="interface-removalBlockers"></a>

**`removalBlockers`** · `src/wave/wave-views.ts:92-94` · function · ×1 files · ×1 uses

```ts
export function removalBlockers(fold: WaveFold, files: readonly WaveFile[]): WaveFold[]
```

The waves after `fold` that keep it from being removed: those not started, and every one while it is not merged.

<a id="interface-sessionPart"></a>

**`sessionPart`** · `src/wave/wave-views.ts:138` · constant · ×1 files · ×1 uses

```ts
export const sessionPart
```

What a row takes from a session file it has: its own calls, a session without a call has zero usage.

<a id="interface-waveLookRests"></a>

**`waveLookRests`** · `src/wave/wave-views.ts:101-103` · function · ×1 files · ×1 uses

```ts
export function waveLookRests({ view }: { view: WaveView }): boolean
```

No runner lives and nothing moves the wave on by itself: its stage is a resting one, it is interrupted, or it is
stuck (`stuckKeys`: tasks that can never start and nothing else running, where its runner rests too; or queued after
a cancelled wave). A queued wave that can still start does not rest: a merge of the waves it waits for starts it.
