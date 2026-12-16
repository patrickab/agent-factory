# `src/wave/wave-remove.ts`

waves.remove: deletes a wave's record, its tasks and, when nothing can be lost, its branch.

`removeWaveWithTasks` takes the wave runner lock for the whole removal, runs every refusal (live runner, waves after it, tasks not removable, `droppedWork` per task) before deleting anything, then removes the tasks under their locks, detaches an orphaned branch, deletes the branch only if merged or empty-and-never-started and no open wave holds it, and removes the wave record.

Consumes:
- wave-store (lockWave, liveWaveRunners, removeWave, waveRecords, listWaves)
- wave-views removalBlockers, taskView; wave-task-steps withTaskLock
- task/task-steps droppedWork, task/launch deleteTask, wave-cancel detachOrphanedBranch

Provides:
- removeWaveWithTasks(waveId, force) → {removed}

Invariants:
- No poke starts a runner meanwhile (runner lock held)
- All refusals precede any deletion
- A branch is deleted only when the target has all of it, and no other open wave holds it

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/task-steps.ts`](../task/task-steps.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/wave/wave-cancel.ts`](wave-cancel.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](wave-task-steps.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`removeWaveWithTasks`](#interface-removeWaveWithTasks) | function | ×1 | ×1 |  | `src/wave/wave-remove.ts:25-82` |

<a id="interface-removeWaveWithTasks"></a>

**`removeWaveWithTasks`** · `src/wave/wave-remove.ts:25-82` · function · ×1 files · ×1 uses

```ts
export async function removeWaveWithTasks(waveId: string, force: boolean): Promise<{ removed: string }>
```
