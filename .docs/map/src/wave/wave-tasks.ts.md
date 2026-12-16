# `src/wave/wave-tasks.ts`

Pure task scheduling of a wave (what may start, is stranded, unreachable or stuck) and task-spec validation.

Pure: reads nothing from disk. From the fold and task states it computes the wave task state, startable keys (stack of `after` tasks has passed review), stacks, stranded, unreachable and stuck keys, review readiness and all-cancelled. Also validates task specs (key, conventional title, body, `after`, tier, role, files), the task graph (no cycle, no unknown name) and file overlaps between parallel tasks.

Consumes:
- wave-record fold types
- task/state, commitmsg, task-shape (checkTaskBody)
- base/settings WAVE_TIERS

Provides:
- waveTaskState, startsTasks, startableKeys, passedReview, stackOf, strandedKeys, unreachableKeys, stuckKeys, readyForReview, allCancelled
- validateTaskSpecs, checkTaskGraph, checkFileOverlaps, TaskStates

Invariants:
- A task starts only when everything in its `after` stack that is not `done` has passed its review (`merging`/`reviewing` with an approved last review)
- A task's model must be a tier from WAVE_TIERS, never a concrete model
- Tasks with overlapping `files` (a trailing `/` is a directory) must wait on each other through `after`; one refusal names every overlapping pair
- Stuck: some task can never start, none can start, and no started task is active

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/commitmsg.ts`](../task/commitmsg.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)

## Imported by

- [`src/wave/review-each.ts`](review-each.ts.md)
- [`src/wave/wave-build.ts`](wave-build.ts.md)
- [`src/wave/wave-declare.ts`](wave-declare.ts.md)
- [`src/wave/wave-fixes.ts`](wave-fixes.ts.md)
- [`src/wave/wave-task-start.ts`](wave-task-start.ts.md)
- [`src/wave/wave-update.ts`](wave-update.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`TaskStates`](#interface-TaskStates) | type | ×5 | ×10 | Task states by wave task key; a key missing or null means no state is known yet. | `src/wave/wave-tasks.ts:18` |
| [`stackOf`](#interface-stackOf) | function | ×4 | ×4 | The stack of the task `key`: the tasks it reaches through `after`, transitively, that are not `done`, predecessors… | `src/wave/wave-tasks.ts:51-67` |
| [`waveTaskState`](#interface-waveTaskState) | function | ×3 | ×6 | A wave task's state: `pending` before it started (`cancelled` when dropped), `running` once started but before its… | `src/wave/wave-tasks.ts:21-24` |
| [`startsTasks`](#interface-startsTasks) | constant | ×2 | ×2 | Whether the wave starts its tasks now: building, or orchestrating (the orchestrator's tasks start while it writes the… | `src/wave/wave-tasks.ts:27` |
| [`stuckKeys`](#interface-stuckKeys) | function | ×2 | ×2 | The keys of the tasks that can never start while nothing else can move the wave: no task can start and no started task… | `src/wave/wave-tasks.ts:110-119` |
| [`validateTaskSpecs`](#interface-validateTaskSpecs) | function | ×2 | ×4 | Checks task specs a wave adds against the keys it has: an object each, unique key of `[A-Za-z0-9._-]+`, non-empty… | `src/wave/wave-tasks.ts:139-167` |
| [`allCancelled`](#interface-allCancelled) | function | ×1 | ×1 | The wave has tasks and every one of them is `cancelled`. | `src/wave/wave-tasks.ts:128-130` |
| [`checkFileOverlaps`](#interface-checkFileOverlaps) | function | ×1 | ×2 | Refuses tasks that may change the same file in parallel: two tasks of `tasks` (the whole wave) with overlapping `files`… | `src/wave/wave-tasks.ts:185-199` |
| [`checkTaskGraph`](#interface-checkTaskGraph) | function | ×1 | ×1 | Checks that the wave's tasks wait only for other tasks of the wave and not in a cycle; a cycle is named from the first… | `src/wave/wave-tasks.ts:205-220` |
| [`passedReview`](#interface-passedReview) | function | ×1 | ×1 | The approved review of a task that passed its review: `merging` or `reviewing`, its last review approved; else null. | `src/wave/wave-tasks.ts:40-45` |
| [`readyForReview`](#interface-readyForReview) | function | ×1 | ×1 | Every task, started or pending, is `done` or `cancelled`, and at least one is `done`. | `src/wave/wave-tasks.ts:122-125` |
| [`startableKeys`](#interface-startableKeys) | function | ×1 | ×1 | The keys of tasks not yet started (nor dropped) whose stack has passed its review, in declaration order. | `src/wave/wave-tasks.ts:30-37` |
| [`strandedKeys`](#interface-strandedKeys) | function | ×1 | ×1 | The started tasks, neither `done` nor `cancelled`, whose stack holds a `cancelled` task or a key no task has; in… | `src/wave/wave-tasks.ts:70-83` |
| [`unreachableKeys`](#interface-unreachableKeys) | function | ×1 | ×1 | The keys of tasks not yet started (nor dropped) that never can: an `after` task, directly or through others, is… | `src/wave/wave-tasks.ts:89-103` |

<a id="interface-TaskStates"></a>

**`TaskStates`** · `src/wave/wave-tasks.ts:18` · type · ×5 files · ×10 uses

```ts
export type TaskStates
```

Task states by wave task key; a key missing or null means no state is known yet.

<a id="interface-stackOf"></a>

**`stackOf`** · `src/wave/wave-tasks.ts:51-67` · function · ×4 files · ×4 uses

```ts
export function stackOf(fold: WaveFold, key: string, states: TaskStates): string[]
```

The stack of the task `key`: the tasks it reaches through `after`, transitively, that are not `done`, predecessors
first. The walk stops at a `done` task; a key no task has is part of the stack. A cycle (hand-edited log) ends the walk.

<a id="interface-waveTaskState"></a>

**`waveTaskState`** · `src/wave/wave-tasks.ts:21-24` · function · ×3 files · ×6 uses

```ts
export function waveTaskState(task: FoldedTask, states: TaskStates): State | "pending"
```

A wave task's state: `pending` before it started (`cancelled` when dropped), `running` once started but before its first state.

<a id="interface-startsTasks"></a>

**`startsTasks`** · `src/wave/wave-tasks.ts:27` · constant · ×2 files · ×2 uses

```ts
export const startsTasks
```

Whether the wave starts its tasks now: building, or orchestrating (the orchestrator's tasks start while it writes the next).

<a id="interface-stuckKeys"></a>

**`stuckKeys`** · `src/wave/wave-tasks.ts:110-119` · function · ×2 files · ×2 uses

```ts
export function stuckKeys(fold: WaveFold, states: TaskStates): string[]
```

The keys of the tasks that can never start while nothing else can move the wave: no task can start and no started
task is active (every one rests). Empty otherwise. A `building` wave with such keys waits for the supervisor
(`waves.cancel`, or `waves.add`, which drops them): it needs attention and its runner rests.

<a id="interface-validateTaskSpecs"></a>

**`validateTaskSpecs`** · `src/wave/wave-tasks.ts:139-167` · function · ×2 files · ×4 uses

```ts
export function validateTaskSpecs(raw: unknown, existing: readonly { key: string; after?: readonly string[] }[] = []): WaveTaskEntry[]
```

Checks task specs a wave adds against the keys it has: an object each, unique key of `[A-Za-z0-9._-]+`, non-empty
title, a body (`checkTaskBody`), `after` naming keys of the wave (existing or added), no cycle, `model` one of `WAVE_TIERS` when
given (never a concrete model: the wave's settings name those). Gives each a new task id. Throws a `FactoryError` `invalid`.

<a id="interface-allCancelled"></a>

**`allCancelled`** · `src/wave/wave-tasks.ts:128-130` · function · ×1 files · ×1 uses

```ts
export function allCancelled(fold: WaveFold, states: TaskStates): boolean
```

The wave has tasks and every one of them is `cancelled`.

<a id="interface-checkFileOverlaps"></a>

**`checkFileOverlaps`** · `src/wave/wave-tasks.ts:185-199` · function · ×1 files · ×2 uses

```ts
export function checkFileOverlaps(tasks: readonly FilesTask[]): void
```

Refuses tasks that may change the same file in parallel: two tasks of `tasks` (the whole wave) with overlapping
`files` where neither waits for the other through `after`; names every such pair. Throws a `FactoryError` `refused`.

<a id="interface-checkTaskGraph"></a>

**`checkTaskGraph`** · `src/wave/wave-tasks.ts:205-220` · function · ×1 files · ×1 uses

```ts
export function checkTaskGraph(tasks: readonly { key: string; after?: readonly string[] }[]): void
```

Checks that the wave's tasks wait only for other tasks of the wave and not in a cycle; a cycle is named from the
first of `tasks` in it. Throws a `FactoryError` `invalid`.

<a id="interface-passedReview"></a>

**`passedReview`** · `src/wave/wave-tasks.ts:40-45` · function · ×1 files · ×1 uses

```ts
export function passedReview(fold: WaveFold, task: FoldedTask, states: TaskStates): WaveTaskReview | null
```

The approved review of a task that passed its review: `merging` or `reviewing`, its last review approved; else null.

<a id="interface-readyForReview"></a>

**`readyForReview`** · `src/wave/wave-tasks.ts:122-125` · function · ×1 files · ×1 uses

```ts
export function readyForReview(fold: WaveFold, states: TaskStates): boolean
```

Every task, started or pending, is `done` or `cancelled`, and at least one is `done`.

<a id="interface-startableKeys"></a>

**`startableKeys`** · `src/wave/wave-tasks.ts:30-37` · function · ×1 files · ×1 uses

```ts
export function startableKeys(fold: WaveFold, states: TaskStates): string[]
```

The keys of tasks not yet started (nor dropped) whose stack has passed its review, in declaration order.

<a id="interface-strandedKeys"></a>

**`strandedKeys`** · `src/wave/wave-tasks.ts:70-83` · function · ×1 files · ×1 uses

```ts
export function strandedKeys(fold: WaveFold, states: TaskStates): string[]
```

The started tasks, neither `done` nor `cancelled`, whose stack holds a `cancelled` task or a key no task has; in declaration order.

<a id="interface-unreachableKeys"></a>

**`unreachableKeys`** · `src/wave/wave-tasks.ts:89-103` · function · ×1 files · ×1 uses

```ts
export function unreachableKeys(fold: WaveFold, states: TaskStates): string[]
```

The keys of tasks not yet started (nor dropped) that never can: an `after` task, directly or through others, is
`cancelled`.
