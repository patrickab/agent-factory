# `src/task/session-inbox.ts`

Reads of a task's Pi session file (factory entries) and its inbox of follow-up messages.

`sessionEntries` reads a session jsonl, optionally only `custom` entries of one type (lines are prefiltered by the type name before parsing). Helpers return the `factory-state` count/last state and the task's main branch. The inbox is `{"text":...}` lines appended by senders and sent by the runner; `<inbox>.read` stores how many bytes were sent.

Consumes:
- sessionFile (agents/agent-runs.ts)
- rebuild/StateData (task/state.ts)
- ifMissing/jsonLines/writeAtomic (base/util.ts)

Provides:
- sessionEntries, readFactoryStates, lastFactoryState, taskMainBranch
- readInboxOffset/writeInboxOffset/unreadInboxLines/takeInboxLine/withdrawInboxLine, inboxReadPath
- TASK_SESSION_ENV

Invariants:
- The offset is written atomically before the send, so no line goes out twice
- A withdrawn line is blanked in place (spaces) so the offsets of other lines hold
- A line still being written (no trailing newline) is not read
- A torn session line is skipped; a malformed inbox line is reported and passed over

State:
- `<inbox>.read` sidecar holding the sent byte offset

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/state.ts`](state.ts.md)

## Imported by

- [`src/pi/agent-values.ts`](../pi/agent-values.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/pi/tool.ts`](../pi/tool.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/stats/cold-resumes.ts`](../stats/cold-resumes.ts.md)
- [`src/task/core-test-kit.ts`](core-test-kit.ts.md)
- [`src/task/launch.ts`](launch.ts.md)
- [`src/task/merge.ts`](merge.ts.md)
- [`src/task/runner.ts`](runner.ts.md)
- [`src/task/task-steps.ts`](task-steps.ts.md)
- [`src/task/task-views.ts`](task-views.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/orchestrator-session.ts`](../wave/orchestrator-session.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`sessionEntries`](#interface-sessionEntries) | function | ×8 | ×11 | The entries of the session file at `path` (none: none), only the `custom` ones of `customType` when given. A torn line… | `src/task/session-inbox.ts:21-26` |
| [`TASK_SESSION_ENV`](#interface-TASK_SESSION_ENV) | constant | ×4 | ×4 | Set to `1` in the environment of the Pi a runner starts: that Pi holds a task's session (`tool.ts` reads it). | `src/task/session-inbox.ts:14` |
| [`lastFactoryState`](#interface-lastFactoryState) | function | ×4 | ×7 | The data of the last `factory-state` entry of the session file, `undefined` before the first. | `src/task/session-inbox.ts:40-42` |
| [`readFactoryStates`](#interface-readFactoryStates) | function | ×3 | ×5 | The `factory-state` entries of the session file so far: how many, and the data of the last one. | `src/task/session-inbox.ts:29-32` |
| [`readInboxOffset`](#interface-readInboxOffset) | function | ×2 | ×3 |  | `src/task/session-inbox.ts:49-53` |
| [`inboxReadPath`](#interface-inboxReadPath) | function | ×1 | ×1 | The sidecar of an inbox that holds how many of its bytes have been sent to Pi (`&lt;inbox>.read`). | `src/task/session-inbox.ts:45-47` |
| [`takeInboxLine`](#interface-takeInboxLine) | function | ×1 | ×1 | The first unsent message of the inbox, marked sent (`&lt;inbox>.read` moved past it), for the next runner's prompt;… | `src/task/session-inbox.ts:91-103` |
| [`taskMainBranch`](#interface-taskMainBranch) | function | ×1 | ×2 | The branch the task merges into (`Task.mainBranch`), `undefined` before its `factory-task` entry is written. | `src/task/session-inbox.ts:35-37` |
| [`unreadInboxLines`](#interface-unreadInboxLines) | function | ×1 | ×2 | The complete lines of the inbox after `offset` (a line still being written stays), and the offset after them. | `src/task/session-inbox.ts:61-72` |
| [`withdrawInboxLine`](#interface-withdrawInboxLine) | function | ×1 | ×1 | Takes back the caller's own `line` (as appended, newline included) while it is unsent: blanked in place, so the offsets… | `src/task/session-inbox.ts:109-119` |
| [`writeInboxOffset`](#interface-writeInboxOffset) | function | ×1 | ×1 | Atomic: a reader never sees a torn offset. | `src/task/session-inbox.ts:56-58` |

<a id="interface-sessionEntries"></a>

**`sessionEntries`** · `src/task/session-inbox.ts:21-26` · function · ×8 files · ×11 uses

```ts
export async function sessionEntries(path: string | null, customType?: string): Promise<Record<string, unknown>[]>
```

The entries of the session file at `path` (none: none), only the `custom` ones of `customType` when given. A torn line
is skipped. With `customType` a line is parsed only if it holds the type's name: most of a session is tool output, and
every state read would parse all of it.

<a id="interface-TASK_SESSION_ENV"></a>

**`TASK_SESSION_ENV`** · `src/task/session-inbox.ts:14` · constant · ×4 files · ×4 uses

```ts
export const TASK_SESSION_ENV
```

Set to `1` in the environment of the Pi a runner starts: that Pi holds a task's session (`tool.ts` reads it).

<a id="interface-lastFactoryState"></a>

**`lastFactoryState`** · `src/task/session-inbox.ts:40-42` · function · ×4 files · ×7 uses

```ts
export async function lastFactoryState(sessionDir: string, sessionId: string): Promise<StateData | undefined>
```

The data of the last `factory-state` entry of the session file, `undefined` before the first.

<a id="interface-readFactoryStates"></a>

**`readFactoryStates`** · `src/task/session-inbox.ts:29-32` · function · ×3 files · ×5 uses

```ts
export async function readFactoryStates(sessionDir: string, sessionId: string): Promise<{ count: number; last: StateData | undefined }>
```

The `factory-state` entries of the session file so far: how many, and the data of the last one.

<a id="interface-readInboxOffset"></a>

**`readInboxOffset`** · `src/task/session-inbox.ts:49-53` · function · ×2 files · ×3 uses

```ts
export async function readInboxOffset(inboxPath: string): Promise<number>
```

<a id="interface-inboxReadPath"></a>

**`inboxReadPath`** · `src/task/session-inbox.ts:45-47` · function · ×1 files · ×1 uses

```ts
export function inboxReadPath(inboxPath: string): string
```

The sidecar of an inbox that holds how many of its bytes have been sent to Pi (`<inbox>.read`).

<a id="interface-takeInboxLine"></a>

**`takeInboxLine`** · `src/task/session-inbox.ts:91-103` · function · ×1 files · ×1 uses

```ts
export async function takeInboxLine(inboxPath: string): Promise<string | undefined>
```

The first unsent message of the inbox, marked sent (`<inbox>.read` moved past it), for the next runner's prompt;
undefined when every line was sent. A broken line before it is passed over.

<a id="interface-taskMainBranch"></a>

**`taskMainBranch`** · `src/task/session-inbox.ts:35-37` · function · ×1 files · ×2 uses

```ts
export async function taskMainBranch(sessionDir: string, sessionId: string): Promise<string | undefined>
```

The branch the task merges into (`Task.mainBranch`), `undefined` before its `factory-task` entry is written.

<a id="interface-unreadInboxLines"></a>

**`unreadInboxLines`** · `src/task/session-inbox.ts:61-72` · function · ×1 files · ×2 uses

```ts
export async function unreadInboxLines(inboxPath: string, offset: number): Promise<{ texts: string[]; next: number }>
```

The complete lines of the inbox after `offset` (a line still being written stays), and the offset after them.

<a id="interface-withdrawInboxLine"></a>

**`withdrawInboxLine`** · `src/task/session-inbox.ts:109-119` · function · ×1 files · ×1 uses

```ts
export async function withdrawInboxLine(inboxPath: string, line: string): Promise<void>
```

Takes back the caller's own `line` (as appended, newline included) while it is unsent: blanked in place, so the
offsets of the lines around it hold and every reader passes over it. An earlier sender's unsent line stays.

<a id="interface-writeInboxOffset"></a>

**`writeInboxOffset`** · `src/task/session-inbox.ts:56-58` · function · ×1 files · ×1 uses

```ts
export async function writeInboxOffset(inboxPath: string, offset: number): Promise<void>
```

Atomic: a reader never sees a torn offset.
