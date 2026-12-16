# `src/plan/plan-stage.ts`

The wave runner's plan stage: lands a finished plan (minors wave first) and gives the plan document.

`landFinishedPlan` runs when a plan's last wave ended: if every wave is final and one merged, and this plan end has not been handled (no landing or failed landing at/after the last wave's end), it declares the plan's minors wave when `fixMinors` is on, open minor points exist and none was declared yet (recorded in the plan log in the same locked step), otherwise calls `plans.finish` through the handed-down `callTool`; a failure is noted to the supervisor. `wavePlanDocument` returns `plans.get`'s card text, null for a store without a plan record.

Consumes:
- plan-store.ts, plan-state.ts, plan-points.ts, plan-landing.ts lastEndedWave
- settings.ts loadSettings, resolveSettings
- wave/wave-declare.ts declareWave, wave-store.ts noteToSupervisor
- wave/wave-process.ts FactoryToolCall (callFactoryTool handed down by the runner)

Provides:
- landFinishedPlan(fold, callTool)
- wavePlanDocument(fold, callTool)

Invariants:
- Imported only by the wave runner, each other stage module and tests
- A landing that waits for its proof notes nothing; the proof's runner pokes the wave again
- A fix wave's declaration does not stop notes: landing runs again once that wave is final

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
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
| [`landFinishedPlan`](#interface-landFinishedPlan) | function | ×1 | ×1 | The plan's last wave ended with a merge: `plans.finish` lands the plan, which notes its landing and runs the approval… | `src/plan/plan-stage.ts:24-41` |
| [`wavePlanDocument`](#interface-wavePlanDocument) | function | ×1 | ×1 | The wave's plan as one document (`plans.get`'s card text); null for a store without a plan record. | `src/plan/plan-stage.ts:77-85` |

<a id="interface-landFinishedPlan"></a>

**`landFinishedPlan`** · `src/plan/plan-stage.ts:24-41` · function · ×1 files · ×1 uses

```ts
export async function landFinishedPlan(fold: WaveFold, callTool: FactoryToolCall): Promise<void>
```

The plan's last wave ended with a merge: `plans.finish` lands the plan, which notes its landing and runs the
approval again; a failure reaches the supervisor as a note. A landing that waits for its proof notes nothing: the
proof's runner pokes the wave again once it ends. Nor does a landing stop that declared the plan's fix wave: the
landing runs again once that wave is final, and the wave's own notices tell a fix that blocks.
Before landing, the plan's open minor findings get one minors wave; the plan lands once it is final.

<a id="interface-wavePlanDocument"></a>

**`wavePlanDocument`** · `src/plan/plan-stage.ts:77-85` · function · ×1 files · ×1 uses

```ts
export async function wavePlanDocument(fold: WaveFold, callTool: FactoryToolCall): Promise<string | null>
```

The wave's plan as one document (`plans.get`'s card text); null for a store without a plan record.
