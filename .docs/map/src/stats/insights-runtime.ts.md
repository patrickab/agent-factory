# `src/stats/insights-runtime.ts`

The `runtime` section of the `insights` answer (contract insights-sections): each covered wave's wall time split into…

## Directory

- [`src/stats/`](../stats.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/stats/insights.ts`](insights.ts.md)

## Imported by

- [`src/stats/insights.ts`](insights.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`runtimeOf`](#interface-runtimeOf) | function | ×1 | ×1 | The `RuntimeInsight` of `waves`; a live wave's wall time runs to `at`. | `src/stats/insights-runtime.ts:22-36` |

<a id="interface-runtimeOf"></a>

**`runtimeOf`** · `src/stats/insights-runtime.ts:22-36` · function · ×1 files · ×1 uses

```ts
export function runtimeOf(waves: readonly InsightWave[], facts: RunFacts, at: string, scope: "all" | "wave"): RuntimeInsight
```

The `RuntimeInsight` of `waves`; a live wave's wall time runs to `at`.
