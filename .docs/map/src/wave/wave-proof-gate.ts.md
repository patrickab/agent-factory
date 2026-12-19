# `src/wave/wave-proof-gate.ts`

A wave's proof gate: tasks start only after its base's gate proof passed; waves.retry proves the tip again.

`proofGate` maps a wave's `proof` id to passed/running/failed (interrupted counts as failed, text points to waves.retry). `reproveWave` moves a still-empty branch to the target's tip and starts a new base proof, answering the `proof` event; null when the proof is fine.

Consumes:
- gates-prove proofView, proofRests, proofNeedsAttention, baseProof
- wave-queue cutWaveBranch
- wave-store planNameOf, storeDependencies

Provides:
- proofGate, ProofGate, reproveWave

Invariants:
- No proof recorded on the wave means passed (flaky counts as passed)
- A plan wave's re-proof (of its plan's central branch) links the plan store's dependencies; a wave without a plan links none

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/wave/gates-prove.ts`](gates-prove.ts.md)
- [`src/wave/wave-queue.ts`](wave-queue.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)

## Imported by

- [`src/wave/wave-build.ts`](wave-build.ts.md)
- [`src/wave/wave-retry.ts`](wave-retry.ts.md)
- [`src/wave/wave-task-start.ts`](wave-task-start.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`proofGate`](#interface-proofGate) | function | ×2 | ×2 | Whether the wave's tasks may start: its gate proof (none, passed or flaky) passed, still runs, or failed. | `src/wave/wave-proof-gate.ts:17-26` |
| [`reproveWave`](#interface-reproveWave) | function | ×1 | ×1 | `waves.retry` on a wave whose gate proof failed or was interrupted: its still empty branch moves to the target's tip,… | `src/wave/wave-proof-gate.ts:32-44` |
| [`ProofGate`](#interface-ProofGate) | type | ×0 | ×0 |  | `src/wave/wave-proof-gate.ts:14` |

<a id="interface-proofGate"></a>

**`proofGate`** · `src/wave/wave-proof-gate.ts:17-26` · function · ×2 files · ×2 uses

```ts
export async function proofGate(fold: Pick<WaveFold, "proof" | "target">): Promise<ProofGate>
```

Whether the wave's tasks may start: its gate proof (none, passed or flaky) passed, still runs, or failed.

<a id="interface-reproveWave"></a>

**`reproveWave`** · `src/wave/wave-proof-gate.ts:32-44` · function · ×1 files · ×1 uses

```ts
export async function reproveWave(fold: WaveFold, env: RunnerEnv): Promise<NewWaveEvent | null>
```

`waves.retry` on a wave whose gate proof failed or was interrupted: its still empty branch moves to the target's
tip, which is proven again (`baseProof`). Resolves with the `proof` event for that tip; null when its proof is fine.

<a id="interface-ProofGate"></a>

**`ProofGate`** · `src/wave/wave-proof-gate.ts:14` · type · ×0 files · ×0 uses

```ts
export type ProofGate
```
