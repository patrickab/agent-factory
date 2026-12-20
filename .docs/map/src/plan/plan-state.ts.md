# `src/plan/plan-state.ts`

A plan store's own event log and kept fold: declared, landed, landing failed, minors waves declared.

Files in `<memoryStoreRoot>/<store>/run/` (`runDir`): `plan.jsonl` (a memory-store Log, one `event` action per PlanEvent) and `plan.fold` (kept fold written under its own lock, rebuilt when missing/stale). `readPlanState` answers the fold or null when the store has no plan log; `appendPlanEvent` appends under the log's lock, stamping `at`, optionally as a compare-and-append function of the current state (null appends nothing), and answers the state after.

Consumes:
- memory-store Log, record, Fold
- store.ts memoryStoreRoot
- answers.ts PlanState

Provides:
- PlanEvent, NewPlanEvent
- readPlanState(store)
- appendPlanEvent(store, event)
- runDir(store): the store's `run` directory, the one home of that path

Invariants:
- The log must start with `declared`; any other first event throws
- Fold `version` changes whenever applyEvent or PlanState changes, so memory-store replays each plan once
- readPlanState checks the log file exists first because folded() takes a lock that would create a file in a non-plan store

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`scripts/waves-list-sample.ts`](../../scripts/waves-list-sample.ts.md)
- [`src/plan/architect-runner.ts`](architect-runner.ts.md)
- [`src/plan/architect.ts`](architect.ts.md)
- [`src/plan/feedback.ts`](feedback.ts.md)
- [`src/plan/plan-approval.ts`](plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](plan-landing.ts.md)
- [`src/plan/plan-stage.ts`](plan-stage.ts.md)
- [`src/plan/plan-store.ts`](plan-store.ts.md)
- [`src/plan/sync-facts.ts`](sync-facts.ts.md)
- [`src/plan/target-sync.ts`](target-sync.ts.md)
- [`src/stats/insights.ts`](../stats/insights.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/views/plan-answer.ts`](../views/plan-answer.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/wave/wave-runner.ts`](../wave/wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`readPlanState`](#interface-readPlanState) | function | ×15 | ×20 | The kept fold of `store`; null when the store is no plan. | `src/plan/plan-state.ts:60-64` |
| [`appendPlanEvent`](#interface-appendPlanEvent) | function | ×3 | ×7 | Appends one event under the log's lock; the Log steps its kept fold with it. `event` may be a function of the current… | `src/plan/plan-state.ts:70-82` |
| [`runDir`](#interface-runDir) | constant | ×1 | ×1 |  | `src/plan/plan-state.ts:27` |
| [`NewPlanEvent`](#interface-NewPlanEvent) | type | ×0 | ×0 | A plan event as its writer gives it: `at` is stamped at the append. | `src/plan/plan-state.ts:23` |
| [`PlanEvent`](#interface-PlanEvent) | type | ×0 | ×0 |  | `src/plan/plan-state.ts:15-20` |

<a id="interface-readPlanState"></a>

**`readPlanState`** · `src/plan/plan-state.ts:60-64` · function · ×15 files · ×20 uses

```ts
export async function readPlanState(store: string): Promise<PlanState | null>
```

The kept fold of `store`; null when the store is no plan.

<a id="interface-appendPlanEvent"></a>

**`appendPlanEvent`** · `src/plan/plan-state.ts:70-82` · function · ×3 files · ×7 uses

```ts
export async function appendPlanEvent(store: string, event: NewPlanEvent | ((state: PlanState | null) => Promise<NewPlanEvent | null>)): Promise<PlanState | null>
```

Appends one event under the log's lock; the Log steps its kept fold with it. `event` may be a function of the
current state (a compare-and-append): null appends nothing. Answers the state after it.

<a id="interface-runDir"></a>

**`runDir`** · `src/plan/plan-state.ts:27` · constant · ×1 files · ×1 uses

```ts
export const runDir
```

<a id="interface-NewPlanEvent"></a>

**`NewPlanEvent`** · `src/plan/plan-state.ts:23` · type · ×0 files · ×0 uses

```ts
export type NewPlanEvent
```

A plan event as its writer gives it: `at` is stamped at the append.

<a id="interface-PlanEvent"></a>

**`PlanEvent`** · `src/plan/plan-state.ts:15-20` · type · ×0 files · ×0 uses

```ts
export type PlanEvent
```
