# `src/task/tasks.ts`

The factory's list of tasks outside any Pi session: one JSON record per task and the task lock.

`TaskRecord` files live at `<factoryHome>/tasks/<id>.json`, beside `<id>.log` (runner output), `<id>.lock` (pid lock held by whoever checks state then acts, handed to a spawned runner until it exits) and `<id>.inbox`. Provides read/write/list/remove of records, tag rules and the task lock.

Consumes:
- factoryHome (base/settings.ts)
- lockFile (base/lock.ts)
- writeAtomic/ifMissing/errorText (base/util.ts)

Provides:
- TaskRecord, ContractStamp, readTask, writeTask, listTasks, tasksById, sessionTask, removeTask, lockTask
- tasksDir, taskLogPath, taskLockPath, isTaskTag, tagInGroup, systemUser

Invariants:
- A task id is a uuid shape: it never holds a path separator (readTask refuses others)
- A tag is `/`-separated segments; a group is a prefix of segments (`a` holds `a/b`, not `ab`)
- listTasks skips files that are no valid record; oldest first
- removeTask leaves the branch and the session file

State:
- `<factoryHome>/tasks/<id>.json|.log|.lock`

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`scripts/waves-list-sample.ts`](../../scripts/waves-list-sample.ts.md)
- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/agents/scout-runner.ts`](../agents/scout-runner.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/factory-agent.ts`](../pi/factory-agent.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/scenarios/scenario-kit.ts`](../scenarios/scenario-kit.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/core-test-kit.ts`](core-test-kit.ts.md)
- [`src/task/launch.ts`](launch.ts.md)
- [`src/task/merge.ts`](merge.ts.md)
- [`src/task/ops.ts`](ops.ts.md)
- [`src/task/runner.ts`](runner.ts.md)
- [`src/task/task-steps.ts`](task-steps.ts.md)
- [`src/task/task-views.ts`](task-views.ts.md)
- [`src/task/thread-task.ts`](thread-task.ts.md)
- [`src/task/worktree-sync.ts`](worktree-sync.ts.md)
- [`src/views/brainstorm-answer.ts`](../views/brainstorm-answer.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/views/wave-answers.ts`](../views/wave-answers.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/release-promotion.ts`](../wave/release-promotion.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/scout-caller.ts`](../wave/scout-caller.ts.md)
- [`src/wave/wave-build.ts`](../wave/wave-build.ts.md)
- [`src/wave/wave-retry.ts`](../wave/wave-retry.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-task-start.ts`](../wave/wave-task-start.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/wave/wave-test-kit.ts`](../wave/wave-test-kit.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)
- [`src/wave/wave-wait.ts`](../wave/wave-wait.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`TaskRecord`](#interface-TaskRecord) | interface | ×19 | ×67 |  | `src/task/tasks.ts:14-50` |
| [`listTasks`](#interface-listTasks) | function | ×11 | ×15 | Every task, oldest first; only those of `repo` when given. Files that are no valid task record are skipped. | `src/task/tasks.ts:113-121` |
| [`tasksById`](#interface-tasksById) | function | ×11 | ×12 | Every task record by its id. | `src/task/tasks.ts:124-126` |
| [`readTask`](#interface-readTask) | function | ×8 | ×11 | The record in `&lt;id>.json`. Throws an `Error` naming the file when `id` is no task id or the file is invalid. | `src/task/tasks.ts:100-110` |
| [`writeTask`](#interface-writeTask) | function | ×4 | ×8 |  | `src/task/tasks.ts:95-97` |
| [`sessionTask`](#interface-sessionTask) | function | ×3 | ×7 | The record of the task whose Pi session is `sessionId`. | `src/task/tasks.ts:129-131` |
| [`tagInGroup`](#interface-tagInGroup) | function | ×3 | ×3 | Whether `tag` is `group` or lies under it: `a` holds `a/b`, not `ab`. | `src/task/tasks.ts:64-66` |
| [`ContractStamp`](#interface-ContractStamp) | type | ×2 | ×5 | A contract as a task saw it: the hash of the whole and of each fact (by its path in the store). | `src/task/tasks.ts:53` |
| [`lockTask`](#interface-lockTask) | function | ×2 | ×3 | Takes the task's lock for this process. Throws a `busy` FactoryError of one sentence while a live process holds it. | `src/task/tasks.ts:141-143` |
| [`taskLockPath`](#interface-taskLockPath) | function | ×2 | ×5 |  | `src/task/tasks.ts:91-93` |
| [`taskLogPath`](#interface-taskLogPath) | function | ×2 | ×3 | Where the detached runner of a task writes its stdout and stderr. | `src/task/tasks.ts:87-89` |
| [`tasksDir`](#interface-tasksDir) | function | ×2 | ×3 |  | `src/task/tasks.ts:78-80` |
| [`isTaskTag`](#interface-isTaskTag) | function | ×1 | ×1 |  | `src/task/tasks.ts:59-61` |
| [`removeTask`](#interface-removeTask) | function | ×1 | ×2 | Removes the record, its runner log and its lock. The branch and session file stay. | `src/task/tasks.ts:134-138` |
| [`systemUser`](#interface-systemUser) | function | ×1 | ×1 | The tag of a task started without one: the system user's name. | `src/task/tasks.ts:69-76` |

<a id="interface-TaskRecord"></a>

**`TaskRecord`** · `src/task/tasks.ts:14-50` · interface · ×19 files · ×67 uses

```ts
export interface TaskRecord
```

<a id="interface-listTasks"></a>

**`listTasks`** · `src/task/tasks.ts:113-121` · function · ×11 files · ×15 uses

```ts
export async function listTasks(repo?: string): Promise<TaskRecord[]>
```

Every task, oldest first; only those of `repo` when given. Files that are no valid task record are skipped.

<a id="interface-tasksById"></a>

**`tasksById`** · `src/task/tasks.ts:124-126` · function · ×11 files · ×12 uses

```ts
export async function tasksById(): Promise<Map<string, TaskRecord>>
```

Every task record by its id.

<a id="interface-readTask"></a>

**`readTask`** · `src/task/tasks.ts:100-110` · function · ×8 files · ×11 uses

```ts
export async function readTask(id: string): Promise<TaskRecord>
```

The record in `<id>.json`. Throws an `Error` naming the file when `id` is no task id or the file is invalid.

<a id="interface-writeTask"></a>

**`writeTask`** · `src/task/tasks.ts:95-97` · function · ×4 files · ×8 uses

```ts
export async function writeTask(record: TaskRecord): Promise<void>
```

<a id="interface-sessionTask"></a>

**`sessionTask`** · `src/task/tasks.ts:129-131` · function · ×3 files · ×7 uses

```ts
export async function sessionTask(sessionId: string): Promise<TaskRecord | undefined>
```

The record of the task whose Pi session is `sessionId`.

<a id="interface-tagInGroup"></a>

**`tagInGroup`** · `src/task/tasks.ts:64-66` · function · ×3 files · ×3 uses

```ts
export function tagInGroup(tag: string, group: string): boolean
```

Whether `tag` is `group` or lies under it: `a` holds `a/b`, not `ab`.

<a id="interface-ContractStamp"></a>

**`ContractStamp`** · `src/task/tasks.ts:53` · type · ×2 files · ×5 uses

```ts
export type ContractStamp
```

A contract as a task saw it: the hash of the whole and of each fact (by its path in the store).

<a id="interface-lockTask"></a>

**`lockTask`** · `src/task/tasks.ts:141-143` · function · ×2 files · ×3 uses

```ts
export async function lockTask(id: string): Promise<void>
```

Takes the task's lock for this process. Throws a `busy` FactoryError of one sentence while a live process holds it.

<a id="interface-taskLockPath"></a>

**`taskLockPath`** · `src/task/tasks.ts:91-93` · function · ×2 files · ×5 uses

```ts
export function taskLockPath(id: string): string
```

<a id="interface-taskLogPath"></a>

**`taskLogPath`** · `src/task/tasks.ts:87-89` · function · ×2 files · ×3 uses

```ts
export function taskLogPath(id: string): string
```

Where the detached runner of a task writes its stdout and stderr.

<a id="interface-tasksDir"></a>

**`tasksDir`** · `src/task/tasks.ts:78-80` · function · ×2 files · ×3 uses

```ts
export function tasksDir(): string
```

<a id="interface-isTaskTag"></a>

**`isTaskTag`** · `src/task/tasks.ts:59-61` · function · ×1 files · ×1 uses

```ts
export function isTaskTag(tag: string): boolean
```

<a id="interface-removeTask"></a>

**`removeTask`** · `src/task/tasks.ts:134-138` · function · ×1 files · ×2 uses

```ts
export async function removeTask(id: string): Promise<void>
```

Removes the record, its runner log and its lock. The branch and session file stay.

<a id="interface-systemUser"></a>

**`systemUser`** · `src/task/tasks.ts:69-76` · function · ×1 files · ×1 uses

```ts
export function systemUser(): string
```

The tag of a task started without one: the system user's name.
