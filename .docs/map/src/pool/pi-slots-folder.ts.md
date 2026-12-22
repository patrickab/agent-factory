# `src/pool/pi-slots-folder.ts`

Prepares, refreshes and removes a pi-slot's git-worktree folder: exactly a checkout, plus venv, node_modules and links.

Folder side of the pi-slot pool, called by pi-slots.ts while it holds the slot's lease. `prepareSlotFolder` creates the worktree (or resets/cleans an existing one) at a branch or commit, copies submodule files, rebuilds the overlay .venv (agent-venv), refreshes `node_modules` snapshots (agent-subvol) keyed by lockfile hash, running `hooks.after_create` after any clone, and finally links the lease's cross-repository dependencies into `.deps/`. `refreshSlotPackages` reruns only the package step on a folder whose lockfile changed since (a gate run, a preview start); `removeSlotFolder` tears it down.

Consumes:
- git helpers and runCommand (base/git.ts, base/run.ts)
- runAfterCreate hook (base/config.ts)
- linkDependencies (base/dependency-checkouts.ts) and WaveDependency (answers.ts)
- agent-venv and agent-subvol binaries when on PATH

Provides:
- prepareSlotFolder, removeSlotFolder, SlotCheckout ({branch}|{commit})
- refreshSlotPackages(dir): the package directories it reinstalled (relative, "." the root)
- SlotDependencies: the plan name plus the dependencies a folder links

Invariants:
- After prepare the folder has only tracked files of the checkout plus .venv, node_modules snapshots, submodule files and `.deps/` links; uncommitted changes are discarded, nothing is committed
- After every prepare, new or reused, `.deps/` holds exactly the given dependencies' links; absent dependencies leave no `.deps`, so a reused folder never shows another lease's links
- The reset's `git clean -x` keeps `/.deps`
- Any non-FactoryError step failure becomes FactoryError `failed` naming the step
- `<git dir>/pi-slot.packages.json` maps package dir to the lockfile hash its node_modules matches; a mismatch re-clones the snapshot from the primary checkout
- The packages record marks a slot folder: every prepare leaves it; refreshSlotPackages acts only on a worktree top level whose git dir holds it, else answers [] (a subdirectory of a slot folder included)
- refreshSlotPackages checks only the package dirs the record names: no `find` in the primary; with matching lockfiles it clones nothing, runs no hook and writes no record
- A missing branch/commit throws `not_found` before touching the folder

Facts:
- Lockfile list and search depth 4 mirror agent-worktree
- after_create also runs in a new folder that cloned nothing
- The primary checkout of a slot folder is the parent of its git common dir

## Directory

- [`src/pool/`](../pool.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/dependency-checkouts.ts`](../base/dependency-checkouts.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/pool/pi-slots.ts`](pi-slots.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/review-preview.ts`](../wave/review-preview.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/workspace/workspace-sync.ts`](../workspace/workspace-sync.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`SlotDependencies`](#interface-SlotDependencies) | type | ×4 | ×10 | The cross-repository dependencies a slot folder links, as shared checkouts of the plan `plan` (its name). | `src/pool/pi-slots-folder.ts:28` |
| [`refreshSlotPackages`](#interface-refreshSlotPackages) | function | ×3 | ×3 | Reinstalls the packages of the pi-slot folder `dir` whose lockfile differs from what its node_modules match; the… | `src/pool/pi-slots-folder.ts:59-65` |
| [`SlotCheckout`](#interface-SlotCheckout) | type | ×2 | ×4 |  | `src/pool/pi-slots-folder.ts:26` |
| [`prepareSlotFolder`](#interface-prepareSlotFolder) | function | ×1 | ×1 |  | `src/pool/pi-slots-folder.ts:41-56` |
| [`removeSlotFolder`](#interface-removeSlotFolder) | function | ×1 | ×1 |  | `src/pool/pi-slots-folder.ts:67-75` |

<a id="interface-SlotDependencies"></a>

**`SlotDependencies`** · `src/pool/pi-slots-folder.ts:28` · type · ×4 files · ×10 uses

```ts
export type SlotDependencies
```

The cross-repository dependencies a slot folder links, as shared checkouts of the plan `plan` (its name).

<a id="interface-refreshSlotPackages"></a>

**`refreshSlotPackages`** · `src/pool/pi-slots-folder.ts:59-65` · function · ×3 files · ×3 uses

```ts
export async function refreshSlotPackages(dir: string): Promise<string[]>
```

Reinstalls the packages of the pi-slot folder `dir` whose lockfile differs from what its node_modules match; the package directories reinstalled (relative, "." the root).

<a id="interface-SlotCheckout"></a>

**`SlotCheckout`** · `src/pool/pi-slots-folder.ts:26` · type · ×2 files · ×4 uses

```ts
export type SlotCheckout
```

<a id="interface-prepareSlotFolder"></a>

**`prepareSlotFolder`** · `src/pool/pi-slots-folder.ts:41-56` · function · ×1 files · ×1 uses

```ts
export async function prepareSlotFolder(repo: string, dir: string, checkout: SlotCheckout, dependencies?: SlotDependencies): Promise<void>
```

<a id="interface-removeSlotFolder"></a>

**`removeSlotFolder`** · `src/pool/pi-slots-folder.ts:67-75` · function · ×1 files · ×1 uses

```ts
export async function removeSlotFolder(repo: string, dir: string): Promise<void>
```
