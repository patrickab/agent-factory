# `src/wave/wave-build.ts`

Wave runner stages orchestrating and building: orchestrator turns, task starts, relays, questions, rulings.

`orchestrate` runs one orchestrator turn (starting the tasks it adds meanwhile via `launchWhileOrchestrating`) and moves the stage by the closing: building when a task exists, blocked on edit/no closing, else waits on its open question. `build` is the building step: undo a cancelled conflict branch, relay untold messages, contract changes and merged tasks' handoffs, move to reviewing when ready (held while stacked on unmerged waves), honour the proof gate, start tasks, cancel stranded ones, answer coders' questions, rule on blocked tasks (rounds used up, or stopped at the output limit, whose ruling detail carries the task's handoff, its last message), run reviews, detect stuck tasks. Takes `callTool` and the plan-document reader from the runner entry (actions/ and plan/ lie above wave).

Consumes:
- orchestrator.ts turns and untoldTaskHandoffs
- wave-task-start startWaveTasks, wave-proof-gate proofGate, review-each nextReview/handOverVerdicts
- wave-process (moveStage, choice, runner, stopping, stopped, log, reviewEachDeps, FactoryToolCall)
- wave-tasks scheduling predicates, wave-views waveTaskViews, wave-queue afterLook, wave-fixes undoConflictBranch
- wave-store appendWaveEvents/noteToSupervisor
- base/run-facts recordRunFact

Provides:
- orchestrate, build (each answers Next)
- rule (orchestrator ruling turn, records `ruling`), findingLine

Invariants:
- No review begins while a message, contract change or merged task's handoff is untold (relay first)
- A merge with an empty or absent handoff costs no orchestrator turn; several untold items go into one relay turn
- A stopping runner starts nothing and judges nothing more
- A launch failure (refused/failed) blocks the wave `infra`; detail-only stage events are written once (compared to the existing detail)
- An orchestrator question it passes on or leaves unanswered becomes an orchestrator note for the supervisor
- The orchestrator's answer to a coder's question goes as an orchestrator `tasks.message` call on its own wave, naming the task by key: it reaches the coder as `From your orchestrator:` and is not told back to the orchestrator
- An answer delivered to a coder records one `answer_wait` span for the coder's handle from the task's `waiting_answer` state time (`TaskView.at`) to the delivery; no span when passed on, unanswered or the delivery throws

Facts:
- Only imported by the runner, other stage modules and tests (stage-module rule)

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/output-limits.ts`](../task/output-limits.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/orchestrator.ts`](orchestrator.ts.md)
- [`src/wave/review-each.ts`](review-each.ts.md)
- [`src/wave/wave-fixes.ts`](wave-fixes.ts.md)
- [`src/wave/wave-process.ts`](wave-process.ts.md)
- [`src/wave/wave-proof-gate.ts`](wave-proof-gate.ts.md)
- [`src/wave/wave-queue.ts`](wave-queue.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-task-start.ts`](wave-task-start.ts.md)
- [`src/wave/wave-task-steps.ts`](wave-task-steps.ts.md)
- [`src/wave/wave-tasks.ts`](wave-tasks.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/wave/wave-runner.ts`](wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`build`](#interface-build) | function | ×1 | ×1 | One look at a wave `orchestrating` or `building`. A failed launch blocks a building wave (an orchestrating one leaves… | `src/wave/wave-build.ts:44-81` |
| [`findingLine`](#interface-findingLine) | constant | ×1 | ×1 |  | `src/wave/wave-build.ts:265` |
| [`rule`](#interface-rule) | function | ×1 | ×1 | One ruling turn of the plan's orchestrator on the block of `task` (null: the wave's rejection or failed suites),… | `src/wave/wave-build.ts:303-308` |

<a id="interface-build"></a>

**`build`** · `src/wave/wave-build.ts:44-81` · function · ×1 files · ×1 uses

```ts
export async function build(fold: WaveFold, callTool: FactoryToolCall, planDocumentOf: PlanDocumentOf): Promise<Next>
```

One look at a wave `orchestrating` or `building`. A failed launch blocks a building wave (an orchestrating one leaves
it to `building`); tasks that can never start while nothing else runs make the runner rest (the stage's detail names
them, once); an orchestrating wave that awaits the supervisor's answer rests until `waves.message` answers it.

<a id="interface-findingLine"></a>

**`findingLine`** · `src/wave/wave-build.ts:265` · constant · ×1 files · ×1 uses

```ts
export const findingLine
```

<a id="interface-rule"></a>

**`rule`** · `src/wave/wave-build.ts:303-308` · function · ×1 files · ×1 uses

```ts
export async function rule(fold: WaveFold, task: { id: string; key: string } | null, detail: string): Promise<void>
```

One ruling turn of the plan's orchestrator on the block of `task` (null: the wave's rejection or failed suites), recorded as a `ruling`
once it ended: what it left unruled then reaches the supervisor (`notify.ts`). A turn cut short runs again.
- Its `orchestration_done` closing goes in an `orchestrated` event before the `ruling`, so the plan report reads the closing
  as it stands after the ruling; a ruling without one leaves the earlier closing standing
