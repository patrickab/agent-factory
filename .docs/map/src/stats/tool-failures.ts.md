# `src/stats/tool-failures.ts`

Records agents' failed tool calls to a jsonl log and reads them back.

`recordToolFailures` hooks a pi extension's tool_execution_start/end and logs each errored call (tool, action, up to 2000 chars of error, session id) attributed to a role and plan. The log is the plan's `run/tool-failures.jsonl` when the plan's store folder exists, else `<factoryHome>/tool-failures.jsonl` (supervisor, standalone tasks). The log's record and location live in base/run-facts.ts, whose own failed writes land in the factory home's log as role `factory`. `readToolFailures` returns them oldest first.

Consumes:
- pi ExtensionAPI events
- toolFailureLog, appendToolFailure (base/run-facts.ts): the log's record, location and append
- memoryStoreRoot (base/store.ts): whether the plan's store folder exists
- isCommandExitResult (agents/session-figures.ts): the one bash exit rule

Provides:
- recordToolFailures, readToolFailures, ToolFailure, MAX_ERROR_CHARS

Invariants:
- A bash command that ran and exited non-zero is a result, not a failure; exit 126/127, a timeout and a refused call are failures (rule owned by session-figures.ts, shared with the wave table)
- A recording error is only logged to the console, never thrown into the tool call

State:
- tool-failures.jsonl in the plan store's run/ or the factory home

## Directory

- [`src/stats/`](../stats.md)

## Imports

- [`src/agents/session-figures.ts`](../agents/session-figures.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)

## Imported by

- [`src/pi/factory-agent.ts`](../pi/factory-agent.ts.md)
- [`src/pi/supervisor-session.ts`](../pi/supervisor-session.ts.md)
- [`src/stats/insights-errors.ts`](insights-errors.ts.md)
- [`src/stats/insights.ts`](insights.ts.md)
- [`src/stats/plan-report.ts`](plan-report.ts.md)
- [`src/views/view-fixtures.ts`](../views/view-fixtures.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ToolFailure`](#interface-ToolFailure) | type | ×4 | ×7 |  | `src/stats/tool-failures.ts:19` |
| [`readToolFailures`](#interface-readToolFailures) | function | ×2 | ×4 | The failures of `store`'s log, or with null of the factory home's, oldest first. | `src/stats/tool-failures.ts:55-60` |
| [`recordToolFailures`](#interface-recordToolFailures) | function | ×2 | ×2 | Records every failed tool call of `pi`, attributed to the role and plan `attribute` names at its end (null: nothing is… | `src/stats/tool-failures.ts:27-52` |
| [`MAX_ERROR_CHARS`](#interface-MAX_ERROR_CHARS) | constant | ×0 | ×0 |  | `src/stats/tool-failures.ts:17` |

<a id="interface-ToolFailure"></a>

**`ToolFailure`** · `src/stats/tool-failures.ts:19` · type · ×4 files · ×7 uses

```ts
export type ToolFailure
```

<a id="interface-readToolFailures"></a>

**`readToolFailures`** · `src/stats/tool-failures.ts:55-60` · function · ×2 files · ×4 uses

```ts
export async function readToolFailures(store: string | null): Promise<ToolFailure[]>
```

The failures of `store`'s log, or with null of the factory home's, oldest first.

<a id="interface-recordToolFailures"></a>

**`recordToolFailures`** · `src/stats/tool-failures.ts:27-52` · function · ×2 files · ×2 uses

```ts
export function recordToolFailures(
  pi: ExtensionAPI,
  attribute: (ctx: ExtensionContext) => Promise<{ role: string; plan: string | null } | null>,
): void
```

Records every failed tool call of `pi`, attributed to the role and plan `attribute` names at its end (null: nothing is recorded).

<a id="interface-MAX_ERROR_CHARS"></a>

**`MAX_ERROR_CHARS`** · `src/stats/tool-failures.ts:17` · constant · ×0 files · ×0 uses

```ts
export const MAX_ERROR_CHARS
```
