# `src/views/tree-input.ts`

The one assembly of the factory tree's input over wave looks (`waves.list`, Pi widget), plus the notifier's inputs.

`treeInput` joins a listing's wave looks with the session's agents outside waves, its brainstorm, its ended waves as kept folds (computed with the async `keptOf`, table included, when missing, else reported `unknown`), plan views, map reports, plan identities and the open workspaces. `noticeInputs` gathers what the notifier judges for a session. `sessionAgents`/`taskAgents` list agents outside waves.

Consumes:
- plan/brainstorm, plan-store, plan-state, plan-views
- task-views (taskLook, readScouts), tasks.ts
- wave-store/wave-views/wave-kept/wave-record
- agents/map-use readMapReport
- view-rows.ts types and LISTED_WINDOW
- workspace/workspaces.ts listWorkspaces and workspaceView

Provides:
- treeInput, noticeInputs, sessionAgents, taskAgents

Invariants:
- Rows come from wave-views' builders (`coderRow`, `scoutAgentRow`) only
- A wave reports to a session when it declared it, or when it has no origin, belongs to a plan and lies in the session's repo (contract supervisor-notice-routing)
- Ids in `skip` are not even read (the notifier's finished, delivered ones)
- Workspaces: those not released or landed of `repo` (a primary checkout), every such one without `repo`; noticeInputs passes the session's repo

Facts:
- Each open workspace costs a workspaceView read (two git commands) per tree input

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/agents/map-use.ts`](../agents/map-use.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/brainstorm.ts`](../plan/brainstorm.ts.md)
- [`src/plan/plan-state.ts`](../plan/plan-state.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/views/view-rows.ts`](view-rows.ts.md)
- [`src/wave/wave-kept.ts`](../wave/wave-kept.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)
- [`src/workspace/workspaces.ts`](../workspace/workspaces.ts.md)

## Imported by

- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/views/brainstorm-answer.ts`](brainstorm-answer.ts.md)
- [`src/views/wave-answers.ts`](wave-answers.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`noticeInputs`](#interface-noticeInputs) | function | ×1 | ×1 | What notifications (`notify.ts`) judge for the Pi session `origin` of the repository `repo` (null: none), and its… | `src/views/tree-input.ts:84-106` |
| [`taskAgents`](#interface-taskAgents) | function | ×1 | ×1 | The agents of a task outside a wave: its coder and its scouts. | `src/views/tree-input.ts:39-43` |
| [`treeInput`](#interface-treeInput) | function | ×1 | ×1 | The tree's input over a listing's wave `looks`. With `origin` its agents outside waves and its brainstorm join; with… | `src/views/tree-input.ts:51-65` |
| [`sessionAgents`](#interface-sessionAgents) | function | ×0 | ×0 | The agents of the Pi session `origin` that belong to no wave, by `started`: per task it started outside a wave the… | `src/views/tree-input.ts:30-36` |

<a id="interface-noticeInputs"></a>

**`noticeInputs`** · `src/views/tree-input.ts:84-106` · function · ×1 files · ×1 uses

```ts
export async function noticeInputs(
  origin: string,
  skip: { tasks?: ReadonlySet<string>; waves?: ReadonlySet<string>; peers?: ReadonlySet<string> } = {},
  repo: string | null = null,
): Promise<{ tasks: TaskView[]; waves: WaveLook[]; tree: TreeInput; settled: string[]; peers: { tasks: TaskView[]; waves: WaveFile[] } }>
```

What notifications (`notify.ts`) judge for the Pi session `origin` of the repository `repo` (null: none), and its
tree's input as `waves.list {origin}` builds it (`treeInput`). Its own work is what it started and declared, and the
origin-less plan waves of `repo` with their tasks (`reportsTo`). Only those records are read; the ids in `skip` not
even those (the notifier's finished, delivered ones).
- `tasks`, `waves`: the views of its tasks and the looks of its waves in `listWaves()`'s default scope, a wave with
  whether it builds stuck and its log
- `tree`: those looks; a final wave out of the scope comes as its kept fold. `settled`: the waves in `skip.waves` still
  in the scope, whose looks the caller keeps and adds to the tree
- `peers`: the other sessions' work on the repositories of its own, the tasks in `skip.peers` (final when read before) left out

<a id="interface-taskAgents"></a>

**`taskAgents`** · `src/views/tree-input.ts:39-43` · function · ×1 files · ×1 uses

```ts
export async function taskAgents(record: TaskRecord): Promise<AgentRow[]>
```

The agents of a task outside a wave: its coder and its scouts.

<a id="interface-treeInput"></a>

**`treeInput`** · `src/views/tree-input.ts:51-65` · function · ×1 files · ×1 uses

```ts
export async function treeInput(
  looks: WaveLook[],
  { origin, repo, ended: endedScope, window, settled = [] }: { origin?: string; repo?: string; ended?: { shownIds: ReadonlySet<string>; filter: { repo?: string; tag?: string } }; window: TreeInput["window"]; settled?: readonly { plan: string | null }[] },
): Promise<TreeInput>
```

The tree's input over a listing's wave `looks`. With `origin` its agents outside waves and its brainstorm join; with
`ended` too, its final waves outside `ended.shownIds` narrowed by `ended.filter` join as their kept folds
(`sessionEndedFolds`). `settled`: the waves the caller adds from looks of its own (the notifier's final, delivered
ones): their plans join. `repo`, a primary checkout: its open workspaces join, every open one without it.

<a id="interface-sessionAgents"></a>

**`sessionAgents`** · `src/views/tree-input.ts:30-36` · function · ×0 files · ×0 uses

```ts
export async function sessionAgents(origin: string): Promise<AgentRow[]>
```

The agents of the Pi session `origin` that belong to no wave, by `started`: per task it started outside a wave the
coder and the task's scouts; the scouts the session sent itself.
