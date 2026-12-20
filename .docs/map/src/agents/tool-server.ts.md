# `src/agents/tool-server.ts`

The client of the machine-wide tool server (`tool-server-runner.ts`): the MCP server under the name `factory` that…

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/agent-call.ts`](../agent-call.ts.md)
- [`src/agents/role-child.ts`](role-child.ts.md)
- [`src/agents/tool-server-runner.ts`](tool-server-runner.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`TOOL_SERVER_NAME`](#interface-TOOL_SERVER_NAME) | constant | ×2 | ×4 |  | `src/agents/tool-server.ts:25` |
| [`readThreadRecord`](#interface-readThreadRecord) | function | ×2 | ×2 | The thread record of the engine session; null when it has none. | `src/agents/tool-server.ts:66-72` |
| [`threadRecordPath`](#interface-threadRecordPath) | function | ×2 | ×2 |  | `src/agents/tool-server.ts:61-63` |
| [`ControlAnswer`](#interface-ControlAnswer) | type | ×1 | ×2 | `grant` and `mcpServer` answer `issue` only. | `src/agents/tool-server.ts:43` |
| [`ControlRequest`](#interface-ControlRequest) | type | ×1 | ×2 |  | `src/agents/tool-server.ts:35-40` |
| [`ThreadRecord`](#interface-ThreadRecord) | type | ×1 | ×4 | The assignment file shape of a pi-slot host plus the thread's workspace as given (a symlink is not resolved). | `src/agents/tool-server.ts:46` |
| [`revokeThread`](#interface-revokeThread) | function | ×1 | ×1 | Drops the session's tokens and its thread record. | `src/agents/tool-server.ts:99-102` |
| [`toolServerFor`](#interface-toolServerFor) | function | ×1 | ×1 | A `ToolServer` whose one `issue` answers `grant`, obtained from the running process (started when needed). | `src/agents/tool-server.ts:75-96` |
| [`toolServerPaths`](#interface-toolServerPaths) | function | ×1 | ×1 | The tool server's files: control socket, kit state, kept port, pid lock and log. | `src/agents/tool-server.ts:49-59` |
| [`Grant`](#interface-Grant) | type | ×0 | ×0 |  | `src/agents/tool-server.ts:33` |

<a id="interface-TOOL_SERVER_NAME"></a>

**`TOOL_SERVER_NAME`** · `src/agents/tool-server.ts:25` · constant · ×2 files · ×4 uses

```ts
export const TOOL_SERVER_NAME
```

<a id="interface-readThreadRecord"></a>

**`readThreadRecord`** · `src/agents/tool-server.ts:66-72` · function · ×2 files · ×2 uses

```ts
export async function readThreadRecord(session: string): Promise<ThreadRecord | null>
```

The thread record of the engine session; null when it has none.

<a id="interface-threadRecordPath"></a>

**`threadRecordPath`** · `src/agents/tool-server.ts:61-63` · function · ×2 files · ×2 uses

```ts
export function threadRecordPath(session: string): string
```

<a id="interface-ControlAnswer"></a>

**`ControlAnswer`** · `src/agents/tool-server.ts:43` · type · ×1 files · ×2 uses

```ts
export type ControlAnswer
```

`grant` and `mcpServer` answer `issue` only.

<a id="interface-ControlRequest"></a>

**`ControlRequest`** · `src/agents/tool-server.ts:35-40` · type · ×1 files · ×2 uses

```ts
export type ControlRequest
```

<a id="interface-ThreadRecord"></a>

**`ThreadRecord`** · `src/agents/tool-server.ts:46` · type · ×1 files · ×4 uses

```ts
export type ThreadRecord
```

The assignment file shape of a pi-slot host plus the thread's workspace as given (a symlink is not resolved).

<a id="interface-revokeThread"></a>

**`revokeThread`** · `src/agents/tool-server.ts:99-102` · function · ×1 files · ×1 uses

```ts
export async function revokeThread(session: SessionId): Promise<void>
```

Drops the session's tokens and its thread record.

<a id="interface-toolServerFor"></a>

**`toolServerFor`** · `src/agents/tool-server.ts:75-96` · function · ×1 files · ×1 uses

```ts
export async function toolServerFor(grant: Grant): Promise<ToolServer>
```

A `ToolServer` whose one `issue` answers `grant`, obtained from the running process (started when needed).

<a id="interface-toolServerPaths"></a>

**`toolServerPaths`** · `src/agents/tool-server.ts:49-59` · function · ×1 files · ×1 uses

```ts
export function toolServerPaths()
```

The tool server's files: control socket, kit state, kept port, pid lock and log.

<a id="interface-Grant"></a>

**`Grant`** · `src/agents/tool-server.ts:33` · type · ×0 files · ×0 uses

```ts
export type Grant
```
