# `src/workspace/workspace-land.ts`

Lands a workspace's work on its target as a detached job through the factory's one merge, at most once.

Behind `workspaces.land`: `startLand` puts the record in `landing` under the job's lock and spawns the runner; the job commits the worktree with the committer's message, merges it with `mergeTask` as a task outside a wave does, then pushes, starts `hooks.after_land` and releases the workspace. A refusal returns the record to its resting state (`open`, or `conflict` when the refusal is a conflict) with `lastLand` naming why.

Consumes:
- mergeTask with gates + task_gates, baseEnv, roundGates [] (no round ran them), renderFailed, ignoreStaleNotes
- writeCommitMessage (task/commit-writer.ts) in a withRoleSlot slot at a snapshot commit, owner and caller {kind: workspace, id}
- conflictMarkerFiles against HEAD on the worktree snapshot: the sync's marker check
- pushLanded and startLandHook (task/land-hook.ts)
- findWorkspace, updateWorkspace, releaseWorkspace, listWorkspaces, restingState (workspaces.ts)
- resumeReview (workspace-review.ts) for resumeWorkspaceJob
- job.ts startJob, readJob

Provides:
- startLand: the namespace's step
- resumeWorkspaceJob: the one resume of an interrupted land or review, used by actions-workspaces.ts and actions-tasks.ts; resumeLand stays private
- landJob: the job kind; landWorkspace: the runner's work
- recordLandIntent: writes the merge intent a resume reads

Invariants:
- The `landing` state is written while the starter holds the job lock, so a reader never resumes a land whose runner is starting
- A resumed land whose intent commit the target holds merges nothing: it finishes push, hook and release
- An error after the target holds the intent's commit is no refusal: it is rethrown, the record stays `landing` and the intent file is kept, so the next resume finishes the landing
- The record stays `landing` until push and hook started; `landed` is written right before the release
- Empty (no diff of the worktree snapshot against the merge base) and uncommitted conflict markers are refused before the committer runs and before anything is committed
- A refusal that checked the markers keeps `conflict` only for reason conflict and clears it otherwise; a `failed` refusal from the catch never checked them and keeps `conflict`; the state after a refusal is `restingState` of the resulting conflict (the helper review also uses)
- A thrown error while the record is `landing` (target not yet holding the intent) ends as `failed`; one after `landed` (the release) is only logged by the runner, the record stays `landed`

State:
- <factory home>/workspace-lands/: <id>.lock and <id>.log of the job, <id>.intent.json the merge intent (removed at the job's normal end, kept for a rethrown resume), <id>/committer the committer's sessions

Facts:
- MergeResult dirty and stale_notes cannot occur for a workspace; mapped to failed
- Committer cost is appended to the record's costs as role committer

## Directory

- [`src/workspace/`](../workspace.md)

## Imports

- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/job.ts`](../base/job.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/commit-writer.ts`](../task/commit-writer.ts.md)
- [`src/task/commitmsg.ts`](../task/commitmsg.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/workspace/workspace-review.ts`](workspace-review.ts.md)
- [`src/workspace/workspaces.ts`](workspaces.ts.md)

## Imported by

- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/actions/actions-workspaces.ts`](../actions/actions-workspaces.ts.md)
- [`src/workspace/workspace-land-runner.ts`](workspace-land-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`resumeWorkspaceJob`](#interface-resumeWorkspaceJob) | function | ×2 | ×3 | Starts the interrupted job of a `landing` or `reviewing` record again; nothing for any other. | `src/workspace/workspace-land.ts:89-92` |
| [`landJob`](#interface-landJob) | constant | ×1 | ×1 |  | `src/workspace/workspace-land.ts:43-51` |
| [`landWorkspace`](#interface-landWorkspace) | function | ×1 | ×1 | The land job's work (its runner calls it): lands the `landing` workspace `id` or records why not. | `src/workspace/workspace-land.ts:101-121` |
| [`startLand`](#interface-startLand) | function | ×1 | ×1 | Puts the workspace in state `landing` at once and starts its land job. | `src/workspace/workspace-land.ts:54-75` |
| [`recordLandIntent`](#interface-recordLandIntent) | function | ×0 | ×0 | Records the intent of the land's merge right before the target moves; the resume reads it. | `src/workspace/workspace-land.ts:95-98` |

<a id="interface-resumeWorkspaceJob"></a>

**`resumeWorkspaceJob`** · `src/workspace/workspace-land.ts:89-92` · function · ×2 files · ×3 uses

```ts
export async function resumeWorkspaceJob(record: WorkspaceRecord, env: RunnerEnv): Promise<void>
```

Starts the interrupted job of a `landing` or `reviewing` record again; nothing for any other.

<a id="interface-landJob"></a>

**`landJob`** · `src/workspace/workspace-land.ts:43-51` · constant · ×1 files · ×1 uses

```ts
export const landJob: JobKind<WorkspaceRecord>
```

<a id="interface-landWorkspace"></a>

**`landWorkspace`** · `src/workspace/workspace-land.ts:101-121` · function · ×1 files · ×1 uses

```ts
export async function landWorkspace(id: string, env: RunnerEnv): Promise<void>
```

The land job's work (its runner calls it): lands the `landing` workspace `id` or records why not.

<a id="interface-startLand"></a>

**`startLand`** · `src/workspace/workspace-land.ts:54-75` · function · ×1 files · ×1 uses

```ts
export async function startLand(id: string, env: RunnerEnv): Promise<WorkspaceRecord>
```

Puts the workspace in state `landing` at once and starts its land job.

<a id="interface-recordLandIntent"></a>

**`recordLandIntent`** · `src/workspace/workspace-land.ts:95-98` · function · ×0 files · ×0 uses

```ts
export async function recordLandIntent(id: string, intent: MergeIntentData): Promise<void>
```

Records the intent of the land's merge right before the target moves; the resume reads it.
