# `src/views/plan-answer.ts`

The `plans.get` answer and what plan views and the report share: stage text, served specifications, specification costs.

`planAnswer` returns the plan's stage, its specifications with state and every wave with its tasks, computed from the waves' logs (a final wave's numbers from its kept record). `planWaves` loads the plan state and its waves, `not_found` when the store is no plan. Also `planStageFields/planStageText`, `servedSpecifications` and `specificationState`.

Consumes:
- answers.ts (ANSWER_VERSIONS and answer types)
- wave-views lookWave/waveTaskViews
- plan-state readPlanState, plan-store planSpecifications/wavesOfPlan
- agents/metrics cost/sumKnown/unknownRuns

Provides:
- planAnswer, planWaves, planStageFields, planStageText, servedSpecifications, specificationState

Invariants:
- A published answer: `version` from ANSWER_VERSIONS['plans.get'], changes additive
- A wave counts whole in every specification it serves, so specification costs need not add up to the plan's total
- A specification id removed from the brainstorm serves nothing (filtered by servedSpecifications)

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/plan-state.ts`](../plan/plan-state.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Imported by

- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/views/brainstorm-answer.ts`](brainstorm-answer.ts.md)
- [`src/views/plan-card.ts`](plan-card.ts.md)
- [`src/views/view-fixtures.ts`](view-fixtures.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`servedSpecifications`](#interface-servedSpecifications) | function | ×3 | ×3 | The ids of `declared` that are specifications of the plan: an id removed from the brainstorm since serves none. | `src/views/plan-answer.ts:34-37` |
| [`planStageFields`](#interface-planStageFields) | function | ×2 | ×2 |  | `src/views/plan-answer.ts:22-24` |
| [`planStageText`](#interface-planStageText) | function | ×2 | ×3 | The plan's stage in one line, alike in `plans.get`, `plans.report` and `run/report.md`. | `src/views/plan-answer.ts:27-31` |
| [`specificationState`](#interface-specificationState) | function | ×2 | ×2 | A wave counts whole in every specification it serves, so their costs need not add up to the plan's total. | `src/views/plan-answer.ts:40-43` |
| [`planAnswer`](#interface-planAnswer) | function | ×1 | ×1 | The plan's specifications with their state and every wave of the plan with its tasks, computed from the waves' logs. | `src/views/plan-answer.ts:46-65` |
| [`planWaves`](#interface-planWaves) | function | ×1 | ×1 | The plan of the store `store` and its waves, oldest first; `not_found` when the store is no plan. | `src/views/plan-answer.ts:14-20` |

<a id="interface-servedSpecifications"></a>

**`servedSpecifications`** · `src/views/plan-answer.ts:34-37` · function · ×3 files · ×3 uses

```ts
export function servedSpecifications(declared: string[] | undefined, specifications: readonly { id: string }[]): string[]
```

The ids of `declared` that are specifications of the plan: an id removed from the brainstorm since serves none.

<a id="interface-planStageFields"></a>

**`planStageFields`** · `src/views/plan-answer.ts:22-24` · function · ×2 files · ×2 uses

```ts
export function planStageFields({ stage, landed, landingFailure, minorsWaves }: PlanState): PlanStageFields
```

<a id="interface-planStageText"></a>

**`planStageText`** · `src/views/plan-answer.ts:27-31` · function · ×2 files · ×3 uses

```ts
export function planStageText({ stage, landed, landingFailure }: PlanStageFields): string
```

The plan's stage in one line, alike in `plans.get`, `plans.report` and `run/report.md`.

<a id="interface-specificationState"></a>

**`specificationState`** · `src/views/plan-answer.ts:40-43` · function · ×2 files · ×2 uses

```ts
export function specificationState(specification: PlanSpecification, waves: readonly { tag: string; cost: number | null; specifications: string[] }[]): SpecificationState
```

A wave counts whole in every specification it serves, so their costs need not add up to the plan's total.

<a id="interface-planAnswer"></a>

**`planAnswer`** · `src/views/plan-answer.ts:46-65` · function · ×1 files · ×1 uses

```ts
export async function planAnswer(store: string): Promise<PlanAnswer>
```

The plan's specifications with their state and every wave of the plan with its tasks, computed from the waves' logs.

<a id="interface-planWaves"></a>

**`planWaves`** · `src/views/plan-answer.ts:14-20` · function · ×1 files · ×1 uses

```ts
export async function planWaves(action: string, store: string): Promise<{ plan: PlanState; waves: WaveFile[] }>
```

The plan of the store `store` and its waves, oldest first; `not_found` when the store is no plan.
