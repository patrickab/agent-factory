# `src/task/worktree-sync.ts`

Brings a running coder's worktree up to a commit of its mainBranch (contract target-sync, task side). A merge, never a…

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/state.ts`](state.ts.md)
- [`src/task/tasks.ts`](tasks.ts.md)

## Imported by

- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/task/thread-task.ts`](thread-task.ts.md)
- [`src/workspace/workspace-sync.ts`](../workspace/workspace-sync.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`SYNC_MESSAGE_TYPE`](#interface-SYNC_MESSAGE_TYPE) | constant | ×2 | ×2 | Custom type of the message that tells the coder of a sync of its worktree. | `src/task/worktree-sync.ts:28` |
| [`boundarySync`](#interface-boundarySync) | function | ×2 | ×2 | Merges the mainBranch's tip into the worktree `cwd` of a running coder's `task`; the text the coder must read of it,… | `src/task/worktree-sync.ts:74-81` |
| [`worktreeRefusal`](#interface-worktreeRefusal) | function | ×2 | ×2 | Why the call of `tool` writing `paths` must not run: one lies outside the worktree `cwd`; null when it may. | `src/task/worktree-sync.ts:119-124` |
| [`SyncFacts`](#interface-SyncFacts) | interface | ×1 | ×1 | The plan's sync facts (`plan/sync-facts.ts`), handed in by the caller: this tier may not import them. | `src/task/worktree-sync.ts:31-37` |
| [`WorktreeSync`](#interface-WorktreeSync) | interface | ×1 | ×2 |  | `src/task/worktree-sync.ts:39-46` |
| [`syncWorktree`](#interface-syncWorktree) | function | ×1 | ×1 | Merges `commit` into the worktree `root` of `task`; null when HEAD holds it already, conflicts with it or a git… | `src/task/worktree-sync.ts:49-68` |

<a id="interface-SYNC_MESSAGE_TYPE"></a>

**`SYNC_MESSAGE_TYPE`** · `src/task/worktree-sync.ts:28` · constant · ×2 files · ×2 uses

```ts
export const SYNC_MESSAGE_TYPE
```

Custom type of the message that tells the coder of a sync of its worktree.

<a id="interface-boundarySync"></a>

**`boundarySync`** · `src/task/worktree-sync.ts:74-81` · function · ×2 files · ×2 uses

```ts
export async function boundarySync(exec: Exec, cwd: string, task: Pick<Task, "branch" | "mainBranch">, record: Pick<TaskRecord, "wave" | "repo" | "origin"> | undefined, facts: SyncFacts): Promise<string | null>
```

Merges the mainBranch's tip into the worktree `cwd` of a running coder's `task`; the text the coder must read of it,
null when none. A failure is logged and leaves the coder's turn as it is.

<a id="interface-worktreeRefusal"></a>

**`worktreeRefusal`** · `src/task/worktree-sync.ts:119-124` · function · ×2 files · ×2 uses

```ts
export function worktreeRefusal(tool: string, paths: readonly string[], cwd: string): string | null
```

Why the call of `tool` writing `paths` must not run: one lies outside the worktree `cwd`; null when it may.

<a id="interface-SyncFacts"></a>

**`SyncFacts`** · `src/task/worktree-sync.ts:31-37` · interface · ×1 files · ×1 uses

```ts
export interface SyncFacts
```

The plan's sync facts (`plan/sync-facts.ts`), handed in by the caller: this tier may not import them.

<a id="interface-WorktreeSync"></a>

**`WorktreeSync`** · `src/task/worktree-sync.ts:39-46` · interface · ×1 files · ×2 uses

```ts
export interface WorktreeSync
```

<a id="interface-syncWorktree"></a>

**`syncWorktree`** · `src/task/worktree-sync.ts:49-68` · function · ×1 files · ×1 uses

```ts
export async function syncWorktree(exec: Exec, root: string, task: Pick<Task, "branch" | "mainBranch">, commit: string): Promise<WorktreeSync | null>
```

Merges `commit` into the worktree `root` of `task`; null when HEAD holds it already, conflicts with it or a git operation is in progress.
