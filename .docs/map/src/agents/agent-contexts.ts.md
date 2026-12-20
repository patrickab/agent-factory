# `src/agents/agent-contexts.ts`

Append-only context records per agent session: launch parts and first-answer cache share.

`<session dir>/contexts/<session id>.jsonl` holds ContextEntry lines: `launch` (at, role, parts), `parts` (more parts for the open launch), `first_answer` (cacheShare, applied once per launch). Writers: launchers and the task's Pi plugin (different processes, hence append only); readers: contexts.get and views. Lines before any launch are skipped.

Consumes:
- readJsonl from src/base/util.ts
- AgentRole from src/agents/agent-roles.ts

Provides:
- contextPart, recordContext, readAgentContexts, readDirContexts
- ContextPartRecord, ContextEntry, AgentContext, AgentSession types
- CHARS_PER_TOKEN (4): the factory's one chars-per-token estimate, also used by session-figures.ts

Invariants:
- Stored in a `contexts/` subfolder so a .jsonl beside session files is not mistaken for a session

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/agent-roles.ts`](agent-roles.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/actions-contexts.ts`](../actions/actions-contexts.ts.md)
- [`src/agents/agent-runs.ts`](agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](context-launcher.ts.md)
- [`src/agents/context-map.ts`](context-map.ts.md)
- [`src/agents/role-child.ts`](role-child.ts.md)
- [`src/agents/session-figures.ts`](session-figures.ts.md)
- [`src/agents/thread-transcript.ts`](thread-transcript.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/stats/cold-resumes.ts`](../stats/cold-resumes.ts.md)
- [`src/stats/insights.ts`](../stats/insights.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/ops.ts`](../task/ops.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)
- [`src/task/tool-outbox.ts`](../task/tool-outbox.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)
- [`src/wave/wave-test-kit.ts`](../wave/wave-test-kit.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`AgentSession`](#interface-AgentSession) | type | ×8 | ×17 | An agent's Pi session: its folder and session id. | `src/agents/agent-contexts.ts:32` |
| [`CHARS_PER_TOKEN`](#interface-CHARS_PER_TOKEN) | constant | ×5 | ×5 | Estimated characters per token: the factory's one token estimate, no tokenizer runs. | `src/agents/agent-contexts.ts:13` |
| [`ContextPartRecord`](#interface-ContextPartRecord) | type | ×4 | ×17 | One rendered part of an agent's first context, as the agent got it. | `src/agents/agent-contexts.ts:16` |
| [`contextPart`](#interface-contextPart) | function | ×3 | ×7 |  | `src/agents/agent-contexts.ts:18-20` |
| [`recordContext`](#interface-recordContext) | function | ×3 | ×5 | Appends `entry` to the session's context record; append only, since launcher and plugin write from different processes. | `src/agents/agent-contexts.ts:39-42` |
| [`AgentContext`](#interface-AgentContext) | type | ×1 | ×3 | One launch of an agent session with its parts; `cacheShare` null until answered or without input tokens. | `src/agents/agent-contexts.ts:29` |
| [`readAgentContexts`](#interface-readAgentContexts) | function | ×1 | ×1 | The session's launches in file order; lines before any launch are skipped. | `src/agents/agent-contexts.ts:45-62` |
| [`ContextEntry`](#interface-ContextEntry) | type | ×0 | ×0 | A line of an agent session's context record: a launch opens, `parts` adds to it, `first_answer` gives its first… | `src/agents/agent-contexts.ts:23-26` |
| [`readDirContexts`](#interface-readDirContexts) | function | ×0 | ×0 | The launches of every session recorded in `dir`, ordered by `at`; [] without records. | `src/agents/agent-contexts.ts:65-73` |

<a id="interface-AgentSession"></a>

**`AgentSession`** · `src/agents/agent-contexts.ts:32` · type · ×8 files · ×17 uses

```ts
export type AgentSession
```

An agent's Pi session: its folder and session id.

<a id="interface-CHARS_PER_TOKEN"></a>

**`CHARS_PER_TOKEN`** · `src/agents/agent-contexts.ts:13` · constant · ×5 files · ×5 uses

```ts
export const CHARS_PER_TOKEN
```

Estimated characters per token: the factory's one token estimate, no tokenizer runs.

<a id="interface-ContextPartRecord"></a>

**`ContextPartRecord`** · `src/agents/agent-contexts.ts:16` · type · ×4 files · ×17 uses

```ts
export type ContextPartRecord
```

One rendered part of an agent's first context, as the agent got it.

<a id="interface-contextPart"></a>

**`contextPart`** · `src/agents/agent-contexts.ts:18-20` · function · ×3 files · ×7 uses

```ts
export function contextPart(name: string, source: string, stable: boolean, text: string): ContextPartRecord
```

<a id="interface-recordContext"></a>

**`recordContext`** · `src/agents/agent-contexts.ts:39-42` · function · ×3 files · ×5 uses

```ts
export async function recordContext(session: AgentSession, entry: ContextEntry): Promise<void>
```

Appends `entry` to the session's context record; append only, since launcher and plugin write from different processes.

<a id="interface-AgentContext"></a>

**`AgentContext`** · `src/agents/agent-contexts.ts:29` · type · ×1 files · ×3 uses

```ts
export type AgentContext
```

One launch of an agent session with its parts; `cacheShare` null until answered or without input tokens.

<a id="interface-readAgentContexts"></a>

**`readAgentContexts`** · `src/agents/agent-contexts.ts:45-62` · function · ×1 files · ×1 uses

```ts
export async function readAgentContexts(session: AgentSession): Promise<AgentContext[]>
```

The session's launches in file order; lines before any launch are skipped.

<a id="interface-ContextEntry"></a>

**`ContextEntry`** · `src/agents/agent-contexts.ts:23-26` · type · ×0 files · ×0 uses

```ts
export type ContextEntry
```

A line of an agent session's context record: a launch opens, `parts` adds to it, `first_answer` gives its first request's cache share.

<a id="interface-readDirContexts"></a>

**`readDirContexts`** · `src/agents/agent-contexts.ts:65-73` · function · ×0 files · ×0 uses

```ts
export async function readDirContexts(dir: string): Promise<AgentContext[]>
```

The launches of every session recorded in `dir`, ordered by `at`; [] without records.
