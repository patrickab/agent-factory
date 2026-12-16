# `src/pool/test-slots.ts`

Machine-wide test and gates queues (slot pools) shared by every repo, plus `factory slot -- <cmd>`.

Two queues (`SlotName`: test, gates) under `<factory home>/<name>-slots`, sized by cores (FACTORY_SLOTS) and memory (FACTORY_GATE_SLOTS). `withSlot` runs a gate command holding a slot as a priority taker; `runInSlot` runs an agent's command as a plain taker. Test-queue commands get FACTORY_TEST_JOBS and FACTORY_SLOT_HELD=1; a process with FACTORY_SLOT_HELD set takes none.

Consumes:
- pool.ts (pool, poolSize)
- factoryHome (base/settings.ts)
- SLOT_NAMES/SlotName from answers.ts

Provides:
- slotPool, slotCounts, takeSlot, withSlot, slotWaiting, slotWaitingFor, runInSlot
- TEST_JOBS_ENV, SLOT_HELD_ENV

Invariants:
- Held slot is the pool's `<n>/hold` pid lock, never the old `<n>.lock` flock, so deploys never misread each other
- A factory gate run is a priority taker: before agent `factory slot` runs, then FIFO
- A wait ended by stop() answers as a killed CommandResult
- Gates-queue processes get no FACTORY_SLOT_HELD env (only test does)

## Directory

- [`src/pool/`](../pool.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/pool/pool.ts`](pool.ts.md)

## Imported by

- [`src/cli.ts`](../cli.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`slotWaitingFor`](#interface-slotWaitingFor) | function | ×2 | ×2 | Which queue one of `pids` waits for now, null when none. | `src/pool/test-slots.ts:92-95` |
| [`runInSlot`](#interface-runInSlot) | function | ×1 | ×1 | `factory slot -- &lt;command...>`: runs `argv` holding a slot (directly with `FACTORY_SLOT_HELD` set); its exit code. | `src/pool/test-slots.ts:98-122` |
| [`slotPool`](#interface-slotPool) | function | ×1 | ×2 | The queue `name` as this process's environment configures it. | `src/pool/test-slots.ts:49-56` |
| [`withSlot`](#interface-withSlot) | function | ×1 | ×1 | Runs `run` holding a slot, with the pool's `env` for its command; a wait that `stop()` ends answers as a killed command. | `src/pool/test-slots.ts:73-82` |
| [`SLOT_HELD_ENV`](#interface-SLOT_HELD_ENV) | constant | ×0 | ×0 |  | `src/pool/test-slots.ts:18` |
| [`SlotPool`](#interface-SlotPool) | interface | ×0 | ×0 |  | `src/pool/test-slots.ts:24-33` |
| [`TEST_JOBS_ENV`](#interface-TEST_JOBS_ENV) | constant | ×0 | ×0 |  | `src/pool/test-slots.ts:17` |
| [`slotCounts`](#interface-slotCounts) | function | ×0 | ×0 | Each queue's size (`poolSize`): tests by cores, gates by memory (one `tsc` is about 1 GB). | `src/pool/test-slots.ts:41-46` |
| [`slotWaiting`](#interface-slotWaiting) | function | ×0 | ×0 | Whether one of `pids`, or a child of one (a runner's Pi runs the per-turn gates), waits in the queue of `slots` now. | `src/pool/test-slots.ts:85-89` |
| [`takeSlot`](#interface-takeSlot) | function | ×0 | ×0 | Holds a free slot once this taker's queue turn came (`isGate` goes before `factory slot` runs): its release, or null… | `src/pool/test-slots.ts:64-68` |

<a id="interface-slotWaitingFor"></a>

**`slotWaitingFor`** · `src/pool/test-slots.ts:92-95` · function · ×2 files · ×2 uses

```ts
export async function slotWaitingFor(pids: readonly number[]): Promise<SlotName | null>
```

Which queue one of `pids` waits for now, null when none.

<a id="interface-runInSlot"></a>

**`runInSlot`** · `src/pool/test-slots.ts:98-122` · function · ×1 files · ×1 uses

```ts
export async function runInSlot(argv: string[], slots: SlotPool = slotPool()): Promise<number>
```

`factory slot -- <command...>`: runs `argv` holding a slot (directly with `FACTORY_SLOT_HELD` set); its exit code.

<a id="interface-slotPool"></a>

**`slotPool`** · `src/pool/test-slots.ts:49-56` · function · ×1 files · ×2 uses

```ts
export function slotPool(name: SlotName = "test", env: Env = process.env): SlotPool
```

The queue `name` as this process's environment configures it.

<a id="interface-withSlot"></a>

**`withSlot`** · `src/pool/test-slots.ts:73-82` · function · ×1 files · ×1 uses

```ts
export async function withSlot(slots: SlotPool, stop: () => boolean, run: (env: Record<string, string>) => Promise<CommandResult>): Promise<CommandResult>
```

Runs `run` holding a slot, with the pool's `env` for its command; a wait that `stop()` ends answers as a killed command.

<a id="interface-SLOT_HELD_ENV"></a>

**`SLOT_HELD_ENV`** · `src/pool/test-slots.ts:18` · constant · ×0 files · ×0 uses

```ts
export const SLOT_HELD_ENV
```

<a id="interface-SlotPool"></a>

**`SlotPool`** · `src/pool/test-slots.ts:24-33` · interface · ×0 files · ×0 uses

```ts
export interface SlotPool
```

<a id="interface-TEST_JOBS_ENV"></a>

**`TEST_JOBS_ENV`** · `src/pool/test-slots.ts:17` · constant · ×0 files · ×0 uses

```ts
export const TEST_JOBS_ENV
```

<a id="interface-slotCounts"></a>

**`slotCounts`** · `src/pool/test-slots.ts:41-46` · function · ×0 files · ×0 uses

```ts
export function slotCounts(env: Env, cores: number, memoryBytes: number): Record<SlotName, number>
```

Each queue's size (`poolSize`): tests by cores, gates by memory (one `tsc` is about 1 GB).

<a id="interface-slotWaiting"></a>

**`slotWaiting`** · `src/pool/test-slots.ts:85-89` · function · ×0 files · ×0 uses

```ts
export async function slotWaiting(pids: readonly number[], slots: SlotPool): Promise<boolean>
```

Whether one of `pids`, or a child of one (a runner's Pi runs the per-turn gates), waits in the queue of `slots` now.

<a id="interface-takeSlot"></a>

**`takeSlot`** · `src/pool/test-slots.ts:64-68` · function · ×0 files · ×0 uses

```ts
export async function takeSlot(slots: SlotPool, stop: () => boolean = () => false, isGate = false): Promise<(() => Promise<void>) | null>
```

Holds a free slot once this taker's queue turn came (`isGate` goes before `factory slot` runs): its release, or null when `stop()` ended the wait.
