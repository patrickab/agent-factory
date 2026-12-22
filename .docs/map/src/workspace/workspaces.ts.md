# `src/workspace/workspaces.ts`

Workspaces (contract `workspaces`): the record of an outside agent's long-lived worktree, its store and its open and…

## Directory

- [`src/workspace/`](../workspace.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)

## Imported by

- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/actions/actions-workspaces.ts`](../actions/actions-workspaces.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/workspace/workspace-land.ts`](workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](workspace-review-runner.ts.md)
- [`src/workspace/workspace-review.ts`](workspace-review.ts.md)
- [`src/workspace/workspace-sync.ts`](workspace-sync.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`findWorkspace`](#interface-findWorkspace) | function | ×6 | ×14 | By id or a unique prefix; `not_found` else. | `src/workspace/workspaces.ts:75-77` |
| [`WorkspaceRecord`](#interface-WorkspaceRecord) | interface | ×5 | ×24 |  | `src/workspace/workspaces.ts:27-44` |
| [`listWorkspaces`](#interface-listWorkspaces) | function | ×4 | ×4 | The workspaces that hold a worktree, oldest first; `repo` a primary checkout. | `src/workspace/workspaces.ts:80-85` |
| [`restingState`](#interface-restingState) | constant | ×4 | ×5 | The state of a workspace no job holds: `conflict` while markers remain, else `open`. | `src/workspace/workspaces.ts:72` |
| [`updateWorkspace`](#interface-updateWorkspace) | function | ×4 | ×10 | `change` applied to the record `id` (exact) under its lock, and written. | `src/workspace/workspaces.ts:100-102` |
| [`workspaceView`](#interface-workspaceView) | function | ×3 | ×8 | The published view: `base` and `behind` from git, `releasesAt` from `workspaceIdleDays`, `cost` the sum of `costs`,… | `src/workspace/workspaces.ts:109-114` |
| [`releaseWorkspace`](#interface-releaseWorkspace) | function | ×2 | ×2 | Frees the workspace's slot; its open work committed onto its branch first unless it landed. The branch stays while it… | `src/workspace/workspaces.ts:170-180` |
| [`openWorkspace`](#interface-openWorkspace) | function | ×1 | ×1 | A new workspace in state `open`; `repo` a primary checkout registered with `repos.add`. | `src/workspace/workspaces.ts:125-164` |
| [`releaseIdleWorkspaces`](#interface-releaseIdleWorkspaces) | function | ×1 | ×2 | Releases every open workspace idle longer than its repository's `workspaceIdleDays`; one landing or reviewing waits for… | `src/workspace/workspaces.ts:197-204` |
| [`withWorkspace`](#interface-withWorkspace) | function | ×1 | ×1 | `act` on the record `id` (exact), read under its lock that is held until `act` ends; `save` writes a changed record. | `src/workspace/workspaces.ts:88-97` |

<a id="interface-findWorkspace"></a>

**`findWorkspace`** · `src/workspace/workspaces.ts:75-77` · function · ×6 files · ×14 uses

```ts
export async function findWorkspace(id: string): Promise<WorkspaceRecord>
```

By id or a unique prefix; `not_found` else.

<a id="interface-WorkspaceRecord"></a>

**`WorkspaceRecord`** · `src/workspace/workspaces.ts:27-44` · interface · ×5 files · ×24 uses

```ts
export interface WorkspaceRecord
```

<a id="interface-listWorkspaces"></a>

**`listWorkspaces`** · `src/workspace/workspaces.ts:80-85` · function · ×4 files · ×4 uses

```ts
export async function listWorkspaces(filter: { repo?: string; owner?: string } = {}): Promise<WorkspaceRecord[]>
```

The workspaces that hold a worktree, oldest first; `repo` a primary checkout.

<a id="interface-restingState"></a>

**`restingState`** · `src/workspace/workspaces.ts:72` · constant · ×4 files · ×5 uses

```ts
export const restingState
```

The state of a workspace no job holds: `conflict` while markers remain, else `open`.

<a id="interface-updateWorkspace"></a>

**`updateWorkspace`** · `src/workspace/workspaces.ts:100-102` · function · ×4 files · ×10 uses

```ts
export function updateWorkspace(id: string, change: (record: WorkspaceRecord) => WorkspaceRecord): Promise<WorkspaceRecord>
```

`change` applied to the record `id` (exact) under its lock, and written.

<a id="interface-workspaceView"></a>

**`workspaceView`** · `src/workspace/workspaces.ts:109-114` · function · ×3 files · ×8 uses

```ts
export async function workspaceView(record: WorkspaceRecord): Promise<WorkspaceView>
```

The published view: `base` and `behind` from git, `releasesAt` from `workspaceIdleDays`, `cost` the sum of `costs`, `repo` the primary checkout as `repos.list` names it.

<a id="interface-releaseWorkspace"></a>

**`releaseWorkspace`** · `src/workspace/workspaces.ts:170-180` · function · ×2 files · ×2 uses

```ts
export async function releaseWorkspace(id: string): Promise<WorkspaceRecord>
```

Frees the workspace's slot; its open work committed onto its branch first unless it landed. The branch stays while
it holds commits its target lacks. Idempotent; refused while it lands. Under the record's lock: no land starts meanwhile.

<a id="interface-openWorkspace"></a>

**`openWorkspace`** · `src/workspace/workspaces.ts:125-164` · function · ×1 files · ×1 uses

```ts
export async function openWorkspace(input: { repo: string; title: string; owner?: string }): Promise<WorkspaceRecord>
```

A new workspace in state `open`; `repo` a primary checkout registered with `repos.add`.

<a id="interface-releaseIdleWorkspaces"></a>

**`releaseIdleWorkspaces`** · `src/workspace/workspaces.ts:197-204` · function · ×1 files · ×2 uses

```ts
export async function releaseIdleWorkspaces(): Promise<void>
```

Releases every open workspace idle longer than its repository's `workspaceIdleDays`; one landing or reviewing waits for its job.

<a id="interface-withWorkspace"></a>

**`withWorkspace`** · `src/workspace/workspaces.ts:88-97` · function · ×1 files · ×1 uses

```ts
export async function withWorkspace<T>(
  id: string,
  act: (record: WorkspaceRecord, save: (changed: WorkspaceRecord) => Promise<WorkspaceRecord>) => Promise<T>,
): Promise<T>
```

`act` on the record `id` (exact), read under its lock that is held until `act` ends; `save` writes a changed record.
