# `src/task/output-limits.ts`

Counts a coder's output tokens per round/report span over its session entries and decides when to tell or stop it.

Consumes:
- Settings (outputReportTokens, outputStopTokens) from answers.ts
- isRecord from base/util.ts
- FILE_CHANGE_TOOLS from agents/session-figures.ts, the one list of file-change tools
- Session entries: assistant message usage.output, toolCall parts

Provides:
- outputSpan, dueTelling, isOutputStopped, tellingDraft, callsTool(entry, tools)
- OUTPUT_LIMIT_REASON the blocked reason after a stop

Facts:
- A report span opens at a round start, a file-change tool call or a factory_ask_supervisor call (opensReport, not exported)
- A stop ends the round blocked; no new round trigger is recorded for it

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/session-figures.ts`](../agents/session-figures.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/wave/wave-build.ts`](../wave/wave-build.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`OUTPUT_LIMIT_REASON`](#interface-OUTPUT_LIMIT_REASON) | constant | ×3 | ×3 | The reason a task rests `blocked` with after its stop. | `src/task/output-limits.ts:16` |
| [`SessionEntry`](#interface-SessionEntry) | type | ×1 | ×1 |  | `src/task/output-limits.ts:22` |
| [`callsTool`](#interface-callsTool) | function | ×1 | ×1 | Whether the entry is an assistant message calling one of `tools`. | `src/task/output-limits.ts:37-40` |
| [`dueTelling`](#interface-dueTelling) | function | ×1 | ×1 | The telling due now under the task's settings, null when none; a limit absent or 0 never fires. | `src/task/output-limits.ts:64-72` |
| [`isOutputStopped`](#interface-isOutputStopped) | function | ×1 | ×2 | Whether the stop was told in the current round: the agent's tool calls are refused and its round ends blocked. | `src/task/output-limits.ts:59-61` |
| [`outputSpan`](#interface-outputSpan) | function | ×1 | ×1 | The output tokens after the last entry `opensSpan` holds for, and whether a `toldType` message came after it. | `src/task/output-limits.ts:45-53` |
| [`tellingDraft`](#interface-tellingDraft) | function | ×1 | ×1 | The message that tells the agent, a user-role `custom_message` draft. | `src/task/output-limits.ts:75-81` |
| [`OUTPUT_REPORT_TYPE`](#interface-OUTPUT_REPORT_TYPE) | constant | ×0 | ×0 |  | `src/task/output-limits.ts:17` |
| [`OUTPUT_STOP_TYPE`](#interface-OUTPUT_STOP_TYPE) | constant | ×0 | ×0 |  | `src/task/output-limits.ts:18` |
| [`OutputSpan`](#interface-OutputSpan) | type | ×0 | ×0 |  | `src/task/output-limits.ts:23` |
| [`OutputTelling`](#interface-OutputTelling) | type | ×0 | ×0 |  | `src/task/output-limits.ts:24` |

<a id="interface-OUTPUT_LIMIT_REASON"></a>

**`OUTPUT_LIMIT_REASON`** · `src/task/output-limits.ts:16` · constant · ×3 files · ×3 uses

```ts
export const OUTPUT_LIMIT_REASON
```

The reason a task rests `blocked` with after its stop.

<a id="interface-SessionEntry"></a>

**`SessionEntry`** · `src/task/output-limits.ts:22` · type · ×1 files · ×1 uses

```ts
export type SessionEntry
```

<a id="interface-callsTool"></a>

**`callsTool`** · `src/task/output-limits.ts:37-40` · function · ×1 files · ×1 uses

```ts
export function callsTool(entry: SessionEntry, tools: readonly string[]): boolean
```

Whether the entry is an assistant message calling one of `tools`.

<a id="interface-dueTelling"></a>

**`dueTelling`** · `src/task/output-limits.ts:64-72` · function · ×1 files · ×1 uses

```ts
export function dueTelling(entries: readonly SessionEntry[], settings: Settings): OutputTelling | null
```

The telling due now under the task's settings, null when none; a limit absent or 0 never fires.

<a id="interface-isOutputStopped"></a>

**`isOutputStopped`** · `src/task/output-limits.ts:59-61` · function · ×1 files · ×2 uses

```ts
export function isOutputStopped(entries: Iterable<SessionEntry>): boolean
```

Whether the stop was told in the current round: the agent's tool calls are refused and its round ends blocked.

<a id="interface-outputSpan"></a>

**`outputSpan`** · `src/task/output-limits.ts:45-53` · function · ×1 files · ×1 uses

```ts
export function outputSpan(entries: Iterable<SessionEntry>, opensSpan: (entry: SessionEntry) => boolean, toldType: string): OutputSpan
```

The output tokens after the last entry `opensSpan` holds for, and whether a `toldType` message came after it.

<a id="interface-tellingDraft"></a>

**`tellingDraft`** · `src/task/output-limits.ts:75-81` · function · ×1 files · ×1 uses

```ts
export function tellingDraft(telling: OutputTelling, settings: Settings)
```

The message that tells the agent, a user-role `custom_message` draft.

<a id="interface-OUTPUT_REPORT_TYPE"></a>

**`OUTPUT_REPORT_TYPE`** · `src/task/output-limits.ts:17` · constant · ×0 files · ×0 uses

```ts
export const OUTPUT_REPORT_TYPE
```

<a id="interface-OUTPUT_STOP_TYPE"></a>

**`OUTPUT_STOP_TYPE`** · `src/task/output-limits.ts:18` · constant · ×0 files · ×0 uses

```ts
export const OUTPUT_STOP_TYPE
```

<a id="interface-OutputSpan"></a>

**`OutputSpan`** · `src/task/output-limits.ts:23` · type · ×0 files · ×0 uses

```ts
export type OutputSpan
```

<a id="interface-OutputTelling"></a>

**`OutputTelling`** · `src/task/output-limits.ts:24` · type · ×0 files · ×0 uses

```ts
export type OutputTelling
```
