# `src/pool`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                       | Description |
| ---------------------------------------------------------- | --- |
| [`pi-slot-host-runner.ts`](pool/pi-slot-host-runner.ts.md) | Process hosting one warm `pi --mode rpc` per pi-slot, serving one assignment at a time over host.sock. |
| [`pi-slot-host.ts`](pool/pi-slot-host.ts.md)               | Caller side of a pi-slot host: runs one agent assignment through its socket and records the launch's run facts. |
| [`pi-slots-folder.ts`](pool/pi-slots-folder.ts.md)         | Prepares, refreshes and removes a pi-slot's git-worktree folder: exactly a checkout, plus venv, node_modules and links. |
| [`pi-slots.ts`](pool/pi-slots.ts.md)                       | Registry of pi-slot folders: leases, pins, machine-wide cap, LRU eviction and dead-holder work saving. |
| [`pool.ts`](pool/pool.ts.md)                               | The one slot queue: file-based fair queue with pid-lock holds, used by pi-slots, test/gates slots and the merge queue. |
| [`test-slots.ts`](pool/test-slots.ts.md)                   | Machine-wide test and gates queues (slot pools) shared by every repo, plus `factory slot -- &lt;cmd>`. |

## Imports from

- [`src/`](../src.md)
- [`src/agents/`](agents.md)
- [`src/base/`](base.md)
- [`src/pi/`](pi.md)

## Imported by

- [`src/`](../src.md)
- [`src/agents/`](agents.md)
- [`src/plan/`](plan.md)
- [`src/task/`](task.md)
- [`src/wave/`](wave.md)
- [`src/workspace/`](workspace.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`PiEvent`](pool/pi-slot-host.ts.md#interface-PiEvent) | type | ×9 | ×23 | One object of pi's rpc stdout, unchanged. | `src/pool/pi-slot-host.ts:38` |
| [`lookPiSlots`](pool/pi-slots.ts.md#interface-lookPiSlots) | function | ×9 | ×8 | The pool as it is, read without a lock. | `src/pool/pi-slots.ts:289-300` |
| [`PiSlot`](pool/pi-slots.ts.md#interface-PiSlot) | interface | ×6 | ×8 |  | `src/pool/pi-slots.ts:31-36` |
| [`SlotDependencies`](pool/pi-slots-folder.ts.md#interface-SlotDependencies) | type | ×3 | ×7 | The cross-repository dependencies a slot folder links, as shared checkouts of the plan `plan` (its name). | `src/pool/pi-slots-folder.ts:28` |
| [`SlotOwner`](pool/pi-slots.ts.md#interface-SlotOwner) | interface | ×3 | ×3 |  | `src/pool/pi-slots.ts:38-41` |
| [`acquireSlot`](pool/pi-slots.ts.md#interface-acquireSlot) | function | ×3 | ×3 | A lease on a slot of `repo` whose folder is at exactly `checkout`, once this owner's queue turn came; null when… | `src/pool/pi-slots.ts:121-137` |
| [`isAssistantEnd`](pool/pi-slot-host.ts.md#interface-isAssistantEnd) | constant | ×3 | ×3 |  | `src/pool/pi-slot-host.ts:335` |
| [`refreshSlotPackages`](pool/pi-slots-folder.ts.md#interface-refreshSlotPackages) | function | ×3 | ×3 | Reinstalls the packages of the pi-slot folder `dir` whose lockfile differs from what its node_modules match; the… | `src/pool/pi-slots-folder.ts:59-65` |
| [`AgentRun`](pool/pi-slot-host.ts.md#interface-AgentRun) | interface | ×2 | ×3 |  | `src/pool/pi-slot-host.ts:50-58` |
| [`Assignment`](pool/pi-slot-host.ts.md#interface-Assignment) | interface | ×2 | ×4 |  | `src/pool/pi-slot-host.ts:26-35` |
| [`SlotWait`](pool/pi-slot-host.ts.md#interface-SlotWait) | interface | ×2 | ×2 | When a launch asked for its pi-slot and when it got it, ISO. | `src/pool/pi-slot-host.ts:296-299` |
| [`recordLaunch`](pool/pi-slot-host.ts.md#interface-recordLaunch) | function | ×2 | ×2 | Records the `launch` fact of `assignment` (awaited: call it before `startAgent`) and the slot wait before it; the… | `src/pool/pi-slot-host.ts:341-375` |
| [`slotWaitingFor`](pool/test-slots.ts.md#interface-slotWaitingFor) | function | ×2 | ×2 | Which queue one of `pids` waits for now, null when none. | `src/pool/test-slots.ts:92-95` |
| [`startAgent`](pool/pi-slot-host.ts.md#interface-startAgent) | function | ×2 | ×2 | Runs `assignment` in the slot's warm pi, starting or replacing its host first when needed. | `src/pool/pi-slot-host.ts:134-150` |
| [`LaunchRecord`](pool/pi-slot-host.ts.md#interface-LaunchRecord) | interface | ×1 | ×2 | A recorded launch: give it every event of the agent, then its exit. | `src/pool/pi-slot-host.ts:302-305` |
| [`RATE_LIMIT_PATTERN`](pool/pi-slot-host.ts.md#interface-RATE_LIMIT_PATTERN) | constant | ×1 | ×1 |  | `src/pool/pi-slot-host.ts:309` |
| [`RunEnd`](pool/pi-slot-host.ts.md#interface-RunEnd) | interface | ×1 | ×5 |  | `src/pool/pi-slot-host.ts:40-43` |
| [`SaveDeadHolderWork`](pool/pi-slots.ts.md#interface-SaveDeadHolderWork) | type | ×1 | ×1 | Saves what `deadHolder`, which died holding `slot` without `release`, left in its folder; throws to keep the folder. | `src/pool/pi-slots.ts:50` |
| [`SlotCheckout`](pool/pi-slots-folder.ts.md#interface-SlotCheckout) | type | ×1 | ×1 |  | `src/pool/pi-slots-folder.ts:26` |
| [`SlotLease`](pool/pi-slots.ts.md#interface-SlotLease) | interface | ×1 | ×1 |  | `src/pool/pi-slots.ts:43-47` |
| [`piSlotCap`](pool/pi-slots.ts.md#interface-piSlotCap) | function | ×1 | ×1 | The machine-wide number of pi-slot folders: `FACTORY_PI_SLOTS` when a positive integer, else by memory. | `src/pool/pi-slots.ts:78-80` |
| [`pinSlot`](pool/pi-slots.ts.md#interface-pinSlot) | function | ×1 | ×1 | Leases a slot of `repo` at `checkout` at once and pins it to `owner`; null when no slot is free or evictable within the… | `src/pool/pi-slots.ts:140-156` |
| [`pool`](pool/pool.ts.md#interface-pool) | function | ×1 | ×1 |  | `src/pool/pool.ts:83-152` |
| [`runInSlot`](pool/test-slots.ts.md#interface-runInSlot) | function | ×1 | ×1 | `factory slot -- &lt;command...>`: runs `argv` holding a slot (directly with `FACTORY_SLOT_HELD` set); its exit code. | `src/pool/test-slots.ts:98-122` |
| [`slotPool`](pool/test-slots.ts.md#interface-slotPool) | function | ×1 | ×2 | The queue `name` as this process's environment configures it. | `src/pool/test-slots.ts:49-56` |
| [`unpinSlot`](pool/pi-slots.ts.md#interface-unpinSlot) | function | ×1 | ×2 | Frees the slot pinned to `owner` as a lease's release does (checkout detached, owner cleared, shrink to the cap);… | `src/pool/pi-slots.ts:165-168` |
| [`withSlot`](pool/test-slots.ts.md#interface-withSlot) | function | ×1 | ×1 | Runs `run` holding a slot, with the pool's `env` for its command; a wait that `stop()` ends answers as a killed command. | `src/pool/test-slots.ts:73-82` |

**`PiEvent`** · `src/pool/pi-slot-host.ts:38` · type · ×9 files · ×23 uses

```ts
export type PiEvent
```

One object of pi's rpc stdout, unchanged.

**`lookPiSlots`** · `src/pool/pi-slots.ts:289-300` · function · ×9 files · ×8 uses

```ts
export async function lookPiSlots(): Promise<PiSlotsLook>
```

The pool as it is, read without a lock.

**`PiSlot`** · `src/pool/pi-slots.ts:31-36` · interface · ×6 files · ×8 uses

```ts
export interface PiSlot
```

**`SlotDependencies`** · `src/pool/pi-slots-folder.ts:28` · type · ×3 files · ×7 uses

```ts
export type SlotDependencies
```

The cross-repository dependencies a slot folder links, as shared checkouts of the plan `plan` (its name).

**`SlotOwner`** · `src/pool/pi-slots.ts:38-41` · interface · ×3 files · ×3 uses

```ts
export interface SlotOwner
```

**`acquireSlot`** · `src/pool/pi-slots.ts:121-137` · function · ×3 files · ×3 uses

```ts
export async function acquireSlot(input: {
  repo: string;
  checkout: SlotCheckout;
  dependencies?: SlotDependencies;
  owner: SlotOwner;
  prefer?: string;
  child?: boolean;
  stop: () => boolean;
  saveDeadHolderWork: SaveDeadHolderWork;
}): Promise<SlotLease | null>
```

A lease on a slot of `repo` whose folder is at exactly `checkout`, once this owner's queue turn came; null when
`stop()` turned true while queued. A `child` never queues, so it never gets null. `prefer`: the folder of the slot
to take while free. `saveDeadHolderWork` runs on every slot whose holder died, also on one evicted for this lease.
`dependencies`: the links the folder's `.deps/` holds (absent: none).

**`isAssistantEnd`** · `src/pool/pi-slot-host.ts:335` · constant · ×3 files · ×3 uses

```ts
export const isAssistantEnd
```

**`refreshSlotPackages`** · `src/pool/pi-slots-folder.ts:59-65` · function · ×3 files · ×3 uses

```ts
export async function refreshSlotPackages(dir: string): Promise<string[]>
```

Reinstalls the packages of the pi-slot folder `dir` whose lockfile differs from what its node_modules match; the package directories reinstalled (relative, "." the root).

**`AgentRun`** · `src/pool/pi-slot-host.ts:50-58` · interface · ×2 files · ×3 uses

```ts
export interface AgentRun
```

**`Assignment`** · `src/pool/pi-slot-host.ts:26-35` · interface · ×2 files · ×4 uses

```ts
export interface Assignment
```

**`SlotWait`** · `src/pool/pi-slot-host.ts:296-299` · interface · ×2 files · ×2 uses

```ts
export interface SlotWait
```

When a launch asked for its pi-slot and when it got it, ISO.

**`recordLaunch`** · `src/pool/pi-slot-host.ts:341-375` · function · ×2 files · ×2 uses

```ts
export async function recordLaunch(subject: LaunchSubject, assignment: Assignment, parts: PromptPartInput[], slotWait: SlotWait | null): Promise<LaunchRecord>
```

Records the `launch` fact of `assignment` (awaited: call it before `startAgent`) and the slot wait before it; the
answer records the provider events of the agent's events and, at its exit, its agent span. Never throws.

**`slotWaitingFor`** · `src/pool/test-slots.ts:92-95` · function · ×2 files · ×2 uses

```ts
export async function slotWaitingFor(pids: readonly number[]): Promise<SlotName | null>
```

Which queue one of `pids` waits for now, null when none.

**`startAgent`** · `src/pool/pi-slot-host.ts:134-150` · function · ×2 files · ×2 uses

```ts
export async function startAgent(lease: HostLease, assignment: Assignment): Promise<AgentRun>
```

Runs `assignment` in the slot's warm pi, starting or replacing its host first when needed.

**`LaunchRecord`** · `src/pool/pi-slot-host.ts:302-305` · interface · ×1 files · ×2 uses

```ts
export interface LaunchRecord
```

A recorded launch: give it every event of the agent, then its exit.

**`RATE_LIMIT_PATTERN`** · `src/pool/pi-slot-host.ts:309` · constant · ×1 files · ×1 uses

```ts
export const RATE_LIMIT_PATTERN
```

**`RunEnd`** · `src/pool/pi-slot-host.ts:40-43` · interface · ×1 files · ×5 uses

```ts
export interface RunEnd
```

**`SaveDeadHolderWork`** · `src/pool/pi-slots.ts:50` · type · ×1 files · ×1 uses

```ts
export type SaveDeadHolderWork
```

Saves what `deadHolder`, which died holding `slot` without `release`, left in its folder; throws to keep the folder.

**`SlotCheckout`** · `src/pool/pi-slots-folder.ts:26` · type · ×1 files · ×1 uses

```ts
export type SlotCheckout
```

**`SlotLease`** · `src/pool/pi-slots.ts:43-47` · interface · ×1 files · ×1 uses

```ts
export interface SlotLease
```

**`piSlotCap`** · `src/pool/pi-slots.ts:78-80` · function · ×1 files · ×1 uses

```ts
export function piSlotCap(env: Record<string, string | undefined>, memoryBytes: number): number
```

The machine-wide number of pi-slot folders: `FACTORY_PI_SLOTS` when a positive integer, else by memory.

**`pinSlot`** · `src/pool/pi-slots.ts:140-156` · function · ×1 files · ×1 uses

```ts
export async function pinSlot(input: {
  repo: string;
  checkout: SlotCheckout;
  dependencies?: SlotDependencies;
  owner: SlotOwner;
  saveDeadHolderWork: SaveDeadHolderWork;
}): Promise<PiSlot | null>
```

Leases a slot of `repo` at `checkout` at once and pins it to `owner`; null when no slot is free or evictable within the cap (never queues, never above the cap).

**`pool`** · `src/pool/pool.ts:83-152` · function · ×1 files · ×1 uses

```ts
export function pool<Owner>({ dir, size, pollMs }: { dir: string; size: number; pollMs: number }): Pool<Owner>
```

**`runInSlot`** · `src/pool/test-slots.ts:98-122` · function · ×1 files · ×1 uses

```ts
export async function runInSlot(argv: string[], slots: SlotPool = slotPool()): Promise<number>
```

`factory slot -- <command...>`: runs `argv` holding a slot (directly with `FACTORY_SLOT_HELD` set); its exit code.

**`slotPool`** · `src/pool/test-slots.ts:49-56` · function · ×1 files · ×2 uses

```ts
export function slotPool(name: SlotName = "test", env: Env = process.env): SlotPool
```

The queue `name` as this process's environment configures it.

**`unpinSlot`** · `src/pool/pi-slots.ts:165-168` · function · ×1 files · ×2 uses

```ts
export async function unpinSlot(owner: SlotOwner): Promise<void>
```

Frees the slot pinned to `owner` as a lease's release does (checkout detached, owner cleared, shrink to the cap); nothing when none is pinned.

**`withSlot`** · `src/pool/test-slots.ts:73-82` · function · ×1 files · ×1 uses

```ts
export async function withSlot(slots: SlotPool, stop: () => boolean, run: (env: Record<string, string>) => Promise<CommandResult>): Promise<CommandResult>
```

Runs `run` holding a slot, with the pool's `env` for its command; a wait that `stop()` ends answers as a killed command.
