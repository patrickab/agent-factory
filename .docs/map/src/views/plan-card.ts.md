# `src/views/plan-card.ts`

The plan's landing card for the supervisor: landing, time, specifications with commits, minors and closings summary.

`planCard` (contract cards-plan) requires a landed plan and builds a card from the plan report's wave reports: landing commit, time window, one card specification per plan specification (merged waves' tasks and squash commits) plus an `other` one for merged waves serving none, minors fixed/open, and a summary of orchestrator closings (deviations, owner changes, breaking, follow-ups, at most 2 per orchestrator), migration scripts added by the waves' merges, decisions (≤10 distinct), frictions (feedback, tool failures) and open points.

Consumes:
- stats/plan-report.ts (waveReport, toolFailureSummary, waveDecisions)
- plan-state/store/points/views/feedback
- wave-store, wave-views
- git log/diff of the landed commit and wave merges
- cards.ts cardTask, plan-answer.ts servedSpecifications

Provides:
- planCard

Invariants:
- Throws `not_found` for no plan and `refused` for a plan that has not landed
- Tone is quiet; the card holds no wave tag or id
- A failed git call for migrations becomes a line `migrations: not known (...)`, not a failure

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/feedback.ts`](../plan/feedback.ts.md)
- [`src/plan/plan-points.ts`](../plan/plan-points.ts.md)
- [`src/plan/plan-state.ts`](../plan/plan-state.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/views/cards.ts`](cards.ts.md)
- [`src/views/plan-answer.ts`](plan-answer.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Imported by

- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`planCard`](#interface-planCard) | function | ×1 | ×1 | The plan's landing card for the supervisor (contract `cards-plan`): landing, time, specifications, minors and summary;… | `src/views/plan-card.ts:130-164` |

<a id="interface-planCard"></a>

**`planCard`** · `src/views/plan-card.ts:130-164` · function · ×1 files · ×1 uses

```ts
export async function planCard(store: string): Promise<FactoryCard>
```

The plan's landing card for the supervisor (contract `cards-plan`): landing, time, specifications, minors and summary; no wave tag or id.
