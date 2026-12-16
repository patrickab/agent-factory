# `src/wave/wave-retry.ts`

waves.retry: runs a blocked or interrupted wave again, with its interrupted tasks.

`retryWave` checks the wave's `actions` allow it, gets the target's tip via the caller's `RetryBase` (plan central-branch sync lives in plan/; a conflict blocks the wave), then moves a blocked wave by compare-and-append to queued / orchestrating / building / reviewing (by what it lacks), re-proving a failed base proof. Retries interrupted tasks through `retryRestingTask`, naming refusals, then pokes the runner.

Consumes:
- RetryBase injected from plan/ (waveRetryBase)
- wave-proof-gate reproveWave, wave-task-steps retryRestingTask
- wave-views lookWave/waveTaskViews; wave-store appendWaveEvents/pokeWaveRunner

Provides:
- retryWave, RetryBase

Invariants:
- A `rejected` block is not retryable (ruled on with waves.add or a ruling)
- Stage change is compare-and-append from `blocked`; a not-started wave returns to `queued`
- A refused task retry does not stop the others' retries

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/wave-proof-gate.ts`](wave-proof-gate.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](wave-task-steps.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`retryWave`](#interface-retryWave) | function | ×1 | ×1 |  | `src/wave/wave-retry.ts:35-80` |
| [`RetryBase`](#interface-RetryBase) | type | ×0 | ×0 | The tip of the wave's target a retry works from; `conflict` when syncing a plan's central branch conflicts. | `src/wave/wave-retry.ts:18` |

<a id="interface-retryWave"></a>

**`retryWave`** · `src/wave/wave-retry.ts:35-80` · function · ×1 files · ×1 uses

```ts
export async function retryWave(waveId: string, env: RunnerEnv | undefined, retryBase: RetryBase): Promise<RetryResult>
```

<a id="interface-RetryBase"></a>

**`RetryBase`** · `src/wave/wave-retry.ts:18` · type · ×0 files · ×0 uses

```ts
export type RetryBase
```

The tip of the wave's target a retry works from; `conflict` when syncing a plan's central branch conflicts.
