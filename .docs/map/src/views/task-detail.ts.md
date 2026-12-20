# `src/views/task-detail.ts`

Markdown detail views of a task, a wave's orchestrator and reviewer and a plan's architect.

`taskDetail` renders a TaskView and its timeline: facts line (with the latest gate's test selection), brief, final message, open question and the messages in order (user messages to the coder, its questions and turn-ending messages, each failed gate with its last 15 output lines, each rejecting review). `orchestratorDetail`, `reviewerDetail` and `architectDetail` render those roles from their views/logs; the reviewer's lists each review's findings and UI checks (result, screenshot path of a failed one, detail). Pure: no I/O.

Consumes:
- TaskView, TimelineEntry (task/task-views.ts), isFinal (task/state.ts)
- selectionText (task/gates.ts)
- OrchestratorView, WaveReview (with optional uiChecks), UiCheck, ArchitectEvent, WaveTaskReview
- cost (agents/metrics.ts)

Provides:
- taskDetail, orchestratorDetail, reviewerDetail, architectDetail

Invariants:
- The first user message of the timeline is the brief, not a message
- The reviewer's cost is the review records' sum, which equals its session's

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)

## Imported by

- [`src/pi/task-detail-tui.ts`](../pi/task-detail-tui.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`architectDetail`](#interface-architectDetail) | function | ×1 | ×1 |  | `src/views/task-detail.ts:128-143` |
| [`orchestratorDetail`](#interface-orchestratorDetail) | function | ×1 | ×2 |  | `src/views/task-detail.ts:101-109` |
| [`reviewerDetail`](#interface-reviewerDetail) | function | ×1 | ×1 |  | `src/views/task-detail.ts:118-126` |
| [`taskDetail`](#interface-taskDetail) | function | ×1 | ×1 |  | `src/views/task-detail.ts:78-93` |

<a id="interface-architectDetail"></a>

**`architectDetail`** · `src/views/task-detail.ts:128-143` · function · ×1 files · ×1 uses

```ts
export function architectDetail(store: string, events: readonly ArchitectEvent[]): string
```

<a id="interface-orchestratorDetail"></a>

**`orchestratorDetail`** · `src/views/task-detail.ts:101-109` · function · ×1 files · ×2 uses

```ts
export function orchestratorDetail(view: OrchestratorView): string
```

<a id="interface-reviewerDetail"></a>

**`reviewerDetail`** · `src/views/task-detail.ts:118-126` · function · ×1 files · ×1 uses

```ts
export function reviewerDetail(wave: Pick<WaveView, "tag" | "reviews"> & { taskReviews: readonly WaveTaskReview[] }): string
```

<a id="interface-taskDetail"></a>

**`taskDetail`** · `src/views/task-detail.ts:78-93` · function · ×1 files · ×1 uses

```ts
export function taskDetail(view: TaskView, entries: readonly TimelineEntry[], name?: string): string
```
