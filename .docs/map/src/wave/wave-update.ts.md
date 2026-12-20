# `src/wave/wave-update.ts`

tasks.update, waves.update, a coder's handover and the runner's `launchSpec` claim.

Every change is an `update` event checked and appended under the wave's log lock. `updateTask`: names its task by id, or by wave and its key or id (findWaveTask); a pending task changes whole; a started task changes body only (sent to its coder as a diff of its rendering first, then stored) while the wave is orchestrating/building and the task not done/cancelled/merging. `updateWave`: title, request, goal (returns a started orchestrated wave to `orchestrating`), specifications, and `after` (re-queues a wave none of whose tasks started). `handOver` appends a coder's note to a pending task, messages a live one, or tells the supervisor for an ended one. `launchSpec` claims a pending task for launch by appending a `launch` event.

Consumes:
- wave-task-steps (findTask, findTaskOrPending, findWaveTask, messageTask)
- wave-queue resolveAfter, wave-declare specificationIds/WavePlanSteps
- contracts changesNote/contractChanges
- task/launch messageTask (deliver), task-shape checkTaskBody/taskMarkdown
- base/models requireModels, base/settings

Provides:
- updateTask, updateWave, handOver, launchSpec
- TaskUpdate, TaskUpdated, WaveUpdate types

Invariants:
- A started task's coder is told before the change is stored; every refusal comes before the message
- A task counts as started if the log says so, a record exists, or a live runner is launching it (read under the log lock)
- `after` of a wave can change only while none of its tasks started
- A goal cannot change on a wave declared with tasks, or one closed or reviewing
- launchSpec returns null if the task is no longer pending, the wave no longer builds or its `after` changed since the scheduler judged it

Facts:
- Marked DECISION GATE: task tier change checked against the wave's overrides

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/models.ts`](../base/models.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/commitmsg.ts`](../task/commitmsg.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/contracts.ts`](contracts.ts.md)
- [`src/wave/wave-declare.ts`](wave-declare.ts.md)
- [`src/wave/wave-queue.ts`](wave-queue.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](wave-task-steps.ts.md)
- [`src/wave/wave-tasks.ts`](wave-tasks.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/wave/wave-task-start.ts`](wave-task-start.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`handOver`](#interface-handOver) | function | ×2 | ×2 | A coder's handover (`factory_note`) from its task `fromTaskId` to the task `key` of the same wave: appended to its… | `src/wave/wave-update.ts:255-280` |
| [`updateWave`](#interface-updateWave) | function | ×2 | ×2 | `waves.update`: title, request, goal and `after` checked and appended under the log lock as one `update` event. | `src/wave/wave-update.ts:193-236` |
| [`launchSpec`](#interface-launchSpec) | function | ×1 | ×1 | The runner is about to launch the pending task `key`: records a `launch` event and resolves with its spec as folded… | `src/wave/wave-update.ts:34-45` |
| [`updateTask`](#interface-updateTask) | function | ×1 | ×1 | `tasks.update`: a pending task's change appended as one `update` event, a started task's body sent to its coder and… | `src/wave/wave-update.ts:72-132` |
| [`TaskUpdate`](#interface-TaskUpdate) | type | ×0 | ×0 | A task's change: the task by `id` or by `wave` and `key`, the fields that replace its own whole. | `src/wave/wave-update.ts:60` |
| [`TaskUpdated`](#interface-TaskUpdated) | interface | ×0 | ×0 | What `tasks.update` answers: `told` when a coder was sent the change, `request` the task's markdown after a body change. | `src/wave/wave-update.ts:63-69` |
| [`WaveUpdate`](#interface-WaveUpdate) | interface | ×0 | ×0 | A wave's change: `after` names waves by tag or id, `specifications` replaces the ids it serves. | `src/wave/wave-update.ts:183-190` |

<a id="interface-handOver"></a>

**`handOver`** · `src/wave/wave-update.ts:255-280` · function · ×2 files · ×2 uses

```ts
export async function handOver(waveId: string, fromTaskId: string, key: string, text: string): Promise<string>
```

A coder's handover (`factory_note`) from its task `fromTaskId` to the task `key` of the same wave: appended to its
`change` (a structured task) or `request` (a text task) while pending, sent as a message while it lives, told to the supervisor (a `note` event) once it ended.

<a id="interface-updateWave"></a>

**`updateWave`** · `src/wave/wave-update.ts:193-236` · function · ×2 files · ×2 uses

```ts
export async function updateWave(update: WaveUpdate, env: RunnerEnv | undefined, planSteps: Pick<WavePlanSteps, "requireSpecifications">): Promise<{ wave: WaveView; changed: boolean }>
```

`waves.update`: title, request, goal and `after` checked and appended under the log lock as one `update` event.

<a id="interface-launchSpec"></a>

**`launchSpec`** · `src/wave/wave-update.ts:34-45` · function · ×1 files · ×1 uses

```ts
export async function launchSpec(id: string, key: string, after: readonly string[]): Promise<FoldedTask | null>
```

The runner is about to launch the pending task `key`: records a `launch` event and resolves with its spec as folded
under the log lock (the latest update in), null when it is no longer pending, the wave no longer builds or its `after`
is no longer the one (`after`) the scheduler found done.

<a id="interface-updateTask"></a>

**`updateTask`** · `src/wave/wave-update.ts:72-132` · function · ×1 files · ×1 uses

```ts
export async function updateTask(update: TaskUpdate, env?: RunnerEnv): Promise<TaskUpdated>
```

`tasks.update`: a pending task's change appended as one `update` event, a started task's body sent to its coder and stored.

<a id="interface-TaskUpdate"></a>

**`TaskUpdate`** · `src/wave/wave-update.ts:60` · type · ×0 files · ×0 uses

```ts
export type TaskUpdate
```

A task's change: the task by `id` or by `wave` and `key`, the fields that replace its own whole.

<a id="interface-TaskUpdated"></a>

**`TaskUpdated`** · `src/wave/wave-update.ts:63-69` · interface · ×0 files · ×0 uses

```ts
export interface TaskUpdated
```

What `tasks.update` answers: `told` when a coder was sent the change, `request` the task's markdown after a body change.

<a id="interface-WaveUpdate"></a>

**`WaveUpdate`** · `src/wave/wave-update.ts:183-190` · interface · ×0 files · ×0 uses

```ts
export interface WaveUpdate
```

A wave's change: `after` names waves by tag or id, `specifications` replaces the ids it serves.
