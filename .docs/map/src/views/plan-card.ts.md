# `src/views/plan-card.ts`

The plan's lean landing card for the supervisor: commit, cost, time, counts, new owner notes and where the details are.

Built at each landing so a later landing of the same plan repeats nothing an earlier one reported: the counts cover only the waves the landing hands down as covered first. The details live in `plans.report` (stats/plan-report.ts), which the card names.

Consumes:
- LandingScope from plan-landing.ts (covered wave ids, owner entries appended)
- stats/plan-report.ts waveReport, orchestratorClosing, waveDecisions
- plan-state, plan-points, plan-views, owner-notes ownerNotesPath
- git log of the landed commit

Provides:
- planCard(store, scope)

Invariants:
- Throws `not_found` for no plan and `refused` for a plan that has not landed
- Tone is quiet; the card holds no wave tag or id and no item text, only counts
- Cost and time span the whole plan; deviations, distinct decisions and open points count only the covered waves

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/owner-notes.ts`](../plan/owner-notes.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-points.ts`](../plan/plan-points.ts.md)
- [`src/plan/plan-state.ts`](../plan/plan-state.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`planCard`](#interface-planCard) | function | ×1 | ×1 | The plan's landing card for the supervisor; no wave tag or id. | `src/views/plan-card.ts:23-56` |

<a id="interface-planCard"></a>

**`planCard`** · `src/views/plan-card.ts:23-56` · function · ×1 files · ×1 uses

```ts
export async function planCard(store: string, scope: LandingScope): Promise<FactoryCard>
```

The plan's landing card for the supervisor; no wave tag or id.
