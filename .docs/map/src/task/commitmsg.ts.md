# `src/task/commitmsg.ts`

Pure commit-message rules: conventional title check, the format asked of a model, answer parser and git text.

A conventional-commit task title is the merge commit message as is. Otherwise the coder is asked once the last round passed (`COMMIT_MESSAGE_PROMPT`); the committer role is asked the same format (`COMMIT_MESSAGE_FORMAT`) for a change no coder made. `parseCommitMessage` accepts only a conventional title (≤72 chars), blank line and `- ` bullet body (≤50 lines, ≤4096 chars, no control chars but newline), dropping a surrounding code fence; an invalid answer falls back (`commitMessageFallback`). No Pi, git or I/O.

Consumes:
- FactoryError (base/util.ts)

Provides:
- isConventionalTitle, requireConventionalTitle, COMMIT_TITLE_RE
- COMMIT_MESSAGE_FORMAT (the bullet lines of the format), COMMIT_MESSAGE_PROMPT (the coder's ask built from it)
- parseCommitMessage, commitMessageFallback, commitText, CommitMessage

Invariants:
- The body limits keep the message a safe single `git commit -m` argument
- COMMIT_MESSAGE_FORMAT must describe exactly what parseCommitMessage accepts

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/task/commit-writer.ts`](commit-writer.ts.md)
- [`src/task/merge.ts`](merge.ts.md)
- [`src/task/ops.ts`](ops.ts.md)
- [`src/task/pipeline.ts`](pipeline.ts.md)
- [`src/task/state.ts`](state.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-tasks.ts`](../wave/wave-tasks.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`CommitMessage`](#interface-CommitMessage) | interface | ×4 | ×5 |  | `src/task/commitmsg.ts:23-27` |
| [`commitMessageFallback`](#interface-commitMessageFallback) | function | ×4 | ×5 | The message of a task whose title is used as it is: a conventional title, or the fallback of an invalid answer. | `src/task/commitmsg.ts:39-41` |
| [`requireConventionalTitle`](#interface-requireConventionalTitle) | function | ×4 | ×4 | Refuses a wave or task title that is no conventional commit subject; `what` names it in the refusal. | `src/task/commitmsg.ts:34-36` |
| [`parseCommitMessage`](#interface-parseCommitMessage) | function | ×3 | ×3 | The coder's answer as a commit message, or null when it is not one: a title matching `COMMIT_TITLE_RE` of at most… | `src/task/commitmsg.ts:58-69` |
| [`isConventionalTitle`](#interface-isConventionalTitle) | function | ×2 | ×3 |  | `src/task/commitmsg.ts:29-31` |
| [`COMMIT_MESSAGE_FORMAT`](#interface-COMMIT_MESSAGE_FORMAT) | constant | ×1 | ×1 | The message format `parseCommitMessage` reads, as a model is asked for it: the coder and the committer role. | `src/task/commitmsg.ts:44-47` |
| [`COMMIT_MESSAGE_PROMPT`](#interface-COMMIT_MESSAGE_PROMPT) | constant | ×1 | ×1 | What the coder is asked for once the last round passed, when the task title is not a conventional commit title. | `src/task/commitmsg.ts:50` |
| [`commitText`](#interface-commitText) | function | ×1 | ×1 | The message as `git commit -m` takes it. | `src/task/commitmsg.ts:72-74` |
| [`COMMIT_BODY_MAX_CHARS`](#interface-COMMIT_BODY_MAX_CHARS) | constant | ×0 | ×0 | The longest commit body the coder may answer with: it goes to `git commit -m` as one argument. | `src/task/commitmsg.ts:18` |
| [`COMMIT_BODY_MAX_LINES`](#interface-COMMIT_BODY_MAX_LINES) | constant | ×0 | ×0 |  | `src/task/commitmsg.ts:19` |
| [`COMMIT_TITLE_MAX_CHARS`](#interface-COMMIT_TITLE_MAX_CHARS) | constant | ×0 | ×0 | The longest commit title the coder may answer with. | `src/task/commitmsg.ts:16` |
| [`COMMIT_TITLE_RE`](#interface-COMMIT_TITLE_RE) | constant | ×0 | ×0 | A conventional commit title. | `src/task/commitmsg.ts:14` |

<a id="interface-CommitMessage"></a>

**`CommitMessage`** · `src/task/commitmsg.ts:23-27` · interface · ×4 files · ×5 uses

```ts
export interface CommitMessage
```

<a id="interface-commitMessageFallback"></a>

**`commitMessageFallback`** · `src/task/commitmsg.ts:39-41` · function · ×4 files · ×5 uses

```ts
export function commitMessageFallback(taskTitle: string): CommitMessage
```

The message of a task whose title is used as it is: a conventional title, or the fallback of an invalid answer.

<a id="interface-requireConventionalTitle"></a>

**`requireConventionalTitle`** · `src/task/commitmsg.ts:34-36` · function · ×4 files · ×4 uses

```ts
export function requireConventionalTitle(what: string, title: string): void
```

Refuses a wave or task title that is no conventional commit subject; `what` names it in the refusal.

<a id="interface-parseCommitMessage"></a>

**`parseCommitMessage`** · `src/task/commitmsg.ts:58-69` · function · ×3 files · ×3 uses

```ts
export function parseCommitMessage(answer: string): CommitMessage | null
```

The coder's answer as a commit message, or null when it is not one: a title matching `COMMIT_TITLE_RE` of at most
`COMMIT_TITLE_MAX_CHARS` characters, a blank line, and one or more lines each starting with `- `, at most
`COMMIT_BODY_MAX_LINES` lines and `COMMIT_BODY_MAX_CHARS` characters, no control character but the newline. A
surrounding code fence is dropped.

<a id="interface-isConventionalTitle"></a>

**`isConventionalTitle`** · `src/task/commitmsg.ts:29-31` · function · ×2 files · ×3 uses

```ts
export function isConventionalTitle(title: string): boolean
```

<a id="interface-COMMIT_MESSAGE_FORMAT"></a>

**`COMMIT_MESSAGE_FORMAT`** · `src/task/commitmsg.ts:44-47` · constant · ×1 files · ×1 uses

```ts
export const COMMIT_MESSAGE_FORMAT
```

The message format `parseCommitMessage` reads, as a model is asked for it: the coder and the committer role.

<a id="interface-COMMIT_MESSAGE_PROMPT"></a>

**`COMMIT_MESSAGE_PROMPT`** · `src/task/commitmsg.ts:50` · constant · ×1 files · ×1 uses

```ts
export const COMMIT_MESSAGE_PROMPT
```

What the coder is asked for once the last round passed, when the task title is not a conventional commit title.

<a id="interface-commitText"></a>

**`commitText`** · `src/task/commitmsg.ts:72-74` · function · ×1 files · ×1 uses

```ts
export function commitText(message: CommitMessage): string
```

The message as `git commit -m` takes it.

<a id="interface-COMMIT_BODY_MAX_CHARS"></a>

**`COMMIT_BODY_MAX_CHARS`** · `src/task/commitmsg.ts:18` · constant · ×0 files · ×0 uses

```ts
export const COMMIT_BODY_MAX_CHARS
```

The longest commit body the coder may answer with: it goes to `git commit -m` as one argument.

<a id="interface-COMMIT_BODY_MAX_LINES"></a>

**`COMMIT_BODY_MAX_LINES`** · `src/task/commitmsg.ts:19` · constant · ×0 files · ×0 uses

```ts
export const COMMIT_BODY_MAX_LINES
```

<a id="interface-COMMIT_TITLE_MAX_CHARS"></a>

**`COMMIT_TITLE_MAX_CHARS`** · `src/task/commitmsg.ts:16` · constant · ×0 files · ×0 uses

```ts
export const COMMIT_TITLE_MAX_CHARS
```

The longest commit title the coder may answer with.

<a id="interface-COMMIT_TITLE_RE"></a>

**`COMMIT_TITLE_RE`** · `src/task/commitmsg.ts:14` · constant · ×0 files · ×0 uses

```ts
export const COMMIT_TITLE_RE
```

A conventional commit title.
