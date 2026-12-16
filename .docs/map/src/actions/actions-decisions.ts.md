# `src/actions/actions-decisions.ts`

decisions.list: a session's recorded decisions in order.

Reads readDecisions for the given or calling session and renders one row per decision card with the notice key it answers. Refused (invalid) without `origin` outside a Pi session.

Consumes:
- readDecisions from src/notify/decisions.ts

Provides:
- Action decisions.list {origin?} -> {decisions: {at, card}[]}

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`DECISIONS`](#interface-DECISIONS) | constant | ×1 | ×1 |  | `src/actions/actions-decisions.ts:14-38` |

<a id="interface-DECISIONS"></a>

**`DECISIONS`** · `src/actions/actions-decisions.ts:14-38` · constant · ×1 files · ×1 uses

```ts
export const DECISIONS
```
