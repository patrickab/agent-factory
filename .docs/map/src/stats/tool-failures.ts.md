# `src/stats/tool-failures.ts`

Records agents' failed tool calls and probes to a jsonl log and reads them back.

`recordToolFailures` hooks a pi extension's tool_execution_start/end and logs each errored call (tool, action, up to 2000 chars of error, session id) attributed to a role and plan. The log is the plan's `run/tool-failures.jsonl` when the plan's store folder exists, else `<factoryHome>/tool-failures.jsonl` (supervisor, standalone tasks). The log's record and location live in base/run-facts.ts, whose own failed writes land in the factory home's log as role `factory`. `readToolFailures` returns them oldest first; readers tell probes from failures by the stored error text.

Consumes:
- pi ExtensionAPI events
- toolFailureLog, appendToolFailure (base/run-facts.ts): the log's record, location and append
- memoryStoreRoot (base/store.ts): whether the plan's store folder exists
- isCommandExitResult, isProbe (agents/session-figures.ts): the bash exit and probe rules

Provides:
- recordToolFailures, readToolFailures, ToolFailure, MAX_ERROR_CHARS

Invariants:
- A bash command that ran and exited non-zero is not recorded unless it is a probe; exit 126/127, a timeout and a refused call are recorded failures
- The stored record is unchanged: a probe is an ordinary entry, classified on read by isProbe
- A recording error is only logged to the console, never thrown into the tool call

State:
- tool-failures.jsonl in the plan store's run/ or the factory home

Facts:
- An error cut at MAX_ERROR_CHARS loses bash's trailing exit status line, so such a long probe reads as a failure
- A release before probes were recorded counts the recorded bash probes as failures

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
| [`ToolFailure`](#interface-ToolFailure) | type | ×4 | ×10 |  | `src/stats/tool-failures.ts:22` |
| [`readToolFailures`](#interface-readToolFailures) | function | ×2 | ×4 | The failures of `store`'s log, or with null of the factory home's, oldest first. | `src/stats/tool-failures.ts:59-64` |
| [`recordToolFailures`](#interface-recordToolFailures) | function | ×2 | ×2 | Records every failed tool call of `pi`, attributed to the role and plan `attribute` names at its end (null: nothing is… | `src/stats/tool-failures.ts:30-56` |
| [`MAX_ERROR_CHARS`](#interface-MAX_ERROR_CHARS) | constant | ×0 | ×0 |  | `src/stats/tool-failures.ts:20` |

<a id="interface-ToolFailure"></a>

**`ToolFailure`** · `src/stats/tool-failures.ts:22` · type · ×4 files · ×10 uses

```ts
export type ToolFailure
```

<a id="interface-readToolFailures"></a>

**`readToolFailures`** · `src/stats/tool-failures.ts:59-64` · function · ×2 files · ×4 uses

```ts
export async function readToolFailures(store: string | null): Promise<ToolFailure[]>
```

The failures of `store`'s log, or with null of the factory home's, oldest first.

<a id="interface-recordToolFailures"></a>

**`recordToolFailures`** · `src/stats/tool-failures.ts:30-56` · function · ×2 files · ×2 uses

```ts
export function recordToolFailures(
  pi: ExtensionAPI,
  attribute: (ctx: ExtensionContext) => Promise<{ role: string; plan: string | null } | null>,
): void
```

Records every failed tool call of `pi`, attributed to the role and plan `attribute` names at its end (null: nothing is recorded).

<a id="interface-MAX_ERROR_CHARS"></a>

**`MAX_ERROR_CHARS`** · `src/stats/tool-failures.ts:20` · constant · ×0 files · ×0 uses

```ts
export const MAX_ERROR_CHARS
```
