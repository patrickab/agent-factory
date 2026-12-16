# `src/wave/wave-wait.ts`

tasks.wait: polls watched tasks, waves and gate proofs until all rest, one needs attention, or the timeout passes.

`waitForTasks` re-reads a `Watched` source every 500 ms (so new tasks and waves of a tag count as they appear), builds views, and returns when everything rests, anything needs attention, or the deadline passes. `watchedIds`, `watchedWave`, `watchedTag` build the sources; ids are resolved once so a later ambiguous prefix does not end the wait.

Consumes:
- task/task-views (needsAttention, rests, tasksIn)
- wave-views lookWave/taskView/waveLookRests/waveNeedsAttention
- gates-prove proof views
- wave-store listWaves/readWave, wave-task-steps findTask

Provides:
- waitForTasks, WaitAnswer, watchedIds, watchedWave, watchedTag

Invariants:
- A cancelled task of a watched wave needs no attention: the wave answers for it
- A watched wave's task counts once the wave names it (record may exist earlier)
- A queued wave that can still start neither rests nor needs attention
- `proofs` appears in the answer only when proofs are watched
- An abort signal throws `failed`

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/gates-prove.ts`](gates-prove.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](wave-task-steps.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`waitForTasks`](#interface-waitForTasks) | function | ×1 | ×3 | Polls the watched tasks and waves until all rest, one needs attention, the deadline passes or nothing is watched. A… | `src/wave/wave-wait.ts:31-59` |
| [`watchedIds`](#interface-watchedIds) | function | ×1 | ×1 | The tasks and gate proofs `ids` name (an id no task has may be a proof's). | `src/wave/wave-wait.ts:62-74` |
| [`watchedTag`](#interface-watchedTag) | function | ×1 | ×1 | The tasks and waves under `tag`. | `src/wave/wave-wait.ts:82-84` |
| [`watchedWave`](#interface-watchedWave) | function | ×1 | ×1 | The wave `waveId` and its tasks. | `src/wave/wave-wait.ts:77-79` |
| [`WaitAnswer`](#interface-WaitAnswer) | type | ×0 | ×0 | `proofs` only when the wait watches gate proofs: the answer of every other wait is as before. | `src/wave/wave-wait.ts:25` |

<a id="interface-waitForTasks"></a>

**`waitForTasks`** · `src/wave/wave-wait.ts:31-59` · function · ×1 files · ×3 uses

```ts
export async function waitForTasks(watched: Watched, timeoutMs: number, signal: AbortSignal | undefined): Promise<WaitAnswer>
```

Polls the watched tasks and waves until all rest, one needs attention, the deadline passes or nothing is watched.
A cancelled task of a watched wave needs no attention: it left the wave, which goes on without it.

<a id="interface-watchedIds"></a>

**`watchedIds`** · `src/wave/wave-wait.ts:62-74` · function · ×1 files · ×1 uses

```ts
export async function watchedIds(ids: readonly string[]): Promise<Watched>
```

The tasks and gate proofs `ids` name (an id no task has may be a proof's).

<a id="interface-watchedTag"></a>

**`watchedTag`** · `src/wave/wave-wait.ts:82-84` · function · ×1 files · ×1 uses

```ts
export function watchedTag(tag: string): Watched
```

The tasks and waves under `tag`.

<a id="interface-watchedWave"></a>

**`watchedWave`** · `src/wave/wave-wait.ts:77-79` · function · ×1 files · ×1 uses

```ts
export function watchedWave(waveId: string): Watched
```

The wave `waveId` and its tasks.

<a id="interface-WaitAnswer"></a>

**`WaitAnswer`** · `src/wave/wave-wait.ts:25` · type · ×0 files · ×0 uses

```ts
export type WaitAnswer
```

`proofs` only when the wait watches gate proofs: the answer of every other wait is as before.
