# `src/agents/thread-transcript.ts`

A t3 thread's transcript in Pi's shapes, so every reader of Pi messages, entries and usage reads a thread as a Pi…

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/agent-contexts.ts`](agent-contexts.ts.md)
- [`src/agents/agent-runs.ts`](agent-runs.ts.md)
- [`src/agents/tool-server.ts`](tool-server.ts.md)
- [`src/base/engine.ts`](../base/engine.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)

## Imported by

- [`src/agents/role-child.ts`](role-child.ts.md)
- [`src/agents/scouts.ts`](scouts.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/stats/cold-resumes.ts`](../stats/cold-resumes.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)
- [`src/wave/orchestrator-session.ts`](../wave/orchestrator-session.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`agentSessionEntries`](#interface-agentSessionEntries) | function | ×7 | ×9 | The session's entries in Pi's shapes: its file's entries merged in time order with its threads' transcripts as message… | `src/agents/thread-transcript.ts:92-103` |
| [`piEvents`](#interface-piEvents) | function | ×2 | ×2 | Pi's events of `messages`: each one's `message_end`, a tool result's `tool_execution_end` before it. | `src/agents/thread-transcript.ts:79-86` |
| [`piMessages`](#interface-piMessages) | function | ×2 | ×2 | A turn's transcript items as Pi messages: a user message, one assistant message per text or tool call, one tool result… | `src/agents/thread-transcript.ts:53-76` |
| [`transcriptItems`](#interface-transcriptItems) | function | ×2 | ×3 | Every item of the thread's transcript, oldest first, over all its pages. | `src/agents/thread-transcript.ts:29-38` |
| [`PiMessage`](#interface-PiMessage) | type | ×0 | ×0 |  | `src/agents/thread-transcript.ts:40` |

<a id="interface-agentSessionEntries"></a>

**`agentSessionEntries`** · `src/agents/thread-transcript.ts:92-103` · function · ×7 files · ×9 uses

```ts
export async function agentSessionEntries(session: AgentSession): Promise<Entry[]>
```

The session's entries in Pi's shapes: its file's entries merged in time order with its threads' transcripts as
message entries. A file entry keeps its place before a thread message of the same time.

<a id="interface-piEvents"></a>

**`piEvents`** · `src/agents/thread-transcript.ts:79-86` · function · ×2 files · ×2 uses

```ts
export function piEvents(messages: readonly PiMessage[]): PiEvent[]
```

Pi's events of `messages`: each one's `message_end`, a tool result's `tool_execution_end` before it.

<a id="interface-piMessages"></a>

**`piMessages`** · `src/agents/thread-transcript.ts:53-76` · function · ×2 files · ×2 uses

```ts
export function piMessages(items: readonly TranscriptItem[], result: TurnResult | null, model: string): PiMessage[]
```

A turn's transcript items as Pi messages: a user message, one assistant message per text or tool call, one tool
result per result, and for a failed turn an assistant error at its last item's time. `result`: null for a turn still
running.

<a id="interface-transcriptItems"></a>

**`transcriptItems`** · `src/agents/thread-transcript.ts:29-38` · function · ×2 files · ×3 uses

```ts
export async function transcriptItems(engine: Engine, thread: SessionId): Promise<TranscriptItem[]>
```

Every item of the thread's transcript, oldest first, over all its pages.

<a id="interface-PiMessage"></a>

**`PiMessage`** · `src/agents/thread-transcript.ts:40` · type · ×0 files · ×0 uses

```ts
export type PiMessage
```
