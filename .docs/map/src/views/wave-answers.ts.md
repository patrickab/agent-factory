# `src/views/wave-answers.ts`

The answers of `waves.get` (waveDetail) and `waves.list` (listWaveAnswer).

`waveDetail` joins a wave look with its fold, each task's request and files, task reviews, contracts and the plan's feedback. `listWaveAnswer` narrows listed waves (repo, tag, origin, open, id, plan, all), reads the task records once, looks at each wave (one removed meanwhile is left out), builds the tree input and returns waves, orchestrator views, plans, tree, agents table, the session's brainstorm and the open workspaces.

Consumes:
- wave-store, wave-views lookWave, orchestrator-session
- tree-input.ts treeInput, view-rows.ts factoryTree/agentTable
- brainstorm-answer.ts, plan/feedback, tasks.ts tasksById, task-shape taskMarkdown

Provides:
- waveDetail, listWaveAnswer, WaveListing

Invariants:
- A published answer: `version` from ANSWER_VERSIONS['waves.list'], changes additive
- A targeted or narrowed listing still reads every open wave for the `after` look of each listed one
- With `origin` and no id/plan the tree holds every wave the session ever declared: those outside the listing come as kept folds
- The answer's `workspaces` are the tree input's (the listing's repo, all without one), so answer and tree rows agree

Facts:
- waves.list does not resume a workspace's interrupted land or review job

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/feedback.ts`](../plan/feedback.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/views/brainstorm-answer.ts`](brainstorm-answer.ts.md)
- [`src/views/tree-input.ts`](tree-input.ts.md)
- [`src/views/view-rows.ts`](view-rows.ts.md)
- [`src/wave/orchestrator-session.ts`](../wave/orchestrator-session.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Imported by

- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`listWaveAnswer`](#interface-listWaveAnswer) | function | ×1 | ×1 | `waves.list`'s answer. | `src/views/wave-answers.ts:45-65` |
| [`waveDetail`](#interface-waveDetail) | function | ×1 | ×1 | `waves.get`'s answer: the wave's view with its contracts, feedback, task reviews and each task's request and files, its… | `src/views/wave-answers.ts:21-31` |
| [`WaveListing`](#interface-WaveListing) | interface | ×0 | ×0 | What `waves.list` narrows its listing by; `repo` a primary checkout. | `src/views/wave-answers.ts:34-42` |

<a id="interface-listWaveAnswer"></a>

**`listWaveAnswer`** · `src/views/wave-answers.ts:45-65` · function · ×1 files · ×1 uses

```ts
export async function listWaveAnswer(listing: WaveListing): Promise<WavesListAnswer>
```

`waves.list`'s answer.

<a id="interface-waveDetail"></a>

**`waveDetail`** · `src/views/wave-answers.ts:21-31` · function · ×1 files · ×1 uses

```ts
export async function waveDetail(id: string)
```

`waves.get`'s answer: the wave's view with its contracts, feedback, task reviews and each task's request and files, its agents and what their numbers could not know.

<a id="interface-WaveListing"></a>

**`WaveListing`** · `src/views/wave-answers.ts:34-42` · interface · ×0 files · ×0 uses

```ts
export interface WaveListing
```

What `waves.list` narrows its listing by; `repo` a primary checkout.
