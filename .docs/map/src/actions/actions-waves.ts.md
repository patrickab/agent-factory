# `src/actions/actions-waves.ts`

waves.* actions: start, add, get, table, list, retry, cancel, remove, message, update.

Turns params into typed input for the wave steps (wave-declare, wave-update, wave-retry, wave-cancel, wave-remove, wave-message) and formats answers via views/wave-answers.ts. `start`/`update` get the plan's steps (WAVE_PLAN_STEPS); `retry` gets waveRetryBase so a plan wave syncs its plan's target first. `add` is repair-marked (callable, not in the supervisor's factory tool); `start` is offered to the supervisor. `list` is a published answer (waves.list with version); default window open waves + last 24 h, `all` for history. `table` answers a wave's agent table on demand.

Consumes:
- declareWave, addWaveTasks from src/wave/wave-declare.ts
- updateWave from src/wave/wave-update.ts
- retryWave, cancelWave, removeWaveWithTasks, messageOrchestrator from src/wave
- WAVE_PLAN_STEPS, waveRetryBase from src/plan/plan-store.ts
- listWaveAnswer, waveDetail from src/views/wave-answers.ts
- waveTable from src/wave/wave-table.ts (the one table builder) and findWave to resolve an id, prefix or tag
- waveTableCard from src/views/cards.ts
- waveCause, orchestratorQuestionCause from src/notify/decisions.ts

Provides:
- Actions waves.start, waves.add, waves.get, waves.table, waves.list, waves.retry, waves.cancel, waves.remove, waves.message, waves.update

Invariants:
- waves.list shape is a published answer: change additively or raise ANSWER_VERSIONS
- waves.table names its param `wave` so an orchestrator's call is forced onto its own wave (factory-tool.ts onOwnWave)
- Every wave param accepts an id, a unique id prefix or a tag; the wave steps resolve it through findWave

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/views/wave-answers.ts`](../views/wave-answers.ts.md)
- [`src/wave/wave-cancel.ts`](../wave/wave-cancel.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-message.ts`](../wave/wave-message.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-remove.ts`](../wave/wave-remove.ts.md)
- [`src/wave/wave-retry.ts`](../wave/wave-retry.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`WAVES`](#interface-WAVES) | constant | ×1 | ×1 |  | `src/actions/actions-waves.ts:28-197` |

<a id="interface-WAVES"></a>

**`WAVES`** · `src/actions/actions-waves.ts:28-197` · constant · ×1 files · ×1 uses

```ts
export const WAVES
```
