# `src/plan/feedback.ts`

Stores and reads agents' feedback as brainstorm `feedback` records tied to a plan store's plan record.

`storeFeedback` adds one `feedback` record whose `from` is the plan record of the entry's plan store; with no plan or no plan store nothing is stored (returns false, the entry stays in the task's session). `waveFeedback` lists a wave's entries oldest first. `storePlanRecord` resolves a plan store to its brainstorm and plan record, null when the store is no plan or has no record.

Consumes:
- plan-state.ts readPlanState
- plan-store.ts planRecordOf
- brainstorm.ts Brainstorm logs
- answers.ts FeedbackEntry

Provides:
- storePlanRecord(plan)
- storeFeedback(plan, entry)
- waveFeedback(plan, wave)

Invariants:
- Records are only added, never edited

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/brainstorm.ts`](brainstorm.ts.md)
- [`src/plan/plan-state.ts`](plan-state.ts.md)
- [`src/plan/plan-store.ts`](plan-store.ts.md)

## Imported by

- [`src/pi/feedback-tool.ts`](../pi/feedback-tool.ts.md)
- [`src/plan/plan-points.ts`](plan-points.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/views/wave-answers.ts`](../views/wave-answers.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`waveFeedback`](#interface-waveFeedback) | function | ×3 | ×3 | The entries of the wave `wave` of the plan store `plan`, oldest first; none without a plan. | `src/plan/feedback.ts:39-53` |
| [`storeFeedback`](#interface-storeFeedback) | function | ×1 | ×1 | Adds the entry to the brainstorm of `plan`'s plan record: true when it landed, false when there is no plan to keep it. | `src/plan/feedback.ts:29-36` |
| [`storePlanRecord`](#interface-storePlanRecord) | function | ×1 | ×1 | The plan record of the plan store `plan` and its brainstorm; null when the store is no plan. | `src/plan/feedback.ts:17-26` |

<a id="interface-waveFeedback"></a>

**`waveFeedback`** · `src/plan/feedback.ts:39-53` · function · ×3 files · ×3 uses

```ts
export async function waveFeedback(plan: string | null, wave: string): Promise<FeedbackEntry[]>
```

The entries of the wave `wave` of the plan store `plan`, oldest first; none without a plan.

<a id="interface-storeFeedback"></a>

**`storeFeedback`** · `src/plan/feedback.ts:29-36` · function · ×1 files · ×1 uses

```ts
export async function storeFeedback(plan: string | null, entry: FeedbackEntry): Promise<boolean>
```

Adds the entry to the brainstorm of `plan`'s plan record: true when it landed, false when there is no plan to keep it.

<a id="interface-storePlanRecord"></a>

**`storePlanRecord`** · `src/plan/feedback.ts:17-26` · function · ×1 files · ×1 uses

```ts
export async function storePlanRecord(plan: string): Promise<{ brainstorm: Brainstorm; record: Item } | null>
```

The plan record of the plan store `plan` and its brainstorm; null when the store is no plan.
