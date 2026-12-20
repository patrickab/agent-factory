# `src/plan/plan-stage.ts`

The wave runner's plan stage: the plan's approval after each final wave, landing a finished plan, the plan document.

`landFinishedPlan` runs for every final wave of a plan store. It first runs the plan's approval, so specifications of other repositories that build on this wave may start, then lands the plan once it is whole across repositories: each store's minors wave first when needed, then `plans.finish` per store in builds-on order through the handed-down `callTool`; once every store has landed it removes the plan's dependency checkouts. It answers whether a landing waits on the target checkout's uncommitted files, so the runner keeps looking. `wavePlanDocument` returns `plans.get`'s full card text (asked with `full: true`) for the orchestrator.

Consumes:
- plan-approval.ts startApprovedPlan (run with the wave's origin and process.env)
- plan-store.ts planStoresInLandingOrder, wavesOfPlan, isPlanLanded, lastEndedWave; plan-state.ts, plan-points.ts
- plan-landing.ts PlanLanding (the plans.finish answer read from callTool's result)
- settings.ts loadSettings, resolveSettings (per store's repository)
- wave/wave-declare.ts declareWave, wave-store.ts noteToSupervisor, planNameOf
- base/dependency-checkouts.ts removePlanCheckouts
- wave/wave-process.ts FactoryToolCall (callFactoryTool handed down by the runner)

Provides:
- landFinishedPlan(fold, callTool): true while a store's landing waits on its target checkout's uncommitted files
- wavePlanDocument(fold, callTool): the whole plan document, null for a store without a plan record

Invariants:
- Imported only by the wave runner, each other stage module and tests
- wavePlanDocument must call plans.get with full: true; without it the card has no text
- The approval runs before the landing decision, so a dependent it declares keeps the plan open; a failed approval becomes a plan_failed note and never stops the landing decision
- Nothing lands until every store of the plan exists, every wave of every store is final, one of them merged, and every specification of the plan, in every repository, has a merged wave
- Without an ended wave there is no plan end: nothing lands and nothing throws
- Stores land in planStoresInLandingOrder; a store already landed (isPlanLanded) is skipped
- Every unlanded store's minors wave is declared and final before the first store lands
- A store left unlanded after plans.finish (running proof or declared fix wave) pauses the sequence without a note; the next poke continues from that store
- A store whose plans.finish answers checkoutCollides pauses the sequence and answers true: nothing pokes it
- A plans.finish that throws stops the sequence and notes plan_failed on the calling wave, naming plan, store, repository and failure
- Once per plan end: a failed landing of an unlanded store at/after the last ended wave of any store means this end ran
- The plan's dependency checkouts are removed only after every store reads landed by isPlanLanded, never from plans.finish's answer; nothing is removed on cancel

Facts:
- A plan store whose brainstorm is missing makes the store ordering throw into the runner step instead of a note

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/dependency-checkouts.ts`](../base/dependency-checkouts.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/plan-approval.ts`](plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](plan-landing.ts.md)
- [`src/plan/plan-points.ts`](plan-points.ts.md)
- [`src/plan/plan-state.ts`](plan-state.ts.md)
- [`src/plan/plan-store.ts`](plan-store.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-process.ts`](../wave/wave-process.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`src/wave/wave-runner.ts`](../wave/wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`landFinishedPlan`](#interface-landFinishedPlan) | function | ×1 | ×1 | Runs the plan's approval first, so a dependent it declares keeps the plan open; a failed approval is noted and the… | `src/plan/plan-stage.ts:40-90` |
| [`wavePlanDocument`](#interface-wavePlanDocument) | function | ×1 | ×1 | The wave's plan as one document (`plans.get`'s full card text); null for a store without a plan record. | `src/plan/plan-stage.ts:126-134` |

<a id="interface-landFinishedPlan"></a>

**`landFinishedPlan`** · `src/plan/plan-stage.ts:40-90` · function · ×1 files · ×1 uses

```ts
export async function landFinishedPlan(fold: WaveFold, callTool: FactoryToolCall): Promise<boolean>
```

Runs the plan's approval first, so a dependent it declares keeps the plan open; a failed approval is noted and the
landing is still decided. The plan lands once every wave of each of its stores is final, one merged, and every
specification of the plan, in every repository, has a merged wave.
Landing: `plans.finish` lands each store not landed yet, in builds-on order, which notes its landing and runs the
approval again. A failure stops the sequence and reaches the supervisor as a note. A landing that waits for its
proof or declared the store's fix wave pauses it without a note: the proof's runner or the fix wave's final stage
pokes the plan stage again, which goes on from that store.
Before the first store lands, each store's open minor findings get one minors wave; the plan lands once they are final.
Once every store has landed, the plan's dependency checkouts are removed.
Answers whether a store's landing waits on uncommitted files of its target's checkout: nothing pokes it, the caller
tries again.

<a id="interface-wavePlanDocument"></a>

**`wavePlanDocument`** · `src/plan/plan-stage.ts:126-134` · function · ×1 files · ×1 uses

```ts
export async function wavePlanDocument(fold: WaveFold, callTool: FactoryToolCall): Promise<string | null>
```

The wave's plan as one document (`plans.get`'s full card text); null for a store without a plan record.
