# `src/base/run-facts.ts`

The recorded run facts (contract run-facts): their types and enumerations, the one writer (`recordRunFact`,…

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/settings.ts`](settings.ts.md)
- [`src/base/store.ts`](store.ts.md)
- [`src/base/util.ts`](util.ts.md)

## Imported by

- [`src/agents/context-launcher.ts`](../agents/context-launcher.ts.md)
- [`src/pi/factory-agent.ts`](../pi/factory-agent.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/stats/insights-errors.ts`](../stats/insights-errors.ts.md)
- [`src/stats/insights-roles.ts`](../stats/insights-roles.ts.md)
- [`src/stats/insights-runtime.ts`](../stats/insights-runtime.ts.md)
- [`src/stats/insights-specs.ts`](../stats/insights-specs.ts.md)
- [`src/stats/insights.ts`](../stats/insights.ts.md)
- [`src/stats/tool-failures.ts`](../stats/tool-failures.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/ops.ts`](../task/ops.ts.md)
- [`src/views/view-fixtures.ts`](../views/view-fixtures.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/wave-build.ts`](../wave/wave-build.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-message.ts`](../wave/wave-message.ts.md)
- [`src/wave/wave-review.ts`](../wave/wave-review.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`recordRunFact`](#interface-recordRunFact) | function | ×11 | ×14 | Appends one fact; never throws: a failed write is a tool failure of the factory and the caller goes on. | `src/base/run-facts.ts:196-202` |
| [`RunFacts`](#interface-RunFacts) | type | ×6 | ×8 |  | `src/base/run-facts.ts:61-71` |
| [`GateFact`](#interface-GateFact) | type | ×2 | ×9 |  | `src/base/run-facts.ts:40-47` |
| [`LaunchFact`](#interface-LaunchFact) | type | ×2 | ×4 |  | `src/base/run-facts.ts:29-36` |
| [`PromptPartInput`](#interface-PromptPartInput) | type | ×2 | ×2 | A part of an agent's first context as its writer has it; the store keeps its text once by hash. | `src/base/run-facts.ts:74` |
| [`appendToolFailure`](#interface-appendToolFailure) | function | ×2 | ×2 |  | `src/base/run-facts.ts:119-123` |
| [`MergeFact`](#interface-MergeFact) | type | ×1 | ×1 |  | `src/base/run-facts.ts:57` |
| [`PlanSpecInputs`](#interface-PlanSpecInputs) | type | ×1 | ×2 |  | `src/base/run-facts.ts:51-55` |
| [`RuntimeSpan`](#interface-RuntimeSpan) | type | ×1 | ×2 |  | `src/base/run-facts.ts:38` |
| [`SpanKind`](#interface-SpanKind) | type | ×1 | ×1 | agent: launch to exit; slot_wait: before a launch; review_wait: a round before its reviewer; answer_wait: on a… | `src/base/run-facts.ts:24` |
| [`readRunFacts`](#interface-readRunFacts) | function | ×1 | ×2 | The recorded facts of one wave (plus the spec inputs of the plan its `wave` fact names, and its sessions' context… | `src/base/run-facts.ts:260-269` |
| [`storeText`](#interface-storeText) | function | ×1 | ×1 | Stores `value` once per sha256 hash and answers the hash; a failed write is logged, the hash still answered. | `src/base/run-facts.ts:152-159` |
| [`toolFailureLog`](#interface-toolFailureLog) | function | ×1 | ×1 | The tool failures of the plan store `store`, or with null of the factory home. | `src/base/run-facts.ts:115-117` |
| [`ContextChange`](#interface-ContextChange) | type | ×0 | ×0 |  | `src/base/run-facts.ts:59` |
| [`PromptPart`](#interface-PromptPart) | type | ×0 | ×0 |  | `src/base/run-facts.ts:26` |
| [`ProviderEvent`](#interface-ProviderEvent) | type | ×0 | ×0 |  | `src/base/run-facts.ts:49` |
| [`RunFactInput`](#interface-RunFactInput) | type | ×0 | ×0 | One fact to record; `fact` names its kind (the facts' own `kind` fields are taken). | `src/base/run-facts.ts:79-89` |
| [`TokenPrices`](#interface-TokenPrices) | type | ×0 | ×0 |  | `src/base/run-facts.ts:27` |
| [`WaveFact`](#interface-WaveFact) | type | ×0 | ×0 |  | `src/base/run-facts.ts:58` |
| [`readPromptText`](#interface-readPromptText) | function | ×0 | ×0 |  | `src/base/run-facts.ts:161-163` |

<a id="interface-recordRunFact"></a>

**`recordRunFact`** · `src/base/run-facts.ts:196-202` · function · ×11 files · ×14 uses

```ts
export async function recordRunFact(input: RunFactInput): Promise<void>
```

Appends one fact; never throws: a failed write is a tool failure of the factory and the caller goes on.

<a id="interface-RunFacts"></a>

**`RunFacts`** · `src/base/run-facts.ts:61-71` · type · ×6 files · ×8 uses

```ts
export type RunFacts
```

<a id="interface-GateFact"></a>

**`GateFact`** · `src/base/run-facts.ts:40-47` · type · ×2 files · ×9 uses

```ts
export type GateFact
```

<a id="interface-LaunchFact"></a>

**`LaunchFact`** · `src/base/run-facts.ts:29-36` · type · ×2 files · ×4 uses

```ts
export type LaunchFact
```

<a id="interface-PromptPartInput"></a>

**`PromptPartInput`** · `src/base/run-facts.ts:74` · type · ×2 files · ×2 uses

```ts
export type PromptPartInput
```

A part of an agent's first context as its writer has it; the store keeps its text once by hash.

<a id="interface-appendToolFailure"></a>

**`appendToolFailure`** · `src/base/run-facts.ts:119-123` · function · ×2 files · ×2 uses

```ts
export async function appendToolFailure(store: string | null, failure: { tool: string; action: string; error: string; agent: string }, by: string): Promise<void>
```

<a id="interface-MergeFact"></a>

**`MergeFact`** · `src/base/run-facts.ts:57` · type · ×1 files · ×1 uses

```ts
export type MergeFact
```

<a id="interface-PlanSpecInputs"></a>

**`PlanSpecInputs`** · `src/base/run-facts.ts:51-55` · type · ×1 files · ×2 uses

```ts
export type PlanSpecInputs
```

<a id="interface-RuntimeSpan"></a>

**`RuntimeSpan`** · `src/base/run-facts.ts:38` · type · ×1 files · ×2 uses

```ts
export type RuntimeSpan
```

<a id="interface-SpanKind"></a>

**`SpanKind`** · `src/base/run-facts.ts:24` · type · ×1 files · ×1 uses

```ts
export type SpanKind
```

agent: launch to exit; slot_wait: before a launch; review_wait: a round before its reviewer; answer_wait: on a question; landing: a wave's landing, gates excluded.

<a id="interface-readRunFacts"></a>

**`readRunFacts`** · `src/base/run-facts.ts:260-269` · function · ×1 files · ×2 uses

```ts
export async function readRunFacts(scope: { wave: string } | "all"): Promise<RunFacts>
```

The recorded facts of one wave (plus the spec inputs of the plan its `wave` fact names, and its sessions' context
changes) or of every wave.
An empty store answers empty lists; a record file that exists but cannot be read throws.

<a id="interface-storeText"></a>

**`storeText`** · `src/base/run-facts.ts:152-159` · function · ×1 files · ×1 uses

```ts
export async function storeText(value: string): Promise<string>
```

Stores `value` once per sha256 hash and answers the hash; a failed write is logged, the hash still answered.

<a id="interface-toolFailureLog"></a>

**`toolFailureLog`** · `src/base/run-facts.ts:115-117` · function · ×1 files · ×1 uses

```ts
export function toolFailureLog(store: string | null)
```

The tool failures of the plan store `store`, or with null of the factory home.

<a id="interface-ContextChange"></a>

**`ContextChange`** · `src/base/run-facts.ts:59` · type · ×0 files · ×0 uses

```ts
export type ContextChange
```

<a id="interface-PromptPart"></a>

**`PromptPart`** · `src/base/run-facts.ts:26` · type · ×0 files · ×0 uses

```ts
export type PromptPart
```

<a id="interface-ProviderEvent"></a>

**`ProviderEvent`** · `src/base/run-facts.ts:49` · type · ×0 files · ×0 uses

```ts
export type ProviderEvent
```

<a id="interface-RunFactInput"></a>

**`RunFactInput`** · `src/base/run-facts.ts:79-89` · type · ×0 files · ×0 uses

```ts
export type RunFactInput
```

One fact to record; `fact` names its kind (the facts' own `kind` fields are taken).

<a id="interface-TokenPrices"></a>

**`TokenPrices`** · `src/base/run-facts.ts:27` · type · ×0 files · ×0 uses

```ts
export type TokenPrices
```

<a id="interface-WaveFact"></a>

**`WaveFact`** · `src/base/run-facts.ts:58` · type · ×0 files · ×0 uses

```ts
export type WaveFact
```

<a id="interface-readPromptText"></a>

**`readPromptText`** · `src/base/run-facts.ts:161-163` · function · ×0 files · ×0 uses

```ts
export async function readPromptText(hash: string): Promise<string | null>
```
