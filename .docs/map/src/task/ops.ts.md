# `src/task/ops.ts`

Operations of a factory task (verbs, round end, settle, merge, resume) over OpsDeps, for Pi and thread coders.

The task logic both coder paths share: the factory Pi extension (pi/task-session.ts) and the task runner's thread coder (thread-task.ts) each supply an OpsDeps. `startTask` records the task entries and sends the first message; `openRun` commits and rebases before a run at rest; `endRound` runs a finished run's round (commit-message answer or pipeline, or blocks for an agent error/output stop); `settleRun` rests the task after a run and says when the merge is due; `finishMerge` merges and records its entries, pushing and starting `hooks.after_land` for a task outside a wave. Operations return `{ok:false}` for expected failures and never throw for them.

Consumes:
- pipeline.ts runRound, commitAnswerDrafts, messageRoundDrafts, reviewedDrafts, runMerge
- merge.ts, land-hook.ts, map-gaps.ts, state.ts reducers, commitmsg.ts
- launch.ts coderFirstMessage
- base git/config/run, agents/agent-contexts and map-use recording
- OpsDeps supplied by the caller (appendEntry, sendUserMessage, sendMessage, setModel, wave lookup, retitle)

Provides:
- runTaskVerb: the `/factory` verbs start, init, retry, cancel, reviewed
- endRound, settleRun, CommitAsk: a coder run's end, shared by Pi and thread coders
- worktreeSection(cwd): the coder's worktree context text
- startTask, applyReviewed, retryTask, cancelTask, resumeTask, finishMerge, initConfig, openRun, askSupervisor, resumeAnswered
- record, recordDrafts, endState, startRun, taskFiles, pipelineSteps, newTaskSession, conflictMessage
- TaskSession, OpsDeps, OpResult, STATUS_KEY, LIVENESS_KEY

Invariants:
- `record` appends the entry and advances the in-memory snapshot with the same reducer
- askSupervisor records `factory-question` ({text} or {text, ask}) then rests the task in waiting_answer
- endRound answers an open commit message ask only when the worktree tree is unchanged since the ask; otherwise the round runs again
- settleRun: an aborted open run ends cancelled (runner cancelled) or blocked/stopped; a run left running ends blocked/interrupted; true only when the round passed into merging
- Only a task outside a wave renders the module map into its landing; a wave's task never does
- A failed render or a hook that does not start never undoes a landed merge: the task ends done and its reason names the cause
- A reviewed verdict applies only while the task rests `reviewing` in that round
- After session disposal a merge in flight writes nothing; the task is reconciled on the next start
- A task merges with gates and task_gates as task gates, never merge_gates (a wave runs those)
- startTask records the main checkout's porcelain status; `mainCheckoutChanges` returns paths not there at start
- Run-fact scope of a task's gates and merge: a wave's task by its key with wave and plan, any other by its id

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
- [`src/task/thread-task.ts`](thread-task.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`CommitAsk`](#interface-CommitAsk) | type | ×2 | ×2 | The commit message ask of a passed round awaiting the coder's answer: the state it passed into, the tree that passed. | `src/task/ops.ts:104` |
| [`OpResult`](#interface-OpResult) | type | ×2 | ×5 |  | `src/task/ops.ts:56` |
| [`OpsDeps`](#interface-OpsDeps) | interface | ×2 | ×5 | The session state and the Pi capabilities the operations use. | `src/task/ops.ts:77-101` |
| [`askSupervisor`](#interface-askSupervisor) | function | ×2 | ×2 | The coder's question to the supervisor (`factory_ask_supervisor`): the task rests in `waiting_answer` until the next… | `src/task/ops.ts:144-147` |
| [`conflictMessage`](#interface-conflictMessage) | function | ×2 | ×2 | The feedback message of a `conflict` round that opens a run. | `src/task/ops.ts:117-119` |
| [`endRound`](#interface-endRound) | function | ×2 | ×2 | The steps of the round a coder run ended, not aborted: `stopReason` blocks it as it is (an agent error, the output… | `src/task/ops.ts:282-307` |
| [`endState`](#interface-endState) | function | ×2 | ×4 |  | `src/task/ops.ts:127-129` |
| [`finishMerge`](#interface-finishMerge) | function | ×2 | ×2 | The merge of a task in `merging`, with the entries it ends in. Started without being awaited, from `agent_settled`… | `src/task/ops.ts:347-367` |
| [`newTaskSession`](#interface-newTaskSession) | function | ×2 | ×2 |  | `src/task/ops.ts:112-114` |
| [`openRun`](#interface-openRun) | function | ×2 | ×2 | The checks before a run opens on a task at rest: a rebase in progress (the coder's) is left as it is and gets a… | `src/task/ops.ts:170-190` |
| [`record`](#interface-record) | function | ×2 | ×5 | Appends an entry and keeps the snapshot in step with it. | `src/task/ops.ts:122-125` |
| [`resumeAnswered`](#interface-resumeAnswered) | function | ×2 | ×2 | The message that answers the open question: the coder continues the same round. Unlike `startRun` it opens no round… | `src/task/ops.ts:153-156` |
| [`resumeTask`](#interface-resumeTask) | function | ×2 | ×2 | A task the session went down under: a merge that landed is recorded, anything else ends `blocked`/`interrupted`. A… | `src/task/ops.ts:439-452` |
| [`runTaskVerb`](#interface-runTaskVerb) | function | ×2 | ×2 | A `/factory` task verb (`args` without `/factory`): start, init, retry, cancel, reviewed. | `src/task/ops.ts:328-340` |
| [`settleRun`](#interface-settleRun) | function | ×2 | ×2 | Rests the task after its coder run ended for good: `ended` is the state the run's round steps left (undefined: none ran… | `src/task/ops.ts:314-325` |
| [`startRun`](#interface-startRun) | function | ×2 | ×2 |  | `src/task/ops.ts:135-141` |
| [`taskFiles`](#interface-taskFiles) | function | ×2 | ×2 | The rules of the current run, read once per run from the task's base. | `src/task/ops.ts:159-163` |
| [`worktreeSection`](#interface-worktreeSection) | function | ×2 | ×2 | The task's worktree section of the coder's context: where its work goes. | `src/task/ops.ts:107-110` |
| [`RunOpening`](#interface-RunOpening) | type | ×1 | ×1 | What a run opens with: `conflict`, the feedback of a rebase that conflicts (the run opens with a `conflict` round), or… | `src/task/ops.ts:59` |
| [`STATUS_KEY`](#interface-STATUS_KEY) | constant | ×1 | ×1 | Shows what the pipeline does: set while a round, a review or a merge runs. | `src/task/ops.ts:52` |
| [`CoderMessage`](#interface-CoderMessage) | type | ×0 | ×0 | A feedback message to the coder, as `pi.sendMessage` and `before_agent_start` take it. | `src/task/ops.ts:62` |
| [`LIVENESS_KEY`](#interface-LIVENESS_KEY) | constant | ×0 | ×0 | pi-host keeps a session with this status from idle eviction. A merge sets it: it runs without an agent run. | `src/task/ops.ts:54` |
| [`TaskSession`](#interface-TaskSession) | interface | ×0 | ×0 | The task state of one session, shared by the operations and the event handlers. | `src/task/ops.ts:65-74` |
| [`applyReviewed`](#interface-applyReviewed) | function | ×0 | ×0 | The wave reviewer's verdict on this task (`/factory reviewed {round, review}`, `review-each.ts`): applied only while… | `src/task/ops.ts:505-528` |
| [`cancelTask`](#interface-cancelTask) | function | ×0 | ×0 | Kills the running command group. A merge or a round in flight ends itself `cancelled`, an idle task is cancelled here. | `src/task/ops.ts:550-565` |
| [`initConfig`](#interface-initConfig) | function | ×0 | ×0 | The draft `factory.yaml` into the repo's main checkout, uncommitted. Needs no task, never overwrites. | `src/task/ops.ts:568-578` |
| [`pipelineSteps`](#interface-pipelineSteps) | function | ×0 | ×0 | `renderFailed`: told why the module map was not rendered into the landing of a task outside a wave; without it none is… | `src/task/ops.ts:207-275` |
| [`recordDrafts`](#interface-recordDrafts) | function | ×0 | ×0 |  | `src/task/ops.ts:131-133` |
| [`retryTask`](#interface-retryTask) | function | ×0 | ×0 | Another coder turn on a blocked or cancelled task. | `src/task/ops.ts:531-547` |
| [`startTask`](#interface-startTask) | function | ×0 | ×0 | Records the task of a `{"request", "title", "settings"}` payload and starts the coder. | `src/task/ops.ts:463-497` |

<a id="interface-CommitAsk"></a>

**`CommitAsk`** · `src/task/ops.ts:104` · type · ×2 files · ×2 uses

```ts
export type CommitAsk
```

The commit message ask of a passed round awaiting the coder's answer: the state it passed into, the tree that passed.

<a id="interface-OpResult"></a>

**`OpResult`** · `src/task/ops.ts:56` · type · ×2 files · ×5 uses

```ts
export type OpResult
```

<a id="interface-OpsDeps"></a>

**`OpsDeps`** · `src/task/ops.ts:77-101` · interface · ×2 files · ×5 uses

```ts
export interface OpsDeps
```

The session state and the Pi capabilities the operations use.

<a id="interface-askSupervisor"></a>

**`askSupervisor`** · `src/task/ops.ts:144-147` · function · ×2 files · ×2 uses

```ts
export function askSupervisor(deps: OpsDeps, current: Snapshot, text: string, ask?: DecisionAsk): void
```

The coder's question to the supervisor (`factory_ask_supervisor`): the task rests in `waiting_answer` until the next message.

<a id="interface-conflictMessage"></a>

**`conflictMessage`** · `src/task/ops.ts:117-119` · function · ×2 files · ×2 uses

```ts
export function conflictMessage(round: number, content: string): CoderMessage
```

The feedback message of a `conflict` round that opens a run.

<a id="interface-endRound"></a>

**`endRound`** · `src/task/ops.ts:282-307` · function · ×2 files · ×2 uses

```ts
export async function endRound(deps: OpsDeps, current: Snapshot, run: { stopReason: string | null; answer: string }, asked: CommitAsk | undefined): Promise<{ result: RoundResult; commitAsk?: CommitAsk }>
```

The steps of the round a coder run ended, not aborted: `stopReason` blocks it as it is (an agent error, the output
limit); else the answer `answer` (the run's last text) to the open commit message ask `asked`, unless the coder
changed files with it, else the round's pipeline. Answers its entries and, for a passed round, its commit message ask.

<a id="interface-endState"></a>

**`endState`** · `src/task/ops.ts:127-129` · function · ×2 files · ×4 uses

```ts
export function endState(deps: OpsDeps, current: Snapshot, state: State, reason: string): void
```

<a id="interface-finishMerge"></a>

**`finishMerge`** · `src/task/ops.ts:347-367` · function · ×2 files · ×2 uses

```ts
export async function finishMerge(deps: OpsDeps, current: Snapshot): Promise<void>
```

The merge of a task in `merging`, with the entries it ends in. Started without being awaited, from `agent_settled`
after a passed `auto` round and from `applyReviewed`. A rebase that conflicts, or a merge gate that fails on the
rebased branch, sends its feedback, which starts the coder's round unless the run's rounds are used up.

<a id="interface-newTaskSession"></a>

**`newTaskSession`** · `src/task/ops.ts:112-114` · function · ×2 files · ×2 uses

```ts
export function newTaskSession(): TaskSession
```

<a id="interface-openRun"></a>

**`openRun`** · `src/task/ops.ts:170-190` · function · ×2 files · ×2 uses

```ts
export async function openRun(deps: OpsDeps, current: Snapshot): Promise<RunOpening>
```

The checks before a run opens on a task at rest: a rebase in progress (the coder's) is left as it is and gets a
`conflict` round, else the worktree is committed and rebased onto the target branch, a conflicting rebase aborted
into a `conflict` round, any other failure of it returned as `failed`.

<a id="interface-record"></a>

**`record`** · `src/task/ops.ts:122-125` · function · ×2 files · ×5 uses

```ts
export function record<K extends EntryType>(deps: OpsDeps, customType: K, data: EntryData[K]): void
```

Appends an entry and keeps the snapshot in step with it.

<a id="interface-resumeAnswered"></a>

**`resumeAnswered`** · `src/task/ops.ts:153-156` · function · ×2 files · ×2 uses

```ts
export function resumeAnswered(deps: OpsDeps, current: Snapshot): void
```

The message that answers the open question: the coder continues the same round. Unlike `startRun` it opens no round
(the run's budget stays spent) and `openRun` does not come first, so the worktree is neither squashed nor rebased.

<a id="interface-resumeTask"></a>

**`resumeTask`** · `src/task/ops.ts:439-452` · function · ×2 files · ×2 uses

```ts
export async function resumeTask(deps: OpsDeps, current: Snapshot): Promise<void>
```

A task the session went down under: a merge that landed is recorded, anything else ends `blocked`/`interrupted`. A
rebase a dead merge leaves in progress is aborted.

<a id="interface-runTaskVerb"></a>

**`runTaskVerb`** · `src/task/ops.ts:328-340` · function · ×2 files · ×2 uses

```ts
export async function runTaskVerb(deps: OpsDeps, args: string): Promise<OpResult>
```

A `/factory` task verb (`args` without `/factory`): start, init, retry, cancel, reviewed.

<a id="interface-settleRun"></a>

**`settleRun`** · `src/task/ops.ts:314-325` · function · ×2 files · ×2 uses

```ts
export function settleRun(deps: OpsDeps, current: Snapshot, ended: State | undefined, aborted: boolean): boolean
```

Rests the task after its coder run ended for good: `ended` is the state the run's round steps left (undefined: none
ran or a later entry moved it), `aborted` whether the run was aborted. True when the round passed and its merge is
due: the caller starts `finishMerge`.

<a id="interface-startRun"></a>

**`startRun`** · `src/task/ops.ts:135-141` · function · ×2 files · ×2 uses

```ts
export function startRun(deps: OpsDeps, current: Snapshot, trigger: Trigger, { conflict }: RunOpening): void
```

<a id="interface-taskFiles"></a>

**`taskFiles`** · `src/task/ops.ts:159-163` · function · ×2 files · ×2 uses

```ts
export function taskFiles(deps: OpsDeps, task: Task): Promise<TaskFiles>
```

The rules of the current run, read once per run from the task's base.

<a id="interface-worktreeSection"></a>

**`worktreeSection`** · `src/task/ops.ts:107-110` · function · ×2 files · ×2 uses

```ts
export async function worktreeSection(cwd: string): Promise<string>
```

The task's worktree section of the coder's context: where its work goes.

<a id="interface-RunOpening"></a>

**`RunOpening`** · `src/task/ops.ts:59` · type · ×1 files · ×1 uses

```ts
export type RunOpening
```

What a run opens with: `conflict`, the feedback of a rebase that conflicts (the run opens with a `conflict` round), or `failed`, why none opens.

<a id="interface-STATUS_KEY"></a>

**`STATUS_KEY`** · `src/task/ops.ts:52` · constant · ×1 files · ×1 uses

```ts
export const STATUS_KEY
```

Shows what the pipeline does: set while a round, a review or a merge runs.

<a id="interface-CoderMessage"></a>

**`CoderMessage`** · `src/task/ops.ts:62` · type · ×0 files · ×0 uses

```ts
export type CoderMessage
```

A feedback message to the coder, as `pi.sendMessage` and `before_agent_start` take it.

<a id="interface-LIVENESS_KEY"></a>

**`LIVENESS_KEY`** · `src/task/ops.ts:54` · constant · ×0 files · ×0 uses

```ts
export const LIVENESS_KEY
```

pi-host keeps a session with this status from idle eviction. A merge sets it: it runs without an agent run.

<a id="interface-TaskSession"></a>

**`TaskSession`** · `src/task/ops.ts:65-74` · interface · ×0 files · ×0 uses

```ts
export interface TaskSession
```

The task state of one session, shared by the operations and the event handlers.

<a id="interface-applyReviewed"></a>

**`applyReviewed`** · `src/task/ops.ts:505-528` · function · ×0 files · ×0 uses

```ts
export async function applyReviewed(deps: OpsDeps, current: Snapshot, json: string): Promise<OpResult>
```

The wave reviewer's verdict on this task (`/factory reviewed {round, review}`, `review-each.ts`): applied only while
the task rests `reviewing` in that round, so a verdict delivered twice changes nothing. Approved: the merge starts
(`task_gates`, commit, merge into the wave's branch); a blocker or major finding: the next round, its feedback
starts the coder; out of rounds or no verdict: `blocked` (`reviewedDrafts`).

<a id="interface-cancelTask"></a>

**`cancelTask`** · `src/task/ops.ts:550-565` · function · ×0 files · ×0 uses

```ts
export async function cancelTask(deps: OpsDeps, current: Snapshot): Promise<OpResult>
```

Kills the running command group. A merge or a round in flight ends itself `cancelled`, an idle task is cancelled here.

<a id="interface-initConfig"></a>

**`initConfig`** · `src/task/ops.ts:568-578` · function · ×0 files · ×0 uses

```ts
export function initConfig(deps: OpsDeps): Promise<OpResult>
```

The draft `factory.yaml` into the repo's main checkout, uncommitted. Needs no task, never overwrites.

<a id="interface-pipelineSteps"></a>

**`pipelineSteps`** · `src/task/ops.ts:207-275` · function · ×0 files · ×0 uses

```ts
export function pipelineSteps(deps: OpsDeps, task: Task, taskFilesNow: TaskFiles, liveness: boolean, renderFailed?: (reason: string) => void): PipelineSteps
```

`renderFailed`: told why the module map was not rendered into the landing of a task outside a wave; without it none is rendered.

<a id="interface-recordDrafts"></a>

**`recordDrafts`** · `src/task/ops.ts:131-133` · function · ×0 files · ×0 uses

```ts
export function recordDrafts(deps: OpsDeps, drafts: Draft[]): void
```

<a id="interface-retryTask"></a>

**`retryTask`** · `src/task/ops.ts:531-547` · function · ×0 files · ×0 uses

```ts
export async function retryTask(deps: OpsDeps, current: Snapshot): Promise<OpResult>
```

Another coder turn on a blocked or cancelled task.

<a id="interface-startTask"></a>

**`startTask`** · `src/task/ops.ts:463-497` · function · ×0 files · ×0 uses

```ts
export function startTask(deps: OpsDeps, json: string): Promise<OpResult>
```

Records the task of a `{"request", "title", "settings"}` payload and starts the coder.
