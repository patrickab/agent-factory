# `src/task/task-views.ts`

The task as clients see it (TaskView), read from its session file, with timeline, scouts and per-action refusals.

`taskLook` builds a TaskView from the TaskRecord, liveness (live runner before state), the session summary (snapshot, usage, last message, handoff, context, turn end), scouts and slot waits. `sessionSummary` parses a session only when its size/mtime changed (in-process map capped at 500; finished tasks cached on disk in `cache/sessions/`). `refusal` is the one check per task action: handlers throw it and `TaskView.actions` lists those without one. Also `taskTimeline`, `readScouts`, `rests`, `needsAttention`, `tasksIn`, and the timeline facts the brainstorm graph reads (`taskSpan`, `taskLastFacts`, `scoutLastFacts`).

Consumes:
- launch.ts liveRunners and refusal texts
- agents/agent-runs and scouts, agents/metrics usage
- session-inbox sessionEntries, state.ts rebuild
- TestSelection type (gates.ts)
- pool test-slots slotWaitingFor and pi-slots lookPiSlots
- TaskWave handed in by the wave tier's taskWave

Provides:
- taskLook, TaskView, TaskLook, sessionSummary, summarize, refusal, taskTimeline, TimelineEntry, readScouts, ScoutRead, rests, needsAttention, tasksIn
- SessionSummary.handoff: the coder's report handoff (contract merged-task-handoffs), read by the wave tier's orchestrator
- TaskView.testSelection (optional): the latest gate selection, from the snapshot
- TaskView.ask (contract decision-ask): the coder's open question as OpenAsk while waiting_answer (decision from Snapshot.ask, null for free text; at: the waiting_answer state entry's time), else null
- taskSpan: a task's GraphSpan from its launch to its last state entry while it rests
- taskLastFacts / scoutLastFacts: last recorded fact per agent handle (coder's last state entry, scout ends)

Invariants:
- Liveness is read before the state: a runner writes its last state before exiting, so the other order would show a done task as interrupted
- A task of a wave that left `building` takes no more work but the answer to its question
- A done task its wave still counts on is not removed (waves.remove removes it with its wave)
- Usage is unrounded dollars; null means unknown
- A cached summary applies only for the current SNAPSHOT_VERSION and the file's size and mtime
- `reviewing` is a factory turn: not rest
- Handoff: the last assistant text (not the commit-ask answer) with a line starting `Handoff` (after #, *, _ marks; followed by whitespace, :, a mark or line end) sets it, from that line to the end, label stripped; an empty body sets null
- TaskView and published answers carry no handoff
- taskSpan's end is set only for done, cancelled or blocked and not interrupted (unlike `rests`, which counts interrupted)

State:
- In-process summaries Map; on-disk `<factoryHome>/cache/sessions/<session file>.json` for finished tasks

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/pool/test-slots.ts`](../pool/test-slots.ts.md)
- [`src/task/gates.ts`](gates.ts.md)
- [`src/task/launch.ts`](launch.ts.md)
- [`src/task/session-inbox.ts`](session-inbox.ts.md)
- [`src/task/state.ts`](state.ts.md)
- [`src/task/tasks.ts`](tasks.ts.md)

## Imported by

- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/core.ts`](../core.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/plan/target-sync.ts`](../plan/target-sync.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/views/brainstorm-answer.ts`](../views/brainstorm-answer.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/views/task-detail.ts`](../views/task-detail.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/views/view-fixtures.ts`](../views/view-fixtures.ts.md)
- [`src/wave/orchestrator-session.ts`](../wave/orchestrator-session.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/role-figures.ts`](../wave/role-figures.ts.md)
- [`src/wave/wave-build.ts`](../wave/wave-build.ts.md)
- [`src/wave/wave-remove.ts`](../wave/wave-remove.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)
- [`src/wave/wave-wait.ts`](../wave/wave-wait.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`TaskView`](#interface-TaskView) | interface | ×17 | ×47 | A task as every client sees it. `running`: a live runner holds the task. | `src/task/task-views.ts:26-102` |
| [`readScouts`](#interface-readScouts) | function | ×5 | ×6 | The scouts started for `caller`, oldest first; their sessions from the caller's agent records. | `src/task/task-views.ts:248-258` |
| [`sessionSummary`](#interface-sessionSummary) | function | ×4 | ×4 | The summary of the session file `sessionPath` (none: empty), parsed again only when its size or mtime changed. A… | `src/task/task-views.ts:219-242` |
| [`refusal`](#interface-refusal) | function | ×3 | ×3 | Why the task refuses `action`, null when it takes it: the one check of each task action, which its handler throws and… | `src/task/task-views.ts:360-389` |
| [`taskLook`](#interface-taskLook) | function | ×3 | ×4 | The task as clients see it, its coder's own usage (no reviews, no scouts; null: unknown, its session file missing while… | `src/task/task-views.ts:293-344` |
| [`SessionSummary`](#interface-SessionSummary) | interface | ×2 | ×3 | What a task's session file says (`sessionSummary`): a function of its content only. `usage` unrounded. | `src/task/task-views.ts:130-147` |
| [`TaskActionName`](#interface-TaskActionName) | type | ×2 | ×1 |  | `src/task/task-views.ts:112` |
| [`TaskLook`](#interface-TaskLook) | type | ×2 | ×9 | What `taskLook` answers. | `src/task/task-views.ts:286` |
| [`TimelineEntry`](#interface-TimelineEntry) | interface | ×2 | ×3 | `coder`/`user` data is `{text}`; the others carry the `factory-*` entry's data unchanged. | `src/task/task-views.ts:117-121` |
| [`needsAttention`](#interface-needsAttention) | function | ×2 | ×2 | It rests and waits for someone: every resting state but `done`. | `src/task/task-views.ts:400-402` |
| [`scoutLastFacts`](#interface-scoutLastFacts) | function | ×2 | ×2 | The end of each scout that ended, by agent handle. | `src/task/task-views.ts:261-263` |
| [`taskLastFacts`](#interface-taskLastFacts) | function | ×2 | ×2 | The last fact its records hold of each run of the task, by agent handle: its coder's last state entry, its scouts' ends. | `src/task/task-views.ts:266-269` |
| [`taskTimeline`](#interface-taskTimeline) | function | ×2 | ×2 | The entries of the session file's complete lines from byte `since` on; `next` is the end of the last one. | `src/task/task-views.ts:434-452` |
| [`tasksIn`](#interface-tasksIn) | function | ×2 | ×2 | The tasks of `repo` (every repository's without), only those in the tag group `tag` when given. | `src/task/task-views.ts:455-458` |
| [`ScoutRead`](#interface-ScoutRead) | type | ×1 | ×4 | A scout's view, its own usage (contract runs: null once it began running without a session file), the tokens its… | `src/task/task-views.ts:245` |
| [`TaskWave`](#interface-TaskWave) | type | ×1 | ×1 | What a task's view reads of its wave, read by its caller (the wave tier's `taskWave`): null outside one, `removed` when… | `src/task/task-views.ts:127` |
| [`TimelineKind`](#interface-TimelineKind) | type | ×1 | ×0 |  | `src/task/task-views.ts:114` |
| [`rests`](#interface-rests) | function | ×1 | ×1 | No runner lives and nothing moves the task on by itself: its state is a resting one, or it is interrupted. A task… | `src/task/task-views.ts:395-397` |
| [`taskSpan`](#interface-taskSpan) | function | ×1 | ×1 | From its launch to its last state entry while it rests (done, cancelled or blocked, not interrupted), else open. | `src/task/task-views.ts:274-277` |
| [`TaskRound`](#interface-TaskRound) | interface | ×0 | ×0 | A round of a task and the agents it ran with. | `src/task/task-views.ts:105-109` |
| [`summarize`](#interface-summarize) | function | ×0 | ×0 | The plugin's reducer (`rebuild`), and what no custom entry holds: usage, the coder's last message and the handoff of… | `src/task/task-views.ts:168-200` |

<a id="interface-TaskView"></a>

**`TaskView`** · `src/task/task-views.ts:26-102` · interface · ×17 files · ×47 uses

```ts
export interface TaskView
```

A task as every client sees it. `running`: a live runner holds the task.

<a id="interface-readScouts"></a>

**`readScouts`** · `src/task/task-views.ts:248-258` · function · ×5 files · ×6 uses

```ts
export async function readScouts(caller: AgentCaller): Promise<ScoutRead[]>
```

The scouts started for `caller`, oldest first; their sessions from the caller's agent records.

<a id="interface-sessionSummary"></a>

**`sessionSummary`** · `src/task/task-views.ts:219-242` · function · ×4 files · ×4 uses

```ts
export async function sessionSummary(sessionPath: string | null): Promise<SessionSummary>
```

The summary of the session file `sessionPath` (none: empty), parsed again only when its size or mtime changed. A
finished task's (`done`, `cancelled`) is kept on disk too: a listing does not read and parse the sessions of every
task ever run again.

<a id="interface-refusal"></a>

**`refusal`** · `src/task/task-views.ts:360-389` · function · ×3 files · ×3 uses

```ts
export function refusal(view: Omit<TaskView, "actions">, action: TaskActionName, wave: TaskWave): FactoryError | null
```

Why the task refuses `action`, null when it takes it: the one check of each task action, which its handler throws and
`TaskView.actions` lists. `wave`: what it reads of its wave. A task of a wave that left `building` takes no
more work but the answer to its question (invariant 2): from its review on, the gates and the reviewer have seen the
wave's branch, and a commit of the task would reach it unseen (or, once merged, be lost). A done task its wave still
counts on (neither merged, cancelled nor removed) is not removed: removed, it would count as cancelled and strand the
tasks waiting for it; `waves.remove` removes it with its wave (`wave` null).

<a id="interface-taskLook"></a>

**`taskLook`** · `src/task/task-views.ts:293-344` · function · ×3 files · ×4 uses

```ts
export async function taskLook(record: TaskRecord, wave: TaskWave): Promise<TaskLook>
```

The task as clients see it, its coder's own usage (no reviews, no scouts; null: unknown, its session file missing
while no runner starts it), its wall time by state and its scouts.
`wave`: what it reads of its wave (`TaskWave`).

<a id="interface-SessionSummary"></a>

**`SessionSummary`** · `src/task/task-views.ts:130-147` · interface · ×2 files · ×3 uses

```ts
export interface SessionSummary
```

What a task's session file says (`sessionSummary`): a function of its content only. `usage` unrounded.

<a id="interface-TaskActionName"></a>

**`TaskActionName`** · `src/task/task-views.ts:112` · type · ×2 files · ×1 uses

```ts
export type TaskActionName
```

<a id="interface-TaskLook"></a>

**`TaskLook`** · `src/task/task-views.ts:286` · type · ×2 files · ×9 uses

```ts
export type TaskLook
```

What `taskLook` answers.

<a id="interface-TimelineEntry"></a>

**`TimelineEntry`** · `src/task/task-views.ts:117-121` · interface · ×2 files · ×3 uses

```ts
export interface TimelineEntry
```

`coder`/`user` data is `{text}`; the others carry the `factory-*` entry's data unchanged.

<a id="interface-needsAttention"></a>

**`needsAttention`** · `src/task/task-views.ts:400-402` · function · ×2 files · ×2 uses

```ts
export function needsAttention(view: TaskView): boolean
```

It rests and waits for someone: every resting state but `done`.

<a id="interface-scoutLastFacts"></a>

**`scoutLastFacts`** · `src/task/task-views.ts:261-263` · function · ×2 files · ×2 uses

```ts
export function scoutLastFacts(scouts: readonly ScoutRead[]): [string, string][]
```

The end of each scout that ended, by agent handle.

<a id="interface-taskLastFacts"></a>

**`taskLastFacts`** · `src/task/task-views.ts:266-269` · function · ×2 files · ×2 uses

```ts
export function taskLastFacts({ view, scouts }: TaskLook): Map<string, string>
```

The last fact its records hold of each run of the task, by agent handle: its coder's last state entry, its scouts' ends.

<a id="interface-taskTimeline"></a>

**`taskTimeline`** · `src/task/task-views.ts:434-452` · function · ×2 files · ×2 uses

```ts
export async function taskTimeline(record: TaskRecord, since: number): Promise<{ entries: TimelineEntry[]; next: number }>
```

The entries of the session file's complete lines from byte `since` on; `next` is the end of the last one.

<a id="interface-tasksIn"></a>

**`tasksIn`** · `src/task/task-views.ts:455-458` · function · ×2 files · ×2 uses

```ts
export async function tasksIn(repo: string | undefined, tag: string | undefined): Promise<TaskRecord[]>
```

The tasks of `repo` (every repository's without), only those in the tag group `tag` when given.

<a id="interface-ScoutRead"></a>

**`ScoutRead`** · `src/task/task-views.ts:245` · type · ×1 files · ×4 uses

```ts
export type ScoutRead
```

A scout's view, its own usage (contract runs: null once it began running without a session file), the tokens its session holds now and its first turn's usage.

<a id="interface-TaskWave"></a>

**`TaskWave`** · `src/task/task-views.ts:127` · type · ×1 files · ×1 uses

```ts
export type TaskWave
```

What a task's view reads of its wave, read by its caller (the wave tier's `taskWave`): null outside one, `removed`
when its wave is gone. `isFinal`: the stage is one the wave rests in for good.

<a id="interface-TimelineKind"></a>

**`TimelineKind`** · `src/task/task-views.ts:114` · type · ×1 files · ×0 uses

```ts
export type TimelineKind
```

<a id="interface-rests"></a>

**`rests`** · `src/task/task-views.ts:395-397` · function · ×1 files · ×1 uses

```ts
export function rests(view: TaskView): boolean
```

No runner lives and nothing moves the task on by itself: its state is a resting one, or it is interrupted. A task
waiting for the factory (`isFactoryTurn`: its wave's reviewer) does not rest.

<a id="interface-taskSpan"></a>

**`taskSpan`** · `src/task/task-views.ts:274-277` · function · ×1 files · ×1 uses

```ts
export function taskSpan(view: TaskView): GraphSpan
```

From its launch to its last state entry while it rests (done, cancelled or blocked, not interrupted), else open.

<a id="interface-TaskRound"></a>

**`TaskRound`** · `src/task/task-views.ts:105-109` · interface · ×0 files · ×0 uses

```ts
export interface TaskRound
```

A round of a task and the agents it ran with.

<a id="interface-summarize"></a>

**`summarize`** · `src/task/task-views.ts:168-200` · function · ×0 files · ×0 uses

```ts
export function summarize(entries: Record<string, unknown>[]): SessionSummary
```

The plugin's reducer (`rebuild`), and what no custom entry holds: usage, the coder's last message and the handoff of
its report, the last message holding a `Handoff` label (neither counts its answer to the commit message ask).
