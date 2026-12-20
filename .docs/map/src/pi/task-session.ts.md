# `src/pi/task-session.ts`

A factory task's own Pi session: round pipeline, output limits, worktree guard, target sync, task tools and verbs.

After each coder turn (`agent_before_settle`) it runs the round's end and the commit-message ask; the merge starts in `agent_settled` (not awaited, since Pi defers every prompt until handlers return). The verbs, the round's end and the rest after a run are shared operations in task/ops.ts, and the worktree guard and target sync are task/worktree-sync.ts's, all shared with the thread coder path (task/thread-task.ts). Besides it enforces output limits, handles user messages at rest, resumes after interruption, holds a turn for scouts and registers the task tools.

Consumes:
- task/ops.ts runTaskVerb, endRound, settleRun, worktreeSection, CommitAsk and the run operations
- task/state.ts, task/tasks.ts, task/launch.ts refusesDone
- task/output-limits.ts dueTelling, isOutputStopped, tellingDraft, OUTPUT_LIMIT_REASON, OUTPUT_STOP_REFUSAL
- task/worktree-sync.ts boundarySync (target sync at a turn boundary), worktreeRefusal (write guard), SYNC_MESSAGE_TYPE
- plan/sync-facts.ts as a whole, handed to boundarySync
- base/decision-ask.ts DECISION_ASK_PARAMS, decisionAsk, renderDecisionAsk (the coder's structured ask)
- wave/wave-store.ts, wave-update.ts handOver, contracts.ts withContractsLock
- scout-tool.ts, feedback-tool.ts, map-tools.ts, agent-values.ts

Provides:
- TaskSession (incl. async turnEnd and toolCall(event, ctx) hooks), createTaskSession(pi, onTask)
- sessionWave(sessionId): the task's wave id, merge refusal, test files, its key in the wave and the wave's plan; also used by the task runner for thread coders
- retitleSessionTask(sessionId, title); also used by the task runner for thread coders
- ASK_PARAMS, NOTE_PARAMS: parameter schemas of factory_ask_supervisor and factory_note, shared with pi/agent-tools.ts

Invariants:
- factory.yaml and role prompts come from the task's base commit, never the tree the coder edits
- A wave task's merge is refused once its wave's review began (invariant 2); checked right before every merge
- factory_ask_supervisor is refused next to another tool call or while a message is queued, so an accepted question always ends the turn
- factory_ask_supervisor refuses an ask decisionAsk rejects; an accepted one is recorded with text = the rendered ask (or the free question) and the structured ask beside it
- An aborted run is classified in agent_settled (settleRun), not in agent_before_settle
- Output-limit state is read from the session branch, never kept in memory: a report is told only when the agent goes on, the stop always gets one handoff turn
- After the stop every tool call is blocked with terminate, and agent_before_settle ends the round blocked with reason `output limit`, skipping scouts, gates and review
- While the session holds a task, `write`, `edit` and `hashline_edit` are blocked for a path that resolves outside the real worktree; reads and bash are not guarded
- Every turn's system prompt gets section `factory_worktree` naming the unresolved session folder (ctx.cwd), never the pi-slot path: a slot path there makes a resume in another slot rewrite the session file
- Target sync runs only for a running coder at turn_end (completed, not output-stopped) and before_agent_start

State:
- session: snapshot of task state, runner (CommandRunner), disposed flag
- closure vars: roundEnd, opened (run opening), commitAsk, taskRecord promise

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/decision-ask.ts`](../base/decision-ask.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/feedback-tool.ts`](feedback-tool.ts.md)
- [`src/pi/map-tools.ts`](map-tools.ts.md)
- [`src/pi/scout-tool.ts`](scout-tool.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)
- [`src/plan/sync-facts.ts`](../plan/sync-facts.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/ops.ts`](../task/ops.ts.md)
- [`src/task/output-limits.ts`](../task/output-limits.ts.md)
- [`src/task/session-inbox.ts`](../task/session-inbox.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/task/worktree-sync.ts`](../task/worktree-sync.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)

## Imported by

- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/index.ts`](index.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ASK_PARAMS`](#interface-ASK_PARAMS) | constant | ×1 | ×2 | The coder's `factory_ask_supervisor` parameters, shared with its thread tool (`agent-tools.ts`). | `src/pi/task-session.ts:102-105` |
| [`NOTE_PARAMS`](#interface-NOTE_PARAMS) | constant | ×1 | ×2 | The coder's `factory_note` parameters, shared with its thread tool (`agent-tools.ts`). | `src/pi/task-session.ts:108-113` |
| [`createTaskSession`](#interface-createTaskSession) | function | ×1 | ×1 | The task session of `pi`; `onTask` is told each time `/factory start` leaves the session holding a task. | `src/pi/task-session.ts:201-497` |
| [`retitleSessionTask`](#interface-retitleSessionTask) | function | ×1 | ×1 | Sets the title of the task in the Pi session `sessionId`: its record and, for a wave's task, the wave's `update` event. | `src/pi/task-session.ts:144-157` |
| [`sessionWave`](#interface-sessionWave) | function | ×1 | ×1 | The wave of the task in the Pi session `sessionId` (null: none) and why the task's merge must not land now… | `src/pi/task-session.ts:124-141` |
| [`TaskSession`](#interface-TaskSession) | interface | ×0 | ×0 | The task session's part of the extension: `pi/index.ts` runs its hooks while the session is a task's. | `src/pi/task-session.ts:181-198` |

<a id="interface-ASK_PARAMS"></a>

**`ASK_PARAMS`** · `src/pi/task-session.ts:102-105` · constant · ×1 files · ×2 uses

```ts
export const ASK_PARAMS
```

The coder's `factory_ask_supervisor` parameters, shared with its thread tool (`agent-tools.ts`).

<a id="interface-NOTE_PARAMS"></a>

**`NOTE_PARAMS`** · `src/pi/task-session.ts:108-113` · constant · ×1 files · ×2 uses

```ts
export const NOTE_PARAMS
```

The coder's `factory_note` parameters, shared with its thread tool (`agent-tools.ts`).

<a id="interface-createTaskSession"></a>

**`createTaskSession`** · `src/pi/task-session.ts:201-497` · function · ×1 files · ×1 uses

```ts
export function createTaskSession(pi: ExtensionAPI, onTask: () => void): TaskSession
```

The task session of `pi`; `onTask` is told each time `/factory start` leaves the session holding a task.

<a id="interface-retitleSessionTask"></a>

**`retitleSessionTask`** · `src/pi/task-session.ts:144-157` · function · ×1 files · ×1 uses

```ts
export async function retitleSessionTask(sessionId: string, title: string): Promise<void>
```

Sets the title of the task in the Pi session `sessionId`: its record and, for a wave's task, the wave's `update` event.

<a id="interface-sessionWave"></a>

**`sessionWave`** · `src/pi/task-session.ts:124-141` · function · ×1 files · ×1 uses

```ts
export async function sessionWave(sessionId: string): Promise<{ id: string; mergeRefusal: string | null; testFiles: string[]; key: string | null; plan: string | null } | null>
```

The wave of the task in the Pi session `sessionId` (null: none) and why the task's merge must not land now
(`mergeRefusal`, null when it may; invariant 2): a task of a wave whose review began (`reviewBegan`) would bring commits onto the wave's branch that
its gates and reviewer never saw, or that are lost once it merged. The plugin asks right before a task merges, so
no path (an action, a `/factory` command typed into the session, a resume) gets past it. A task outside a wave
merges as before. `testFiles`: the test files the wave's task names now, read at every call so a `tasks.update`
holds for the next round. `key` (null when the wave lists no such task) and `plan` name the task's gate runs and merge
in the run facts.

<a id="interface-TaskSession"></a>

**`TaskSession`** · `src/pi/task-session.ts:181-198` · interface · ×0 files · ×0 uses

```ts
export interface TaskSession
```

The task session's part of the extension: `pi/index.ts` runs its hooks while the session is a task's.
