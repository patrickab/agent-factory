# `src/wave/wave-task-start.ts`

The wave runner's scheduler: launches every startable pending task and records its `task` event.

`startWaveTasks` reads the wave, returns nothing unless the stage starts tasks and the proof gate passed, then for each startable key (from `wave-tasks.ts`) prepares the launch one after another (adopting an orphaned record, claiming the spec through `launchSpec`, a stack commit for stacked tasks, conflict-task branch moves) and launches all together via `launchTask` on the wave's branch with the wave's frozen overrides. After each `task` event it delivers the messages queued for the task while pending. Failures throw after all settle, naming every failed key.

Consumes:
- wave-tasks startableKeys/stackOf/passedReview
- wave-update launchSpec, wave-proof-gate proofGate, wave-fixes conflictBranch/markersCommit
- task/launch launchTask, stackCommit, messageTask (delivery); contracts contractsForLaunch
- wave-views waveTaskViews
- wave-store appendWaveEvent(s)

Provides:
- startWaveTasks(id, env?, signal?) → started keys

Invariants:
- Only the wave's runner calls it, holding the runner lock: no task starts twice
- A record of this wave no `task` event names is adopted, not relaunched
- Preparations are sequential (a conflict branch move must not race a worktree branching off it); launches are concurrent
- Tasks launch with the wave's declared overrides, never later stored settings
- An abort signal undoes launches in flight and resolves with keys started; a stack whose reviewed changes conflict is skipped this step
- Queued messages are read and marked delivered (`update` with `delivered`) under the log lock after the `task` event, then sent as follow-ups: never twice, lost on a crash between the two
- A failed delivery counts as a failure of that key's start, though the task started

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/contracts.ts`](contracts.ts.md)
- [`src/wave/wave-fixes.ts`](wave-fixes.ts.md)
- [`src/wave/wave-proof-gate.ts`](wave-proof-gate.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-tasks.ts`](wave-tasks.ts.md)
- [`src/wave/wave-update.ts`](wave-update.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/wave/wave-build.ts`](wave-build.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`startWaveTasks`](#interface-startWaveTasks) | function | ×1 | ×1 | The scheduler: starts every pending task of the wave whose stack (`stackOf`) has passed its review, through… | `src/wave/wave-task-start.ts:37-116` |

<a id="interface-startWaveTasks"></a>

**`startWaveTasks`** · `src/wave/wave-task-start.ts:37-116` · function · ×1 files · ×1 uses

```ts
export async function startWaveTasks(id: string, env?: RunnerEnv, signal?: AbortSignal): Promise<string[]>
```

The scheduler: starts every pending task of the wave whose stack (`stackOf`) has passed its review, through
`launchTask` with the wave's branch as target; a stacked task on a `stackCommit` of its stack's reviewed changes
(skipped this step when they conflict), the others on the branch's tip; its tag, plan and id, and records a `task` event for each. Only the wave's runner calls
it, holding the runner's lock: no task starts twice. A record of this wave no `task` event names (a runner died
between the launch and its event) is adopted for the first pending task of its title instead of a second launch.
Nothing starts unless the wave is `building`. The launches run together; resolves with the started keys, or, once all
ended, throws (`refused` or `failed`) naming every key whose launch failed, the others recorded.
`signal` (the runner stops): every launch in flight is undone (`launchTask`), and it resolves with the keys started.
A conflict task (`conflictTask`) starts on the wave's branch moved to the target's tip it
recorded, its branch on a commit of the wave's change merged onto that tip with the markers left (`markersCommit`),
its change taken against that tip.
