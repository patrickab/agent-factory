# `src/task/commitmsg.ts`

Pure commit-message rules: conventional title check, the coder's ask prompt, answer parser and git text.

A conventional-commit task title is the merge commit message as is. Otherwise the coder is asked once the last round passed (`COMMIT_MESSAGE_PROMPT`); `parseCommitMessage` accepts only a conventional title (≤72 chars), blank line and `- ` bullet body (≤50 lines, ≤4096 chars, no control chars but newline), dropping a surrounding code fence; an invalid answer falls back to the task title. No Pi, git or I/O.

Consumes:
- FactoryError (base/util.ts)

Provides:
- isConventionalTitle, requireConventionalTitle, COMMIT_TITLE_RE
- COMMIT_MESSAGE_PROMPT, parseCommitMessage, commitMessageFallback, commitText, CommitMessage

Invariants:
- The body limits keep the message a safe single `git commit -m` argument

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/task/merge.ts`](merge.ts.md)
- [`src/task/ops.ts`](ops.ts.md)
- [`src/task/pipeline.ts`](pipeline.ts.md)
- [`src/task/state.ts`](state.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-tasks.ts`](../wave/wave-tasks.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`requireConventionalTitle`](#interface-requireConventionalTitle) | function | ×4 | ×4 | Refuses a wave or task title that is no conventional commit subject; `what` names it in the refusal. | `src/task/commitmsg.ts:32-34` |
| [`commitMessageFallback`](#interface-commitMessageFallback) | function | ×3 | ×3 | The message of a task whose title is used as it is: a conventional title, or the fallback of an invalid answer. | `src/task/commitmsg.ts:37-39` |
| [`isConventionalTitle`](#interface-isConventionalTitle) | function | ×3 | ×3 |  | `src/task/commitmsg.ts:27-29` |
| [`CommitMessage`](#interface-CommitMessage) | interface | ×2 | ×3 |  | `src/task/commitmsg.ts:21-25` |
| [`parseCommitMessage`](#interface-parseCommitMessage) | function | ×2 | ×2 | The coder's answer as a commit message, or null when it is not one: a title matching `COMMIT_TITLE_RE` of at most… | `src/task/commitmsg.ts:54-65` |
| [`COMMIT_MESSAGE_PROMPT`](#interface-COMMIT_MESSAGE_PROMPT) | constant | ×1 | ×1 | What the coder is asked for once the last round passed, when the task title is not a conventional commit title. | `src/task/commitmsg.ts:42-46` |
| [`commitText`](#interface-commitText) | function | ×1 | ×1 | The message as `git commit -m` takes it. | `src/task/commitmsg.ts:68-70` |
| [`COMMIT_BODY_MAX_CHARS`](#interface-COMMIT_BODY_MAX_CHARS) | constant | ×0 | ×0 | The longest commit body the coder may answer with: it goes to `git commit -m` as one argument. | `src/task/commitmsg.ts:16` |
| [`COMMIT_BODY_MAX_LINES`](#interface-COMMIT_BODY_MAX_LINES) | constant | ×0 | ×0 |  | `src/task/commitmsg.ts:17` |
| [`COMMIT_TITLE_MAX_CHARS`](#interface-COMMIT_TITLE_MAX_CHARS) | constant | ×0 | ×0 | The longest commit title the coder may answer with. | `src/task/commitmsg.ts:14` |
| [`COMMIT_TITLE_RE`](#interface-COMMIT_TITLE_RE) | constant | ×0 | ×0 | A conventional commit title. | `src/task/commitmsg.ts:12` |

<a id="interface-requireConventionalTitle"></a>

**`requireConventionalTitle`** · `src/task/commitmsg.ts:32-34` · function · ×4 files · ×4 uses

```ts
export function requireConventionalTitle(what: string, title: string): void
```

Refuses a wave or task title that is no conventional commit subject; `what` names it in the refusal.

<a id="interface-commitMessageFallback"></a>

**`commitMessageFallback`** · `src/task/commitmsg.ts:37-39` · function · ×3 files · ×3 uses

```ts
export function commitMessageFallback(taskTitle: string): CommitMessage
```

The message of a task whose title is used as it is: a conventional title, or the fallback of an invalid answer.

<a id="interface-isConventionalTitle"></a>

**`isConventionalTitle`** · `src/task/commitmsg.ts:27-29` · function · ×3 files · ×3 uses

```ts
export function isConventionalTitle(title: string): boolean
```

<a id="interface-CommitMessage"></a>

**`CommitMessage`** · `src/task/commitmsg.ts:21-25` · interface · ×2 files · ×3 uses

```ts
export interface CommitMessage
```

<a id="interface-parseCommitMessage"></a>

**`parseCommitMessage`** · `src/task/commitmsg.ts:54-65` · function · ×2 files · ×2 uses

```ts
export function parseCommitMessage(answer: string): CommitMessage | null
```

The coder's answer as a commit message, or null when it is not one: a title matching `COMMIT_TITLE_RE` of at most
`COMMIT_TITLE_MAX_CHARS` characters, a blank line, and one or more lines each starting with `- `, at most
`COMMIT_BODY_MAX_LINES` lines and `COMMIT_BODY_MAX_CHARS` characters, no control character but the newline. A
surrounding code fence is dropped.

<a id="interface-COMMIT_MESSAGE_PROMPT"></a>

**`COMMIT_MESSAGE_PROMPT`** · `src/task/commitmsg.ts:42-46` · constant · ×1 files · ×1 uses

```ts
export const COMMIT_MESSAGE_PROMPT
```

What the coder is asked for once the last round passed, when the task title is not a conventional commit title.

<a id="interface-commitText"></a>

**`commitText`** · `src/task/commitmsg.ts:68-70` · function · ×1 files · ×1 uses

```ts
export function commitText(message: CommitMessage): string
```

The message as `git commit -m` takes it.

<a id="interface-COMMIT_BODY_MAX_CHARS"></a>

**`COMMIT_BODY_MAX_CHARS`** · `src/task/commitmsg.ts:16` · constant · ×0 files · ×0 uses

```ts
export const COMMIT_BODY_MAX_CHARS
```

The longest commit body the coder may answer with: it goes to `git commit -m` as one argument.

<a id="interface-COMMIT_BODY_MAX_LINES"></a>

**`COMMIT_BODY_MAX_LINES`** · `src/task/commitmsg.ts:17` · constant · ×0 files · ×0 uses

```ts
export const COMMIT_BODY_MAX_LINES
```

<a id="interface-COMMIT_TITLE_MAX_CHARS"></a>

**`COMMIT_TITLE_MAX_CHARS`** · `src/task/commitmsg.ts:14` · constant · ×0 files · ×0 uses

```ts
export const COMMIT_TITLE_MAX_CHARS
```

The longest commit title the coder may answer with.

<a id="interface-COMMIT_TITLE_RE"></a>

**`COMMIT_TITLE_RE`** · `src/task/commitmsg.ts:12` · constant · ×0 files · ×0 uses

```ts
export const COMMIT_TITLE_RE
```

A conventional commit title.
