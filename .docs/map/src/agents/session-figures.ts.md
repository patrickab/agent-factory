# `src/agents/session-figures.ts`

An agent's figures from the entries of its Pi session files (contract `agent-table`), without I/O.

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/agent-contexts.ts`](agent-contexts.ts.md)
- [`src/agents/metrics.ts`](metrics.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/stats/insights-errors.ts`](../stats/insights-errors.ts.md)
- [`src/stats/insights.ts`](../stats/insights.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/stats/tool-failures.ts`](../stats/tool-failures.ts.md)
- [`src/task/output-limits.ts`](../task/output-limits.ts.md)
- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`isProbe`](#interface-isProbe) | function | ×3 | ×3 | Whether a failed result only probed: a bash command that exited 1 printing nothing (a grep without a match, `test`), an… | `src/agents/session-figures.ts:41-48` |
| [`sumFigures`](#interface-sumFigures) | function | ×2 | ×2 | Several agents' figures as one, `peakContext` the largest; null for none. | `src/agents/session-figures.ts:180-199` |
| [`FILE_CHANGE_TOOLS`](#interface-FILE_CHANGE_TOOLS) | constant | ×1 | ×1 | The tools whose call changes a file. | `src/agents/session-figures.ts:19` |
| [`isCommandExitResult`](#interface-isCommandExitResult) | function | ×1 | ×1 | Whether a failed result is a bash command that ran and exited non-zero: its result, not a failure; 126/127 (not run)… | `src/agents/session-figures.ts:26-30` |
| [`outputBeforeFirstFileChange`](#interface-outputBeforeFirstFileChange) | function | ×1 | ×1 | The output tokens of the model calls before the first call that changes a file (its own excluded); all of them without… | `src/agents/session-figures.ts:167-177` |
| [`sessionFigures`](#interface-sessionFigures) | function | ×1 | ×1 | The figures of one or several sessions' entries, concatenated. | `src/agents/session-figures.ts:75-89` |

<a id="interface-isProbe"></a>

**`isProbe`** · `src/agents/session-figures.ts:41-48` · function · ×3 files · ×3 uses

```ts
export function isProbe(toolName: string, text: string): boolean
```

Whether a failed result only probed: a bash command that exited 1 printing nothing (a grep without a match, `test`),
an `ls`/`cat` of a missing path, or a read of a missing file. Its error text must hold the bash exit status line.

<a id="interface-sumFigures"></a>

**`sumFigures`** · `src/agents/session-figures.ts:180-199` · function · ×2 files · ×2 uses

```ts
export function sumFigures(figures: readonly SessionFigures[]): SessionFigures | null
```

Several agents' figures as one, `peakContext` the largest; null for none.

<a id="interface-FILE_CHANGE_TOOLS"></a>

**`FILE_CHANGE_TOOLS`** · `src/agents/session-figures.ts:19` · constant · ×1 files · ×1 uses

```ts
export const FILE_CHANGE_TOOLS: readonly string[]
```

The tools whose call changes a file.

<a id="interface-isCommandExitResult"></a>

**`isCommandExitResult`** · `src/agents/session-figures.ts:26-30` · function · ×1 files · ×1 uses

```ts
export function isCommandExitResult(toolName: string, text: string): boolean
```

Whether a failed result is a bash command that ran and exited non-zero: its result, not a failure; 126/127 (not run) are failures.

<a id="interface-outputBeforeFirstFileChange"></a>

**`outputBeforeFirstFileChange`** · `src/agents/session-figures.ts:167-177` · function · ×1 files · ×1 uses

```ts
export function outputBeforeFirstFileChange(entries: readonly Entry[]): number
```

The output tokens of the model calls before the first call that changes a file (its own excluded); all of them without one.

<a id="interface-sessionFigures"></a>

**`sessionFigures`** · `src/agents/session-figures.ts:75-89` · function · ×1 files · ×1 uses

```ts
export function sessionFigures(entries: readonly Entry[]): SessionFigures
```

The figures of one or several sessions' entries, concatenated.
