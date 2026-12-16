# `src/wave/wave-kept.ts`

Builds and records the kept record of a final wave (runs, task facts and its table) as a `kept` event.

`keptOf` (async, the one builder) copies a final wave's runs and tasks' facts from its look and computes its table (`computeWaveTable`); `recordWaveKept` cancels the wave's and its started tasks' running scouts and appends the `kept` event, so later readers need only the fold, also after the session files are gone.

Consumes:
- wave-views lookWave/WaveLook
- wave-table computeWaveTable
- agents/scouts cancelScouts
- wave-store readWave/appendWaveEvent

Provides:
- keptOf (async; throws `refused` before a final stage)
- recordWaveKept

Invariants:
- Scouts are cancelled before the record so no run writes after it
- keptOf is the only place a kept record is built: the event and the tree's fallback never disagree
- Called by moveStage at a final stage and by cancelWave; the tree's input computes it for a final wave without one

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-table.ts`](wave-table.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`scripts/waves-list-sample.ts`](../../scripts/waves-list-sample.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/wave/wave-cancel.ts`](wave-cancel.ts.md)
- [`src/wave/wave-process.ts`](wave-process.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`recordWaveKept`](#interface-recordWaveKept) | function | ×2 | ×2 | Records the final wave `id`'s kept record (a `kept` event), its and its tasks' running scouts cancelled first. | `src/wave/wave-kept.ts:30-35` |
| [`keptOf`](#interface-keptOf) | function | ×1 | ×1 | The kept record of a final wave from its look: its runs and its tasks' facts, exactly what the look computed, and its… | `src/wave/wave-kept.ts:17-22` |

<a id="interface-recordWaveKept"></a>

**`recordWaveKept`** · `src/wave/wave-kept.ts:30-35` · function · ×2 files · ×2 uses

```ts
export async function recordWaveKept(id: string): Promise<void>
```

Records the final wave `id`'s kept record (a `kept` event), its and its tasks' running scouts cancelled first.

<a id="interface-keptOf"></a>

**`keptOf`** · `src/wave/wave-kept.ts:17-22` · function · ×1 files · ×1 uses

```ts
export async function keptOf(look: WaveLook): Promise<Kept>
```

The kept record of a final wave from its look: its runs and its tasks' facts, exactly what the look computed, and its table.
