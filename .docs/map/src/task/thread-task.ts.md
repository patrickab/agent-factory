# `src/task/thread-task.ts`

A task's coder or documenter as a t3 thread (contract thread-coders): the task flow the factory Pi extension runs for a…

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](../agents/context-launcher.ts.md)
- [`src/agents/prompts.ts`](../agents/prompts.ts.md)
- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/agents/thread-transcript.ts`](../agents/thread-transcript.ts.md)
- [`src/agents/tool-server.ts`](../agents/tool-server.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/session-move.ts`](../base/session-move.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/task/launch.ts`](launch.ts.md)
- [`src/task/ops.ts`](ops.ts.md)
- [`src/task/output-limits.ts`](output-limits.ts.md)
- [`src/task/session-inbox.ts`](session-inbox.ts.md)
- [`src/task/state.ts`](state.ts.md)
- [`src/task/tasks.ts`](tasks.ts.md)
- [`src/task/tool-outbox.ts`](tool-outbox.ts.md)
- [`src/task/worktree-sync.ts`](worktree-sync.ts.md)

## Imported by

- [`src/task/runner.ts`](runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`LEAVES_REST`](#interface-LEAVES_REST) | constant | ×1 | ×1 | The commands that start from a resting state and must leave it before the runner may end. | `src/task/thread-task.ts:75` |
| [`runThreadTask`](#interface-runThreadTask) | function | ×1 | ×1 | Runs `command` (a `/factory` verb or a message for the coder) on the task's thread until the task rests after it left… | `src/task/thread-task.ts:112-144` |
| [`ThreadTaskInput`](#interface-ThreadTaskInput) | interface | ×0 | ×0 |  | `src/task/thread-task.ts:82-106` |

<a id="interface-LEAVES_REST"></a>

**`LEAVES_REST`** · `src/task/thread-task.ts:75` · constant · ×1 files · ×1 uses

```ts
export const LEAVES_REST
```

The commands that start from a resting state and must leave it before the runner may end.

<a id="interface-runThreadTask"></a>

**`runThreadTask`** · `src/task/thread-task.ts:112-144` · function · ×1 files · ×1 uses

```ts
export async function runThreadTask(input: ThreadTaskInput, command: string): Promise<number>
```

Runs `command` (a `/factory` verb or a message for the coder) on the task's thread until the task rests after it
left its rest, sending the inbox's lines meanwhile; resolves with the runner's exit code.

<a id="interface-ThreadTaskInput"></a>

**`ThreadTaskInput`** · `src/task/thread-task.ts:82-106` · interface · ×0 files · ×0 uses

```ts
export interface ThreadTaskInput
```
