# `src/plan/plan-points.ts`

A plan's list of points (minors, handovers, risks, contract changes) kept as brainstorm `point` records.

`wavePoints` derives a wave's points from its view and log; `recordWavePoints` appends a merged wave's points to its plan's list and settles open minor points when the plan's `minors` task is done (a `left` note keeps a point open with its why, otherwise closes). `planPoints`, `openMinorPoints`, `closePoints` (`points.close`; closed or dropped) read and edit the records of a store's plan record and waves.

Consumes:
- brainstorm.ts point Log
- feedback.ts storePlanRecord
- wave/wave-store.ts listWaves
- answers.ts WaveView, PointsSummary

Provides:
- Point, ClosedPoints, MINORS_TASK
- pointId, wavePoints, appendPoints, planPoints, openMinorPoints, recordWavePoints, closePoints

Invariants:
- A point's id (item `key`) is a sha256 of its content, 8 hex chars: the same point twice stays once, a dropped one never comes back
- A point is added only when no item (any state) carries its key
- A store without a plan record has no points; recordWavePoints requires the wave to have a plan

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/brainstorm.ts`](brainstorm.ts.md)
- [`src/plan/feedback.ts`](feedback.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)
- [`src/plan/plan-stage.ts`](plan-stage.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/wave/wave-runner.ts`](../wave/wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`Point`](#interface-Point) | interface | ×2 | ×3 | Something a reviewer or coder noted, as a plan's list keeps it. | `src/plan/plan-points.ts:18-34` |
| [`planPoints`](#interface-planPoints) | function | ×2 | ×3 | The plan's list: every point of its waves but the dropped ones, oldest first. | `src/plan/plan-points.ts:117-121` |
| [`MINORS_TASK`](#interface-MINORS_TASK) | constant | ×1 | ×1 | The key of the task of a plan's minors wave that fixes the plan's minor findings. | `src/plan/plan-points.ts:39` |
| [`closePoints`](#interface-closePoints) | function | ×1 | ×1 |  | `src/plan/plan-points.ts:169-178` |
| [`openMinorPoints`](#interface-openMinorPoints) | function | ×1 | ×1 | The plan's open minor findings, the ones its minors wave is given. | `src/plan/plan-points.ts:134-136` |
| [`recordWavePoints`](#interface-recordWavePoints) | function | ×1 | ×1 | Appends the wave's points to its plan's list and settles the points its minors task was given; for a wave with a plan… | `src/plan/plan-points.ts:157-164` |
| [`ClosedPoints`](#interface-ClosedPoints) | type | ×0 | ×0 | What `points.close` answers: the points as they were before, and the list's open count after. | `src/plan/plan-points.ts:167` |
| [`appendPoints`](#interface-appendPoints) | function | ×0 | ×0 |  | `src/plan/plan-points.ts:104-114` |
| [`pointId`](#interface-pointId) | function | ×0 | ×0 |  | `src/plan/plan-points.ts:42-45` |
| [`wavePoints`](#interface-wavePoints) | function | ×0 | ×0 | The wave's points from its view and log (rules: contract `points-1-open-points`). | `src/plan/plan-points.ts:52-73` |

<a id="interface-Point"></a>

**`Point`** · `src/plan/plan-points.ts:18-34` · interface · ×2 files · ×3 uses

```ts
export interface Point
```

Something a reviewer or coder noted, as a plan's list keeps it.

<a id="interface-planPoints"></a>

**`planPoints`** · `src/plan/plan-points.ts:117-121` · function · ×2 files · ×3 uses

```ts
export async function planPoints(store: string): Promise<Point[]>
```

The plan's list: every point of its waves but the dropped ones, oldest first.

<a id="interface-MINORS_TASK"></a>

**`MINORS_TASK`** · `src/plan/plan-points.ts:39` · constant · ×1 files · ×1 uses

```ts
export const MINORS_TASK
```

The key of the task of a plan's minors wave that fixes the plan's minor findings.

<a id="interface-closePoints"></a>

**`closePoints`** · `src/plan/plan-points.ts:169-178` · function · ×1 files · ×1 uses

```ts
export async function closePoints(store: string, pointIds: readonly string[], dropped: boolean): Promise<ClosedPoints>
```

<a id="interface-openMinorPoints"></a>

**`openMinorPoints`** · `src/plan/plan-points.ts:134-136` · function · ×1 files · ×1 uses

```ts
export async function openMinorPoints(store: string): Promise<Point[]>
```

The plan's open minor findings, the ones its minors wave is given.

<a id="interface-recordWavePoints"></a>

**`recordWavePoints`** · `src/plan/plan-points.ts:157-164` · function · ×1 files · ×1 uses

```ts
export async function recordWavePoints(view: WaveView, events: readonly WaveEvent[]): Promise<PointsSummary>
```

Appends the wave's points to its plan's list and settles the points its minors task was given; for a wave with a plan only.

<a id="interface-ClosedPoints"></a>

**`ClosedPoints`** · `src/plan/plan-points.ts:167` · type · ×0 files · ×0 uses

```ts
export type ClosedPoints
```

What `points.close` answers: the points as they were before, and the list's open count after.

<a id="interface-appendPoints"></a>

**`appendPoints`** · `src/plan/plan-points.ts:104-114` · function · ×0 files · ×0 uses

```ts
export async function appendPoints(store: string, points: readonly Point[]): Promise<void>
```

<a id="interface-pointId"></a>

**`pointId`** · `src/plan/plan-points.ts:42-45` · function · ×0 files · ×0 uses

```ts
export function pointId(waveId: string, point: PointContent): string
```

<a id="interface-wavePoints"></a>

**`wavePoints`** · `src/plan/plan-points.ts:52-73` · function · ×0 files · ×0 uses

```ts
export function wavePoints(view: WaveView, events: readonly WaveEvent[]): Point[]
```

The wave's points from its view and log (rules: contract `points-1-open-points`).
