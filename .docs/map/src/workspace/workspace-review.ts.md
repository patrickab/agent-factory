# `src/workspace/workspace-review.ts`

`workspaces.review`: the factory reviewer judges a workspace's diff against its base, as a detached job (contract…

## Directory

- [`src/workspace/`](../workspace.md)

## Imports

- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/job.ts`](../base/job.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/workspace/workspaces.ts`](workspaces.ts.md)

## Imported by

- [`src/actions/actions-workspaces.ts`](../actions/actions-workspaces.ts.md)
- [`src/workspace/workspace-land.ts`](workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](workspace-review-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`dropReviewSnapshot`](#interface-dropReviewSnapshot) | function | ×1 | ×2 |  | `src/workspace/workspace-review.ts:26-28` |
| [`resumeReview`](#interface-resumeReview) | function | ×1 | ×1 | Starts an interrupted review of a `reviewing` workspace again; nothing while its job runs. | `src/workspace/workspace-review.ts:75-82` |
| [`reviewDir`](#interface-reviewDir) | constant | ×1 | ×1 | The directory of a workspace's review job: its lock, log and the reviewer's session dir. | `src/workspace/workspace-review.ts:21` |
| [`reviewJob`](#interface-reviewJob) | constant | ×1 | ×1 |  | `src/workspace/workspace-review.ts:30-38` |
| [`reviewSnapshotRef`](#interface-reviewSnapshotRef) | constant | ×1 | ×1 | The ref that keeps the snapshot of the reviewed worktree alive while its review runs. | `src/workspace/workspace-review.ts:24` |
| [`startReview`](#interface-startReview) | function | ×1 | ×1 | Puts the workspace in state `reviewing` with its review running at once and starts the review job. | `src/workspace/workspace-review.ts:41-67` |

<a id="interface-dropReviewSnapshot"></a>

**`dropReviewSnapshot`** · `src/workspace/workspace-review.ts:26-28` · function · ×1 files · ×2 uses

```ts
export async function dropReviewSnapshot(repo: string, id: string): Promise<void>
```

<a id="interface-resumeReview"></a>

**`resumeReview`** · `src/workspace/workspace-review.ts:75-82` · function · ×1 files · ×1 uses

```ts
export async function resumeReview(record: WorkspaceRecord, env: RunnerEnv): Promise<void>
```

Starts an interrupted review of a `reviewing` workspace again; nothing while its job runs.

<a id="interface-reviewDir"></a>

**`reviewDir`** · `src/workspace/workspace-review.ts:21` · constant · ×1 files · ×1 uses

```ts
export const reviewDir
```

The directory of a workspace's review job: its lock, log and the reviewer's session dir.

<a id="interface-reviewJob"></a>

**`reviewJob`** · `src/workspace/workspace-review.ts:30-38` · constant · ×1 files · ×1 uses

```ts
export const reviewJob: JobKind<WorkspaceRecord>
```

<a id="interface-reviewSnapshotRef"></a>

**`reviewSnapshotRef`** · `src/workspace/workspace-review.ts:24` · constant · ×1 files · ×1 uses

```ts
export const reviewSnapshotRef
```

The ref that keeps the snapshot of the reviewed worktree alive while its review runs.

<a id="interface-startReview"></a>

**`startReview`** · `src/workspace/workspace-review.ts:41-67` · function · ×1 files · ×1 uses

```ts
export async function startReview(id: string, env: RunnerEnv): Promise<WorkspaceRecord>
```

Puts the workspace in state `reviewing` with its review running at once and starts the review job.
