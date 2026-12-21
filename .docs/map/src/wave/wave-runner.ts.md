# `src/wave/wave-runner.ts`

Detached process driving one wave to rest: lock, poke loop, stage dispatch; the runner's composition root.

`bun wave-runner.ts <id>` takes (or is handed) the wave's lock and loops: clear poke marker, read the log, run `step` for the stage (queued start, plan landing, target sync, rulings, automatic retry of a gates-blocked wave, orchestrate, build, review, merge), then continue, wait for a poke or rest. Resumable from the log. It is the composition root: it passes `callFactoryTool`, the plan document, `recordWavePoints`, `waveRetryBase` and `recordOrchestration` (as the orchestrator's `recordClosing`) down to the wave modules.

Consumes:
- wave-build, wave-review, wave-process stage modules
- wave-queue (startQueuedWave, afterLook, pokeQueuedAfter), wave-cancel cancelWaveWork
- wave-retry retryOnGreenTarget; plan/plan-store waveRetryBase
- plan/plan-stage landFinishedPlan, wavePlanDocument; plan/plan-points; stats/plan-report; actions/factory-tool
- plan/target-sync syncTarget; plan/plan-state for the repository target of a plan's wave
- pi/reviewer-tool recordOrchestration: the closing handoff of an orchestrator thread
- wave-store lock/poke/log helpers

Provides:
- runWave(id) and the CLI entry; exit 0 normal, 1 error, 2 usage

Invariants:
- One runner per wave (lock); a poke that left its marker while the lock was held makes the runner look again after unlocking
- A started wave stacked on a cancelled wave is cancelled (work first, then stage)
- Every step of a started, non-final wave runs syncTarget for its repository target (its plan's target, else its own); a sync failure is only logged and never fails the step
- A resting wave blocked by gates is checked for an automatic retry (after the target sync and any pending ruling) against its repository target and its own target; a retry returns `again`, a failure is only logged and the wave rests
- `whileAt` kills a running review's commands when the wave leaves the stage, then they rerun unless stopping
- A stopping runner records no stage change (moveStage)
- A removed wave (not_found) ends the drive; other step errors are logged and wait for a poke
- A final wave whose plan landing waits on the target checkout's uncommitted files waits (polls) instead of resting: nothing pokes it

Facts:
- FACTORY_WAVE_POLL_MS (tests only) sets the poll of a building wave and of a waiting landing; default 10s
- Marked DECISION GATE: which stage runs next
- Importing pi/reviewer-tool.ts loads Pi's runtime once per runner process (about half a second)
- A passing gate proof's end pokes gates-blocked waves (gates-prove.ts), which starts this runner

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/actions/factory-tool.ts`](../actions/factory-tool.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/plan/plan-points.ts`](../plan/plan-points.ts.md)
- [`src/plan/plan-stage.ts`](../plan/plan-stage.ts.md)
- [`src/plan/plan-state.ts`](../plan/plan-state.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/target-sync.ts`](../plan/target-sync.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/wave/orchestrator.ts`](orchestrator.ts.md)
- [`src/wave/wave-build.ts`](wave-build.ts.md)
- [`src/wave/wave-cancel.ts`](wave-cancel.ts.md)
- [`src/wave/wave-process.ts`](wave-process.ts.md)
- [`src/wave/wave-queue.ts`](wave-queue.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-retry.ts`](wave-retry.ts.md)
- [`src/wave/wave-review.ts`](wave-review.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`runWave`](#interface-runWave) | function | ×0 | ×0 |  | `src/wave/wave-runner.ts:211-245` |

<a id="interface-runWave"></a>

**`runWave`** · `src/wave/wave-runner.ts:211-245` · function · ×0 files · ×0 uses

```ts
export async function runWave(id: string): Promise<number>
```
