# `src/task/output-limits.ts`

Counts a coder's output tokens per round/report span over its session entries and decides when to tell or stop it.

Consumes:
- Settings (outputReportTokens, outputStopTokens) from answers.ts
- isRecord from base/util.ts
- FILE_CHANGE_TOOLS from agents/session-figures.ts, the one list of file-change tools
- Session entries: assistant message usage.output, toolCall parts

Provides:
- outputSpan, dueTelling, isOutputStopped, tellingDraft, callsTool(entry, tools)
- isStopDue(entries, runOutputTokens, settings): the stop check of a thread coder, adding its active run's output that no entry holds yet
- OUTPUT_LIMIT_REASON the blocked reason after a stop; OUTPUT_STOP_REFUSAL the refusal of a tool call after it (Pi and thread coders)

Facts:
- A report span opens at a round start, a file-change tool call or a factory_ask_supervisor call (opensReport, not exported)
- A stop ends the round blocked; no new round trigger is recorded for it
- Thread coders use only the stop, never the report telling

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/session-figures.ts`](../agents/session-figures.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/task/thread-task.ts`](thread-task.ts.md)
- [`src/wave/wave-build.ts`](../wave/wave-build.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`OUTPUT_LIMIT_REASON`](#interface-OUTPUT_LIMIT_REASON) | constant | ×4 | ×4 | The reason a task rests `blocked` with after its stop. | `src/task/output-limits.ts:17` |
| [`OUTPUT_STOP_REFUSAL`](#interface-OUTPUT_STOP_REFUSAL) | constant | ×2 | ×2 | Why a tool call after the stop is refused. | `src/task/output-limits.ts:19` |
| [`SessionEntry`](#interface-SessionEntry) | type | ×2 | ×4 |  | `src/task/output-limits.ts:25` |
| [`isOutputStopped`](#interface-isOutputStopped) | function | ×2 | ×4 | Whether the stop was told in the current round: the agent's tool calls are refused and its round ends blocked. | `src/task/output-limits.ts:62-64` |
| [`tellingDraft`](#interface-tellingDraft) | function | ×2 | ×2 | The message that tells the agent, a user-role `custom_message` draft. | `src/task/output-limits.ts:85-91` |
| [`callsTool`](#interface-callsTool) | function | ×1 | ×1 | Whether the entry is an assistant message calling one of `tools`. | `src/task/output-limits.ts:40-43` |
| [`dueTelling`](#interface-dueTelling) | function | ×1 | ×1 | The telling due now under the task's settings, null when none; a limit absent or 0 never fires. | `src/task/output-limits.ts:74-82` |
| [`isStopDue`](#interface-isStopDue) | function | ×1 | ×1 | Whether the round's output, `entries` plus an active run's `runOutputTokens`, reached an untold stop under `settings`. | `src/task/output-limits.ts:67-71` |
| [`outputSpan`](#interface-outputSpan) | function | ×1 | ×1 | The output tokens after the last entry `opensSpan` holds for, and whether a `toldType` message came after it. | `src/task/output-limits.ts:48-56` |
| [`OUTPUT_REPORT_TYPE`](#interface-OUTPUT_REPORT_TYPE) | constant | ×0 | ×0 |  | `src/task/output-limits.ts:20` |
| [`OUTPUT_STOP_TYPE`](#interface-OUTPUT_STOP_TYPE) | constant | ×0 | ×0 |  | `src/task/output-limits.ts:21` |
| [`OutputSpan`](#interface-OutputSpan) | type | ×0 | ×0 |  | `src/task/output-limits.ts:26` |
| [`OutputTelling`](#interface-OutputTelling) | type | ×0 | ×0 |  | `src/task/output-limits.ts:27` |

<a id="interface-OUTPUT_LIMIT_REASON"></a>

**`OUTPUT_LIMIT_REASON`** · `src/task/output-limits.ts:17` · constant · ×4 files · ×4 uses

```ts
export const OUTPUT_LIMIT_REASON
```

The reason a task rests `blocked` with after its stop.

<a id="interface-OUTPUT_STOP_REFUSAL"></a>

**`OUTPUT_STOP_REFUSAL`** · `src/task/output-limits.ts:19` · constant · ×2 files · ×2 uses

```ts
export const OUTPUT_STOP_REFUSAL
```

Why a tool call after the stop is refused.

<a id="interface-SessionEntry"></a>

**`SessionEntry`** · `src/task/output-limits.ts:25` · type · ×2 files · ×4 uses

```ts
export type SessionEntry
```

<a id="interface-isOutputStopped"></a>

**`isOutputStopped`** · `src/task/output-limits.ts:62-64` · function · ×2 files · ×4 uses

```ts
export function isOutputStopped(entries: Iterable<SessionEntry>): boolean
```

Whether the stop was told in the current round: the agent's tool calls are refused and its round ends blocked.

<a id="interface-tellingDraft"></a>

**`tellingDraft`** · `src/task/output-limits.ts:85-91` · function · ×2 files · ×2 uses

```ts
export function tellingDraft(telling: OutputTelling, settings: Settings)
```

The message that tells the agent, a user-role `custom_message` draft.

<a id="interface-callsTool"></a>

**`callsTool`** · `src/task/output-limits.ts:40-43` · function · ×1 files · ×1 uses

```ts
export function callsTool(entry: SessionEntry, tools: readonly string[]): boolean
```

Whether the entry is an assistant message calling one of `tools`.

<a id="interface-dueTelling"></a>

**`dueTelling`** · `src/task/output-limits.ts:74-82` · function · ×1 files · ×1 uses

```ts
export function dueTelling(entries: readonly SessionEntry[], settings: Settings): OutputTelling | null
```

The telling due now under the task's settings, null when none; a limit absent or 0 never fires.

<a id="interface-isStopDue"></a>

**`isStopDue`** · `src/task/output-limits.ts:67-71` · function · ×1 files · ×1 uses

```ts
export function isStopDue(entries: Iterable<SessionEntry>, runOutputTokens: number, settings: Settings): boolean
```

Whether the round's output, `entries` plus an active run's `runOutputTokens`, reached an untold stop under `settings`.

<a id="interface-outputSpan"></a>

**`outputSpan`** · `src/task/output-limits.ts:48-56` · function · ×1 files · ×1 uses

```ts
export function outputSpan(entries: Iterable<SessionEntry>, opensSpan: (entry: SessionEntry) => boolean, toldType: string): OutputSpan
```

The output tokens after the last entry `opensSpan` holds for, and whether a `toldType` message came after it.

<a id="interface-OUTPUT_REPORT_TYPE"></a>

**`OUTPUT_REPORT_TYPE`** · `src/task/output-limits.ts:20` · constant · ×0 files · ×0 uses

```ts
export const OUTPUT_REPORT_TYPE
```

<a id="interface-OUTPUT_STOP_TYPE"></a>

**`OUTPUT_STOP_TYPE`** · `src/task/output-limits.ts:21` · constant · ×0 files · ×0 uses

```ts
export const OUTPUT_STOP_TYPE
```

<a id="interface-OutputSpan"></a>

**`OutputSpan`** · `src/task/output-limits.ts:26` · type · ×0 files · ×0 uses

```ts
export type OutputSpan
```

<a id="interface-OutputTelling"></a>

**`OutputTelling`** · `src/task/output-limits.ts:27` · type · ×0 files · ×0 uses

```ts
export type OutputTelling
```
