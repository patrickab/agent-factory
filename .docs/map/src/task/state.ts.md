# `src/task/state.ts`

Pure task state: session entry shapes, the reducer that rebuilds a task Snapshot, round budget and coder feedback texts.

Defines the `factory-*` custom entry data (task, round, gate, review, merge-intent, merge, state, commit-message, question, timeout, note, push), the `REDUCERS` table behind `applyEntry` (live) and `rebuild` (from a session), the state table (rests/factoryTurn/final), spent-time accounting, `roundsUsed`, `parseStartPayload`, and the feedback texts the coder reads (command, protected, missing tests, map gaps, conflict, conflict markers, review). No Pi, git or I/O.

Consumes:
- answers.ts types (State, Finding, UiCheck, MergeData, DecisionAsk, ...)
- CommitMessage, MapGaps, GateStep, TestSelection types
- CommandResult (base/run.ts)

Provides:
- rebuild, applyEntry, isEntryType, Snapshot, Task, StartPayload, TaskAgents, Draft/stateDraft/customDraft/feedbackDraft
- ReviewData (factory-review entry), with optional uiChecks: the review's UI checks, absent when it ran no UI review
- isResting, isFinal, isFactoryTurn, roundsUsed, spentUntil, closeSpan, approvedFrom, passed
- feedback builders (conflictMarkersFeedback: the files a merge refused for conflict markers), followUpMessages, messageText, isFactoryPrompt, parseStartPayload
- rejectingLines: blocker/major findings one line each, also used by the wave reviewer's fix-task request
- INFRA_EXIT, CONFLICT_TASKS, OUTPUT_TAIL_CHARS (the recorded gate tail), SNAPSHOT_VERSION
- Snapshot.testSelection: the selection of the latest factory-gate entry that carried one
- Snapshot.question and Snapshot.ask: the coder's open question and its structured fields (contract decision-ask), from the latest factory-question entry

Invariants:
- Raise SNAPSHOT_VERSION with every change of Snapshot or of the cached session summary
- `start`, `message`, `retry` rounds (and a conflict round opened on a task at rest) open a run with a fresh maxRounds budget; conflict rounds are never charged
- `approved` follows from severities: only blocker/major findings reject
- Unknown factory-* entries are skipped by rebuild
- A task's gate time moves from the state it ran in to `gates`
- A gate entry without a selection keeps the earlier one
- question and ask are cleared together when a factory-state entry leaves waiting_answer
- Feedback texts carry only what the coder must act on (thread coders pay per token); recorded entries keep the full detail

Facts:
- factory-question entry: `text` is the free text or the rendered structured ask; `ask` is absent for a free-text ask
- Gate feedback holds the last 20 lines (at most 1500 chars) of output and points to `factory slot -- <command>` for the rest: the gate output is not reachable through tasks.get while a round runs
- Review feedback cuts each finding to its first line and points to tasks.get (review.findings) for the full text

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/task/commitmsg.ts`](commitmsg.ts.md)
- [`src/task/gates.ts`](gates.ts.md)
- [`src/task/map-gaps.ts`](map-gaps.ts.md)

## Imported by

- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/agents/scout-runner.ts`](../agents/scout-runner.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/target-sync.ts`](../plan/target-sync.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/commit-writer.ts`](commit-writer.ts.md)
- [`src/task/core-test-kit.ts`](core-test-kit.ts.md)
- [`src/task/gates.ts`](gates.ts.md)
- [`src/task/launch.ts`](launch.ts.md)
- [`src/task/merge.ts`](merge.ts.md)
- [`src/task/ops.ts`](ops.ts.md)
- [`src/task/pipeline.ts`](pipeline.ts.md)
- [`src/task/reviewer.ts`](reviewer.ts.md)
- [`src/task/runner.ts`](runner.ts.md)
- [`src/task/session-inbox.ts`](session-inbox.ts.md)
- [`src/task/task-views.ts`](task-views.ts.md)
- [`src/task/thread-task.ts`](thread-task.ts.md)
- [`src/task/tool-outbox.ts`](tool-outbox.ts.md)
- [`src/task/worktree-sync.ts`](worktree-sync.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/views/task-detail.ts`](../views/task-detail.ts.md)
- [`src/wave/orchestrator-session.ts`](../wave/orchestrator-session.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/wave-cancel.ts`](../wave/wave-cancel.ts.md)
- [`src/wave/wave-fixes.ts`](../wave/wave-fixes.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-review.ts`](../wave/wave-review.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)
- [`src/wave/wave-tasks.ts`](../wave/wave-tasks.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](../workspace/workspace-review-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`isFinal`](#interface-isFinal) | constant | ×13 | ×16 |  | `src/task/state.ts:30` |
| [`rebuild`](#interface-rebuild) | function | ×7 | ×9 | The task of a session branch, or undefined when the branch holds no `factory-task` entry. Unknown `factory-*` entries… | `src/task/state.ts:299-307` |
| [`messageText`](#interface-messageText) | function | ×6 | ×8 | The text parts of a message's content (a string, or parts of which only `text` ones count), joined by newlines. | `src/task/state.ts:315-319` |
| [`GateData`](#interface-GateData) | type | ×5 | ×10 | A gate step of a round (`gates`), a merge (`merge_gates`) or an `after_merge` hook, as the session stores it. | `src/task/state.ts:74` |
| [`Snapshot`](#interface-Snapshot) | interface | ×5 | ×24 | What the extension knows about its task: rebuilt from the session's entries, updated with every entry it writes. | `src/task/state.ts:136-184` |
| [`isResting`](#interface-isResting) | constant | ×5 | ×13 |  | `src/task/state.ts:28` |
| [`Spent`](#interface-Spent) | type | ×4 | ×5 | Wall time by key of the closed spans (ms); `since`: when the open span began. Computed while folding, never stored. A… | `src/task/state.ts:120` |
| [`Task`](#interface-Task) | interface | ×4 | ×8 |  | `src/task/state.ts:57-66` |
| [`TaskAgents`](#interface-TaskAgents) | interface | ×4 | ×4 | A task's launches, written once by `launchTask`: they do not change between rounds. | `src/task/state.ts:36-38` |
| [`passed`](#interface-passed) | function | ×4 | ×10 |  | `src/task/state.ts:374-376` |
| [`CONFLICT_TASKS`](#interface-CONFLICT_TASKS) | constant | ×3 | ×4 | How many conflict rounds in a row a task gets, and conflict tasks (`conflict-&lt;n>`) a wave; the next conflict blocks it. | `src/task/state.ts:369` |
| [`Draft`](#interface-Draft) | type | ×3 | ×23 |  | `src/task/state.ts:237` |
| [`MergeIntentData`](#interface-MergeIntentData) | interface | ×3 | ×5 | Written right before the step of a merge that cannot be undone, so a session that dies during it can tell on resume… | `src/task/state.ts:97-100` |
| [`ReviewData`](#interface-ReviewData) | interface | ×3 | ×3 |  | `src/task/state.ts:80-91` |
| [`StateData`](#interface-StateData) | interface | ×3 | ×5 |  | `src/task/state.ts:110-114` |
| [`Trigger`](#interface-Trigger) | type | ×3 | ×5 |  | `src/task/state.ts:32` |
| [`COMMIT_ASK_TYPE`](#interface-COMMIT_ASK_TYPE) | constant | ×2 | ×2 | The `custom_message` that asks the coder for the commit message once the last round passed. | `src/task/state.ts:188` |
| [`EntryData`](#interface-EntryData) | interface | ×2 | ×3 | The data of each `custom` entry the extension writes, by its `customType`. | `src/task/state.ts:195-209` |
| [`ReviewStatus`](#interface-ReviewStatus) | type | ×2 | ×3 |  | `src/task/state.ts:33` |
| [`StartPayload`](#interface-StartPayload) | interface | ×2 | ×4 |  | `src/task/state.ts:40-55` |
| [`applyEntry`](#interface-applyEntry) | function | ×2 | ×3 |  | `src/task/state.ts:293-296` |
| [`approvedFrom`](#interface-approvedFrom) | function | ×2 | ×2 | `approved` is never the reviewer's own claim: it follows from the severities. Only a blocker or major finding rejects. | `src/task/state.ts:379-381` |
| [`conflictFeedback`](#interface-conflictFeedback) | function | ×2 | ×4 | The task branch does not rebase cleanly onto `branch`: the conflicting files and how to resolve them. `leftOpen`: a… | `src/task/state.ts:425-430` |
| [`customDraft`](#interface-customDraft) | function | ×2 | ×10 |  | `src/task/state.ts:356-358` |
| [`isFactoryTurn`](#interface-isFactoryTurn) | constant | ×2 | ×2 |  | `src/task/state.ts:29` |
| [`stateDraft`](#interface-stateDraft) | function | ×2 | ×21 |  | `src/task/state.ts:360-362` |
| [`CommitAskDraft`](#interface-CommitAskDraft) | interface | ×1 | ×1 |  | `src/task/state.ts:229-235` |
| [`CustomEntry`](#interface-CustomEntry) | interface | ×1 | ×2 |  | `src/task/state.ts:213-217` |
| [`EntryType`](#interface-EntryType) | type | ×1 | ×2 |  | `src/task/state.ts:211` |
| [`FEEDBACK_TYPE`](#interface-FEEDBACK_TYPE) | constant | ×1 | ×2 |  | `src/task/state.ts:186` |
| [`FeedbackDraft`](#interface-FeedbackDraft) | interface | ×1 | ×2 |  | `src/task/state.ts:221-227` |
| [`INFRA_EXIT`](#interface-INFRA_EXIT) | constant | ×1 | ×2 | Exit code of a hook or gate whose environment is broken (missing packages, tools, services): not the coder's to fix. | `src/task/state.ts:372` |
| [`OUTPUT_TAIL_CHARS`](#interface-OUTPUT_TAIL_CHARS) | constant | ×1 | ×1 |  | `src/task/state.ts:192` |
| [`RETRY_PROMPT`](#interface-RETRY_PROMPT) | constant | ×1 | ×1 | The prompt of `/factory retry`. | `src/task/state.ts:190` |
| [`RoundData`](#interface-RoundData) | interface | ×1 | ×2 |  | `src/task/state.ts:68-71` |
| [`SNAPSHOT_VERSION`](#interface-SNAPSHOT_VERSION) | constant | ×1 | ×2 | The shape of `Snapshot` in a cached session summary (`cache/sessions`): a cache of another version is read again. Raise… | `src/task/state.ts:133` |
| [`closeSpan`](#interface-closeSpan) | function | ×1 | ×4 | Closes the open span at `at` and counts it for `key`. | `src/task/state.ts:123-125` |
| [`commandFeedback`](#interface-commandFeedback) | function | ×1 | ×2 | A failed gate: its command, exit and the last lines of its output; the rerun through a test slot shows the rest. | `src/task/state.ts:392-397` |
| [`conflictMarkersFeedback`](#interface-conflictMarkersFeedback) | function | ×1 | ×1 |  | `src/task/state.ts:432-434` |
| [`feedbackDraft`](#interface-feedbackDraft) | function | ×1 | ×1 |  | `src/task/state.ts:364-366` |
| [`followUpMessages`](#interface-followUpMessages) | function | ×1 | ×1 | The user's messages to the task of a session branch after its request, in order: the user `message` entries after the… | `src/task/state.ts:331-350` |
| [`isFactoryPrompt`](#interface-isFactoryPrompt) | function | ×1 | ×2 | A user message the plugin sent itself: a `/factory` command or the prompt of `/factory retry`. | `src/task/state.ts:322-324` |
| [`mapGapsFeedback`](#interface-mapGapsFeedback) | function | ×1 | ×2 | The map gaps of the change (`mapGaps`): the files to give a header comment and the overviews and notes to confirm or… | `src/task/state.ts:408-419` |
| [`mergeFailedPrompt`](#interface-mergeFailedPrompt) | function | ×1 | ×1 | The prompt of `/factory retry` after a failed merge: no message the coder saw holds the merge's error. | `src/task/state.ts:310-312` |
| [`minorFindings`](#interface-minorFindings) | function | ×1 | ×1 |  | `src/task/state.ts:76-78` |
| [`missingTestsFeedback`](#interface-missingTestsFeedback) | function | ×1 | ×1 |  | `src/task/state.ts:403-405` |
| [`parseStartPayload`](#interface-parseStartPayload) | function | ×1 | ×1 | The payload of `/factory start &lt;json>`, which `launchTask` wrote from resolved settings. Throws on a wrong one. | `src/task/state.ts:454-459` |
| [`protectedFeedback`](#interface-protectedFeedback) | function | ×1 | ×1 |  | `src/task/state.ts:399-401` |
| [`rejectingLines`](#interface-rejectingLines) | function | ×1 | ×1 | The blocker and major findings, one line each. | `src/task/state.ts:446-451` |
| [`reviewFeedback`](#interface-reviewFeedback) | function | ×1 | ×1 | The next round's feedback: the blocker and major findings only, minor ones never reach the coder as a round. Each… | `src/task/state.ts:440-443` |
| [`roundsUsed`](#interface-roundsUsed) | function | ×1 | ×1 |  | `src/task/state.ts:352-354` |
| [`spentUntil`](#interface-spentUntil) | function | ×1 | ×1 | A task's wall time by state until `now`: the open span counts for its state, for `blocked` when its runner died, for… | `src/task/state.ts:128-130` |
| [`EntryDraft`](#interface-EntryDraft) | type | ×0 | ×0 |  | `src/task/state.ts:219` |
| [`GatePhase`](#interface-GatePhase) | type | ×0 | ×0 |  | `src/task/state.ts:31` |
| [`QuestionData`](#interface-QuestionData) | interface | ×0 | ×0 | What the coder asked the supervisor with `factory_ask_supervisor`. | `src/task/state.ts:103-108` |
| [`isEntryType`](#interface-isEntryType) | function | ×0 | ×0 |  | `src/task/state.ts:289-291` |

<a id="interface-isFinal"></a>

**`isFinal`** · `src/task/state.ts:30` · constant · ×13 files · ×16 uses

```ts
export const isFinal
```

<a id="interface-rebuild"></a>

**`rebuild`** · `src/task/state.ts:299-307` · function · ×7 files · ×9 uses

```ts
export function rebuild(entries: Iterable<{ type?: unknown }>): Snapshot | undefined
```

The task of a session branch, or undefined when the branch holds no `factory-task` entry. Unknown `factory-*` entries are skipped.

<a id="interface-messageText"></a>

**`messageText`** · `src/task/state.ts:315-319` · function · ×6 files · ×8 uses

```ts
export function messageText(message: { content?: unknown }): string
```

The text parts of a message's content (a string, or parts of which only `text` ones count), joined by newlines.

<a id="interface-GateData"></a>

**`GateData`** · `src/task/state.ts:74` · type · ×5 files · ×10 uses

```ts
export type GateData
```

A gate step of a round (`gates`), a merge (`merge_gates`) or an `after_merge` hook, as the session stores it.

<a id="interface-Snapshot"></a>

**`Snapshot`** · `src/task/state.ts:136-184` · interface · ×5 files · ×24 uses

```ts
export interface Snapshot
```

What the extension knows about its task: rebuilt from the session's entries, updated with every entry it writes.

<a id="interface-isResting"></a>

**`isResting`** · `src/task/state.ts:28` · constant · ×5 files · ×13 uses

```ts
export const isResting
```

<a id="interface-Spent"></a>

**`Spent`** · `src/task/state.ts:120` · type · ×4 files · ×5 uses

```ts
export type Spent<K extends string>
```

Wall time by key of the closed spans (ms); `since`: when the open span began. Computed while folding, never stored.
A task's gate time moves from the state it ran in to `gates`.

<a id="interface-Task"></a>

**`Task`** · `src/task/state.ts:57-66` · interface · ×4 files · ×8 uses

```ts
export interface Task extends StartPayload
```

<a id="interface-TaskAgents"></a>

**`TaskAgents`** · `src/task/state.ts:36-38` · interface · ×4 files · ×4 uses

```ts
export interface TaskAgents
```

A task's launches, written once by `launchTask`: they do not change between rounds.

<a id="interface-passed"></a>

**`passed`** · `src/task/state.ts:374-376` · function · ×4 files · ×10 uses

```ts
export function passed(result: CommandResult): boolean
```

<a id="interface-CONFLICT_TASKS"></a>

**`CONFLICT_TASKS`** · `src/task/state.ts:369` · constant · ×3 files · ×4 uses

```ts
export const CONFLICT_TASKS
```

How many conflict rounds in a row a task gets, and conflict tasks (`conflict-<n>`) a wave; the next conflict blocks it.

<a id="interface-Draft"></a>

**`Draft`** · `src/task/state.ts:237` · type · ×3 files · ×23 uses

```ts
export type Draft
```

<a id="interface-MergeIntentData"></a>

**`MergeIntentData`** · `src/task/state.ts:97-100` · interface · ×3 files · ×5 uses

```ts
export interface MergeIntentData
```

Written right before the step of a merge that cannot be undone, so a session that dies during it can tell on resume
whether the merge landed: `commit` is the commit the main branch moves to, `before` where it was.

<a id="interface-ReviewData"></a>

**`ReviewData`** · `src/task/state.ts:80-91` · interface · ×3 files · ×3 uses

```ts
export interface ReviewData
```

<a id="interface-StateData"></a>

**`StateData`** · `src/task/state.ts:110-114` · interface · ×3 files · ×5 uses

```ts
export interface StateData
```

<a id="interface-Trigger"></a>

**`Trigger`** · `src/task/state.ts:32` · type · ×3 files · ×5 uses

```ts
export type Trigger
```

<a id="interface-COMMIT_ASK_TYPE"></a>

**`COMMIT_ASK_TYPE`** · `src/task/state.ts:188` · constant · ×2 files · ×2 uses

```ts
export const COMMIT_ASK_TYPE
```

The `custom_message` that asks the coder for the commit message once the last round passed.

<a id="interface-EntryData"></a>

**`EntryData`** · `src/task/state.ts:195-209` · interface · ×2 files · ×3 uses

```ts
export interface EntryData
```

The data of each `custom` entry the extension writes, by its `customType`.

<a id="interface-ReviewStatus"></a>

**`ReviewStatus`** · `src/task/state.ts:33` · type · ×2 files · ×3 uses

```ts
export type ReviewStatus
```

<a id="interface-StartPayload"></a>

**`StartPayload`** · `src/task/state.ts:40-55` · interface · ×2 files · ×4 uses

```ts
export interface StartPayload
```

<a id="interface-applyEntry"></a>

**`applyEntry`** · `src/task/state.ts:293-296` · function · ×2 files · ×3 uses

```ts
export function applyEntry<K extends EntryType>(snapshot: Snapshot | undefined, customType: K, data: EntryData[K], at = new Date().toISOString()): Snapshot | undefined
```

<a id="interface-approvedFrom"></a>

**`approvedFrom`** · `src/task/state.ts:379-381` · function · ×2 files · ×2 uses

```ts
export function approvedFrom(status: ReviewStatus, findings: Finding[]): boolean
```

`approved` is never the reviewer's own claim: it follows from the severities. Only a blocker or major finding rejects.

<a id="interface-conflictFeedback"></a>

**`conflictFeedback`** · `src/task/state.ts:425-430` · function · ×2 files · ×4 uses

```ts
export function conflictFeedback(round: number, branch: string, files: string[], leftOpen: boolean, stack: string | null = null): string
```

The task branch does not rebase cleanly onto `branch`: the conflicting files and how to resolve them. `leftOpen`: a
rebase is still in progress in the task worktree, the coder finishes it.

<a id="interface-customDraft"></a>

**`customDraft`** · `src/task/state.ts:356-358` · function · ×2 files · ×10 uses

```ts
export function customDraft<K extends EntryType>(customType: K, data: EntryData[K]): CustomEntry<K>
```

<a id="interface-isFactoryTurn"></a>

**`isFactoryTurn`** · `src/task/state.ts:29` · constant · ×2 files · ×2 uses

```ts
export const isFactoryTurn
```

<a id="interface-stateDraft"></a>

**`stateDraft`** · `src/task/state.ts:360-362` · function · ×2 files · ×21 uses

```ts
export function stateDraft(state: State, round: number, reason: string): CustomEntry<"factory-state">
```

<a id="interface-CommitAskDraft"></a>

**`CommitAskDraft`** · `src/task/state.ts:229-235` · interface · ×1 files · ×1 uses

```ts
export interface CommitAskDraft
```

<a id="interface-CustomEntry"></a>

**`CustomEntry`** · `src/task/state.ts:213-217` · interface · ×1 files · ×2 uses

```ts
export interface CustomEntry<K extends EntryType>
```

<a id="interface-EntryType"></a>

**`EntryType`** · `src/task/state.ts:211` · type · ×1 files · ×2 uses

```ts
export type EntryType
```

<a id="interface-FEEDBACK_TYPE"></a>

**`FEEDBACK_TYPE`** · `src/task/state.ts:186` · constant · ×1 files · ×2 uses

```ts
export const FEEDBACK_TYPE
```

<a id="interface-FeedbackDraft"></a>

**`FeedbackDraft`** · `src/task/state.ts:221-227` · interface · ×1 files · ×2 uses

```ts
export interface FeedbackDraft
```

<a id="interface-INFRA_EXIT"></a>

**`INFRA_EXIT`** · `src/task/state.ts:372` · constant · ×1 files · ×2 uses

```ts
export const INFRA_EXIT
```

Exit code of a hook or gate whose environment is broken (missing packages, tools, services): not the coder's to fix.

<a id="interface-OUTPUT_TAIL_CHARS"></a>

**`OUTPUT_TAIL_CHARS`** · `src/task/state.ts:192` · constant · ×1 files · ×1 uses

```ts
export const OUTPUT_TAIL_CHARS
```

<a id="interface-RETRY_PROMPT"></a>

**`RETRY_PROMPT`** · `src/task/state.ts:190` · constant · ×1 files · ×1 uses

```ts
export const RETRY_PROMPT
```

The prompt of `/factory retry`.

<a id="interface-RoundData"></a>

**`RoundData`** · `src/task/state.ts:68-71` · interface · ×1 files · ×2 uses

```ts
export interface RoundData
```

<a id="interface-SNAPSHOT_VERSION"></a>

**`SNAPSHOT_VERSION`** · `src/task/state.ts:133` · constant · ×1 files · ×2 uses

```ts
export const SNAPSHOT_VERSION
```

The shape of `Snapshot` in a cached session summary (`cache/sessions`): a cache of another version is read again. Raise it with every change of Snapshot or of the summary.

<a id="interface-closeSpan"></a>

**`closeSpan`** · `src/task/state.ts:123-125` · function · ×1 files · ×4 uses

```ts
export function closeSpan<K extends string>(spent: Spent<K>, key: K, at: string): Spent<K>
```

Closes the open span at `at` and counts it for `key`.

<a id="interface-commandFeedback"></a>

**`commandFeedback`** · `src/task/state.ts:392-397` · function · ×1 files · ×2 uses

```ts
export function commandFeedback(round: number, argv: string[], result: Pick<CommandResult, "exitCode" | "output">): string
```

A failed gate: its command, exit and the last lines of its output; the rerun through a test slot shows the rest.

<a id="interface-conflictMarkersFeedback"></a>

**`conflictMarkersFeedback`** · `src/task/state.ts:432-434` · function · ×1 files · ×1 uses

```ts
export function conflictMarkersFeedback(round: number, files: string[]): string
```

<a id="interface-feedbackDraft"></a>

**`feedbackDraft`** · `src/task/state.ts:364-366` · function · ×1 files · ×1 uses

```ts
export function feedbackDraft(round: number, trigger: Trigger, content: string): FeedbackDraft
```

<a id="interface-followUpMessages"></a>

**`followUpMessages`** · `src/task/state.ts:331-350` · function · ×1 files · ×1 uses

```ts
export function followUpMessages(entries: Iterable<{ type: string }>): string[]
```

The user's messages to the task of a session branch after its request, in order: the user `message` entries after
the `factory-task` entry but the first (the request `/factory start` sends), `/factory` commands and the prompts of
`/factory retry`. Feedback is a `custom_message` entry and never one of them.

<a id="interface-isFactoryPrompt"></a>

**`isFactoryPrompt`** · `src/task/state.ts:322-324` · function · ×1 files · ×2 uses

```ts
export function isFactoryPrompt(text: string): boolean
```

A user message the plugin sent itself: a `/factory` command or the prompt of `/factory retry`.

<a id="interface-mapGapsFeedback"></a>

**`mapGapsFeedback`** · `src/task/state.ts:408-419` · function · ×1 files · ×2 uses

```ts
export function mapGapsFeedback(round: number, { headerless, staleOverviews, staleNotes }: MapGaps): string
```

The map gaps of the change (`mapGaps`): the files to give a header comment and the overviews and notes to confirm or replace.

<a id="interface-mergeFailedPrompt"></a>

**`mergeFailedPrompt`** · `src/task/state.ts:310-312` · function · ×1 files · ×1 uses

```ts
export function mergeFailedPrompt(error: string): string
```

The prompt of `/factory retry` after a failed merge: no message the coder saw holds the merge's error.

<a id="interface-minorFindings"></a>

**`minorFindings`** · `src/task/state.ts:76-78` · function · ×1 files · ×1 uses

```ts
export function minorFindings(round: number, findings: readonly Finding[]): MinorFinding[]
```

<a id="interface-missingTestsFeedback"></a>

**`missingTestsFeedback`** · `src/task/state.ts:403-405` · function · ×1 files · ×1 uses

```ts
export function missingTestsFeedback(round: number, files: string[]): string
```

<a id="interface-parseStartPayload"></a>

**`parseStartPayload`** · `src/task/state.ts:454-459` · function · ×1 files · ×1 uses

```ts
export function parseStartPayload(text: string): StartPayload
```

The payload of `/factory start <json>`, which `launchTask` wrote from resolved settings. Throws on a wrong one.

<a id="interface-protectedFeedback"></a>

**`protectedFeedback`** · `src/task/state.ts:399-401` · function · ×1 files · ×1 uses

```ts
export function protectedFeedback(round: number, paths: string[]): string
```

<a id="interface-rejectingLines"></a>

**`rejectingLines`** · `src/task/state.ts:446-451` · function · ×1 files · ×1 uses

```ts
export function rejectingLines(findings: readonly Finding[]): string
```

The blocker and major findings, one line each.

<a id="interface-reviewFeedback"></a>

**`reviewFeedback`** · `src/task/state.ts:440-443` · function · ×1 files · ×1 uses

```ts
export function reviewFeedback(round: number, findings: Finding[]): string
```

The next round's feedback: the blocker and major findings only, minor ones never reach the coder as a round. Each
finding is cut to its first line; `tasks.get` answers them whole (`review.findings`).

<a id="interface-roundsUsed"></a>

**`roundsUsed`** · `src/task/state.ts:352-354` · function · ×1 files · ×1 uses

```ts
export function roundsUsed(snapshot: Snapshot): number
```

<a id="interface-spentUntil"></a>

**`spentUntil`** · `src/task/state.ts:128-130` · function · ×1 files · ×1 uses

```ts
export function spentUntil(snapshot: Snapshot, interrupted: boolean, now: string): Spent<State | "gates">["ms"]
```

A task's wall time by state until `now`: the open span counts for its state, for `blocked` when its runner died, for none once final.

<a id="interface-EntryDraft"></a>

**`EntryDraft`** · `src/task/state.ts:219` · type · ×0 files · ×0 uses

```ts
export type EntryDraft
```

<a id="interface-GatePhase"></a>

**`GatePhase`** · `src/task/state.ts:31` · type · ×0 files · ×0 uses

```ts
export type GatePhase
```

<a id="interface-QuestionData"></a>

**`QuestionData`** · `src/task/state.ts:103-108` · interface · ×0 files · ×0 uses

```ts
export interface QuestionData
```

What the coder asked the supervisor with `factory_ask_supervisor`.

<a id="interface-isEntryType"></a>

**`isEntryType`** · `src/task/state.ts:289-291` · function · ×0 files · ×0 uses

```ts
export function isEntryType(value: string): value is EntryType
```
