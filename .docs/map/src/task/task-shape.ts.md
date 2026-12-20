# `src/task/task-shape.ts`

Shape of a wave task's body (one text or change/contracts/tests): types, validator, test-file reader and markdown.

A body is either a `request` text or structured `change`, `contracts`, `tests`. `checkTaskBody` is the one validator (request xor change; tests required with change, `[]` for none; contracts/tests absent with request), `testFiles` the one reader of named test files, `taskMarkdown` the only code turning a stored body into text, `TASK_BODY_PROPERTIES` the pi-schema properties every writer shares. No I/O.

Consumes:
- @earendil-works/pi-schema builders
- FactoryError, isRecord (base/util.ts)

Provides:
- checkTaskBody, taskMarkdown, testFiles, TASK_BODY_PROPERTIES
- TEST_KINDS (acceptance, lasting, ui), TaskBody, TextBody, StructuredBody, TaskTest, ContractRef

Invariants:
- TEST_KINDS is the one home of the test kinds
- acceptance tests are removed before the merge; lasting tests stay
- a ui test is a check the reviewer runs in the preview (file = the view's source file): testFiles never returns it, by default or for any kinds asked, so nothing is committed or removed for it
- a ui test reaches the reviewer through taskMarkdown like every test

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/views/wave-answers.ts`](../views/wave-answers.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-review.ts`](../wave/wave-review.ts.md)
- [`src/wave/wave-task-start.ts`](../wave/wave-task-start.ts.md)
- [`src/wave/wave-tasks.ts`](../wave/wave-tasks.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`taskMarkdown`](#interface-taskMarkdown) | function | ×4 | ×6 | The task's text as markdown: what its coder, its reviewer and every view read. | `src/task/task-shape.ts:106-116` |
| [`StructuredBody`](#interface-StructuredBody) | type | ×2 | ×2 | A task as fields, as stored: every list present. | `src/task/task-shape.ts:23-27` |
| [`TASK_BODY_PROPERTIES`](#interface-TASK_BODY_PROPERTIES) | constant | ×2 | ×2 | pi-schema properties of a task's body, shared by every action and tool that writes a task. | `src/task/task-shape.ts:121-140` |
| [`checkTaskBody`](#interface-checkTaskBody) | function | ×2 | ×2 | The body of `raw` checked and normalised; `where` starts every error (e.g. "tasks[0]"). | `src/task/task-shape.ts:77-94` |
| [`testFiles`](#interface-testFiles) | function | ×2 | ×2 | The repository paths of the test files `task` names under `kinds`, each once; none for a text task or a `ui` test. | `src/task/task-shape.ts:34-39` |
| [`ContractRef`](#interface-ContractRef) | type | ×1 | ×2 | What the task builds against: a contract of the plan, or one fact of it. | `src/task/task-shape.ts:19` |
| [`TaskBody`](#interface-TaskBody) | type | ×1 | ×2 |  | `src/task/task-shape.ts:28` |
| [`TextBody`](#interface-TextBody) | type | ×1 | ×1 | A task as one text: the supervisor's, the reviewer's fix, the factory's own (conflict, minors). | `src/task/task-shape.ts:21` |
| [`TEST_KINDS`](#interface-TEST_KINDS) | constant | ×0 | ×0 |  | `src/task/task-shape.ts:14` |
| [`TaskTest`](#interface-TaskTest) | type | ×0 | ×0 | One test the task asks for. | `src/task/task-shape.ts:17` |
| [`TestKind`](#interface-TestKind) | type | ×0 | ×0 |  | `src/task/task-shape.ts:15` |

<a id="interface-taskMarkdown"></a>

**`taskMarkdown`** · `src/task/task-shape.ts:106-116` · function · ×4 files · ×6 uses

```ts
export function taskMarkdown(task: TaskBody & { files?: readonly string[] }): string
```

The task's text as markdown: what its coder, its reviewer and every view read.

<a id="interface-StructuredBody"></a>

**`StructuredBody`** · `src/task/task-shape.ts:23-27` · type · ×2 files · ×2 uses

```ts
export type StructuredBody
```

A task as fields, as stored: every list present.

<a id="interface-TASK_BODY_PROPERTIES"></a>

**`TASK_BODY_PROPERTIES`** · `src/task/task-shape.ts:121-140` · constant · ×2 files · ×2 uses

```ts
export const TASK_BODY_PROPERTIES
```

pi-schema properties of a task's body, shared by every action and tool that writes a task.

<a id="interface-checkTaskBody"></a>

**`checkTaskBody`** · `src/task/task-shape.ts:77-94` · function · ×2 files · ×2 uses

```ts
export function checkTaskBody(raw: Record<string, unknown>, where: string): TaskBody
```

The body of `raw` checked and normalised; `where` starts every error (e.g. "tasks[0]").

<a id="interface-testFiles"></a>

**`testFiles`** · `src/task/task-shape.ts:34-39` · function · ×2 files · ×2 uses

```ts
export function testFiles(task: TaskBody, kinds: readonly TestKind[] = FILE_TEST_KINDS): string[]
```

The repository paths of the test files `task` names under `kinds`, each once; none for a text task or a `ui` test.

<a id="interface-ContractRef"></a>

**`ContractRef`** · `src/task/task-shape.ts:19` · type · ×1 files · ×2 uses

```ts
export type ContractRef
```

What the task builds against: a contract of the plan, or one fact of it.

<a id="interface-TaskBody"></a>

**`TaskBody`** · `src/task/task-shape.ts:28` · type · ×1 files · ×2 uses

```ts
export type TaskBody
```

<a id="interface-TextBody"></a>

**`TextBody`** · `src/task/task-shape.ts:21` · type · ×1 files · ×1 uses

```ts
export type TextBody
```

A task as one text: the supervisor's, the reviewer's fix, the factory's own (conflict, minors).

<a id="interface-TEST_KINDS"></a>

**`TEST_KINDS`** · `src/task/task-shape.ts:14` · constant · ×0 files · ×0 uses

```ts
export const TEST_KINDS
```

<a id="interface-TaskTest"></a>

**`TaskTest`** · `src/task/task-shape.ts:17` · type · ×0 files · ×0 uses

```ts
export type TaskTest
```

One test the task asks for.

<a id="interface-TestKind"></a>

**`TestKind`** · `src/task/task-shape.ts:15` · type · ×0 files · ×0 uses

```ts
export type TestKind
```
