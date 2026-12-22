# `src/workspace/workspace-sync.ts`

`workspaces.sync`: brings the target's green tip into a workspace's worktree at its agent's turn boundary (contract…

## Directory

- [`src/workspace/`](../workspace.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/sync-facts.ts`](../plan/sync-facts.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/task/worktree-sync.ts`](../task/worktree-sync.ts.md)
- [`src/workspace/workspaces.ts`](workspaces.ts.md)

## Imported by

- [`src/actions/actions-workspaces.ts`](../actions/actions-workspaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`syncWorkspace`](#interface-syncWorkspace) | function | ×1 | ×1 |  | `src/workspace/workspace-sync.ts:24-42` |

<a id="interface-syncWorkspace"></a>

**`syncWorkspace`** · `src/workspace/workspace-sync.ts:24-42` · function · ×1 files · ×1 uses

```ts
export async function syncWorkspace(id: string, env: RunnerEnv): Promise<WorkspaceSync>
```
