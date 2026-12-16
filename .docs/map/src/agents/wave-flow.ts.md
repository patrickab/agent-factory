# `src/agents/wave-flow.ts`

How a wave's time flowed between its tasks and agents (contract agent-table `WaveFlow`), pure over spans in ms since…

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)

## Imported by

- [`src/wave/wave-table.ts`](../wave/wave-table.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`FlowState`](#interface-FlowState) | type | ×1 | ×3 |  | `src/agents/wave-flow.ts:13` |
| [`FlowTask`](#interface-FlowTask) | interface | ×1 | ×2 |  | `src/agents/wave-flow.ts:14-19` |
| [`Span`](#interface-Span) | type | ×1 | ×2 |  | `src/agents/wave-flow.ts:12` |
| [`waveFlow`](#interface-waveFlow) | function | ×1 | ×1 |  | `src/agents/wave-flow.ts:30-39` |
| [`FlowInput`](#interface-FlowInput) | interface | ×0 | ×0 |  | `src/agents/wave-flow.ts:20-26` |

<a id="interface-FlowState"></a>

**`FlowState`** · `src/agents/wave-flow.ts:13` · type · ×1 files · ×3 uses

```ts
export type FlowState
```

<a id="interface-FlowTask"></a>

**`FlowTask`** · `src/agents/wave-flow.ts:14-19` · interface · ×1 files · ×2 uses

```ts
export interface FlowTask
```

<a id="interface-Span"></a>

**`Span`** · `src/agents/wave-flow.ts:12` · type · ×1 files · ×2 uses

```ts
export type Span
```

<a id="interface-waveFlow"></a>

**`waveFlow`** · `src/agents/wave-flow.ts:30-39` · function · ×1 files · ×1 uses

```ts
export function waveFlow(input: FlowInput): WaveFlow
```

<a id="interface-FlowInput"></a>

**`FlowInput`** · `src/agents/wave-flow.ts:20-26` · interface · ×0 files · ×0 uses

```ts
export interface FlowInput
```
