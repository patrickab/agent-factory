# `src/task/tool-outbox.ts`

A thread coder's tool outbox: what its tools (`pi/agent-tools.ts`, in the tool server's process) hand to the task…

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/session-inbox.ts`](session-inbox.ts.md)
- [`src/task/state.ts`](state.ts.md)

## Imported by

- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/task/thread-task.ts`](thread-task.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`appendOutbox`](#interface-appendOutbox) | function | ×1 | ×3 |  | `src/task/tool-outbox.ts:21-24` |
| [`drainOutbox`](#interface-drainOutbox) | function | ×1 | ×1 | The lines appended since the last drain, oldest first; each line is answered once. | `src/task/tool-outbox.ts:27-36` |
| [`OutboxLine`](#interface-OutboxLine) | type | ×0 | ×0 | `question`: the rendered text, as Pi's `factory_ask_supervisor` records it; `ask`: the structured ask, if any. | `src/task/tool-outbox.ts:17` |

<a id="interface-appendOutbox"></a>

**`appendOutbox`** · `src/task/tool-outbox.ts:21-24` · function · ×1 files · ×3 uses

```ts
export async function appendOutbox(session: AgentSession, line: OutboxLine): Promise<void>
```

<a id="interface-drainOutbox"></a>

**`drainOutbox`** · `src/task/tool-outbox.ts:27-36` · function · ×1 files · ×1 uses

```ts
export async function drainOutbox(session: AgentSession): Promise<OutboxLine[]>
```

The lines appended since the last drain, oldest first; each line is answered once.

<a id="interface-OutboxLine"></a>

**`OutboxLine`** · `src/task/tool-outbox.ts:17` · type · ×0 files · ×0 uses

```ts
export type OutboxLine
```

`question`: the rendered text, as Pi's `factory_ask_supervisor` records it; `ask`: the structured ask, if any.
