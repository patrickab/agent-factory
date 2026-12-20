# `src/stats/insights-errors.ts`

The `insights` answer's failure sections (contract insights-sections): failed tool calls per tool from the tool-failure…

## Directory

- [`src/stats/`](../stats.md)

## Imports

- [`src/agents/session-figures.ts`](../agents/session-figures.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/stats/insights.ts`](insights.ts.md)
- [`src/stats/tool-failures.ts`](tool-failures.ts.md)

## Imported by

- [`src/stats/insights.ts`](insights.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`errorsOf`](#interface-errorsOf) | function | ×1 | ×1 | The scope's provider events, oldest first, with counts; null when no scope wave is covered. Scope all lists every event. | `src/stats/insights-errors.ts:53-70` |
| [`failuresOf`](#interface-failuresOf) | function | ×1 | ×1 | Failed calls per tool split by role, probes left out, most failures first; null: no log covers the scope. | `src/stats/insights-errors.ts:40-44` |
| [`probesOf`](#interface-probesOf) | function | ×1 | ×1 | Probes per tool split by role, most first; null: no log covers the scope. | `src/stats/insights-errors.ts:47-50` |

<a id="interface-errorsOf"></a>

**`errorsOf`** · `src/stats/insights-errors.ts:53-70` · function · ×1 files · ×1 uses

```ts
export function errorsOf(waves: readonly InsightWave[], facts: RunFacts, scope: "all" | "wave"): ErrorLog | null
```

The scope's provider events, oldest first, with counts; null when no scope wave is covered. Scope all lists every event.

<a id="interface-failuresOf"></a>

**`failuresOf`** · `src/stats/insights-errors.ts:40-44` · function · ×1 files · ×1 uses

```ts
export function failuresOf(entries: readonly ToolFailure[] | null): ToolFailures[] | null
```

Failed calls per tool split by role, probes left out, most failures first; null: no log covers the scope.

<a id="interface-probesOf"></a>

**`probesOf`** · `src/stats/insights-errors.ts:47-50` · function · ×1 files · ×1 uses

```ts
export function probesOf(entries: readonly ToolFailure[] | null): ToolProbes[] | null
```

Probes per tool split by role, most first; null: no log covers the scope.
