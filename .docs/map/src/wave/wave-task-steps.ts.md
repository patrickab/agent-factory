# `src/wave/wave-task-steps.ts`

Checked steps of a task that touch its wave: lookup, lock, start, retry, cancel, remove, message.

The one task lookup (`findTask`, `findTaskOrPending`, `findWaveTask`, `namedTaskId`), the task lock wrapper `withTaskLock` (check before and under the lock), and the checked steps behind tasks.* actions. Each step throws the task's `refusal` for its action first. `messageTask` prefixes a sender's message with its sender line and tells a supervisor's message to an orchestrated wave's orchestrator; `queueMessage` keeps a message to a pending wave task in the wave's log until `startWaveTasks` delivers it. `cancelTask` stops a live runner before sending `/factory cancel`; `cancelPendingWaveTask` drops an unstarted wave task in the wave's log, unblocks tasks that waited for it and answers their keys. `startLoneTask` launches a task outside a wave after refusing open-wave branches.

Consumes:
- task/launch (launchTask, sendCommand, stopRunners, messageTask as deliverMessage)
- task/task-views refusal, task/task-steps droppedWork/sendToRestingTask
- wave-store (findWave, appendWaveEvents, pokeWave), wave-views (lookWave, taskView, taskWave)
- base/settings, models.requireModels, util.byId

Provides:
- findTask, findTaskOrPending, isPending, findWaveTask, namedTaskId, requireAction
- withTaskLock, cancelTask, cancelCheckedTask, cancelPendingWaveTask (PendingCancel: wave, key, waited keys)
- retryRestingTask, retryTask, messageTask (checked, optional sender), queueMessage (QueuedMessage), MessageSender, removeTask, pokeWaveOf
- startLoneTask, requireNoOpenWaveBranch

Invariants:
- Two Pi processes never share a session: cancel stops runners first
- A task outside a wave never targets an open wave's branch (invariant 13), re-checked once the branch exists
- A wave task's pending cancel is one compare-and-append, refused once it started or is launching
- Pokes of the wave after a task step are best effort
- A message with a sender reaches the task as `From the supervisor:` / `From your orchestrator:`, a newline, then the text unchanged; without a sender (the factory's own deliveries, e.g. handovers) the text goes bare
- A supervisor's message to a task of a wave with a goal is also appended as a wave `message` event (names the task's key, says delivered or queued), so untoldMessages tells the orchestrator; an orchestrator's message is not
- findWaveTask names a task of one wave only: key first, else id or unique id prefix; anything else is not_found
- queueMessage is refused for a final wave, a dropped task or one started meanwhile; a launch in flight still gets it

Facts:
- Marked DECISION GATE for the lone task's coder model
- namedTaskId: id alone passes as is; wave with key or id resolves through findWaveTask, which also finds a pending task

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/models.ts`](../base/models.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/session-inbox.ts`](../task/session-inbox.ts.md)
- [`src/task/task-steps.ts`](../task/task-steps.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/actions/namespaces.ts`](../actions/namespaces.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/wave/wave-build.ts`](wave-build.ts.md)
- [`src/wave/wave-cancel.ts`](wave-cancel.ts.md)
- [`src/wave/wave-declare.ts`](wave-declare.ts.md)
- [`src/wave/wave-remove.ts`](wave-remove.ts.md)
- [`src/wave/wave-retry.ts`](wave-retry.ts.md)
- [`src/wave/wave-update.ts`](wave-update.ts.md)
- [`src/wave/wave-wait.ts`](wave-wait.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`findTask`](#interface-findTask) | function | ×5 | ×10 | The task whose id is `id` or starts with it; a wave's pending task is refused. | `src/wave/wave-task-steps.ts:51-55` |
| [`cancelTask`](#interface-cancelTask) | function | ×3 | ×3 | Cancels a task (`tasks.cancel` after its state check): the runner holds the task lock until it exits, so stop it, then… | `src/wave/wave-task-steps.ts:138-153` |
| [`findTaskOrPending`](#interface-findTaskOrPending) | function | ×3 | ×4 | The task whose id is `id` or starts with it: its record, else the first such pending task of the waves. | `src/wave/wave-task-steps.ts:34-46` |
| [`isPending`](#interface-isPending) | constant | ×3 | ×4 |  | `src/wave/wave-task-steps.ts:48` |
| [`MessageSender`](#interface-MessageSender) | type | ×2 | ×2 | Who sent a task a message: the orchestrator through its `factory` tool, the supervisor through any other call. | `src/wave/wave-task-steps.ts:197` |
| [`messageTask`](#interface-messageTask) | function | ×2 | ×2 | `tasks.message`: the checks, then the text delivered (a resting task: through a new runner that takes the task lock; a… | `src/wave/wave-task-steps.ts:205-210` |
| [`TaskName`](#interface-TaskName) | interface | ×1 | ×1 | A task as an action names it: by `id`, or by `wave` and its `key` or `id` in that wave (an orchestrator's call). | `src/wave/wave-task-steps.ts:89-93` |
| [`cancelCheckedTask`](#interface-cancelCheckedTask) | function | ×1 | ×1 | `tasks.cancel` of a started task: its refusal, else cancelled. | `src/wave/wave-task-steps.ts:260-263` |
| [`cancelPendingWaveTask`](#interface-cancelPendingWaveTask) | function | ×1 | ×1 | Drops a wave's pending task in one compare-and-append: a `tasks` event with it `dropped`, and an `update` per task… | `src/wave/wave-task-steps.ts:69-86` |
| [`findWaveTask`](#interface-findWaveTask) | function | ×1 | ×1 | The task of `wave` whose key is `name`, else whose id is or starts with it; `not_found` when the wave has none. | `src/wave/wave-task-steps.ts:96-101` |
| [`namedTaskId`](#interface-namedTaskId) | function | ×1 | ×6 | The id of the task `name` names, exactly one way; a name its wave lacks is `not_found`. | `src/wave/wave-task-steps.ts:104-110` |
| [`queueMessage`](#interface-queueMessage) | function | ×1 | ×1 | `tasks.message` to a wave's pending task: an `update` event holding the message with its sender line, which… | `src/wave/wave-task-steps.ts:225-240` |
| [`removeTask`](#interface-removeTask) | function | ×1 | ×1 | `tasks.remove`: its branch and record deleted under the task lock; `dropped` what `force` dropped, or null. | `src/wave/wave-task-steps.ts:266-276` |
| [`retryRestingTask`](#interface-retryRestingTask) | function | ×1 | ×1 | `tasks.retry` but the poke of its wave: the checks (blocked, cancelled or interrupted, continuable), `/factory retry`… | `src/wave/wave-task-steps.ts:185-194` |
| [`retryTask`](#interface-retryTask) | function | ×1 | ×1 | `tasks.retry`: the checked retry, then `message` sent as `tasks.message` sends it, else its wave poked. | `src/wave/wave-task-steps.ts:253-257` |
| [`startLoneTask`](#interface-startLoneTask) | function | ×1 | ×1 | `tasks.start`: a task outside a wave launched on the branch checked out in `cwd`, once its models are available;… | `src/wave/wave-task-steps.ts:282-292` |
| [`withTaskLock`](#interface-withTaskLock) | function | ×1 | ×1 | Runs `act` holding the task lock; a lock `act` handed to a runner stays with it. `check` runs first without the lock (a… | `src/wave/wave-task-steps.ts:122-132` |
| [`PendingCancel`](#interface-PendingCancel) | interface | ×0 | ×0 | What `tasks.cancel` answers for a wave's pending task. | `src/wave/wave-task-steps.ts:58-63` |
| [`PendingWaveTask`](#interface-PendingWaveTask) | type | ×0 | ×0 | A wave's task that has not started: its id, its key and its wave. | `src/wave/wave-task-steps.ts:31` |
| [`QueuedMessage`](#interface-QueuedMessage) | interface | ×0 | ×0 | What `tasks.message` answers for a wave's pending task: its message is queued until the task starts. | `src/wave/wave-task-steps.ts:215-219` |
| [`pokeWaveOf`](#interface-pokeWaveOf) | function | ×0 | ×0 | After a task of a wave runs again (`tasks.retry`, `tasks.message`): a runner that rested sees it run, so a stuck wave… | `src/wave/wave-task-steps.ts:176-178` |
| [`requireAction`](#interface-requireAction) | function | ×0 | ×0 | Throws the task's refusal of `action`. | `src/wave/wave-task-steps.ts:113-116` |
| [`requireNoOpenWaveBranch`](#interface-requireNoOpenWaveBranch) | function | ×0 | ×0 | Refuses a task outside a wave whose target is the branch of a wave not merged or cancelled (invariant 13): the wave… | `src/wave/wave-task-steps.ts:159-169` |

<a id="interface-findTask"></a>

**`findTask`** · `src/wave/wave-task-steps.ts:51-55` · function · ×5 files · ×10 uses

```ts
export async function findTask(id: string): Promise<TaskRecord>
```

The task whose id is `id` or starts with it; a wave's pending task is refused.

<a id="interface-cancelTask"></a>

**`cancelTask`** · `src/wave/wave-task-steps.ts:138-153` · function · ×3 files · ×3 uses

```ts
export async function cancelTask(record: TaskRecord, env: RunnerEnv | undefined): Promise<void>
```

Cancels a task (`tasks.cancel` after its state check): the runner holds the task lock until it exits, so stop it,
then take the lock and send `/factory cancel`.

<a id="interface-findTaskOrPending"></a>

**`findTaskOrPending`** · `src/wave/wave-task-steps.ts:34-46` · function · ×3 files · ×4 uses

```ts
export async function findTaskOrPending(id: string): Promise<TaskRecord | PendingWaveTask>
```

The task whose id is `id` or starts with it: its record, else the first such pending task of the waves.

<a id="interface-isPending"></a>

**`isPending`** · `src/wave/wave-task-steps.ts:48` · constant · ×3 files · ×4 uses

```ts
export const isPending
```

<a id="interface-MessageSender"></a>

**`MessageSender`** · `src/wave/wave-task-steps.ts:197` · type · ×2 files · ×2 uses

```ts
export type MessageSender
```

Who sent a task a message: the orchestrator through its `factory` tool, the supervisor through any other call.

<a id="interface-messageTask"></a>

**`messageTask`** · `src/wave/wave-task-steps.ts:205-210` · function · ×2 files · ×2 uses

```ts
export async function messageTask(record: TaskRecord, text: string, env: RunnerEnv | undefined, sender?: MessageSender): Promise<void>
```

`tasks.message`: the checks, then the text delivered (a resting task: through a new runner that takes the task lock;
a live runner: handed to it and seen delivered), then its wave poked. `sender` absent: the factory's own delivery.

<a id="interface-TaskName"></a>

**`TaskName`** · `src/wave/wave-task-steps.ts:89-93` · interface · ×1 files · ×1 uses

```ts
export interface TaskName
```

A task as an action names it: by `id`, or by `wave` and its `key` or `id` in that wave (an orchestrator's call).

<a id="interface-cancelCheckedTask"></a>

**`cancelCheckedTask`** · `src/wave/wave-task-steps.ts:260-263` · function · ×1 files · ×1 uses

```ts
export async function cancelCheckedTask(record: TaskRecord, env: RunnerEnv | undefined): Promise<void>
```

`tasks.cancel` of a started task: its refusal, else cancelled.

<a id="interface-cancelPendingWaveTask"></a>

**`cancelPendingWaveTask`** · `src/wave/wave-task-steps.ts:69-86` · function · ×1 files · ×1 uses

```ts
export async function cancelPendingWaveTask({ key, wave }: PendingWaveTask, env: RunnerEnv | undefined): Promise<PendingCancel>
```

Drops a wave's pending task in one compare-and-append: a `tasks` event with it `dropped`, and an `update` per task
whose `after` names it, without that key, so they can start instead of being stranded. Then pokes the wave.

<a id="interface-findWaveTask"></a>

**`findWaveTask`** · `src/wave/wave-task-steps.ts:96-101` · function · ×1 files · ×1 uses

```ts
export async function findWaveTask(wave: string, name: string): Promise<{ waveId: string; task: FoldedTask }>
```

The task of `wave` whose key is `name`, else whose id is or starts with it; `not_found` when the wave has none.

<a id="interface-namedTaskId"></a>

**`namedTaskId`** · `src/wave/wave-task-steps.ts:104-110` · function · ×1 files · ×6 uses

```ts
export async function namedTaskId({ id, wave, key }: TaskName, action: string): Promise<string>
```

The id of the task `name` names, exactly one way; a name its wave lacks is `not_found`.

<a id="interface-queueMessage"></a>

**`queueMessage`** · `src/wave/wave-task-steps.ts:225-240` · function · ×1 files · ×1 uses

```ts
export async function queueMessage({ key, wave }: PendingWaveTask, text: string, env: RunnerEnv | undefined, sender: MessageSender): Promise<QueuedMessage>
```

`tasks.message` to a wave's pending task: an `update` event holding the message with its sender line, which
`startWaveTasks` delivers once the task started; a supervisor's is also a wave `message` its orchestrator is told.

<a id="interface-removeTask"></a>

**`removeTask`** · `src/wave/wave-task-steps.ts:266-276` · function · ×1 files · ×1 uses

```ts
export async function removeTask(record: TaskRecord, force: boolean): Promise<{ removed: string; dropped: string | null }>
```

`tasks.remove`: its branch and record deleted under the task lock; `dropped` what `force` dropped, or null.

<a id="interface-retryRestingTask"></a>

**`retryRestingTask`** · `src/wave/wave-task-steps.ts:185-194` · function · ×1 files · ×1 uses

```ts
export async function retryRestingTask(record: TaskRecord, env?: RunnerEnv): Promise<void>
```

`tasks.retry` but the poke of its wave: the checks (blocked, cancelled or interrupted, continuable),
`/factory retry` to its session, and for an interrupted task the wait until its runner started. Throws the refusal
as a `FactoryError`. `waves.retry` retries its interrupted tasks through it and pokes the wave once.

<a id="interface-retryTask"></a>

**`retryTask`** · `src/wave/wave-task-steps.ts:253-257` · function · ×1 files · ×1 uses

```ts
export async function retryTask(record: TaskRecord, message: string | undefined, env: RunnerEnv | undefined, sender: MessageSender): Promise<void>
```

`tasks.retry`: the checked retry, then `message` sent as `tasks.message` sends it, else its wave poked.

<a id="interface-startLoneTask"></a>

**`startLoneTask`** · `src/wave/wave-task-steps.ts:282-292` · function · ×1 files · ×1 uses

```ts
export async function startLoneTask({ cwd, ...input }: Omit<LaunchInput, "target" | "beforeRecord"> & { overrides: StoredSettings; cwd: string | undefined }): Promise<TaskView>
```

`tasks.start`: a task outside a wave launched on the branch checked out in `cwd`, once its models are available;
answers its view.

<a id="interface-withTaskLock"></a>

**`withTaskLock`** · `src/wave/wave-task-steps.ts:122-132` · function · ×1 files · ×1 uses

```ts
export async function withTaskLock<T>(record: TaskRecord, check: (view: TaskView) => Promise<void>, act: (view: TaskView) => Promise<T>): Promise<T>
```

Runs `act` holding the task lock; a lock `act` handed to a runner stays with it. `check` runs first without the lock
(a refusal names the state, not the lock) and again under it.

<a id="interface-PendingCancel"></a>

**`PendingCancel`** · `src/wave/wave-task-steps.ts:58-63` · interface · ×0 files · ×0 uses

```ts
export interface PendingCancel
```

What `tasks.cancel` answers for a wave's pending task.

<a id="interface-PendingWaveTask"></a>

**`PendingWaveTask`** · `src/wave/wave-task-steps.ts:31` · type · ×0 files · ×0 uses

```ts
export type PendingWaveTask
```

A wave's task that has not started: its id, its key and its wave.

<a id="interface-QueuedMessage"></a>

**`QueuedMessage`** · `src/wave/wave-task-steps.ts:215-219` · interface · ×0 files · ×0 uses

```ts
export interface QueuedMessage
```

What `tasks.message` answers for a wave's pending task: its message is queued until the task starts.

<a id="interface-pokeWaveOf"></a>

**`pokeWaveOf`** · `src/wave/wave-task-steps.ts:176-178` · function · ×0 files · ×0 uses

```ts
export async function pokeWaveOf(record: TaskRecord, env?: RunnerEnv): Promise<void>
```

After a task of a wave runs again (`tasks.retry`, `tasks.message`): a runner that rested sees it run,
so a stuck wave is not taken for interrupted meanwhile. Best effort: the task's action has happened already, and a
failed poke leaves only what `waves.retry` sets right.

<a id="interface-requireAction"></a>

**`requireAction`** · `src/wave/wave-task-steps.ts:113-116` · function · ×0 files · ×0 uses

```ts
export async function requireAction(record: TaskRecord, view: TaskView, action: TaskActionName): Promise<void>
```

Throws the task's refusal of `action`.

<a id="interface-requireNoOpenWaveBranch"></a>

**`requireNoOpenWaveBranch`** · `src/wave/wave-task-steps.ts:159-169` · function · ×0 files · ×0 uses

```ts
export async function requireNoOpenWaveBranch(repo: string, target: string): Promise<void>
```

Refuses a task outside a wave whose target is the branch of a wave not merged or cancelled (invariant 13): the wave
would neither wait for it nor watch it, and its gates and reviewer would see a change none of its tasks made.
