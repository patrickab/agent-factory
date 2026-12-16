# `src/stats/insights-roles.ts`

The per-role sections of the `insights` answer (contract insights-sections): context cost, tool input share,…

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
| [`contextOf`](#interface-contextOf) | function | ×1 | ×1 | Context cost per role: tokens of its rows with figures, launch composition of its launches in covered scope waves. | `src/stats/insights-roles.ts:20-24` |
| [`overheadOf`](#interface-overheadOf) | function | ×1 | ×1 | Cost and output of the orchestrating roles against every row, and each wave's time to its first task. | `src/stats/insights-roles.ts:41-54` |
| [`parallelismOf`](#interface-parallelismOf) | function | ×1 | ×1 | Per wave, its rows' known agent time over its wall time (a live wave's runs to `at`), with the box over the known… | `src/stats/insights-roles.ts:57-60` |
| [`toolInputOf`](#interface-toolInputOf) | function | ×1 | ×1 | Per role, its tools' summed result tokens and their share of the role's, most first; a role that read no tool result is… | `src/stats/insights-roles.ts:27-38` |
| [`waitingOf`](#interface-waitingOf) | function | ×1 | ×1 | Per role, waiting time over wall time of its rows with both known, and its 3 rows of highest share; a role without such… | `src/stats/insights-roles.ts:63-76` |

<a id="interface-contextOf"></a>

**`contextOf`** · `src/stats/insights-roles.ts:20-24` · function · ×1 files · ×1 uses

```ts
export function contextOf(waves: readonly InsightWave[], facts: RunFacts): Partial<Record<AgentType, RoleContext>>
```

Context cost per role: tokens of its rows with figures, launch composition of its launches in covered scope waves.

<a id="interface-overheadOf"></a>

**`overheadOf`** · `src/stats/insights-roles.ts:41-54` · function · ×1 files · ×1 uses

```ts
export function overheadOf(waves: readonly InsightWave[]): OrchestrationOverhead
```

Cost and output of the orchestrating roles against every row, and each wave's time to its first task.

<a id="interface-parallelismOf"></a>

**`parallelismOf`** · `src/stats/insights-roles.ts:57-60` · function · ×1 files · ×1 uses

```ts
export function parallelismOf(waves: readonly InsightWave[], at: string): ParallelismInsight
```

Per wave, its rows' known agent time over its wall time (a live wave's runs to `at`), with the box over the known ratios.

<a id="interface-toolInputOf"></a>

**`toolInputOf`** · `src/stats/insights-roles.ts:27-38` · function · ×1 files · ×1 uses

```ts
export function toolInputOf(waves: readonly InsightWave[]): Partial<Record<AgentType, ToolInputShare[]>>
```

Per role, its tools' summed result tokens and their share of the role's, most first; a role that read no tool result is left out.

<a id="interface-waitingOf"></a>

**`waitingOf`** · `src/stats/insights-roles.ts:63-76` · function · ×1 files · ×1 uses

```ts
export function waitingOf(waves: readonly InsightWave[]): Partial<Record<AgentType, RoleWaiting>>
```

Per role, waiting time over wall time of its rows with both known, and its 3 rows of highest share; a role without such a row is left out.
