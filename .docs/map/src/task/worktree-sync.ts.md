# `src/task/worktree-sync.ts`

Brings a running coder's worktree up to a commit of its mainBranch (contract target-sync, task side). A merge, never a…

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/task/state.ts`](state.ts.md)

## Imported by

- [`src/pi/task-session.ts`](../pi/task-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`syncWorktree`](#interface-syncWorktree) | function | ×1 | ×1 | Merges `commit` into the worktree `root` of `task`; null when HEAD holds it already, conflicts with it or a git… | `src/task/worktree-sync.ts:27-46` |
| [`WorktreeSync`](#interface-WorktreeSync) | interface | ×0 | ×0 |  | `src/task/worktree-sync.ts:17-24` |

<a id="interface-syncWorktree"></a>

**`syncWorktree`** · `src/task/worktree-sync.ts:27-46` · function · ×1 files · ×1 uses

```ts
export async function syncWorktree(exec: Exec, root: string, task: Pick<Task, "branch" | "mainBranch">, commit: string): Promise<WorktreeSync | null>
```

Merges `commit` into the worktree `root` of `task`; null when HEAD holds it already, conflicts with it or a git operation is in progress.

<a id="interface-WorktreeSync"></a>

**`WorktreeSync`** · `src/task/worktree-sync.ts:17-24` · interface · ×0 files · ×0 uses

```ts
export interface WorktreeSync
```
