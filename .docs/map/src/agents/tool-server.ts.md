# `src/agents/tool-server.ts`

The client of the machine-wide tool server (`tool-server-runner.ts`): two MCP servers under the name `factory`, on…

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/actions-grants.ts`](../actions/actions-grants.ts.md)
- [`src/agent-call.ts`](../agent-call.ts.md)
- [`src/agents/role-child.ts`](role-child.ts.md)
- [`src/agents/thread-transcript.ts`](thread-transcript.ts.md)
- [`src/agents/tool-server-runner.ts`](tool-server-runner.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/brainstorm-session.ts`](../pi/brainstorm-session.ts.md)
- [`src/pi/thread-supervisors.ts`](../pi/thread-supervisors.ts.md)
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`TOOL_SERVER_NAME`](#interface-TOOL_SERVER_NAME) | constant | ×4 | ×5 |  | `src/agents/tool-server.ts:30` |
| [`readSupervisorBinding`](#interface-readSupervisorBinding) | function | ×3 | ×4 | The supervisor binding of the engine session; null when it has none. | `src/agents/tool-server.ts:98-100` |
| [`threadRecordPath`](#interface-threadRecordPath) | function | ×3 | ×3 |  | `src/agents/tool-server.ts:71-73` |
| [`ThreadRecord`](#interface-ThreadRecord) | type | ×2 | ×6 | The assignment file shape of a pi-slot host plus the thread's workspace as given (a symlink is not resolved). | `src/agents/tool-server.ts:54` |
| [`readThreadRecord`](#interface-readThreadRecord) | function | ×2 | ×2 | The thread record of the engine session; null when it has none. | `src/agents/tool-server.ts:93-95` |
| [`supervisorBindingPath`](#interface-supervisorBindingPath) | function | ×2 | ×3 |  | `src/agents/tool-server.ts:79-81` |
| [`ControlAnswer`](#interface-ControlAnswer) | type | ×1 | ×2 | `grant` and `mcpServer` answer `issue` only; a refusal's `code` is `failed` unless given. | `src/agents/tool-server.ts:48` |
| [`ControlRequest`](#interface-ControlRequest) | type | ×1 | ×2 |  | `src/agents/tool-server.ts:40-45` |
| [`SupervisorBinding`](#interface-SupervisorBinding) | type | ×1 | ×1 | A thread bound as the factory's supervisor; `seen`: per brainstorm log, the last seq its digest told it. | `src/agents/tool-server.ts:51` |
| [`bindGrant`](#interface-bindGrant) | function | ×1 | ×1 | Binds the issued grant to the engine session, once; a supervisor grant also writes the session's binding. | `src/agents/tool-server.ts:146-148` |
| [`issueGrant`](#interface-issueGrant) | function | ×1 | ×1 | A new, unbound grant: its id for `bindGrant` and the thread's MCP entry; `invalid` for a tool its server lacks. | `src/agents/tool-server.ts:140-143` |
| [`revokeGrant`](#interface-revokeGrant) | function | ×1 | ×1 | Drops an issued, unbound grant; one that is bound or gone is no error (`revokeSession` drops a bound one). | `src/agents/tool-server.ts:151-153` |
| [`revokeSession`](#interface-revokeSession) | function | ×1 | ×1 | Drops every token bound to the session, on both servers, and its supervisor binding. | `src/agents/tool-server.ts:156-158` |
| [`revokeThread`](#interface-revokeThread) | function | ×1 | ×1 | Drops the session's tokens and its thread record. | `src/agents/tool-server.ts:134-137` |
| [`supervisorBindingsDir`](#interface-supervisorBindingsDir) | function | ×1 | ×1 |  | `src/agents/tool-server.ts:75-77` |
| [`toolServerFor`](#interface-toolServerFor) | function | ×1 | ×1 | A `ToolServer` whose one `issue` answers `grant`, obtained from the running process (started when needed). | `src/agents/tool-server.ts:103-131` |
| [`toolServerPaths`](#interface-toolServerPaths) | function | ×1 | ×1 | The tool server's files: control socket, kit state, kept port, pid lock and log. | `src/agents/tool-server.ts:57-69` |
| [`Grant`](#interface-Grant) | type | ×0 | ×0 |  | `src/agents/tool-server.ts:38` |

<a id="interface-TOOL_SERVER_NAME"></a>

**`TOOL_SERVER_NAME`** · `src/agents/tool-server.ts:30` · constant · ×4 files · ×5 uses

```ts
export const TOOL_SERVER_NAME
```

<a id="interface-readSupervisorBinding"></a>

**`readSupervisorBinding`** · `src/agents/tool-server.ts:98-100` · function · ×3 files · ×4 uses

```ts
export function readSupervisorBinding(session: string): Promise<SupervisorBinding | null>
```

The supervisor binding of the engine session; null when it has none.

<a id="interface-threadRecordPath"></a>

**`threadRecordPath`** · `src/agents/tool-server.ts:71-73` · function · ×3 files · ×3 uses

```ts
export function threadRecordPath(session: string): string
```

<a id="interface-ThreadRecord"></a>

**`ThreadRecord`** · `src/agents/tool-server.ts:54` · type · ×2 files · ×6 uses

```ts
export type ThreadRecord
```

The assignment file shape of a pi-slot host plus the thread's workspace as given (a symlink is not resolved).

<a id="interface-readThreadRecord"></a>

**`readThreadRecord`** · `src/agents/tool-server.ts:93-95` · function · ×2 files · ×2 uses

```ts
export function readThreadRecord(session: string): Promise<ThreadRecord | null>
```

The thread record of the engine session; null when it has none.

<a id="interface-supervisorBindingPath"></a>

**`supervisorBindingPath`** · `src/agents/tool-server.ts:79-81` · function · ×2 files · ×3 uses

```ts
export function supervisorBindingPath(session: string): string
```

<a id="interface-ControlAnswer"></a>

**`ControlAnswer`** · `src/agents/tool-server.ts:48` · type · ×1 files · ×2 uses

```ts
export type ControlAnswer
```

`grant` and `mcpServer` answer `issue` only; a refusal's `code` is `failed` unless given.

<a id="interface-ControlRequest"></a>

**`ControlRequest`** · `src/agents/tool-server.ts:40-45` · type · ×1 files · ×2 uses

```ts
export type ControlRequest
```

<a id="interface-SupervisorBinding"></a>

**`SupervisorBinding`** · `src/agents/tool-server.ts:51` · type · ×1 files · ×1 uses

```ts
export type SupervisorBinding
```

A thread bound as the factory's supervisor; `seen`: per brainstorm log, the last seq its digest told it.

<a id="interface-bindGrant"></a>

**`bindGrant`** · `src/agents/tool-server.ts:146-148` · function · ×1 files · ×1 uses

```ts
export async function bindGrant(grant: string, session: string): Promise<void>
```

Binds the issued grant to the engine session, once; a supervisor grant also writes the session's binding.

<a id="interface-issueGrant"></a>

**`issueGrant`** · `src/agents/tool-server.ts:140-143` · function · ×1 files · ×1 uses

```ts
export async function issueGrant(grant: Grant): Promise<{ grant: string; mcpServer: McpServer }>
```

A new, unbound grant: its id for `bindGrant` and the thread's MCP entry; `invalid` for a tool its server lacks.

<a id="interface-revokeGrant"></a>

**`revokeGrant`** · `src/agents/tool-server.ts:151-153` · function · ×1 files · ×1 uses

```ts
export async function revokeGrant(grant: string): Promise<void>
```

Drops an issued, unbound grant; one that is bound or gone is no error (`revokeSession` drops a bound one).

<a id="interface-revokeSession"></a>

**`revokeSession`** · `src/agents/tool-server.ts:156-158` · function · ×1 files · ×1 uses

```ts
export async function revokeSession(session: string): Promise<void>
```

Drops every token bound to the session, on both servers, and its supervisor binding.

<a id="interface-revokeThread"></a>

**`revokeThread`** · `src/agents/tool-server.ts:134-137` · function · ×1 files · ×1 uses

```ts
export async function revokeThread(session: SessionId): Promise<void>
```

Drops the session's tokens and its thread record.

<a id="interface-supervisorBindingsDir"></a>

**`supervisorBindingsDir`** · `src/agents/tool-server.ts:75-77` · function · ×1 files · ×1 uses

```ts
export function supervisorBindingsDir(): string
```

<a id="interface-toolServerFor"></a>

**`toolServerFor`** · `src/agents/tool-server.ts:103-131` · function · ×1 files · ×1 uses

```ts
export async function toolServerFor(grant: Grant): Promise<ToolServer>
```

A `ToolServer` whose one `issue` answers `grant`, obtained from the running process (started when needed).

<a id="interface-toolServerPaths"></a>

**`toolServerPaths`** · `src/agents/tool-server.ts:57-69` · function · ×1 files · ×1 uses

```ts
export function toolServerPaths()
```

The tool server's files: control socket, kit state, kept port, pid lock and log.

<a id="interface-Grant"></a>

**`Grant`** · `src/agents/tool-server.ts:38` · type · ×0 files · ×0 uses

```ts
export type Grant
```
