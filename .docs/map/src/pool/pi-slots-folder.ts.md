# `src/pool/pi-slots-folder.ts`

Prepares and removes the git-worktree folder of a pi-slot: exactly a checkout, plus venv and node_modules snapshots.

Folder side of the pi-slot pool, called by pi-slots.ts while it holds the slot's lease. `prepareSlotFolder` creates the worktree (or resets/cleans an existing one) at a branch or commit, copies submodule files, rebuilds the overlay .venv (agent-venv) and refreshes `node_modules` snapshots (agent-subvol) keyed by lockfile hash, running `hooks.after_create` after any clone. `removeSlotFolder` tears it down.

Consumes:
- git helpers and runCommand (base/git.ts, base/run.ts)
- runAfterCreate hook (base/config.ts)
- agent-venv and agent-subvol binaries when on PATH

Provides:
- prepareSlotFolder, removeSlotFolder, SlotCheckout ({branch}|{commit})

Invariants:
- After prepare the folder has only tracked files of the checkout plus .venv, node_modules snapshots and submodule files; uncommitted changes are discarded, nothing is committed
- Any non-FactoryError step failure becomes FactoryError `failed` naming the step
- `<git dir>/pi-slot.packages.json` maps package dir to the lockfile hash its node_modules matches; a mismatch re-clones the snapshot
- A missing branch/commit throws `not_found` before touching the folder

Facts:
- Lockfile list and search depth 4 mirror agent-worktree
- after_create also runs in a new folder that cloned nothing

## Directory

- [`src/pool/`](../pool.md)

## Imports

- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/pool/pi-slots.ts`](pi-slots.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`SlotCheckout`](#interface-SlotCheckout) | type | ×2 | ×3 |  | `src/pool/pi-slots-folder.ts:20` |
| [`prepareSlotFolder`](#interface-prepareSlotFolder) | function | ×1 | ×1 |  | `src/pool/pi-slots-folder.ts:31-45` |
| [`removeSlotFolder`](#interface-removeSlotFolder) | function | ×1 | ×1 |  | `src/pool/pi-slots-folder.ts:47-55` |

<a id="interface-SlotCheckout"></a>

**`SlotCheckout`** · `src/pool/pi-slots-folder.ts:20` · type · ×2 files · ×3 uses

```ts
export type SlotCheckout
```

<a id="interface-prepareSlotFolder"></a>

**`prepareSlotFolder`** · `src/pool/pi-slots-folder.ts:31-45` · function · ×1 files · ×1 uses

```ts
export async function prepareSlotFolder(repo: string, dir: string, checkout: SlotCheckout): Promise<void>
```

<a id="interface-removeSlotFolder"></a>

**`removeSlotFolder`** · `src/pool/pi-slots-folder.ts:47-55` · function · ×1 files · ×1 uses

```ts
export async function removeSlotFolder(repo: string, dir: string): Promise<void>
```
