# `src/stats/insights-specs.ts`

The `specifications` section of the `insights` answer (contract insights-sections): per specification served by the…

## Directory

- [`src/stats/`](../stats.md)

## Imports

- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/stats/insights.ts`](insights.ts.md)

## Imported by

- [`src/stats/insights.ts`](insights.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`roundsOf`](#interface-roundsOf) | function | ×1 | ×1 | The task's rounds from its coder or documenter row; 0 without one. | `src/stats/insights-specs.ts:45-49` |
| [`specificationsOf`](#interface-specificationsOf) | function | ×1 | ×1 | One outcome per (plan, specification) served by `waves`, in the order of first appearance. | `src/stats/insights-specs.ts:16-27` |

<a id="interface-roundsOf"></a>

**`roundsOf`** · `src/stats/insights-specs.ts:45-49` · function · ×1 files · ×1 uses

```ts
export function roundsOf(wave: InsightWave, taskId: string): number
```

The task's rounds from its coder or documenter row; 0 without one.

<a id="interface-specificationsOf"></a>

**`specificationsOf`** · `src/stats/insights-specs.ts:16-27` · function · ×1 files · ×1 uses

```ts
export function specificationsOf(waves: readonly InsightWave[], facts: RunFacts): SpecificationOutcome[]
```

One outcome per (plan, specification) served by `waves`, in the order of first appearance.
