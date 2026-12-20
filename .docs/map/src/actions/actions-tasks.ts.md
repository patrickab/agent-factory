# `src/actions/actions-tasks.ts`

tasks.* actions: list, get, timeline, diff, start, retry, cancel, remove, message, wait, update.

Params become typed input for task steps (task-steps.ts, wave/wave-task-steps.ts, wave-update.ts, wave-wait.ts). `retry`, `cancel` and `message` name a task by id, or by wave and its key or id in that wave (namedTaskId). `start` is a DECISION GATE: validates a conventional title, role/tier/thinking/overrides, checks the brainstorm `from` ids, then startLoneTask (fast-lane task). `wait` needs exactly one of ids/tag/wave. `update` (repair-marked) changes a wave task's title/after/model/body. retry/cancel/message/update carry `decides` causes so they settle notices; list/get views show unfinished tasks only plus a count.

Consumes:
- task steps and views from src/task and src/wave (startLoneTask, retryTask, messageTask, queueMessage, cancelCheckedTask, cancelPendingWaveTask, removeTask, waitForTasks, updateTask, taskView, taskDiff, taskTimeline)
- settingsSchema, TASK_TIERS, WAVE_TIERS from src/base/settings.ts
- taskCause, waveCause from src/notify/decisions.ts
- fromParam from src/plan/brainstorm.ts
- card views from src/views/cards.ts
- the call's sender from the action context

Provides:
- Actions tasks.list, tasks.get, tasks.timeline, tasks.diff, tasks.start, tasks.retry, tasks.cancel, tasks.remove, tasks.message, tasks.wait, tasks.update

Invariants:
- tasks.timeline has no view: never offered to an agent
- tasks.wait refused (invalid) unless exactly one of ids, tag, wave
- tasks.retry, tasks.cancel, tasks.message refused (invalid) unless named by id alone, or by wave with exactly one of key and id
- tasks.message and tasks.retry's message go as the call's sender (ActionContext.sender), which messageTask turns into the sender line

Facts:
- tasks.cancel of a pending wave task answers {wave, key, waited}; its card text lists the waited keys so the caller learns which after lists lost the key
- tasks.message to a pending wave task is queued (queueMessage) and answers {wave, key, queued: true}; its card says it is delivered once the task starts

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/plan/brainstorm.ts`](../plan/brainstorm.ts.md)
- [`src/task/commitmsg.ts`](../task/commitmsg.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/task/task-steps.ts`](../task/task-steps.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)
- [`src/wave/wave-wait.ts`](../wave/wave-wait.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`TASKS`](#interface-TASKS) | constant | ×1 | ×1 |  | `src/actions/actions-tasks.ts:54-308` |

<a id="interface-TASKS"></a>

**`TASKS`** · `src/actions/actions-tasks.ts:54-308` · constant · ×1 files · ×1 uses

```ts
export const TASKS
```
