# `src/task/task-steps.ts`

Task steps that need nothing of its wave: its diff, a command to a resting task, and what removing it would drop.

`taskDiff` (tasks.diff) gives the patch of the task's branch against its merge-base with the target and file counts; `sendToRestingTask` sends a command through a new runner once the last one ended; `droppedWork` refuses (`refused`, detail force) removal of a task with unmerged commits unless `force`, with `landed` zeroing the count for a done task of a merged wave. Steps reading or changing the wave live in wave/wave-task-steps.ts.

Consumes:
- launch.ts sendCommand/liveRunners/unmergedWork/localBranchExists
- session-inbox.ts taskMainBranch
- git helpers treeDiff/diffFileCounts

Provides:
- taskDiff, sendToRestingTask, droppedWork

Invariants:
- A task that has not started (no recorded target) has no diff: `refused`
- A new runner is refused (`busy`) while the previous one is still ending

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/launch.ts`](launch.ts.md)
- [`src/task/session-inbox.ts`](session-inbox.ts.md)
- [`src/task/tasks.ts`](tasks.ts.md)

## Imported by

- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/wave/wave-remove.ts`](../wave/wave-remove.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`droppedWork`](#interface-droppedWork) | function | ×2 | ×3 | What removing the task would drop; refused (detail `force`) without `force` when that is anything. `landed`: its… | `src/task/task-steps.ts:44-53` |
| [`sendToRestingTask`](#interface-sendToRestingTask) | function | ×1 | ×1 | A command for a task at rest goes through a new runner; the last one must have ended first. | `src/task/task-steps.ts:30-33` |
| [`taskDiff`](#interface-taskDiff) | function | ×1 | ×1 | `tasks.diff`: the patch of the task's branch against where it branched off its target, and its files' counts. | `src/task/task-steps.ts:14-23` |

<a id="interface-droppedWork"></a>

**`droppedWork`** · `src/task/task-steps.ts:44-53` · function · ×2 files · ×3 uses

```ts
export async function droppedWork(record: TaskRecord, force: boolean, landed = false): Promise<string | null>
```

What removing the task would drop; refused (detail `force`) without `force` when that is anything. `landed`: its
commits are merged whatever its branch holds (a done task of a merged wave: squashed or rebased, they are copies there).

<a id="interface-sendToRestingTask"></a>

**`sendToRestingTask`** · `src/task/task-steps.ts:30-33` · function · ×1 files · ×1 uses

```ts
export async function sendToRestingTask(record: TaskRecord, message: string, env: RunnerEnv | undefined): Promise<void>
```

A command for a task at rest goes through a new runner; the last one must have ended first.

<a id="interface-taskDiff"></a>

**`taskDiff`** · `src/task/task-steps.ts:14-23` · function · ×1 files · ×1 uses

```ts
export async function taskDiff(record: TaskRecord): Promise<{ diff: string; files: Awaited<ReturnType<typeof diffFileCounts>> }>
```

`tasks.diff`: the patch of the task's branch against where it branched off its target, and its files' counts.
