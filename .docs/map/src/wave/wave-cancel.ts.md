# `src/wave/wave-cancel.ts`

waves.cancel and the clean-up after a cancelled wave: scouts, tasks, conflict-branch undo, orphaned branch detach.

`cancelWave` appends the `cancelled` stage first (so no runner starts anything), stops runners, pokes/never-starts waves that come after, runs `cancelWaveWork`, records the kept record, and throws `failed` if clean-up failed. `cancelWaveWork` cancels scouts and non-final tasks and undoes a conflict task's branch move; it stops no runner (the wave's own runner calls it too). `detachOrphanedBranch` detaches HEAD in a leftover pi-slot folder so a branch can be deleted.

Consumes:
- wave-store (appendWaveEvents, stopWaveRunners, pokeWave, readWave, waveRecords)
- wave-task-steps cancelTask
- wave-fixes undoConflictBranch, wave-queue recordNeverStart, wave-kept recordWaveKept
- pool/pi-slots lookPiSlots, git worktree list

Provides:
- cancelWave
- cancelWaveWork (failures list)
- detachOrphanedBranch (used by remove and declare)

Invariants:
- A final wave refuses cancel
- Only a slot with no owner is detached; a live holder's folder is left

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/wave/wave-fixes.ts`](wave-fixes.ts.md)
- [`src/wave/wave-kept.ts`](wave-kept.ts.md)
- [`src/wave/wave-queue.ts`](wave-queue.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](wave-task-steps.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/wave/wave-declare.ts`](wave-declare.ts.md)
- [`src/wave/wave-remove.ts`](wave-remove.ts.md)
- [`src/wave/wave-runner.ts`](wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`detachOrphanedBranch`](#interface-detachOrphanedBranch) | function | ×2 | ×2 | Detaches HEAD in the pi-slot folder that has `branch` checked out while no live process holds its lease (a wave runner… | `src/wave/wave-cancel.ts:54-68` |
| [`cancelWave`](#interface-cancelWave) | function | ×1 | ×1 |  | `src/wave/wave-cancel.ts:25-42` |
| [`cancelWaveWork`](#interface-cancelWaveWork) | function | ×1 | ×1 | The work of a wave whose stage is `cancelled` already: its scouts and tasks cancelled, a conflict task's move of its… | `src/wave/wave-cancel.ts:74-95` |

<a id="interface-detachOrphanedBranch"></a>

**`detachOrphanedBranch`** · `src/wave/wave-cancel.ts:54-68` · function · ×2 files · ×2 uses

```ts
export async function detachOrphanedBranch(repo: string, branch: string): Promise<void>
```

Detaches HEAD in the pi-slot folder that has `branch` checked out while no live process holds its lease (a wave
runner died holding its review folder), so `git branch -D` may delete the branch.

<a id="interface-cancelWave"></a>

**`cancelWave`** · `src/wave/wave-cancel.ts:25-42` · function · ×1 files · ×1 uses

```ts
export async function cancelWave(waveId: string, env: RunnerEnv | undefined): Promise<{ wave: WaveView }>
```

<a id="interface-cancelWaveWork"></a>

**`cancelWaveWork`** · `src/wave/wave-cancel.ts:74-95` · function · ×1 files · ×1 uses

```ts
export async function cancelWaveWork(id: string, env?: RunnerEnv): Promise<string[]>
```

The work of a wave whose stage is `cancelled` already: its scouts and tasks cancelled, a conflict task's move of its
branch undone. Resolves with what failed. It stops no runner: the wave's own runner calls it too.
