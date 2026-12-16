# `src/views/brainstorm-answer.ts`

Builds the brainstorm answer (`brainstorm.get`): logs plus a relation graph over plans, waves, tasks and agents.

`brainstormAnswer` maps each brainstorm plan name to its plan stores (`planNamesByStore`), lists every wave of every such store (whatever age or stage), looks at each wave and task, adds standalone tasks that come from a brainstorm record (`from`), and passes it all to `brainstormGraph`. It also gathers the timeline facts from records already kept: wave spans, task spans, merged tasks' commit titles from git (read after all looks, once graph tasks are known), and each agent's last recorded fact.

Consumes:
- plan/brainstorm-graph, plan-store, plan-views planLook
- wave-store listWaves, wave-views lookWave (taskLooks, lastFacts, began, ended) and taskWave
- task-views taskLook, taskSpan, taskLastFacts; tasks.ts tasksById
- base/git commitTitlesIfPresent over base/run runCommand
- tree-input.ts taskAgents
- plan-answer.ts servedSpecifications

Provides:
- brainstormAnswer

Invariants:
- Published answer: `version` from ANSWER_VERSIONS['brainstorm.get'], changes additive
- A run of a wave hangs under its task, else under the wave
- Task records are read once for all waves of the answer
- Plan status: planned (no store), landed (every store landed), cancelled (every store has waves, all cancelled, none landed), else building
- A wave task without a look (pending, or record gone) has span null; a merged commit gone from the repo leaves the node without commit

Facts:
- One git call per repository per answer for all merged commit titles; not cached
- A standalone task's reviewer ends its span where it starts: no review facts exist outside a wave

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/plan/brainstorm-graph.ts`](../plan/brainstorm-graph.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/views/plan-answer.ts`](plan-answer.ts.md)
- [`src/views/tree-input.ts`](tree-input.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Imported by

- [`src/actions/actions-brainstorm.ts`](../actions/actions-brainstorm.ts.md)
- [`src/views/wave-answers.ts`](wave-answers.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`brainstormAnswer`](#interface-brainstormAnswer) | function | ×2 | ×2 |  | `src/views/brainstorm-answer.ts:61-109` |

<a id="interface-brainstormAnswer"></a>

**`brainstormAnswer`** · `src/views/brainstorm-answer.ts:61-109` · function · ×2 files · ×2 uses

```ts
export async function brainstormAnswer(look: BrainstormLook): Promise<BrainstormAnswer>
```
