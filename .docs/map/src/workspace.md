# `src/workspace`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                                    | Description |
| ----------------------------------------------------------------------- | --- |
| [`workspace-land-runner.ts`](workspace/workspace-land-runner.ts.md)     | `bun workspace-land-runner.ts &lt;workspace id>`: the detached runner of one workspace's land job (`landJob`). `startLand`… |
| [`workspace-land.ts`](workspace/workspace-land.ts.md)                   | Lands a workspace's work on its target as a detached job through the factory's one merge, at most once. |
| [`workspace-review-runner.ts`](workspace/workspace-review-runner.ts.md) | `bun workspace-review-runner.ts &lt;workspace id>`: the detached runner of one workspace review (`workspace-review.ts`… |
| [`workspace-review.ts`](workspace/workspace-review.ts.md)               | `workspaces.review`: the factory reviewer judges a workspace's diff against its base, as a detached job (contract… |
| [`workspace-sync.ts`](workspace/workspace-sync.ts.md)                   | `workspaces.sync`: brings the target's green tip into a workspace's worktree at its agent's turn boundary (contract… |
| [`workspaces.ts`](workspace/workspaces.ts.md)                           | Workspaces (contract `workspaces`): the record of an outside agent's long-lived worktree, its store and its open and… |

## Imports from

- [`src/`](../src.md)
- [`src/agents/`](agents.md)
- [`src/base/`](base.md)
- [`src/plan/`](plan.md)
- [`src/pool/`](pool.md)
- [`src/task/`](task.md)

## Imported by

- [`src/actions/`](actions.md)
- [`src/views/`](views.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`workspaceView`](workspace/workspaces.ts.md#interface-workspaceView) | function | ×3 | ×8 | The published view: `base` and `behind` from git, `releasesAt` from `workspaceIdleDays`, `cost` the sum of `costs`,… | `src/workspace/workspaces.ts:109-114` |
| [`findWorkspace`](workspace/workspaces.ts.md#interface-findWorkspace) | function | ×2 | ×6 | By id or a unique prefix; `not_found` else. | `src/workspace/workspaces.ts:75-77` |
| [`listWorkspaces`](workspace/workspaces.ts.md#interface-listWorkspaces) | function | ×2 | ×2 | The workspaces that hold a worktree, oldest first; `repo` a primary checkout. | `src/workspace/workspaces.ts:80-85` |
| [`resumeWorkspaceJob`](workspace/workspace-land.ts.md#interface-resumeWorkspaceJob) | function | ×2 | ×3 | Starts the interrupted job of a `landing` or `reviewing` record again; nothing for any other. | `src/workspace/workspace-land.ts:89-92` |
| [`WorkspaceRecord`](workspace/workspaces.ts.md#interface-WorkspaceRecord) | interface | ×1 | ×1 |  | `src/workspace/workspaces.ts:27-44` |
| [`openWorkspace`](workspace/workspaces.ts.md#interface-openWorkspace) | function | ×1 | ×1 | A new workspace in state `open`; `repo` a primary checkout registered with `repos.add`. | `src/workspace/workspaces.ts:125-164` |
| [`releaseIdleWorkspaces`](workspace/workspaces.ts.md#interface-releaseIdleWorkspaces) | function | ×1 | ×2 | Releases every open workspace idle longer than its repository's `workspaceIdleDays`; one landing or reviewing waits for… | `src/workspace/workspaces.ts:197-204` |
| [`releaseWorkspace`](workspace/workspaces.ts.md#interface-releaseWorkspace) | function | ×1 | ×1 | Frees the workspace's slot; its open work committed onto its branch first unless it landed. The branch stays while it… | `src/workspace/workspaces.ts:170-180` |
| [`startLand`](workspace/workspace-land.ts.md#interface-startLand) | function | ×1 | ×1 | Puts the workspace in state `landing` at once and starts its land job. | `src/workspace/workspace-land.ts:54-75` |
| [`startReview`](workspace/workspace-review.ts.md#interface-startReview) | function | ×1 | ×1 | Puts the workspace in state `reviewing` with its review running at once and starts the review job. | `src/workspace/workspace-review.ts:41-67` |
| [`syncWorkspace`](workspace/workspace-sync.ts.md#interface-syncWorkspace) | function | ×1 | ×1 |  | `src/workspace/workspace-sync.ts:24-42` |
| [`updateWorkspace`](workspace/workspaces.ts.md#interface-updateWorkspace) | function | ×1 | ×1 | `change` applied to the record `id` (exact) under its lock, and written. | `src/workspace/workspaces.ts:100-102` |

**`workspaceView`** · `src/workspace/workspaces.ts:109-114` · function · ×3 files · ×8 uses

```ts
export async function workspaceView(record: WorkspaceRecord): Promise<WorkspaceView>
```

The published view: `base` and `behind` from git, `releasesAt` from `workspaceIdleDays`, `cost` the sum of `costs`, `repo` the primary checkout as `repos.list` names it.

**`findWorkspace`** · `src/workspace/workspaces.ts:75-77` · function · ×2 files · ×6 uses

```ts
export async function findWorkspace(id: string): Promise<WorkspaceRecord>
```

By id or a unique prefix; `not_found` else.

**`listWorkspaces`** · `src/workspace/workspaces.ts:80-85` · function · ×2 files · ×2 uses

```ts
export async function listWorkspaces(filter: { repo?: string; owner?: string } = {}): Promise<WorkspaceRecord[]>
```

The workspaces that hold a worktree, oldest first; `repo` a primary checkout.

**`resumeWorkspaceJob`** · `src/workspace/workspace-land.ts:89-92` · function · ×2 files · ×3 uses

```ts
export async function resumeWorkspaceJob(record: WorkspaceRecord, env: RunnerEnv): Promise<void>
```

Starts the interrupted job of a `landing` or `reviewing` record again; nothing for any other.

**`WorkspaceRecord`** · `src/workspace/workspaces.ts:27-44` · interface · ×1 files · ×1 uses

```ts
export interface WorkspaceRecord
```

**`openWorkspace`** · `src/workspace/workspaces.ts:125-164` · function · ×1 files · ×1 uses

```ts
export async function openWorkspace(input: { repo: string; title: string; owner?: string }): Promise<WorkspaceRecord>
```

A new workspace in state `open`; `repo` a primary checkout registered with `repos.add`.

**`releaseIdleWorkspaces`** · `src/workspace/workspaces.ts:197-204` · function · ×1 files · ×2 uses

```ts
export async function releaseIdleWorkspaces(): Promise<void>
```

Releases every open workspace idle longer than its repository's `workspaceIdleDays`; one landing or reviewing waits for its job.

**`releaseWorkspace`** · `src/workspace/workspaces.ts:170-180` · function · ×1 files · ×1 uses

```ts
export async function releaseWorkspace(id: string): Promise<WorkspaceRecord>
```

Frees the workspace's slot; its open work committed onto its branch first unless it landed. The branch stays while
it holds commits its target lacks. Idempotent; refused while it lands. Under the record's lock: no land starts meanwhile.

**`startLand`** · `src/workspace/workspace-land.ts:54-75` · function · ×1 files · ×1 uses

```ts
export async function startLand(id: string, env: RunnerEnv): Promise<WorkspaceRecord>
```

Puts the workspace in state `landing` at once and starts its land job.

**`startReview`** · `src/workspace/workspace-review.ts:41-67` · function · ×1 files · ×1 uses

```ts
export async function startReview(id: string, env: RunnerEnv): Promise<WorkspaceRecord>
```

Puts the workspace in state `reviewing` with its review running at once and starts the review job.

**`syncWorkspace`** · `src/workspace/workspace-sync.ts:24-42` · function · ×1 files · ×1 uses

```ts
export async function syncWorkspace(id: string, env: RunnerEnv): Promise<WorkspaceSync>
```

**`updateWorkspace`** · `src/workspace/workspaces.ts:100-102` · function · ×1 files · ×1 uses

```ts
export function updateWorkspace(id: string, change: (record: WorkspaceRecord) => WorkspaceRecord): Promise<WorkspaceRecord>
```

`change` applied to the record `id` (exact) under its lock, and written.
