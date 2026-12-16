# `src/actions/actions-plans.ts`

plans.finish, plans.get, plans.report, points.close, and the land-hook notice.

`finish` lands a finished plan's central branch (finishPlan; repair-marked, so left out of the supervisor's factory tool; answers landed, waiting-for-proof or fix-wave forms), `get` answers planAnswer, `report` planReport for the retro (costs dollars unrounded, cache, cold resumes, tool failures, map use, points), `points.close` closes or drops points by 8-hex ids. Notice key `land-hook:<id>:ended`: quiet when push and hook succeeded, else attention + needsAnswer. Also renders plan markdown from specifications and waves.

Consumes:
- finishPlan, PLAN_FIX_WAVES from src/plan/plan-landing.ts
- planAnswer, planStageText from src/views/plan-answer.ts
- planCard from src/views/plan-card.ts
- planReport, writePlanReport, coldResumeText, toolFailureText from src/stats/plan-report.ts
- closePoints, Point from src/plan/plan-points.ts
- LandHookEnd from src/task/land-hook.ts
- MapReport from src/agents/map-use.ts
- specificationMarkdown from src/plan/plan-store.ts

Provides:
- Actions plans.finish, plans.get, plans.report, points.close
- Notice builder for LandHookEnd items

Invariants:
- plans.get shape is a published answer (version in ANSWER_VERSIONS)
- plans.report writes nothing

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/agents/map-use.ts`](../agents/map-use.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-points.ts`](../plan/plan-points.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/views/plan-answer.ts`](../views/plan-answer.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`PLANS`](#interface-PLANS) | constant | ×1 | ×1 |  | `src/actions/actions-plans.ts:88-222` |

<a id="interface-PLANS"></a>

**`PLANS`** · `src/actions/actions-plans.ts:88-222` · constant · ×1 files · ×1 uses

```ts
export const PLANS
```
