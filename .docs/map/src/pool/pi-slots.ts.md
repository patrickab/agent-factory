# `src/pool/pi-slots.ts`

Registry of pi-slot folders: leases, machine-wide cap, LRU eviction and dead-holder work saving.

Built on pool.ts. Keeps per-slot state under `<factory home>/pi-slots/<sha1 key>/` (slot.json, `lease` pid lock, `host/`). `acquireSlot` queues for a lease of a slot of the repo (preferring a given folder), evicts the least recently used free slot at the cap, saves a dead holder's work first, prepares the folder via pi-slots-folder.ts (checkout plus the lease's `dependencies` links) and returns a SlotLease whose release detaches HEAD, clears the owner and shrinks back to the cap. `lookPiSlots` reads the pool without a lock.

Consumes:
- pool.ts (queue, tryHold, poolSize, sizeByMemory)
- pi-slots-folder.ts prepare/remove and SlotDependencies
- lock helpers, stopProcesses to end a slot's host before removal
- the acquirer's SaveDeadHolderWork (task/merge.ts saveDeadTaskWork)

Provides:
- acquireSlot, SlotLease, PiSlot, SlotOwner, PiSlotsLook, lookPiSlots
- acquireSlot's optional `dependencies` input: linked into the folder's `.deps/`, absent = none
- piSlotCap (FACTORY_PI_SLOTS or memory ladder 2/10/20)

Invariants:
- A child never queues and, when every slot is held, gets a new slot above the cap
- A new slot's state is written before its folder so folders never exceed the cap
- saveDeadHolderWork runs before any folder reset or removal of a slot whose holder died; a throw keeps the folder
- A failed prepare removes the slot so the next acquire starts fresh
- Release that leaves more slots than the cap and nobody queued removes the freed slot
- Cap and pool dir are read at each use

State:
- Per-slot slot.json + lease lock + host/ dir under factoryHome()/pi-slots

## Directory

- [`src/pool/`](../pool.md)

## Imports

- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots-folder.ts`](pi-slots-folder.ts.md)
- [`src/pool/pool.ts`](pool.ts.md)

## Imported by

- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/task/core-test-kit.ts`](../task/core-test-kit.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/scout-caller.ts`](../wave/scout-caller.ts.md)
- [`src/wave/wave-cancel.ts`](../wave/wave-cancel.ts.md)
- [`src/wave/wave-process.ts`](../wave/wave-process.ts.md)
- [`src/wave/wave-test-kit.ts`](../wave/wave-test-kit.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`lookPiSlots`](#interface-lookPiSlots) | function | ×9 | ×8 | The pool as it is, read without a lock. | `src/pool/pi-slots.ts:240-248` |
| [`PiSlot`](#interface-PiSlot) | interface | ×5 | ×7 |  | `src/pool/pi-slots.ts:27-32` |
| [`acquireSlot`](#interface-acquireSlot) | function | ×3 | ×3 | A lease on a slot of `repo` whose folder is at exactly `checkout`, once this owner's queue turn came; null when… | `src/pool/pi-slots.ts:112-128` |
| [`SlotOwner`](#interface-SlotOwner) | interface | ×2 | ×2 |  | `src/pool/pi-slots.ts:34-37` |
| [`SaveDeadHolderWork`](#interface-SaveDeadHolderWork) | type | ×1 | ×1 | Saves what `deadHolder`, which died holding `slot` without `release`, left in its folder; throws to keep the folder. | `src/pool/pi-slots.ts:46` |
| [`SlotLease`](#interface-SlotLease) | interface | ×1 | ×1 |  | `src/pool/pi-slots.ts:39-43` |
| [`PiSlotsLook`](#interface-PiSlotsLook) | interface | ×0 | ×0 |  | `src/pool/pi-slots.ts:48-52` |
| [`piSlotCap`](#interface-piSlotCap) | function | ×0 | ×0 | The machine-wide number of pi-slot folders: `FACTORY_PI_SLOTS` when a positive integer, else by memory. | `src/pool/pi-slots.ts:73-75` |

<a id="interface-lookPiSlots"></a>

**`lookPiSlots`** · `src/pool/pi-slots.ts:240-248` · function · ×9 files · ×8 uses

```ts
export async function lookPiSlots(): Promise<PiSlotsLook>
```

The pool as it is, read without a lock.

<a id="interface-PiSlot"></a>

**`PiSlot`** · `src/pool/pi-slots.ts:27-32` · interface · ×5 files · ×7 uses

```ts
export interface PiSlot
```

<a id="interface-acquireSlot"></a>

**`acquireSlot`** · `src/pool/pi-slots.ts:112-128` · function · ×3 files · ×3 uses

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

<a id="interface-SlotOwner"></a>

**`SlotOwner`** · `src/pool/pi-slots.ts:34-37` · interface · ×2 files · ×2 uses

```ts
export interface SlotOwner
```

<a id="interface-SaveDeadHolderWork"></a>

**`SaveDeadHolderWork`** · `src/pool/pi-slots.ts:46` · type · ×1 files · ×1 uses

```ts
export type SaveDeadHolderWork
```

Saves what `deadHolder`, which died holding `slot` without `release`, left in its folder; throws to keep the folder.

<a id="interface-SlotLease"></a>

**`SlotLease`** · `src/pool/pi-slots.ts:39-43` · interface · ×1 files · ×1 uses

```ts
export interface SlotLease
```

<a id="interface-PiSlotsLook"></a>

**`PiSlotsLook`** · `src/pool/pi-slots.ts:48-52` · interface · ×0 files · ×0 uses

```ts
export interface PiSlotsLook
```

<a id="interface-piSlotCap"></a>

**`piSlotCap`** · `src/pool/pi-slots.ts:73-75` · function · ×0 files · ×0 uses

```ts
export function piSlotCap(env: Record<string, string | undefined>, memoryBytes: number): number
```

The machine-wide number of pi-slot folders: `FACTORY_PI_SLOTS` when a positive integer, else by memory.
