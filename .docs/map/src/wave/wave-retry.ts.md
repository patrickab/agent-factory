# `src/wave/wave-retry.ts`

Retries a blocked or interrupted wave (waves.retry), and retries a gates-blocked wave by itself on a green target tip.

`retryWave` checks the wave's `actions` allow it, gets the target's tip via the caller's `RetryBase` (plan central-branch sync lives in plan/; a conflict blocks the wave), then moves a blocked wave by compare-and-append to queued / orchestrating / building / reviewing (by what it lacks), re-proving a failed base proof. Retries interrupted tasks through `retryRestingTask`, naming refusals, then pokes the runner. `retryOnGreenTarget`, called by the wave's runner, runs that same retry when a target tip passed its gate proof after the wave blocked on gates, so a failure inherited from the target heals without the supervisor.

Consumes:
- RetryBase injected from plan/ (waveRetryBase)
- wave-proof-gate reproveWave, wave-task-steps retryRestingTask
- gates-prove proofsOfCommit for the proofs of a target tip
- wave-views lookWave/waveTaskViews; wave-store appendWaveEvents/pokeWaveRunner/noteToSupervisor

Provides:
- retryWave, RetryBase
- isRetryDue: pure selection and loop guard of the automatic retry
- retryOnGreenTarget(fold, branches, env, retryBase): retries when one branch's tip is due; true when it retried

Invariants:
- A `rejected` block is not retryable (ruled on with waves.add or a ruling)
- Stage change is compare-and-append from `blocked`; a not-started wave returns to `queued`
- A refused task retry does not stop the others' retries
- Automatic retry: at most one per (wave, tip): due only when the tip's first passing or flaky proof ended after the wave entered blocked (fold.spent.since); a later block is after that proof, so the same tip never retries again
- No diagnosis of whose failure blocked the wave: a wave whose own work fails waits for the next proven tip
- The `retry` note to the supervisor is written only when the retry did not end blocked again (a conflict block notifies by itself)

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/gates-prove.ts`](gates-prove.ts.md)
- [`src/wave/wave-proof-gate.ts`](wave-proof-gate.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](wave-task-steps.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/wave/wave-runner.ts`](wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`retryOnGreenTarget`](#interface-retryOnGreenTarget) | function | ×1 | ×1 | Retries a wave blocked by gates through `retryWave` when the tip of one of `branches` (the branches it descends from)… | `src/wave/wave-retry.ts:100-110` |
| [`retryWave`](#interface-retryWave) | function | ×1 | ×1 |  | `src/wave/wave-retry.ts:41-86` |
| [`RetryBase`](#interface-RetryBase) | type | ×0 | ×0 | The tip of the wave's target a retry works from; `conflict` when syncing a plan's central branch conflicts. | `src/wave/wave-retry.ts:24` |
| [`isRetryDue`](#interface-isRetryDue) | function | ×0 | ×0 | Whether a wave blocked by gates gets its one automatic retry on a tip: the tip's first passing proof ended after the… | `src/wave/wave-retry.ts:89-94` |

<a id="interface-retryOnGreenTarget"></a>

**`retryOnGreenTarget`** · `src/wave/wave-retry.ts:100-110` · function · ×1 files · ×1 uses

```ts
export async function retryOnGreenTarget(fold: WaveFold, branches: readonly string[], env: RunnerEnv, retryBase: RetryBase): Promise<boolean>
```

Retries a wave blocked by gates through `retryWave` when the tip of one of `branches` (the branches it descends from)
is due (`isRetryDue`); a retry that did not end blocked again notes it to the supervisor. Resolves whether it retried.

<a id="interface-retryWave"></a>

**`retryWave`** · `src/wave/wave-retry.ts:41-86` · function · ×1 files · ×1 uses

```ts
export async function retryWave(waveId: string, env: RunnerEnv | undefined, retryBase: RetryBase): Promise<RetryResult>
```

<a id="interface-RetryBase"></a>

**`RetryBase`** · `src/wave/wave-retry.ts:24` · type · ×0 files · ×0 uses

```ts
export type RetryBase
```

The tip of the wave's target a retry works from; `conflict` when syncing a plan's central branch conflicts.

<a id="interface-isRetryDue"></a>

**`isRetryDue`** · `src/wave/wave-retry.ts:89-94` · function · ×0 files · ×0 uses

```ts
export function isRetryDue(fold: Pick<WaveFold, "stage" | "reason" | "spent">, tipProofs: readonly Pick<ProofView, "state" | "endedAt">[]): boolean
```

Whether a wave blocked by gates gets its one automatic retry on a tip: the tip's first passing proof ended after the block.
