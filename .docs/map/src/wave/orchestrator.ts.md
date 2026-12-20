# `src/wave/orchestrator.ts`

A wave's orchestrator: one resumed Pi session per wave; turns for orchestrating, coder questions, rulings and relays.

Launches orchestrator turns like the reviewer (`withRoleSlot` + `runRoleChild`) in a pi-slot at the wave branch's tip with the wave's `.deps` links, in the wave's own `orchestrator/` home, holding a turn lock. Builds the orchestrating brief (goal, tasks, plan document, contracts, earlier waves' contracts, running tasks, scouts) written to `brief.md`; other turns carry short prompts. Every turn is followed by untold supervisor messages, contract changes and merged tasks' handoffs, recorded in one `told` event only if the turn settled.

Consumes:
- agents/role-child (runRoleChild, withRoleSlot, composedPrompt), agents/context-launcher compose, context-map goalMap
- contracts.ts readContract/contractNote/waveContractName
- wave-record untoldMessages/untoldContractChanges/untoldHandoffs, DEFAULT_THINKING, OwnerNote
- wave-store waveDir, appendWaveEvent, readWave, waveSlotDependencies
- task-views sessionSummary, tasks tasksById, agent-runs sessionFile (a done task's handoff)
- settings (loadSettings, roleTier), pool/pi-slots lookPiSlots, agents/scouts planScouts

Provides:
- runOrchestrator (orchestrating turn), answerQuestion, ruleOn, relayChanges
- untoldTaskHandoffs: the wave's done tasks' handoffs no turn was told
- orchestrationClosing, OrchestrationClosing (summary, deviations, owner_changes, breaking, follow_ups, limits, owner_notes), OrchestratingSituation
- orchestratorHome, ORCHESTRATOR_TURN_LOCK and the ORCHESTRATOR_*_ENV names, ORCHESTRATION_DONE_TOOL
- scoutsSection, freeSlotLine

Invariants:
- Each turn records an `orchestrator_launch` with its subject; views read the subject there, never from the prompt
- A turn that edited the worktree is void (caller blocks the wave)
- Thinking level per turn kind from TURN_THINKING: rule_on_rejection always high, answer/block/relay at most medium
- Told messages/contracts/handoffs are recorded only when the turn settled; a failed or cut-short turn gives them again
- Handoffs go under the heading `## Handoffs of merged tasks (not told before)`, one `### key: title` block each
- Only tasks whose session state is `done` give a handoff; reads summaries directly, not wave-views (which would form an import cycle via orchestrator-session)
- Every turn's slot links the wave declaration's cross-repository dependencies (contract dependency-checkouts)
- orchestrationClosing reads a list missing from an older closing (limits and owner_notes included) as []; the closing is spread whole into the stored `orchestrated` event

State:
- `<wave home>/orchestrator/` (session, brief.md, turn.lock)

Facts:
- Marked DECISION GATE for orchestrator tier/model/thinking
- Turns of one wave are serialised by the lock; plan waves run side by side

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](../agents/context-launcher.ts.md)
- [`src/agents/context-map.ts`](../agents/context-map.ts.md)
- [`src/agents/map-use.ts`](../agents/map-use.ts.md)
- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/contracts.ts`](contracts.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)

## Imported by

- [`scripts/waves-list-sample.ts`](../../scripts/waves-list-sample.ts.md)
- [`src/cli.ts`](../cli.ts.md)
- [`src/pi/agent-values.ts`](../pi/agent-values.ts.md)
- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/wave/orchestrator-session.ts`](orchestrator-session.ts.md)
- [`src/wave/wave-build.ts`](wave-build.ts.md)
- [`src/wave/wave-test-kit.ts`](wave-test-kit.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ORCHESTRATOR_WAVE_ENV`](#interface-ORCHESTRATOR_WAVE_ENV) | constant | ×3 | ×4 |  | `src/wave/orchestrator.ts:61` |
| [`orchestratorHome`](#interface-orchestratorHome) | function | ×3 | ×3 | The session directory (brief, turn lock) and the session id of the orchestrator of wave `waveId`, beside the wave's… | `src/wave/orchestrator.ts:68-70` |
| [`ORCHESTRATOR_PLAN_ENV`](#interface-ORCHESTRATOR_PLAN_ENV) | constant | ×2 | ×3 |  | `src/wave/orchestrator.ts:60` |
| [`ORCHESTRATOR_QUESTION_TASK_ENV`](#interface-ORCHESTRATOR_QUESTION_TASK_ENV) | constant | ×2 | ×2 | The task whose coder's question the orchestrator's turn answers: its `ask_supervisor` passes that question on. | `src/wave/orchestrator.ts:63` |
| [`ORCHESTRATOR_WORKTREE_ENV`](#interface-ORCHESTRATOR_WORKTREE_ENV) | constant | ×2 | ×2 |  | `src/wave/orchestrator.ts:64` |
| [`OrchestrationClosing`](#interface-OrchestrationClosing) | type | ×2 | ×2 | The orchestrator's closing of a wave, restated in full by every `orchestration_done`. | `src/wave/orchestrator.ts:73-81` |
| [`ORCHESTRATION_DONE_TOOL`](#interface-ORCHESTRATION_DONE_TOOL) | constant | ×1 | ×6 |  | `src/wave/orchestrator.ts:59` |
| [`ORCHESTRATOR_TURN_LOCK`](#interface-ORCHESTRATOR_TURN_LOCK) | constant | ×1 | ×1 | In the orchestrator's directory: held while a turn runs, so views know one does. | `src/wave/orchestrator.ts:66` |
| [`OrchestratingSituation`](#interface-OrchestratingSituation) | type | ×1 | ×1 | What the runner knows for an orchestrating turn: `before` the goal its last finished turn was given (null before one),… | `src/wave/orchestrator.ts:106-110` |
| [`answerQuestion`](#interface-answerQuestion) | function | ×1 | ×1 | The orchestrator's turn on the question of `task`'s coder in the wave `fold`: its answer (empty: it gave none, or it… | `src/wave/orchestrator.ts:367-379` |
| [`relayChanges`](#interface-relayChanges) | function | ×1 | ×1 | The orchestrator's turn on the messages, contract changes and coders' handoffs its building wave was not told: it… | `src/wave/orchestrator.ts:411-425` |
| [`ruleOn`](#interface-ruleOn) | function | ×1 | ×1 | The orchestrator's ruling turn on the block of `task` (null: the wave's rejection or failed suites, by `fold.reason`),… | `src/wave/orchestrator.ts:385-403` |
| [`runOrchestrator`](#interface-runOrchestrator) | function | ×1 | ×1 | One orchestrating turn of the wave's orchestrator for the wave `fold`; `planDocument`: `plans.get`'s text, null for a… | `src/wave/orchestrator.ts:338-352` |
| [`untoldTaskHandoffs`](#interface-untoldTaskHandoffs) | function | ×1 | ×1 | The handoffs of the wave's started tasks no turn of its orchestrator was told yet (contract coder-handoffs); `events`… | `src/wave/orchestrator.ts:248-262` |
| [`OrchestratorRun`](#interface-OrchestratorRun) | type | ×0 | ×0 | What an orchestrating turn produced: the last `orchestration_done` closing (null: it ended without one) and whether it… | `src/wave/orchestrator.ts:84` |
| [`freeSlotLine`](#interface-freeSlotLine) | function | ×0 | ×0 | The free pi-slots now; the caller's own turn holds one of them. | `src/wave/orchestrator.ts:161-165` |
| [`orchestrationClosing`](#interface-orchestrationClosing) | function | ×0 | ×0 | The last successful `orchestration_done` closing in the orchestrator's events, null when it never called it. | `src/wave/orchestrator.ts:90-100` |
| [`scoutsSection`](#interface-scoutsSection) | function | ×0 | ×0 | The scouts' section: every scout of the plan's store with its state, starter, concern, questions, writes and report. | `src/wave/orchestrator.ts:184-196` |

<a id="interface-ORCHESTRATOR_WAVE_ENV"></a>

**`ORCHESTRATOR_WAVE_ENV`** · `src/wave/orchestrator.ts:61` · constant · ×3 files · ×4 uses

```ts
export const ORCHESTRATOR_WAVE_ENV
```

<a id="interface-orchestratorHome"></a>

**`orchestratorHome`** · `src/wave/orchestrator.ts:68-70` · function · ×3 files · ×3 uses

```ts
export function orchestratorHome(waveId: string): { dir: string; sessionId: string }
```

The session directory (brief, turn lock) and the session id of the orchestrator of wave `waveId`, beside the wave's reviews; the id holds the wave, so `findSession` finds this wave's session.

<a id="interface-ORCHESTRATOR_PLAN_ENV"></a>

**`ORCHESTRATOR_PLAN_ENV`** · `src/wave/orchestrator.ts:60` · constant · ×2 files · ×3 uses

```ts
export const ORCHESTRATOR_PLAN_ENV
```

<a id="interface-ORCHESTRATOR_QUESTION_TASK_ENV"></a>

**`ORCHESTRATOR_QUESTION_TASK_ENV`** · `src/wave/orchestrator.ts:63` · constant · ×2 files · ×2 uses

```ts
export const ORCHESTRATOR_QUESTION_TASK_ENV
```

The task whose coder's question the orchestrator's turn answers: its `ask_supervisor` passes that question on.

<a id="interface-ORCHESTRATOR_WORKTREE_ENV"></a>

**`ORCHESTRATOR_WORKTREE_ENV`** · `src/wave/orchestrator.ts:64` · constant · ×2 files · ×2 uses

```ts
export const ORCHESTRATOR_WORKTREE_ENV
```

<a id="interface-OrchestrationClosing"></a>

**`OrchestrationClosing`** · `src/wave/orchestrator.ts:73-81` · type · ×2 files · ×2 uses

```ts
export type OrchestrationClosing
```

The orchestrator's closing of a wave, restated in full by every `orchestration_done`.

<a id="interface-ORCHESTRATION_DONE_TOOL"></a>

**`ORCHESTRATION_DONE_TOOL`** · `src/wave/orchestrator.ts:59` · constant · ×1 files · ×6 uses

```ts
export const ORCHESTRATION_DONE_TOOL
```

<a id="interface-ORCHESTRATOR_TURN_LOCK"></a>

**`ORCHESTRATOR_TURN_LOCK`** · `src/wave/orchestrator.ts:66` · constant · ×1 files · ×1 uses

```ts
export const ORCHESTRATOR_TURN_LOCK
```

In the orchestrator's directory: held while a turn runs, so views know one does.

<a id="interface-OrchestratingSituation"></a>

**`OrchestratingSituation`** · `src/wave/orchestrator.ts:106-110` · type · ×1 files · ×1 uses

```ts
export type OrchestratingSituation
```

What the runner knows for an orchestrating turn: `before` the goal its last finished turn was given (null before one),
the wave's tasks with their states, and the started unfinished tasks of the open waves on its target (`running`).

<a id="interface-answerQuestion"></a>

**`answerQuestion`** · `src/wave/orchestrator.ts:367-379` · function · ×1 files · ×1 uses

```ts
export async function answerQuestion(fold: WaveFold & { plan: string }, task: { id: string; key: string; question: string }, deps: TurnDeps): Promise<{ answer: string; passedOn: boolean; edited: string[] } | null>
```

The orchestrator's turn on the question of `task`'s coder in the wave `fold`: its answer (empty: it gave none, or it
passed the question on with `ask_supervisor`) and whether it edited. Null when cut short.

<a id="interface-relayChanges"></a>

**`relayChanges`** · `src/wave/orchestrator.ts:411-425` · function · ×1 files · ×1 uses

```ts
export async function relayChanges(fold: WaveFold & { plan: string }, tasks: OrchestratingSituation["tasks"], deps: TurnDeps): Promise<boolean | null>
```

The orchestrator's turn on the messages, contract changes and coders' handoffs its building wave was not told:
it passes each change on to the coders it affects and acts on each handoff. A closing it ends with is recorded as an
`orchestrated` event, so the report reads the closing after the plan changed. True: ran to its end (told recorded);
false: its pi failed; null: cut short.

<a id="interface-ruleOn"></a>

**`ruleOn`** · `src/wave/orchestrator.ts:385-403` · function · ×1 files · ×1 uses

```ts
export async function ruleOn(fold: WaveFold & { plan: string }, task: { id: string; key: string } | null, detail: string, deps: TurnDeps): Promise<{ closing: OrchestrationClosing | null } | null>
```

The orchestrator's ruling turn on the block of `task` (null: the wave's rejection or failed suites, by `fold.reason`), `detail` what blocked it.
Answers the turn's closing (null: it ended without `orchestration_done`), null when cut short.

<a id="interface-runOrchestrator"></a>

**`runOrchestrator`** · `src/wave/orchestrator.ts:338-352` · function · ×1 files · ×1 uses

```ts
export async function runOrchestrator(fold: WaveFold & { plan: string }, planDocument: string | null, deps: TurnDeps, situation: OrchestratingSituation): Promise<OrchestratorRun | null>
```

One orchestrating turn of the wave's orchestrator for the wave `fold`; `planDocument`: `plans.get`'s text, null for a store without a plan record. Null when cut short.

<a id="interface-untoldTaskHandoffs"></a>

**`untoldTaskHandoffs`** · `src/wave/orchestrator.ts:248-262` · function · ×1 files · ×1 uses

```ts
export async function untoldTaskHandoffs(fold: WaveFold, events: readonly WaveEvent[]): Promise<{ key: string; title: string; handoff: string }[]>
```

The handoffs of the wave's started tasks no turn of its orchestrator was told yet (contract coder-handoffs); `events` its log.
A task not cancelled has one once its report holds one, whatever its state; a `done` task without one has `NO_HANDOFF`.

<a id="interface-OrchestratorRun"></a>

**`OrchestratorRun`** · `src/wave/orchestrator.ts:84` · type · ×0 files · ×0 uses

```ts
export type OrchestratorRun
```

What an orchestrating turn produced: the last `orchestration_done` closing (null: it ended without one) and whether it edited.

<a id="interface-freeSlotLine"></a>

**`freeSlotLine`** · `src/wave/orchestrator.ts:161-165` · function · ×0 files · ×0 uses

```ts
export async function freeSlotLine(): Promise<string>
```

The free pi-slots now; the caller's own turn holds one of them.

<a id="interface-orchestrationClosing"></a>

**`orchestrationClosing`** · `src/wave/orchestrator.ts:90-100` · function · ×0 files · ×0 uses

```ts
export function orchestrationClosing(events: readonly PiEvent[]): OrchestrationClosing | null
```

The last successful `orchestration_done` closing in the orchestrator's events, null when it never called it.

<a id="interface-scoutsSection"></a>

**`scoutsSection`** · `src/wave/orchestrator.ts:184-196` · function · ×0 files · ×0 uses

```ts
export async function scoutsSection(store: string): Promise<string[]>
```

The scouts' section: every scout of the plan's store with its state, starter, concern, questions, writes and report.
