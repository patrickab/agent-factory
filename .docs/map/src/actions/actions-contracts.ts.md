# `src/actions/actions-contracts.ts`

contracts.apply: change one contract fact (a memory-store op) and tell the waves that list it.

Thin wrapper over applyContract (wave/contracts.ts) with the caller's origin as `by`. Its view is a decision card listing the op, changed parts, tasks told, kept for next turn, done tasks that may need a follow-up, and orchestrators. `decides` settles the contract's cause.

Consumes:
- applyContract from src/wave/contracts.ts
- contractCause from src/notify/decisions.ts
- decision, changeRow from src/views/cards.ts

Provides:
- Action contracts.apply {plan, name, op}

Invariants:
- Only the supervisor offers it (SUPERVISOR_TOOLS); orchestrators write contracts through contract_write, not this action

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`CONTRACTS`](#interface-CONTRACTS) | constant | ×1 | ×1 |  | `src/actions/actions-contracts.ts:12-49` |

<a id="interface-CONTRACTS"></a>

**`CONTRACTS`** · `src/actions/actions-contracts.ts:12-49` · constant · ×1 files · ×1 uses

```ts
export const CONTRACTS
```
