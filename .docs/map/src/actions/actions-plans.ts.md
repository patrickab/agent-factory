# `src/actions/actions-plans.ts`

plans.finish, plans.get, plans.report, points.close, and the land-hook notice.

`finish` lands a finished plan's central branch (finishPlan; repair-marked, so left out of the supervisor's factory tool), `get` answers planAnswer, `report` planReport for the retro (costs, cache, cold resumes, tool failures, map use, points, the closing summary), `points.close` closes or drops points by 8-hex ids. Notice key `land-hook:<id>:ended`: quiet when push and hook succeeded, else attention.

Consumes:
- finishPlan, PLAN_FIX_WAVES from src/plan/plan-landing.ts
- planAnswer, planStageText from src/views/plan-answer.ts
- planCard from src/views/plan-card.ts
- planReport, writePlanReport, coldResumeText, toolFailureText from src/stats/plan-report.ts
- closePoints, Point from src/plan/plan-points.ts
- specificationMarkdown from src/plan/plan-store.ts
- LandHookEnd from src/task/land-hook.ts

Provides:
- Actions plans.finish, plans.get, plans.report, points.close
- Notice builder for LandHookEnd items

Invariants:
- plans.get shape is a published answer (version in ANSWER_VERSIONS); the full param changes only its card, never the JSON answer
- plans.get's card by default holds only rows (stage, one per specification, unserved waves) and no text, keeping the agent's text short; the whole plan document is the card text only with full: true
- Callers reading plans.get's card.text as the plan document must pass full: true
- plans.report writes nothing
- plans.finish's view has one card per answer kind: fix wave, proof, checkout collision (attention, files and commit), landed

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
| [`PLANS`](#interface-PLANS) | constant | ×1 | ×1 |  | `src/actions/actions-plans.ts:88-224` |

<a id="interface-PLANS"></a>

**`PLANS`** · `src/actions/actions-plans.ts:88-224` · constant · ×1 files · ×1 uses

```ts
export const PLANS
```
