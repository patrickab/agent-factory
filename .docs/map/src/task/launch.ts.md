# `src/task/launch.ts`

Starts a task (branch, record, detached runner) and delivers messages to its session; removes tasks through git only.

`launchTask` resolves settings and the coder tier, creates the task branch, locks the task, starts the runner with `/factory start <payload>`, writes the TaskRecord and waits until the runner wrote a state (any failure or abort undoes the earlier steps via git). `sendCommand` starts a runner (`runner.ts`) that takes over the task lock; `messageTask` delivers a coder message through a live runner's inbox or a new runner. Also worktree creation, stack commits, unmerged-work counting, `deleteTask`, `liveRunners/stopRunners`, `coderFirstMessage`.

Consumes:
- settings (base/settings.ts), git helpers, lock/startRunner (base/lock.ts)
- tasks.ts record store and task lock
- session-inbox.ts (inbox offsets, factory states)
- agents/context-launcher compose and context-map
- pool/pi-slots lookPiSlots (waiting for a pi-slot)

Provides:
- launchTask, LaunchInput, sendCommand, messageTask, taskInboxPath
- liveRunners, stopRunners, requireRunnerStarted, deleteTask, unmergedWork, localBranchExists, requireTarget
- createWorktree, stackCommit, STACK_SUBJECT, coderFirstMessage, TASK_WAVE_ENV
- TASK_ID_VALUE ("FACTORY_TASK_ID"): the coder thread record value holding the task id, read by coder tools via readTask
- MERGING_REFUSAL, DONE_REFUSAL, refusesDone

Invariants:
- The task record is written only once its runner holds the task lock: a record without state and runner reads interrupted
- A task outside a wave always runs in the fast lane
- Every task's start settings carry maxRounds, outputReportTokens and outputStopTokens from the resolved settings
- deleteTask removes only the task's own branch
- A message line already appended to the inbox is never refused; it goes with the next runner
- A done task of a wave takes no message; outside a wave it runs again
- While a task merges no inbox line is sent

Facts:
- DECISION GATE: coder tier chosen here from settings (`taskCoderTier` outside a wave, `roleTier` inside)
- RUNNER_PATH uses import.meta.dirname, not Bun's import.meta.dir, which is wrong inside Pi
- A start waits up to 15 s for the runner's first state

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/agents/context-launcher.ts`](../agents/context-launcher.ts.md)
- [`src/agents/context-map.ts`](../agents/context-map.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/session-inbox.ts`](session-inbox.ts.md)
- [`src/task/state.ts`](state.ts.md)
- [`src/task/tasks.ts`](tasks.ts.md)

## Imported by

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/agent-values.ts`](../pi/agent-values.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/scenarios/scenario-kit.ts`](../scenarios/scenario-kit.ts.md)
- [`src/task/core-test-kit.ts`](core-test-kit.ts.md)
- [`src/task/merge.ts`](merge.ts.md)
- [`src/task/ops.ts`](ops.ts.md)
- [`src/task/runner.ts`](runner.ts.md)
- [`src/task/task-steps.ts`](task-steps.ts.md)
- [`src/task/task-views.ts`](task-views.ts.md)
- [`src/task/thread-task.ts`](thread-task.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/release-promotion.ts`](../wave/release-promotion.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/wave-cancel.ts`](../wave/wave-cancel.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-message.ts`](../wave/wave-message.ts.md)
- [`src/wave/wave-proof-gate.ts`](../wave/wave-proof-gate.ts.md)
- [`src/wave/wave-queue.ts`](../wave/wave-queue.ts.md)
- [`src/wave/wave-remove.ts`](../wave/wave-remove.ts.md)
- [`src/wave/wave-retry.ts`](../wave/wave-retry.ts.md)
- [`src/wave/wave-task-start.ts`](../wave/wave-task-start.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/wave/wave-test-kit.ts`](../wave/wave-test-kit.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)
- [`src/workspace/workspaces.ts`](../workspace/workspaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`RunnerEnv`](../base/spawn.ts.md#interface-RunnerEnv) | re-export | ×14 | ×30 | from src/base/spawn.ts | `src/task/launch.ts:39` |
| [`liveRunners`](#interface-liveRunners) | function | ×6 | ×6 | The task's live runner: the holder of its lock (`lockRunner`), named by the task's session id; as a list. | `src/task/launch.ts:383-386` |
| [`localBranchExists`](#interface-localBranchExists) | function | ×5 | ×5 |  | `src/task/launch.ts:41-44` |
| [`messageTask`](#interface-messageTask) | function | ×5 | ×5 | A message for the task's coder. A live runner holds the task: one line in its inbox, which it sends to Pi as a… | `src/task/launch.ts:317-375` |
| [`requireTarget`](#interface-requireTarget) | function | ×4 | ×4 | Refuses a `branch` that does not exist in `repo` or holds no committed `factory.yaml`. | `src/task/launch.ts:47-52` |
| [`stopRunners`](#interface-stopRunners) | function | ×4 | ×4 | Ends the task's runners (SIGTERM: the runner aborts its run and frees its pi-slot). | `src/task/launch.ts:389-391` |
| [`DONE_REFUSAL`](#interface-DONE_REFUSAL) | constant | ×3 | ×3 | A done task of a wave takes no message: more work for the wave is `waves.add`; a cancelled one keeps what it did. | `src/task/launch.ts:302` |
| [`deleteTask`](#interface-deleteTask) | function | ×3 | ×3 | Removes the task's own branch (through git), its record, its runner log, its lock and its inbox. The session file stays. | `src/task/launch.ts:419-426` |
| [`refusesDone`](#interface-refusesDone) | constant | ×3 | ×3 | The one rule for a message to a done task, sent by an action or typed into its session: refused in a wave, else it runs… | `src/task/launch.ts:304` |
| [`MERGING_REFUSAL`](#interface-MERGING_REFUSAL) | constant | ×2 | ×2 |  | `src/task/launch.ts:300` |
| [`TASK_ID_VALUE`](#interface-TASK_ID_VALUE) | constant | ×2 | ×2 | The thread record value naming a coder thread's task id: its tools find their task by `readTask(value)`. | `src/task/launch.ts:30` |
| [`TASK_WAVE_ENV`](#interface-TASK_WAVE_ENV) | constant | ×2 | ×2 | The env var naming a wave task's wave to its runner, which pokes that wave when it ends with the task at rest. | `src/task/launch.ts:28` |
| [`launchTask`](#interface-launchTask) | function | ×2 | ×2 |  | `src/task/launch.ts:178-252` |
| [`sendCommand`](#interface-sendCommand) | function | ×2 | ×2 | Starts `bun runner.ts` for `message` (`startRunner`), output appended to the task's log, with `env` (default… | `src/task/launch.ts:280-293` |
| [`stackCommit`](#interface-stackCommit) | function | ×2 | ×2 | One commit on the tip of `branch` holding every reviewed change (`base` commit -> `tree`) merged in, in order, each by… | `src/task/launch.ts:122-131` |
| [`LaunchInput`](#interface-LaunchInput) | interface | ×1 | ×1 |  | `src/task/launch.ts:133-176` |
| [`STACK_SUBJECT`](#interface-STACK_SUBJECT) | constant | ×1 | ×1 | Start of every stack commit's subject. | `src/task/launch.ts:116` |
| [`UnmergedWork`](#interface-UnmergedWork) | interface | ×1 | ×1 | What removing the task would drop: commits on its branch that `target` lacks. | `src/task/launch.ts:394-396` |
| [`coderFirstMessage`](#interface-coderFirstMessage) | function | ×1 | ×1 | The coder's first message (`context-launcher.ts`): the map of the task's files, its contracts, the request under `##… | `src/task/launch.ts:109-113` |
| [`createWorktree`](#interface-createWorktree) | function | ×1 | ×1 | The new worktree's path. A failure removes what the attempt left (a worktree on `name`, the branch `name`). | `src/task/launch.ts:86-103` |
| [`requireRunnerStarted`](#interface-requireRunnerStarted) | function | ×1 | ×2 | After a command that starts the task's runner: waits until the session has more than `statesBefore` `factory-state`… | `src/task/launch.ts:259-272` |
| [`unmergedWork`](#interface-unmergedWork) | function | ×1 | ×1 | The task's unmerged work. Without a `target` (the task never recorded one) its commits are those no other local branch… | `src/task/launch.ts:402-413` |
| [`taskInboxPath`](#interface-taskInboxPath) | function | ×0 | ×0 | The messages for a task's live runner, one JSON `{"text"}` per line; the runner stores how far it sent them in… | `src/task/launch.ts:296-298` |

<a id="interface-RunnerEnv"></a>

**`RunnerEnv`** · `src/task/launch.ts:39` · re-export · ×14 files · ×30 uses

Defined in [`src/base/spawn.ts`](../base/spawn.ts.md#interface-RunnerEnv)

<a id="interface-liveRunners"></a>

**`liveRunners`** · `src/task/launch.ts:383-386` · function · ×6 files · ×6 uses

```ts
export async function liveRunners(record: Pick<TaskRecord, "id" | "sessionId">): Promise<number[]>
```

The task's live runner: the holder of its lock (`lockRunner`), named by the task's session id; as a list.

<a id="interface-localBranchExists"></a>

**`localBranchExists`** · `src/task/launch.ts:41-44` · function · ×5 files · ×5 uses

```ts
export async function localBranchExists(repo: string, branch: string): Promise<boolean>
```

<a id="interface-messageTask"></a>

**`messageTask`** · `src/task/launch.ts:317-375` · function · ×5 files · ×5 uses

```ts
export async function messageTask(record: TaskRecord, text: string, env?: RunnerEnv): Promise<void>
```

A message for the task's coder. A live runner holds the task: one line in its inbox, which it sends to Pi as a
follow-up. A runner that closed its run before the line came ends without sending it, so this waits until the
line is sent or the runner is gone, and then delivers it itself. With no runner (at rest, interrupted, or ended with
lines unsent): takes the task lock and starts a runner with `env` and the first unsent inbox line as its prompt, else
`text`, the lock handed to it; that runner sends the lines after it. While the task merges the runner sends nothing but
keeps Pi open for a line it holds, so a line already in the inbox is left there and the call returns. Refuses
(`refused`, one sentence) while the task merges (line not yet appended), before it has a state, or when it is final
(a line appended meanwhile is taken back), a `busy` FactoryError while another holds its lock; a line already
appended is never refused, it goes with the next runner. A done task outside a wave is not final here: it runs again.

<a id="interface-requireTarget"></a>

**`requireTarget`** · `src/task/launch.ts:47-52` · function · ×4 files · ×4 uses

```ts
export async function requireTarget(repo: string, branch: string): Promise<void>
```

Refuses a `branch` that does not exist in `repo` or holds no committed `factory.yaml`.

<a id="interface-stopRunners"></a>

**`stopRunners`** · `src/task/launch.ts:389-391` · function · ×4 files · ×4 uses

```ts
export function stopRunners(record: Pick<TaskRecord, "id" | "sessionId">): Promise<void>
```

Ends the task's runners (SIGTERM: the runner aborts its run and frees its pi-slot).

<a id="interface-DONE_REFUSAL"></a>

**`DONE_REFUSAL`** · `src/task/launch.ts:302` · constant · ×3 files · ×3 uses

```ts
export const DONE_REFUSAL
```

A done task of a wave takes no message: more work for the wave is `waves.add`; a cancelled one keeps what it did.

<a id="interface-deleteTask"></a>

**`deleteTask`** · `src/task/launch.ts:419-426` · function · ×3 files · ×3 uses

```ts
export async function deleteTask(record: TaskRecord): Promise<void>
```

Removes the task's own branch (through git), its record,
its runner log, its lock and its inbox. The session file stays.

<a id="interface-refusesDone"></a>

**`refusesDone`** · `src/task/launch.ts:304` · constant · ×3 files · ×3 uses

```ts
export const refusesDone
```

The one rule for a message to a done task, sent by an action or typed into its session: refused in a wave, else it runs again.

<a id="interface-MERGING_REFUSAL"></a>

**`MERGING_REFUSAL`** · `src/task/launch.ts:300` · constant · ×2 files · ×2 uses

```ts
export const MERGING_REFUSAL
```

<a id="interface-TASK_ID_VALUE"></a>

**`TASK_ID_VALUE`** · `src/task/launch.ts:30` · constant · ×2 files · ×2 uses

```ts
export const TASK_ID_VALUE
```

The thread record value naming a coder thread's task id: its tools find their task by `readTask(value)`.

<a id="interface-TASK_WAVE_ENV"></a>

**`TASK_WAVE_ENV`** · `src/task/launch.ts:28` · constant · ×2 files · ×2 uses

```ts
export const TASK_WAVE_ENV
```

The env var naming a wave task's wave to its runner, which pokes that wave when it ends with the task at rest.

<a id="interface-launchTask"></a>

**`launchTask`** · `src/task/launch.ts:178-252` · function · ×2 files · ×2 uses

```ts
export async function launchTask(input: LaunchInput): Promise<TaskRecord>
```

<a id="interface-sendCommand"></a>

**`sendCommand`** · `src/task/launch.ts:280-293` · function · ×2 files · ×2 uses

```ts
export async function sendCommand(record: TaskRecord, message: string, env: RunnerEnv = process.env): Promise<void>
```

Starts `bun runner.ts` for `message` (`startRunner`), output appended to the task's log, with `env` (default
`process.env`) plus the lock path, the task's wave (`TASK_WAVE_ENV`, which the runner pokes when it ends with the
task at rest). The caller holds the task lock
(`lockTask`): it passes to the runner, which removes it when it exits.

<a id="interface-stackCommit"></a>

**`stackCommit`** · `src/task/launch.ts:122-131` · function · ×2 files · ×2 uses

```ts
export async function stackCommit(exec: Exec, repo: string, branch: string, changes: readonly { base: string; tree: string }[]): Promise<string | null>
```

One commit on the tip of `branch` holding every reviewed change (`base` commit -> `tree`) merged in, in order, each
by a three-way merge from its `base`; null at the first conflict. Touches no worktree and no ref.

<a id="interface-LaunchInput"></a>

**`LaunchInput`** · `src/task/launch.ts:133-176` · interface · ×1 files · ×1 uses

```ts
export interface LaunchInput
```

<a id="interface-STACK_SUBJECT"></a>

**`STACK_SUBJECT`** · `src/task/launch.ts:116` · constant · ×1 files · ×1 uses

```ts
export const STACK_SUBJECT
```

Start of every stack commit's subject.

<a id="interface-UnmergedWork"></a>

**`UnmergedWork`** · `src/task/launch.ts:394-396` · interface · ×1 files · ×1 uses

```ts
export interface UnmergedWork
```

What removing the task would drop: commits on its branch that `target` lacks.

<a id="interface-coderFirstMessage"></a>

**`coderFirstMessage`** · `src/task/launch.ts:109-113` · function · ×1 files · ×1 uses

```ts
export async function coderFirstMessage(payload: StartPayload, cwd: string): Promise<{ text: string; parts: ContextPartRecord[]; delivered: DeliveredOverview[] }>
```

The coder's first message (`context-launcher.ts`): the map of the task's files, its contracts, the request under
`## Your task`, and the overviews it delivered. Built in the coder's session, so the map never goes into the task record.

<a id="interface-createWorktree"></a>

**`createWorktree`** · `src/task/launch.ts:86-103` · function · ×1 files · ×1 uses

```ts
export async function createWorktree(exec: Exec, repo: string, name: string, base: string): Promise<string>
```

The new worktree's path. A failure removes what the attempt left (a worktree on `name`, the branch `name`).

<a id="interface-requireRunnerStarted"></a>

**`requireRunnerStarted`** · `src/task/launch.ts:259-272` · function · ×1 files · ×2 uses

```ts
export async function requireRunnerStarted(record: TaskRecord, statesBefore: number, signal?: AbortSignal): Promise<void>
```

After a command that starts the task's runner: waits until the session has more than `statesBefore` `factory-state`
entries (the runner runs) or the runner ended without one (`failed`, naming the last line of its log). A runner still
alive after `RUNNER_START_WAIT_MS` or waiting for a pi-slot counts as started; `signal` ends the wait.

<a id="interface-unmergedWork"></a>

**`unmergedWork`** · `src/task/launch.ts:402-413` · function · ×1 files · ×1 uses

```ts
export async function unmergedWork(record: TaskRecord, target: string | undefined): Promise<UnmergedWork>
```

The task's unmerged work. Without a `target` (the task never recorded one) its commits are those no other local
branch has.

<a id="interface-taskInboxPath"></a>

**`taskInboxPath`** · `src/task/launch.ts:296-298` · function · ×0 files · ×0 uses

```ts
export function taskInboxPath(id: string): string
```

The messages for a task's live runner, one JSON `{"text"}` per line; the runner stores how far it sent them in `<inbox>.read`.
