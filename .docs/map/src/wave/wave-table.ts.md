# `src/wave/wave-table.ts`

A wave's table (contract agent-table): one row per agent of its look with its session figures, wall time, cost and its…

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/agents/session-figures.ts`](../agents/session-figures.ts.md)
- [`src/agents/thread-transcript.ts`](../agents/thread-transcript.ts.md)
- [`src/agents/wave-flow.ts`](../agents/wave-flow.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/wave/role-figures.ts`](role-figures.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`scripts/backfill-wave-tables.ts`](../../scripts/backfill-wave-tables.ts.md)
- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/stats/insights.ts`](../stats/insights.ts.md)
- [`src/wave/wave-kept.ts`](wave-kept.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`computeWaveTable`](#interface-computeWaveTable) | function | ×3 | ×3 | The table of the wave as `look` shows it, computed now. | `src/wave/wave-table.ts:52-81` |
| [`waveTable`](#interface-waveTable) | function | ×1 | ×1 | The wave `waveId`'s table: its kept one once final, else computed now. | `src/wave/wave-table.ts:35-38` |

<a id="interface-computeWaveTable"></a>

**`computeWaveTable`** · `src/wave/wave-table.ts:52-81` · function · ×3 files · ×3 uses

```ts
export async function computeWaveTable(look: WaveLook): Promise<WaveTable>
```

The table of the wave as `look` shows it, computed now.

<a id="interface-waveTable"></a>

**`waveTable`** · `src/wave/wave-table.ts:35-38` · function · ×1 files · ×1 uses

```ts
export async function waveTable(waveId: string): Promise<WaveTable>
```

The wave `waveId`'s table: its kept one once final, else computed now.
