# `src/pool/pi-slots.ts`

Registry of pi-slot folders: leases, pins, machine-wide cap, LRU eviction and dead-holder work saving.

Built on pool.ts. `acquireSlot` queues for a lease of a slot of the repo (preferring a given folder), evicts the least recently used free slot at the cap, saves a dead holder's work first, prepares the folder via pi-slots-folder.ts and returns a SlotLease whose release detaches HEAD, clears the owner and shrinks back to the cap. `pinSlot` takes a slot at once and holds it for an owner without a living process (a workspace); `unpinSlot` frees it as a release does. `lookPiSlots` reads the pool without a lock.

Consumes:
- pool.ts (queue, pool.lock, tryHold, poolSize, sizeByMemory)
- pi-slots-folder.ts prepare/remove and SlotDependencies
- lock helpers, stopProcesses to end a slot's host before removal
- the acquirer's SaveDeadHolderWork (task/merge.ts saveDeadTaskWork)

Provides:
- acquireSlot, SlotLease, PiSlot, SlotOwner (kinds task, wave, plan, scout, workspace), PiSlotsLook, lookPiSlots
- pinSlot: null when no slot is free or evictable within the cap; never queues, never above the cap
- pinnedSlot(owner), unpinSlot(owner): unpin without a pin does nothing
- acquireSlot's optional `dependencies` input: linked into the folder's `.deps/`, absent = none
- piSlotCap (FACTORY_PI_SLOTS or memory ladder 2/10/20)

Invariants:
- A child never queues and, when every slot is held, gets a new slot above the cap
- A pin never consults the waiting queue: it may take a just-freed slot ahead of queued acquirers
- A new slot's state is written before its folder so folders never exceed the cap
- saveDeadHolderWork runs before any folder reset or removal of a slot whose holder died; a throw keeps the folder
- A failed prepare removes the slot so the next acquire starts fresh
- Release that leaves more slots than the cap and nobody queued removes the freed slot, unless it was pinned meanwhile
- A pinned slot counts in the cap but is never chosen, evicted, reset, removed or saved as a dead holder's
- A pin is written and its lease unlocked under pool.lock, since choosers read states before taking a lease
- A slot is marked pinned only after its folder is prepared; a pinner dying earlier leaves an ordinary dead holder
- lookPiSlots shows a slot's owner while its lease is held or it is pinned
- Cap and pool dir are read at each use

State:
- Per-slot slot.json (owner, lastUsedAt, optional `pinned`) + lease lock + host/ dir under factoryHome()/pi-slots
- A pin is slot state, not a pid lock: it outlives the process that took it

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
- [`src/task/commit-writer.ts`](../task/commit-writer.ts.md)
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
- [`src/workspace/workspaces.ts`](../workspace/workspaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`lookPiSlots`](#interface-lookPiSlots) | function | ×9 | ×8 | The pool as it is, read without a lock. | `src/pool/pi-slots.ts:289-300` |
| [`PiSlot`](#interface-PiSlot) | interface | ×6 | ×8 |  | `src/pool/pi-slots.ts:31-36` |
| [`SlotOwner`](#interface-SlotOwner) | interface | ×3 | ×3 |  | `src/pool/pi-slots.ts:38-41` |
| [`acquireSlot`](#interface-acquireSlot) | function | ×3 | ×3 | A lease on a slot of `repo` whose folder is at exactly `checkout`, once this owner's queue turn came; null when… | `src/pool/pi-slots.ts:121-137` |
| [`SaveDeadHolderWork`](#interface-SaveDeadHolderWork) | type | ×1 | ×1 | Saves what `deadHolder`, which died holding `slot` without `release`, left in its folder; throws to keep the folder. | `src/pool/pi-slots.ts:50` |
| [`SlotLease`](#interface-SlotLease) | interface | ×1 | ×1 |  | `src/pool/pi-slots.ts:43-47` |
| [`piSlotCap`](#interface-piSlotCap) | function | ×1 | ×1 | The machine-wide number of pi-slot folders: `FACTORY_PI_SLOTS` when a positive integer, else by memory. | `src/pool/pi-slots.ts:78-80` |
| [`pinSlot`](#interface-pinSlot) | function | ×1 | ×1 | Leases a slot of `repo` at `checkout` at once and pins it to `owner`; null when no slot is free or evictable within the… | `src/pool/pi-slots.ts:140-156` |
| [`unpinSlot`](#interface-unpinSlot) | function | ×1 | ×2 | Frees the slot pinned to `owner` as a lease's release does (checkout detached, owner cleared, shrink to the cap);… | `src/pool/pi-slots.ts:165-168` |
| [`PiSlotsLook`](#interface-PiSlotsLook) | interface | ×0 | ×0 |  | `src/pool/pi-slots.ts:52-56` |
| [`pinnedSlot`](#interface-pinnedSlot) | function | ×0 | ×0 | The slot pinned to `owner`; null when none. | `src/pool/pi-slots.ts:159-162` |

<a id="interface-lookPiSlots"></a>

**`lookPiSlots`** · `src/pool/pi-slots.ts:289-300` · function · ×9 files · ×8 uses

```ts
export async function lookPiSlots(): Promise<PiSlotsLook>
```

The pool as it is, read without a lock.

<a id="interface-PiSlot"></a>

**`PiSlot`** · `src/pool/pi-slots.ts:31-36` · interface · ×6 files · ×8 uses

```ts
export interface PiSlot
```

<a id="interface-SlotOwner"></a>

**`SlotOwner`** · `src/pool/pi-slots.ts:38-41` · interface · ×3 files · ×3 uses

```ts
export interface SlotOwner
```

<a id="interface-acquireSlot"></a>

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

<a id="interface-SaveDeadHolderWork"></a>

**`SaveDeadHolderWork`** · `src/pool/pi-slots.ts:50` · type · ×1 files · ×1 uses

```ts
export type SaveDeadHolderWork
```

Saves what `deadHolder`, which died holding `slot` without `release`, left in its folder; throws to keep the folder.

<a id="interface-SlotLease"></a>

**`SlotLease`** · `src/pool/pi-slots.ts:43-47` · interface · ×1 files · ×1 uses

```ts
export interface SlotLease
```

<a id="interface-piSlotCap"></a>

**`piSlotCap`** · `src/pool/pi-slots.ts:78-80` · function · ×1 files · ×1 uses

```ts
export function piSlotCap(env: Record<string, string | undefined>, memoryBytes: number): number
```

The machine-wide number of pi-slot folders: `FACTORY_PI_SLOTS` when a positive integer, else by memory.

<a id="interface-pinSlot"></a>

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

<a id="interface-unpinSlot"></a>

**`unpinSlot`** · `src/pool/pi-slots.ts:165-168` · function · ×1 files · ×2 uses

```ts
export async function unpinSlot(owner: SlotOwner): Promise<void>
```

Frees the slot pinned to `owner` as a lease's release does (checkout detached, owner cleared, shrink to the cap); nothing when none is pinned.

<a id="interface-PiSlotsLook"></a>

**`PiSlotsLook`** · `src/pool/pi-slots.ts:52-56` · interface · ×0 files · ×0 uses

```ts
export interface PiSlotsLook
```

<a id="interface-pinnedSlot"></a>

**`pinnedSlot`** · `src/pool/pi-slots.ts:159-162` · function · ×0 files · ×0 uses

```ts
export async function pinnedSlot(owner: SlotOwner): Promise<PiSlot | null>
```

The slot pinned to `owner`; null when none.
