# `src/base/decision-ask.ts`

Structured asks to the supervisor (contract decision-ask): the optional params both ask tools add beside `question`…

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)

## Imported by

- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`DECISION_ASK_PARAMS`](#interface-DECISION_ASK_PARAMS) | constant | ×2 | ×2 | The structured fields an ask tool's params spread beside its own `question`. | `src/base/decision-ask.ts:12-26` |
| [`decisionAsk`](#interface-decisionAsk) | function | ×2 | ×2 | The structured ask in `params`, or null for a free-text ask; throws naming the first broken rule. | `src/base/decision-ask.ts:32-49` |
| [`renderDecisionAsk`](#interface-renderDecisionAsk) | function | ×2 | ×2 | The ask as plain text: question, problem, implications, then each option with the recommended and default marked. | `src/base/decision-ask.ts:52-59` |
| [`AskParams`](#interface-AskParams) | type | ×0 | ×0 | What an ask tool receives: `question` and, for a structured ask, the fields of `DECISION_ASK_PARAMS`. | `src/base/decision-ask.ts:29` |

<a id="interface-DECISION_ASK_PARAMS"></a>

**`DECISION_ASK_PARAMS`** · `src/base/decision-ask.ts:12-26` · constant · ×2 files · ×2 uses

```ts
export const DECISION_ASK_PARAMS
```

The structured fields an ask tool's params spread beside its own `question`.

<a id="interface-decisionAsk"></a>

**`decisionAsk`** · `src/base/decision-ask.ts:32-49` · function · ×2 files · ×2 uses

```ts
export function decisionAsk(params: AskParams): DecisionAsk | null
```

The structured ask in `params`, or null for a free-text ask; throws naming the first broken rule.

<a id="interface-renderDecisionAsk"></a>

**`renderDecisionAsk`** · `src/base/decision-ask.ts:52-59` · function · ×2 files · ×2 uses

```ts
export function renderDecisionAsk(ask: DecisionAsk): string
```

The ask as plain text: question, problem, implications, then each option with the recommended and default marked.

<a id="interface-AskParams"></a>

**`AskParams`** · `src/base/decision-ask.ts:29` · type · ×0 files · ×0 uses

```ts
export type AskParams
```

What an ask tool receives: `question` and, for a structured ask, the fields of `DECISION_ASK_PARAMS`.
