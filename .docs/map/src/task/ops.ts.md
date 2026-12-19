# `src/task/ops.ts`

Operations of a task in its Pi session (start, retry, cancel, init, reviewed, resume, merge) over an explicit OpsDeps.

The plugin-side task logic: `startTask` records the `factory-task`/round/state entries, adds the role part and first message to the launch (context record and `launch_parts` run fact) and sends the coder's first message; `openRun` commits and rebases before a run on a task at rest; `pipelineSteps` wires pipeline.ts's injected steps to git, merge, map gaps and the wave; `finishMerge` runs the merge and records its entries; `applyReviewed`, `retryTask`, `cancelTask`, `resumeTask` (reconciles a merge found `merging` by its intent), `initConfig`. For a task outside a wave the merge renders the module map into its landing commit, and a landed merge pushes the target and starts `hooks.after_land`. Operations return `{ok:false}` for expected failures and never throw for them.

Consumes:
- pipeline.ts, merge.ts, land-hook.ts, map-gaps.ts, state.ts reducers
- launch.ts coderFirstMessage
- base git/config/run, agents/agent-contexts and map-use recording
- factParts (agents/context-launcher.ts), recordRunFact (base/run-facts.ts)
- OpsDeps supplied by the Pi plugin (appendEntry, sendUserMessage, setModel, wave lookup incl. the task's key and the wave's plan)

Provides:
- startTask, applyReviewed, retryTask, cancelTask, resumeTask, finishMerge, initConfig, openRun, askSupervisor, resumeAnswered
- record, recordDrafts, endState, startRun, taskFiles, pipelineSteps, newTaskSession
- TaskSession, OpsDeps, OpResult, STATUS_KEY, LIVENESS_KEY

Invariants:
- `record` appends the entry and advances the in-memory snapshot with the same reducer
- askSupervisor records `factory-question` as {text} for a free-text ask and {text, ask} for a structured one, then rests the task in waiting_answer
- Only a task outside a wave renders the module map into its landing (`pipelineSteps`' renderFailed, passed by finishMerge); a wave's task never does
- Push and after_land get the landed commit itself: the render is part of it
- A failed render or a hook that does not start never undoes a landed merge: the task ends done and its reason names the cause
- A merge found landed on resume reports no render failure: it is not known
- A reviewed verdict applies only while the task rests `reviewing` in that round
- After session disposal a merge in flight writes nothing; the task is reconciled on session_start
- A task merges with gates and task_gates as task gates (FACTORY_BASE/FACTORY_CHANGED), never merge_gates (a wave runs those)
- The round's gates run as task gates with base = taskBase, the same base the round's diff uses
- startTask records the main checkout's `git status --porcelain -z --no-renames` entries on the task (`mainCheckoutStatus`); the `mainCheckoutChanges` step returns the paths of entries not there at start
- The main checkout's status is read with exec, not `git()`: its trim would cut an entry's leading space
- The launch_parts fact joins the runner's launch fact by session id; the runner writes the launch before the agent starts
- Run-fact scope of a task's gates and merge: a wave's task by its key with the wave's id and plan, any other task by its id with wave and plan null; taskId from the session's task record

State:
- TaskSession: snapshot, per-run files promise, starting/disposed flags and a CommandRunner

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/agents/context-launcher.ts`](../agents/context-launcher.ts.md)
- [`src/agents/context-map.ts`](../agents/context-map.ts.md)
- [`src/agents/map-use.ts`](../agents/map-use.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/draft.ts`](../base/draft.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/commitmsg.ts`](commitmsg.ts.md)
- [`src/task/land-hook.ts`](land-hook.ts.md)
- [`src/task/launch.ts`](launch.ts.md)
- [`src/task/map-gaps.ts`](map-gaps.ts.md)
- [`src/task/merge.ts`](merge.ts.md)
- [`src/task/pipeline.ts`](pipeline.ts.md)
- [`src/task/state.ts`](state.ts.md)
- [`src/task/tasks.ts`](tasks.ts.md)

## Imported by

- [`src/pi/task-session.ts`](../pi/task-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`OpResult`](#interface-OpResult) | type | ×1 | ×2 |  | `src/task/ops.ts:54` |
| [`OpsDeps`](#interface-OpsDeps) | interface | ×1 | ×2 | The session state and the Pi capabilities the operations use. | `src/task/ops.ts:75-97` |
| [`RunOpening`](#interface-RunOpening) | type | ×1 | ×1 | What a run opens with: `conflict`, the feedback of a rebase that conflicts (the run opens with a `conflict` round), or… | `src/task/ops.ts:57` |
| [`STATUS_KEY`](#interface-STATUS_KEY) | constant | ×1 | ×2 | Shows what the pipeline does: set while a round, a review or a merge runs. | `src/task/ops.ts:50` |
| [`applyReviewed`](#interface-applyReviewed) | function | ×1 | ×1 | The wave reviewer's verdict on this task (`/factory reviewed {round, review}`, `review-each.ts`): applied only while… | `src/task/ops.ts:427-450` |
| [`askSupervisor`](#interface-askSupervisor) | function | ×1 | ×1 | The coder's question to the supervisor (`factory_ask_supervisor`): the task rests in `waiting_answer` until the next… | `src/task/ops.ts:131-134` |
| [`cancelTask`](#interface-cancelTask) | function | ×1 | ×1 | Kills the running command group. A merge or a round in flight ends itself `cancelled`, an idle task is cancelled here. | `src/task/ops.ts:472-487` |
| [`conflictMessage`](#interface-conflictMessage) | function | ×1 | ×1 | The feedback message of a `conflict` round that opens a run. | `src/task/ops.ts:104-106` |
| [`endState`](#interface-endState) | function | ×1 | ×4 |  | `src/task/ops.ts:114-116` |
| [`finishMerge`](#interface-finishMerge) | function | ×1 | ×1 | The merge of a task in `merging`, with the entries it ends in. Started without being awaited, from `agent_settled`… | `src/task/ops.ts:269-289` |
| [`initConfig`](#interface-initConfig) | function | ×1 | ×1 | The draft `factory.yaml` into the repo's main checkout, uncommitted. Needs no task, never overwrites. | `src/task/ops.ts:490-500` |
| [`newTaskSession`](#interface-newTaskSession) | function | ×1 | ×1 |  | `src/task/ops.ts:99-101` |
| [`openRun`](#interface-openRun) | function | ×1 | ×1 | The checks before a run opens on a task at rest: a rebase in progress (the coder's) is left as it is and gets a… | `src/task/ops.ts:157-177` |
| [`pipelineSteps`](#interface-pipelineSteps) | function | ×1 | ×1 | `renderFailed`: told why the module map was not rendered into the landing of a task outside a wave; without it none is… | `src/task/ops.ts:194-262` |
| [`record`](#interface-record) | function | ×1 | ×2 | Appends an entry and keeps the snapshot in step with it. | `src/task/ops.ts:109-112` |
| [`resumeAnswered`](#interface-resumeAnswered) | function | ×1 | ×1 | The message that answers the open question: the coder continues the same round. Unlike `startRun` it opens no round… | `src/task/ops.ts:140-143` |
| [`resumeTask`](#interface-resumeTask) | function | ×1 | ×1 | A task the session went down under: a merge that landed is recorded, anything else ends `blocked`/`interrupted`. A… | `src/task/ops.ts:361-374` |
| [`retryTask`](#interface-retryTask) | function | ×1 | ×1 | Another coder turn on a blocked or cancelled task. | `src/task/ops.ts:453-469` |
| [`startRun`](#interface-startRun) | function | ×1 | ×1 |  | `src/task/ops.ts:122-128` |
| [`startTask`](#interface-startTask) | function | ×1 | ×1 | Records the task of a `{"request", "title", "settings"}` payload and starts the coder. | `src/task/ops.ts:385-419` |
| [`taskFiles`](#interface-taskFiles) | function | ×1 | ×2 | The rules of the current run, read once per run from the task's base. | `src/task/ops.ts:146-150` |
| [`CoderMessage`](#interface-CoderMessage) | type | ×0 | ×0 | A feedback message to the coder, as `pi.sendMessage` and `before_agent_start` take it. | `src/task/ops.ts:60` |
| [`LIVENESS_KEY`](#interface-LIVENESS_KEY) | constant | ×0 | ×0 | pi-host keeps a session with this status from idle eviction. A merge sets it: it runs without an agent run. | `src/task/ops.ts:52` |
| [`TaskSession`](#interface-TaskSession) | interface | ×0 | ×0 | The task state of one session, shared by the operations and the event handlers. | `src/task/ops.ts:63-72` |
| [`recordDrafts`](#interface-recordDrafts) | function | ×0 | ×0 |  | `src/task/ops.ts:118-120` |

<a id="interface-OpResult"></a>

**`OpResult`** · `src/task/ops.ts:54` · type · ×1 files · ×2 uses

```ts
export type OpResult
```

<a id="interface-OpsDeps"></a>

**`OpsDeps`** · `src/task/ops.ts:75-97` · interface · ×1 files · ×2 uses

```ts
export interface OpsDeps
```

The session state and the Pi capabilities the operations use.

<a id="interface-RunOpening"></a>

**`RunOpening`** · `src/task/ops.ts:57` · type · ×1 files · ×1 uses

```ts
export type RunOpening
```

What a run opens with: `conflict`, the feedback of a rebase that conflicts (the run opens with a `conflict` round), or `failed`, why none opens.

<a id="interface-STATUS_KEY"></a>

**`STATUS_KEY`** · `src/task/ops.ts:50` · constant · ×1 files · ×2 uses

```ts
export const STATUS_KEY
```

Shows what the pipeline does: set while a round, a review or a merge runs.

<a id="interface-applyReviewed"></a>

**`applyReviewed`** · `src/task/ops.ts:427-450` · function · ×1 files · ×1 uses

```ts
export async function applyReviewed(deps: OpsDeps, current: Snapshot, json: string): Promise<OpResult>
```

The wave reviewer's verdict on this task (`/factory reviewed {round, review}`, `review-each.ts`): applied only while
the task rests `reviewing` in that round, so a verdict delivered twice changes nothing. Approved: the merge starts
(`task_gates`, commit, merge into the wave's branch); a blocker or major finding: the next round, its feedback
starts the coder; out of rounds or no verdict: `blocked` (`reviewedDrafts`).

<a id="interface-askSupervisor"></a>

**`askSupervisor`** · `src/task/ops.ts:131-134` · function · ×1 files · ×1 uses

```ts
export function askSupervisor(deps: OpsDeps, current: Snapshot, text: string, ask?: DecisionAsk): void
```

The coder's question to the supervisor (`factory_ask_supervisor`): the task rests in `waiting_answer` until the next message.

<a id="interface-cancelTask"></a>

**`cancelTask`** · `src/task/ops.ts:472-487` · function · ×1 files · ×1 uses

```ts
export async function cancelTask(deps: OpsDeps, current: Snapshot): Promise<OpResult>
```

Kills the running command group. A merge or a round in flight ends itself `cancelled`, an idle task is cancelled here.

<a id="interface-conflictMessage"></a>

**`conflictMessage`** · `src/task/ops.ts:104-106` · function · ×1 files · ×1 uses

```ts
export function conflictMessage(round: number, content: string): CoderMessage
```

The feedback message of a `conflict` round that opens a run.

<a id="interface-endState"></a>

**`endState`** · `src/task/ops.ts:114-116` · function · ×1 files · ×4 uses

```ts
export function endState(deps: OpsDeps, current: Snapshot, state: State, reason: string): void
```

<a id="interface-finishMerge"></a>

**`finishMerge`** · `src/task/ops.ts:269-289` · function · ×1 files · ×1 uses

```ts
export async function finishMerge(deps: OpsDeps, current: Snapshot): Promise<void>
```

The merge of a task in `merging`, with the entries it ends in. Started without being awaited, from `agent_settled`
after a passed `auto` round and from `applyReviewed`. A rebase that conflicts, or a merge gate that fails on the
rebased branch, sends its feedback, which starts the coder's round unless the run's rounds are used up.

<a id="interface-initConfig"></a>

**`initConfig`** · `src/task/ops.ts:490-500` · function · ×1 files · ×1 uses

```ts
export function initConfig(deps: OpsDeps): Promise<OpResult>
```

The draft `factory.yaml` into the repo's main checkout, uncommitted. Needs no task, never overwrites.

<a id="interface-newTaskSession"></a>

**`newTaskSession`** · `src/task/ops.ts:99-101` · function · ×1 files · ×1 uses

```ts
export function newTaskSession(): TaskSession
```

<a id="interface-openRun"></a>

**`openRun`** · `src/task/ops.ts:157-177` · function · ×1 files · ×1 uses

```ts
export async function openRun(deps: OpsDeps, current: Snapshot): Promise<RunOpening>
```

The checks before a run opens on a task at rest: a rebase in progress (the coder's) is left as it is and gets a
`conflict` round, else the worktree is committed and rebased onto the target branch, a conflicting rebase aborted
into a `conflict` round, any other failure of it returned as `failed`.

<a id="interface-pipelineSteps"></a>

**`pipelineSteps`** · `src/task/ops.ts:194-262` · function · ×1 files · ×1 uses

```ts
export function pipelineSteps(deps: OpsDeps, task: Task, taskFilesNow: TaskFiles, liveness: boolean, renderFailed?: (reason: string) => void): PipelineSteps
```

`renderFailed`: told why the module map was not rendered into the landing of a task outside a wave; without it none is rendered.

<a id="interface-record"></a>

**`record`** · `src/task/ops.ts:109-112` · function · ×1 files · ×2 uses

```ts
export function record<K extends EntryType>(deps: OpsDeps, customType: K, data: EntryData[K]): void
```

Appends an entry and keeps the snapshot in step with it.

<a id="interface-resumeAnswered"></a>

**`resumeAnswered`** · `src/task/ops.ts:140-143` · function · ×1 files · ×1 uses

```ts
export function resumeAnswered(deps: OpsDeps, current: Snapshot): void
```

The message that answers the open question: the coder continues the same round. Unlike `startRun` it opens no round
(the run's budget stays spent) and `openRun` does not come first, so the worktree is neither squashed nor rebased.

<a id="interface-resumeTask"></a>

**`resumeTask`** · `src/task/ops.ts:361-374` · function · ×1 files · ×1 uses

```ts
export async function resumeTask(deps: OpsDeps, current: Snapshot): Promise<void>
```

A task the session went down under: a merge that landed is recorded, anything else ends `blocked`/`interrupted`. A
rebase a dead merge leaves in progress is aborted.

<a id="interface-retryTask"></a>

**`retryTask`** · `src/task/ops.ts:453-469` · function · ×1 files · ×1 uses

```ts
export async function retryTask(deps: OpsDeps, current: Snapshot): Promise<OpResult>
```

Another coder turn on a blocked or cancelled task.

<a id="interface-startRun"></a>

**`startRun`** · `src/task/ops.ts:122-128` · function · ×1 files · ×1 uses

```ts
export function startRun(deps: OpsDeps, current: Snapshot, trigger: Trigger, { conflict }: RunOpening): void
```

<a id="interface-startTask"></a>

**`startTask`** · `src/task/ops.ts:385-419` · function · ×1 files · ×1 uses

```ts
export function startTask(deps: OpsDeps, json: string): Promise<OpResult>
```

Records the task of a `{"request", "title", "settings"}` payload and starts the coder.

<a id="interface-taskFiles"></a>

**`taskFiles`** · `src/task/ops.ts:146-150` · function · ×1 files · ×2 uses

```ts
export function taskFiles(deps: OpsDeps, task: Task): Promise<TaskFiles>
```

The rules of the current run, read once per run from the task's base.

<a id="interface-CoderMessage"></a>

**`CoderMessage`** · `src/task/ops.ts:60` · type · ×0 files · ×0 uses

```ts
export type CoderMessage
```

A feedback message to the coder, as `pi.sendMessage` and `before_agent_start` take it.

<a id="interface-LIVENESS_KEY"></a>

**`LIVENESS_KEY`** · `src/task/ops.ts:52` · constant · ×0 files · ×0 uses

```ts
export const LIVENESS_KEY
```

pi-host keeps a session with this status from idle eviction. A merge sets it: it runs without an agent run.

<a id="interface-TaskSession"></a>

**`TaskSession`** · `src/task/ops.ts:63-72` · interface · ×0 files · ×0 uses

```ts
export interface TaskSession
```

The task state of one session, shared by the operations and the event handlers.

<a id="interface-recordDrafts"></a>

**`recordDrafts`** · `src/task/ops.ts:118-120` · function · ×0 files · ×0 uses

```ts
export function recordDrafts(deps: OpsDeps, drafts: Draft[]): void
```
