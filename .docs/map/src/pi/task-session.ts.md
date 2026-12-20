# `src/pi/task-session.ts`

A factory task's own Pi session: round pipeline, output limits, worktree guard, target sync, task tools and verbs.

After each coder turn (`agent_before_settle`) runs the round pipeline (gates, protected paths, review) and commit-message ask; the merge starts in `agent_settled` (not awaited, since Pi defers every prompt until handlers return). Enforces the agent's output limits: at a turn end it tells the agent to report or, at the round's stop limit, to write its handoff; after the stop tool calls are refused and the round ends blocked without its pipeline. Keeps the agent's writes in its worktree: a system prompt section names the worktree and the main checkout, and file-writing tools are refused paths outside the worktree. At a running coder's turn_end and before_agent_start it merges the mainBranch's tip into the worktree (target sync). Handles user messages in resting/waiting states, resume after interruption, holds a coder's turn for its scouts, and registers the task tools once the session holds a task.

Consumes:
- task/ops.ts, task/pipeline.ts, task/state.ts, task/tasks.ts
- task/output-limits.ts dueTelling, isOutputStopped, tellingDraft, OUTPUT_LIMIT_REASON
- task/worktree-sync.ts syncWorktree (the merge into the worktree)
- plan/sync-facts.ts targetGate, changedFiles, touchedFiles, affectedFiles, syncMessage
- base/decision-ask.ts DECISION_ASK_PARAMS, decisionAsk, renderDecisionAsk (the coder's structured ask)
- wave/wave-store.ts, wave-update.ts handOver, contracts.ts withContractsLock
- base/git.ts git/isAncestor/primaryCheckout/snapshotCommit/snapshotTree, run.ts
- scout-tool.ts, feedback-tool.ts, map-tools.ts, agent-values.ts

Provides:
- TaskSession (incl. async turnEnd and toolCall(event, ctx) hooks), createTaskSession(pi, onTask)
- sessionWave(sessionId): the task's wave id, merge refusal, test files, and its key in the wave (null when not listed) and the wave's plan, which name its gate runs and merge in the run facts
- retitleSessionTask(sessionId, title)

Invariants:
- factory.yaml and role prompts come from the task's base commit, never the tree the coder edits
- A wave task's merge is refused once its wave's review began (invariant 2); checked right before every merge
- factory_ask_supervisor is refused next to another tool call or while a message is queued, so an accepted question always ends the turn
- factory_ask_supervisor refuses an ask decisionAsk rejects; an accepted one is recorded with text = the rendered ask (or the free question) and the structured ask beside it
- An answer to an open question passes to the coder unchanged (no option-letter mapping)
- An aborted run is classified in agent_settled, not in agent_before_settle
- Output-limit state is read from the session branch, never kept in memory: a report is told only when the agent goes on (tool results or a sync message), the stop always gets one handoff turn
- After the stop every tool call is blocked with terminate, and agent_before_settle ends the round blocked with reason `output limit`, skipping scouts, gates and review
- While the session holds a task, `write`, `edit` and `hashline_edit` (its `[PATH#TAG]` headers and `MV` targets) are blocked for a path that resolves (with `@`/`~` prefixes and symlinks, the cwd's `.cwd` link included) outside the real worktree; reads and bash are not guarded
- Every turn's system prompt gets section `factory_worktree` naming the unresolved session folder (ctx.cwd) and the main checkout, never the pi-slot path: a slot path there makes a resume in another slot rewrite the session file
- Target sync runs only for a running coder at turn_end (completed, not output-stopped) and before_agent_start, never in tool_call; a task with no wave record merges its mainBranch tip only when targetGate is green
- The coder gets one `factory-sync` custom_message only on conflict, or for a task outside a wave when affectedFiles (worktree imports, commit null) is non-empty; otherwise no entry and no continue
- A failing sync is logged and leaves the turn as it is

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
- [`src/task/commitmsg.ts`](../task/commitmsg.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/ops.ts`](../task/ops.ts.md)
- [`src/task/output-limits.ts`](../task/output-limits.ts.md)
- [`src/task/pipeline.ts`](../task/pipeline.ts.md)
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

- [`src/pi/index.ts`](index.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`createTaskSession`](#interface-createTaskSession) | function | ×1 | ×1 | The task session of `pi`; `onTask` is told each time `/factory start` leaves the session holding a task. | `src/pi/task-session.ts:236-601` |
| [`TaskSession`](#interface-TaskSession) | interface | ×0 | ×0 | The task session's part of the extension: `pi/index.ts` runs its hooks while the session is a task's. | `src/pi/task-session.ts:216-233` |
| [`retitleSessionTask`](#interface-retitleSessionTask) | function | ×0 | ×0 | Sets the title of the task in the Pi session `sessionId`: its record and, for a wave's task, the wave's `update` event. | `src/pi/task-session.ts:179-192` |
| [`sessionWave`](#interface-sessionWave) | function | ×0 | ×0 | The wave of the task in the Pi session `sessionId` (null: none) and why the task's merge must not land now… | `src/pi/task-session.ts:159-176` |

<a id="interface-createTaskSession"></a>

**`createTaskSession`** · `src/pi/task-session.ts:236-601` · function · ×1 files · ×1 uses

```ts
export function createTaskSession(pi: ExtensionAPI, onTask: () => void): TaskSession
```

The task session of `pi`; `onTask` is told each time `/factory start` leaves the session holding a task.

<a id="interface-TaskSession"></a>

**`TaskSession`** · `src/pi/task-session.ts:216-233` · interface · ×0 files · ×0 uses

```ts
export interface TaskSession
```

The task session's part of the extension: `pi/index.ts` runs its hooks while the session is a task's.

<a id="interface-retitleSessionTask"></a>

**`retitleSessionTask`** · `src/pi/task-session.ts:179-192` · function · ×0 files · ×0 uses

```ts
export async function retitleSessionTask(sessionId: string, title: string): Promise<void>
```

Sets the title of the task in the Pi session `sessionId`: its record and, for a wave's task, the wave's `update` event.

<a id="interface-sessionWave"></a>

**`sessionWave`** · `src/pi/task-session.ts:159-176` · function · ×0 files · ×0 uses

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
