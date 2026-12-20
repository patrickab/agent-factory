# `src/plan/architect-runner.ts`

Detached runner entry for the architect job: one turn, then the plan's approval again.

`bun architect-runner.ts <store> <origin|"">` is the main of `architectJob` (via `runJob`). While the store's architect is pending, it reads the whole plan document through `plans.get` with `full: true`, runs one architect turn and, if it ended done, runs `startApprovedPlan` so waves that waited for the architect are declared. A failed turn throws (job ends failed); the next approval write starts it again.

Consumes:
- architect.ts architectJob, architectPending, runArchitect
- pi/reviewer-tool.ts recordArchitecture, passed to runArchitect as the thread handoff's check
- actions/factory-tool.ts callFactoryTool (plans.get with full: true for the card text)
- plan-approval.ts startApprovedPlan
- plan-state.ts readPlanState
- base/job.ts runJob

Provides:
- a runnable process entry (composition root, runs only when import.meta.main)

Invariants:
- Runner entry: imported by no module; it may import every tier, so it hands the plan tier what pi/ owns
- Does nothing when the architect is no longer pending

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/actions/factory-tool.ts`](../actions/factory-tool.ts.md)
- [`src/base/job.ts`](../base/job.ts.md)
- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/plan/architect.ts`](architect.ts.md)
- [`src/plan/plan-approval.ts`](plan-approval.ts.md)
- [`src/plan/plan-state.ts`](plan-state.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
