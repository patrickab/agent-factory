# `src/stats/insights.ts`

The `insights` answer (contract insights-answer): what the waves' tables hold, aggregated per role, per task and per…

## Directory

- [`src/stats/`](../stats.md)

## Imports

- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/agents/session-figures.ts`](../agents/session-figures.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/plan/plan-state.ts`](../plan/plan-state.ts.md)
- [`src/stats/insights-errors.ts`](insights-errors.ts.md)
- [`src/stats/insights-roles.ts`](insights-roles.ts.md)
- [`src/stats/insights-runtime.ts`](insights-runtime.ts.md)
- [`src/stats/insights-specs.ts`](insights-specs.ts.md)
- [`src/stats/tool-failures.ts`](tool-failures.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Imported by

- [`src/actions/actions-insights.ts`](../actions/actions-insights.ts.md)
- [`src/stats/insights-errors.ts`](insights-errors.ts.md)
- [`src/stats/insights-roles.ts`](insights-roles.ts.md)
- [`src/stats/insights-runtime.ts`](insights-runtime.ts.md)
- [`src/stats/insights-specs.ts`](insights-specs.ts.md)
- [`src/views/view-fixtures.ts`](../views/view-fixtures.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`InsightWave`](#interface-InsightWave) | type | ×5 | ×19 | One wave as the core reads it. `began`/`ended` ISO, `ended` null while it runs; `titles`: its tasks' titles by key. | `src/stats/insights.ts:34-45` |
| [`insights`](#interface-insights) | function | ×1 | ×1 | The `insights` answer: every final wave with a kept record, or the wave `wave` (an id or its prefix; `not_found` when… | `src/stats/insights.ts:94-105` |
| [`insightsOf`](#interface-insightsOf) | function | ×1 | ×1 | The `Insights` of `input`'s waves. | `src/stats/insights.ts:60-91` |
| [`InsightsInput`](#interface-InsightsInput) | type | ×0 | ×0 | `at`: ISO, now; a live wave's wall time runs to it. `facts`: the scope's run facts; `failures`: the scope's… | `src/stats/insights.ts:52` |
| [`PlanLanding`](#interface-PlanLanding) | type | ×0 | ×0 | A landed plan store and when it landed (ISO). | `src/stats/insights.ts:47` |

<a id="interface-InsightWave"></a>

**`InsightWave`** · `src/stats/insights.ts:34-45` · type · ×5 files · ×19 uses

```ts
export type InsightWave
```

One wave as the core reads it. `began`/`ended` ISO, `ended` null while it runs; `titles`: its tasks' titles by key.

<a id="interface-insights"></a>

**`insights`** · `src/stats/insights.ts:94-105` · function · ×1 files · ×1 uses

```ts
export async function insights(wave?: string): Promise<Insights>
```

The `insights` answer: every final wave with a kept record, or the wave `wave` (an id or its prefix; `not_found` when none).

<a id="interface-insightsOf"></a>

**`insightsOf`** · `src/stats/insights.ts:60-91` · function · ×1 files · ×1 uses

```ts
export function insightsOf(input: InsightsInput): Insights
```

The `Insights` of `input`'s waves.

<a id="interface-InsightsInput"></a>

**`InsightsInput`** · `src/stats/insights.ts:52` · type · ×0 files · ×0 uses

```ts
export type InsightsInput
```

`at`: ISO, now; a live wave's wall time runs to it. `facts`: the scope's run facts; `failures`: the scope's
tool-failure entries, null when no log covers the scope.

<a id="interface-PlanLanding"></a>

**`PlanLanding`** · `src/stats/insights.ts:47` · type · ×0 files · ×0 uses

```ts
export type PlanLanding
```

A landed plan store and when it landed (ISO).
