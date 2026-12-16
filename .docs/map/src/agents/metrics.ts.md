# `src/agents/metrics.ts`

The one home of cost, time and count derivations over agent runs and task facts (contract `metrics`).

Defines what a model call is in a Pi session file (assistant message with usage, or `usage` entry kind cache_warm; `factory-review` entries are not calls), sessionUsage, and every derivation views read: sumKnown, runsUsage, cost, unknownRuns, byType, taskCount/taskUsage/taskCost, doneTasks/addDoneTasks, perTask over plan windows, waveTime. Also `known` and `fiveNumbers` (statistics helpers the insights sections share) and the shape of a final wave's kept record (`Kept`), which holds its runs, task facts and its table (contract agent-table).

Consumes:
- types from src/answers.ts (WaveTable for Kept.table, FiveNumbers)
- addUsage, isRecord, NO_USAGE, piUsage from src/base/util.ts

Provides:
- modelCall, callUsage, sessionUsage, sumKnown, runsUsage, cost, unknownRuns, byType, taskCount, taskUsage, taskCost, doneTasks, addDoneTasks, perTask, waveTime
- known (drops nulls), fiveNumbers (min, linearly interpolated quartiles, max; null for none)
- TaskFact, Kept (runs, tasks, began, ended, table), TypeTotals, DoneTasks, PlanTasks, WaveSpans types

Invariants:
- No other module adds costs, times or counts; the table's modules (session-figures.ts, wave-flow.ts, wave/role-figures.ts, wave/wave-table.ts) read AgentRun costs, never add them
- A run of unknown usage is never summed as 0
- Kept.table is required: every kept event carries one
- Imports at run time only base/util.ts so runner-loaded modules (scouts.ts, cold-resumes.ts) may import it

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/agents/scouts.ts`](scouts.ts.md)
- [`src/agents/session-figures.ts`](session-figures.ts.md)
- [`src/plan/brainstorm-graph.ts`](../plan/brainstorm-graph.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/stats/cold-resumes.ts`](../stats/cold-resumes.ts.md)
- [`src/stats/insights-roles.ts`](../stats/insights-roles.ts.md)
- [`src/stats/insights-specs.ts`](../stats/insights-specs.ts.md)
- [`src/stats/insights.ts`](../stats/insights.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/views/plan-answer.ts`](../views/plan-answer.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/views/task-detail.ts`](../views/task-detail.ts.md)
- [`src/views/view-rows.ts`](../views/view-rows.ts.md)
- [`src/wave/orchestrator-session.ts`](../wave/orchestrator-session.ts.md)
- [`src/wave/wave-kept.ts`](../wave/wave-kept.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`sumKnown`](#interface-sumKnown) | function | ×8 | ×16 | The sum of the known values; null when none is known. | `src/agents/metrics.ts:62-65` |
| [`cost`](#interface-cost) | function | ×6 | ×16 | The runs' known costs summed; null when none is known. A run of unknown usage is never summed as 0: `unknownRuns` names… | `src/agents/metrics.ts:78-80` |
| [`callUsage`](#interface-callUsage) | function | ×4 | ×4 | The usage of the model call `entry` holds, null for any other entry. | `src/agents/metrics.ts:31-33` |
| [`runsUsage`](#interface-runsUsage) | function | ×4 | ×5 | The known usages summed; null when none is known. | `src/agents/metrics.ts:73-75` |
| [`unknownRuns`](#interface-unknownRuns) | function | ×4 | ×4 | The runs whose usage is unknown, named. | `src/agents/metrics.ts:83-85` |
| [`Kept`](#interface-Kept) | interface | ×2 | ×4 | A final wave's kept record: its runs and task facts, not sums, and its table. `began`: its start event, else its… | `src/agents/metrics.ts:50-56` |
| [`fiveNumbers`](#interface-fiveNumbers) | function | ×2 | ×8 | Min, quartiles and max of `values`, quartiles interpolated at (n − 1) × p of the sorted values; null for none. | `src/agents/metrics.ts:174-184` |
| [`known`](#interface-known) | function | ×2 | ×7 |  | `src/agents/metrics.ts:169-171` |
| [`modelCall`](#interface-modelCall) | function | ×2 | ×4 | The record of the model call `entry` holds (its `usage`, `provider`, `model`): the message's or the `usage` entry's;… | `src/agents/metrics.ts:23-28` |
| [`taskCost`](#interface-taskCost) | function | ×2 | ×2 |  | `src/agents/metrics.ts:108-110` |
| [`taskCount`](#interface-taskCount) | function | ×2 | ×3 | Done tasks, and every task but the cancelled ones: the one rule for a look and a kept record alike. | `src/agents/metrics.ts:99-101` |
| [`DoneTasks`](#interface-DoneTasks) | type | ×1 | ×4 | Done tasks summed: how many, their own cost (dollars) and time (ms); a sum with an unknown member is null. | `src/agents/metrics.ts:113` |
| [`PlanTasks`](#interface-PlanTasks) | type | ×1 | ×1 | A plan as `perTask` reads it: its done tasks, its whole cost (dollars) and its duration (ms). | `src/agents/metrics.ts:127` |
| [`TaskFact`](#interface-TaskFact) | interface | ×1 | ×1 | A task's fact: `time` from its first state to done (or to its last state), all states, ms; `pending`: never started. | `src/agents/metrics.ts:41-47` |
| [`addDoneTasks`](#interface-addDoneTasks) | function | ×1 | ×1 | Several waves' done tasks as one. | `src/agents/metrics.ts:122-124` |
| [`byType`](#interface-byType) | function | ×1 | ×1 | The runs by type, in the order of each type's first run. | `src/agents/metrics.ts:88-96` |
| [`doneTasks`](#interface-doneTasks) | function | ×1 | ×2 | The done ones of `tasks`, summed. | `src/agents/metrics.ts:116-119` |
| [`perTask`](#interface-perTask) | function | ×1 | ×1 | `plans`: newest first. | `src/agents/metrics.ts:130-143` |
| [`sessionUsage`](#interface-sessionUsage) | function | ×1 | ×1 | The usage of every model call among a session file's entries; zero without one. | `src/agents/metrics.ts:36-38` |
| [`taskUsage`](#interface-taskUsage) | function | ×1 | ×1 | A task's whole usage: its own run and its scouts' (the runs of its id) and its review records (contract review-records). | `src/agents/metrics.ts:104-106` |
| [`waveTime`](#interface-waveTime) | function | ×1 | ×1 | Where the wave's wall time went. `tasks`: each started task's time by state (`spentUntil`). The wave's `reviewing` and… | `src/agents/metrics.ts:152-167` |
| [`TypeTotals`](#interface-TypeTotals) | type | ×0 | ×0 | Per agent type: how many, their cost (dollars) and time (ms), each summed as `sumKnown`. | `src/agents/metrics.ts:59` |
| [`WaveSpans`](#interface-WaveSpans) | type | ×0 | ×0 | A wave as `waveTime` reads it: its time by stage (`waveSpentUntil`), its gate runs and its reviews. | `src/agents/metrics.ts:146` |

<a id="interface-sumKnown"></a>

**`sumKnown`** · `src/agents/metrics.ts:62-65` · function · ×8 files · ×16 uses

```ts
export function sumKnown(values: readonly (number | null)[]): number | null
```

The sum of the known values; null when none is known.

<a id="interface-cost"></a>

**`cost`** · `src/agents/metrics.ts:78-80` · function · ×6 files · ×16 uses

```ts
export function cost(runs: readonly Pick<AgentRun, "usage">[]): number | null
```

The runs' known costs summed; null when none is known. A run of unknown usage is never summed as 0: `unknownRuns` names it.

<a id="interface-callUsage"></a>

**`callUsage`** · `src/agents/metrics.ts:31-33` · function · ×4 files · ×4 uses

```ts
export function callUsage(entry: Entry): Usage | null
```

The usage of the model call `entry` holds, null for any other entry.

<a id="interface-runsUsage"></a>

**`runsUsage`** · `src/agents/metrics.ts:73-75` · function · ×4 files · ×5 uses

```ts
export function runsUsage(runs: readonly { usage: Usage | null }[]): Usage | null
```

The known usages summed; null when none is known.

<a id="interface-unknownRuns"></a>

**`unknownRuns`** · `src/agents/metrics.ts:83-85` · function · ×4 files · ×4 uses

```ts
export function unknownRuns(runs: readonly Pick<AgentRun, "id" | "usage">[]): Unknown[]
```

The runs whose usage is unknown, named.

<a id="interface-Kept"></a>

**`Kept`** · `src/agents/metrics.ts:50-56` · interface · ×2 files · ×4 uses

```ts
export interface Kept
```

A final wave's kept record: its runs and task facts, not sums, and its table. `began`: its start event, else its declaration; `ended`: its final stage.

<a id="interface-fiveNumbers"></a>

**`fiveNumbers`** · `src/agents/metrics.ts:174-184` · function · ×2 files · ×8 uses

```ts
export function fiveNumbers(values: readonly number[]): FiveNumbers | null
```

Min, quartiles and max of `values`, quartiles interpolated at (n − 1) × p of the sorted values; null for none.

<a id="interface-known"></a>

**`known`** · `src/agents/metrics.ts:169-171` · function · ×2 files · ×7 uses

```ts
export function known(values: readonly (number | null)[]): number[]
```

<a id="interface-modelCall"></a>

**`modelCall`** · `src/agents/metrics.ts:23-28` · function · ×2 files · ×4 uses

```ts
export function modelCall(entry: Entry): Entry | null
```

The record of the model call `entry` holds (its `usage`, `provider`, `model`): the message's or the `usage` entry's; null for any other entry.

<a id="interface-taskCost"></a>

**`taskCost`** · `src/agents/metrics.ts:108-110` · function · ×2 files · ×2 uses

```ts
export function taskCost(runs: readonly Pick<AgentRun, "task" | "usage">[], reviews: readonly { usage: Usage | null }[], taskId: string): number | null
```

<a id="interface-taskCount"></a>

**`taskCount`** · `src/agents/metrics.ts:99-101` · function · ×2 files · ×3 uses

```ts
export function taskCount(tasks: readonly { state: State | "pending" }[]): { done: number; total: number }
```

Done tasks, and every task but the cancelled ones: the one rule for a look and a kept record alike.

<a id="interface-DoneTasks"></a>

**`DoneTasks`** · `src/agents/metrics.ts:113` · type · ×1 files · ×4 uses

```ts
export type DoneTasks
```

Done tasks summed: how many, their own cost (dollars) and time (ms); a sum with an unknown member is null.

<a id="interface-PlanTasks"></a>

**`PlanTasks`** · `src/agents/metrics.ts:127` · type · ×1 files · ×1 uses

```ts
export type PlanTasks
```

A plan as `perTask` reads it: its done tasks, its whole cost (dollars) and its duration (ms).

<a id="interface-TaskFact"></a>

**`TaskFact`** · `src/agents/metrics.ts:41-47` · interface · ×1 files · ×1 uses

```ts
export interface TaskFact
```

A task's fact: `time` from its first state to done (or to its last state), all states, ms; `pending`: never started.

<a id="interface-addDoneTasks"></a>

**`addDoneTasks`** · `src/agents/metrics.ts:122-124` · function · ×1 files · ×1 uses

```ts
export function addDoneTasks(parts: readonly DoneTasks[]): DoneTasks
```

Several waves' done tasks as one.

<a id="interface-byType"></a>

**`byType`** · `src/agents/metrics.ts:88-96` · function · ×1 files · ×1 uses

```ts
export function byType(runs: readonly Pick<AgentRun, "type" | "usage" | "time">[]): TypeTotals
```

The runs by type, in the order of each type's first run.

<a id="interface-doneTasks"></a>

**`doneTasks`** · `src/agents/metrics.ts:116-119` · function · ×1 files · ×2 uses

```ts
export function doneTasks(tasks: readonly { state: State | "pending"; cost: number | null; time: number | null }[]): DoneTasks
```

The done ones of `tasks`, summed.

<a id="interface-perTask"></a>

**`perTask`** · `src/agents/metrics.ts:130-143` · function · ×1 files · ×1 uses

```ts
export function perTask(plans: readonly PlanTasks[], window: Window): PerTask
```

`plans`: newest first.

<a id="interface-sessionUsage"></a>

**`sessionUsage`** · `src/agents/metrics.ts:36-38` · function · ×1 files · ×1 uses

```ts
export function sessionUsage(entries: readonly Entry[]): Usage
```

The usage of every model call among a session file's entries; zero without one.

<a id="interface-taskUsage"></a>

**`taskUsage`** · `src/agents/metrics.ts:104-106` · function · ×1 files · ×1 uses

```ts
export function taskUsage(runs: readonly Pick<AgentRun, "task" | "usage">[], reviews: readonly { usage: Usage | null }[], taskId: string): Usage | null
```

A task's whole usage: its own run and its scouts' (the runs of its id) and its review records (contract review-records).

<a id="interface-waveTime"></a>

**`waveTime`** · `src/agents/metrics.ts:152-167` · function · ×1 files · ×1 uses

```ts
export function waveTime(wave: WaveSpans, tasks: readonly Partial<Record<State | "gates", number>>[]): WaveTime
```

Where the wave's wall time went. `tasks`: each started task's time by state (`spentUntil`). The wave's
`reviewing` and `merging` time not spent in its gates or reviews is its rebase and landing (`merge`); `queued` counts nowhere.

<a id="interface-TypeTotals"></a>

**`TypeTotals`** · `src/agents/metrics.ts:59` · type · ×0 files · ×0 uses

```ts
export type TypeTotals
```

Per agent type: how many, their cost (dollars) and time (ms), each summed as `sumKnown`.

<a id="interface-WaveSpans"></a>

**`WaveSpans`** · `src/agents/metrics.ts:146` · type · ×0 files · ×0 uses

```ts
export type WaveSpans
```

A wave as `waveTime` reads it: its time by stage (`waveSpentUntil`), its gate runs and its reviews.
