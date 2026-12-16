# `src/pool/pool.ts`

The one slot queue: file-based fair queue with pid-lock holds, used by pi-slots, test/gates slots and the merge queue.

Generic `pool({dir,size,pollMs})`. Under `dir`: `pool.lock` serialises every choice, `waiting/` holds queue markers named `<pid>-<start>-<ppid>-<uuid>`, `<n>/hold` holds numbered slots. Only the head of the queue runs `choose` under the lock; priority takers go first, then FIFO. Also `poolSize`, `sizeByMemory`, `tryHold`.

Consumes:
- lockFile/lockHeld/procAlive/procStart/unlockFile/withLock (base/lock.ts)

Provides:
- pool(), Pool, Waiter, TakeOptions
- poolSize, sizeByMemory, MemoryLadder, tryHold

Invariants:
- A marker is written only after a first look found nothing free, so a taker that never waits never shows as waiting
- Markers of dead processes are removed on look
- A `child` taker never queues and throws if nothing is free
- Every hold is a pid lock: a dead holder frees its slot
- pool.lock wait is bounded at 60 s (an eviction may wait for a host to end)

Facts:
- `wait` replaces the poll sleep while queued (the merge queue uses it to bring the target in)

## Directory

- [`src/pool/`](../pool.md)

## Imports

- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/pool/pi-slots.ts`](pi-slots.ts.md)
- [`src/pool/test-slots.ts`](test-slots.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`pool`](#interface-pool) | function | ×3 | ×3 |  | `src/pool/pool.ts:83-152` |
| [`Pool`](#interface-Pool) | interface | ×2 | ×3 |  | `src/pool/pool.ts:40-52` |
| [`poolSize`](#interface-poolSize) | function | ×2 | ×3 | The one size rule: `override` (an env value) when a positive integer, else `fallback`. | `src/pool/pool.ts:61-64` |
| [`MemoryLadder`](#interface-MemoryLadder) | type | ×1 | ×1 | Memory bounds and the size from each on, ascending from 0: a machine gets the size of the last bound it reaches. | `src/pool/pool.ts:55` |
| [`sizeByMemory`](#interface-sizeByMemory) | function | ×1 | ×1 |  | `src/pool/pool.ts:66-70` |
| [`tryHold`](#interface-tryHold) | function | ×1 | ×1 | Takes the pid lock `path` when no live process holds it: whether it was taken. | `src/pool/pool.ts:73-81` |
| [`TakeOptions`](#interface-TakeOptions) | interface | ×0 | ×0 |  | `src/pool/pool.ts:29-38` |
| [`Waiter`](#interface-Waiter) | interface | ×0 | ×0 | A taker that waits in the queue, read from its marker. | `src/pool/pool.ts:20-27` |

<a id="interface-pool"></a>

**`pool`** · `src/pool/pool.ts:83-152` · function · ×3 files · ×3 uses

```ts
export function pool<Owner>({ dir, size, pollMs }: { dir: string; size: number; pollMs: number }): Pool<Owner>
```

<a id="interface-Pool"></a>

**`Pool`** · `src/pool/pool.ts:40-52` · interface · ×2 files · ×3 uses

```ts
export interface Pool<Owner>
```

<a id="interface-poolSize"></a>

**`poolSize`** · `src/pool/pool.ts:61-64` · function · ×2 files · ×3 uses

```ts
export function poolSize(override: string | undefined, fallback: number): number
```

The one size rule: `override` (an env value) when a positive integer, else `fallback`.

<a id="interface-MemoryLadder"></a>

**`MemoryLadder`** · `src/pool/pool.ts:55` · type · ×1 files · ×1 uses

```ts
export type MemoryLadder
```

Memory bounds and the size from each on, ascending from 0: a machine gets the size of the last bound it reaches.

<a id="interface-sizeByMemory"></a>

**`sizeByMemory`** · `src/pool/pool.ts:66-70` · function · ×1 files · ×1 uses

```ts
export function sizeByMemory(memoryBytes: number, ladder: MemoryLadder): number
```

<a id="interface-tryHold"></a>

**`tryHold`** · `src/pool/pool.ts:73-81` · function · ×1 files · ×1 uses

```ts
export async function tryHold(path: string): Promise<boolean>
```

Takes the pid lock `path` when no live process holds it: whether it was taken.

<a id="interface-TakeOptions"></a>

**`TakeOptions`** · `src/pool/pool.ts:29-38` · interface · ×0 files · ×0 uses

```ts
export interface TakeOptions<Taken>
```

<a id="interface-Waiter"></a>

**`Waiter`** · `src/pool/pool.ts:20-27` · interface · ×0 files · ×0 uses

```ts
export interface Waiter<Owner>
```

A taker that waits in the queue, read from its marker.
