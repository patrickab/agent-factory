# `src/agents/map-use.ts`

Per-plan log of map deliveries, reads and writes (map-use.jsonl) and the plan's cached map report.

`<memoryStoreRoot()>/<plan>/run/map-use.jsonl` is a memory-store Log with one item per delivery (launch contexts), read (map_read) and write (map_write), plus `note` lines per file note written, confirmed or refused; `by` is the role. recordMapUse appends one batch per role and does nothing without a plan or its store folder. readMapUse folds items back to typed entries. The plan's map section is kept as `run/map-report.json` (MapReport) written atomically so views skip replaying the log.

Consumes:
- memory-store (Log, record, choice, line)
- Overview type from repo-map
- memoryStoreRoot from src/base/store.ts
- writeAtomic, ifMissing from src/base/util.ts

Provides:
- recordMapUse, readMapUse, overviewState, readMapReport, writeMapReport
- MapUse, MapUseEntry, MapReport, OverviewState, NoteOutcome types

Invariants:
- A standalone task or a plan without a store folder records nothing
- Writers: map tools and launch contexts; reader: plans.report's map section

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/agent-roles.ts`](agent-roles.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)
- [`src/agents/context-map.ts`](context-map.ts.md)
- [`src/agents/scout-runner.ts`](scout-runner.ts.md)
- [`src/pi/map-tools.ts`](../pi/map-tools.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/ops.ts`](../task/ops.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/views/view-rows.ts`](../views/view-rows.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`recordMapUse`](#interface-recordMapUse) | function | ×6 | ×9 | Append `uses` to `plan`'s log, one append per role; nothing without a plan or its store folder. | `src/agents/map-use.ts:54-63` |
| [`MapReport`](#interface-MapReport) | type | ×4 | ×8 | The plan's use of the repository map (contract plans-report). | `src/agents/map-use.ts:80-88` |
| [`MapUse`](#interface-MapUse) | type | ×2 | ×2 |  | `src/agents/map-use.ts:32-35` |
| [`directoryOverviewState`](#interface-directoryOverviewState) | function | ×2 | ×2 | A map view's `DirectoryState` as this log records it. | `src/agents/map-use.ts:26-28` |
| [`MapUseEntry`](#interface-MapUseEntry) | type | ×1 | ×1 |  | `src/agents/map-use.ts:36` |
| [`NoteOutcome`](#interface-NoteOutcome) | type | ×1 | ×2 |  | `src/agents/map-use.ts:30` |
| [`OverviewState`](#interface-OverviewState) | type | ×1 | ×1 | Of a directory's overview at the moment of use: none = the directory has no overview. | `src/agents/map-use.ts:19` |
| [`readMapReport`](#interface-readMapReport) | function | ×1 | ×1 | The map report last written for `store`; null before any. | `src/agents/map-use.ts:93-96` |
| [`readMapUse`](#interface-readMapUse) | function | ×1 | ×1 | The uses of `plan`, oldest first. | `src/agents/map-use.ts:66-77` |
| [`writeMapReport`](#interface-writeMapReport) | function | ×1 | ×1 |  | `src/agents/map-use.ts:98-100` |
| [`overviewState`](#interface-overviewState) | function | ×0 | ×0 |  | `src/agents/map-use.ts:20-23` |

<a id="interface-recordMapUse"></a>

**`recordMapUse`** · `src/agents/map-use.ts:54-63` · function · ×6 files · ×9 uses

```ts
export async function recordMapUse(plan: string | null, uses: readonly MapUse[]): Promise<void>
```

Append `uses` to `plan`'s log, one append per role; nothing without a plan or its store folder.

<a id="interface-MapReport"></a>

**`MapReport`** · `src/agents/map-use.ts:80-88` · type · ×4 files · ×8 uses

```ts
export type MapReport
```

The plan's use of the repository map (contract plans-report).

<a id="interface-MapUse"></a>

**`MapUse`** · `src/agents/map-use.ts:32-35` · type · ×2 files · ×2 uses

```ts
export type MapUse
```

<a id="interface-directoryOverviewState"></a>

**`directoryOverviewState`** · `src/agents/map-use.ts:26-28` · function · ×2 files · ×2 uses

```ts
export function directoryOverviewState(state: DirectoryState): OverviewState
```

A map view's `DirectoryState` as this log records it.

<a id="interface-MapUseEntry"></a>

**`MapUseEntry`** · `src/agents/map-use.ts:36` · type · ×1 files · ×1 uses

```ts
export type MapUseEntry
```

<a id="interface-NoteOutcome"></a>

**`NoteOutcome`** · `src/agents/map-use.ts:30` · type · ×1 files · ×2 uses

```ts
export type NoteOutcome
```

<a id="interface-OverviewState"></a>

**`OverviewState`** · `src/agents/map-use.ts:19` · type · ×1 files · ×1 uses

```ts
export type OverviewState
```

Of a directory's overview at the moment of use: none = the directory has no overview.

<a id="interface-readMapReport"></a>

**`readMapReport`** · `src/agents/map-use.ts:93-96` · function · ×1 files · ×1 uses

```ts
export async function readMapReport(store: string): Promise<MapReport | null>
```

The map report last written for `store`; null before any.

<a id="interface-readMapUse"></a>

**`readMapUse`** · `src/agents/map-use.ts:66-77` · function · ×1 files · ×1 uses

```ts
export async function readMapUse(plan: string): Promise<MapUseEntry[]>
```

The uses of `plan`, oldest first.

<a id="interface-writeMapReport"></a>

**`writeMapReport`** · `src/agents/map-use.ts:98-100` · function · ×1 files · ×1 uses

```ts
export async function writeMapReport(store: string, report: MapReport): Promise<void>
```

<a id="interface-overviewState"></a>

**`overviewState`** · `src/agents/map-use.ts:20-23` · function · ×0 files · ×0 uses

```ts
export function overviewState(overview: Overview | null): OverviewState
```
