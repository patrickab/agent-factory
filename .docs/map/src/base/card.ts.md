# `src/base/card.ts`

The FactoryCard view model (v1) types and the `card()` builder every factory event uses.

Defines the one view model of every factory event: card kinds, tones, rows, findings, tasks, plan specifications and summary sections, plus `card()` which builds a card with no undefined field, no empty list and no empty text (also inside specifications). The concrete cards of each event live in views/cards.ts.

Consumes:
- nothing (no imports)

Provides:
- FactoryCard, CardKind, CardTone, CardRow, CardFinding, CardCommit, CardTask, CardSpecification, CardSection types
- card(kind, tone, title, draft): FactoryCard

Invariants:
- FactoryCard.cost is in cents; CardSpecification.cost is unrounded dollars
- A card survives a JSON round trip unchanged: no undefined field, no empty list
- v is always 1; a renderer ignores unknown fields

## Directory

- [`src/base/`](../base.md)

## Imported by

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/actions/actions-brainstorm.ts`](../actions/actions-brainstorm.ts.md)
- [`src/actions/actions-contexts.ts`](../actions/actions-contexts.ts.md)
- [`src/actions/actions-contracts.ts`](../actions/actions-contracts.ts.md)
- [`src/actions/actions-decisions.ts`](../actions/actions-decisions.ts.md)
- [`src/actions/actions-help.ts`](../actions/actions-help.ts.md)
- [`src/actions/actions-map.ts`](../actions/actions-map.ts.md)
- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)
- [`src/actions/actions-settings.ts`](../actions/actions-settings.ts.md)
- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/actions/factory-tool.ts`](../actions/factory-tool.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/pi/brainstorm-session.ts`](../pi/brainstorm-session.ts.md)
- [`src/pi/cards-tui.ts`](../pi/cards-tui.ts.md)
- [`src/pi/tool.ts`](../pi/tool.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/wave/wave-process.ts`](../wave/wave-process.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`card`](#interface-card) | function | ×17 | ×63 | The card with no undefined field, no empty list and no empty text, inside its specifications too. | `src/base/card.ts:74-79` |
| [`FactoryCard`](#interface-FactoryCard) | interface | ×13 | ×59 | Version 1 (contract `cards`). A renderer ignores fields it does not know. | `src/base/card.ts:32-64` |
| [`CardRow`](#interface-CardRow) | type | ×3 | ×12 |  | `src/base/card.ts:9` |
| [`CardFinding`](#interface-CardFinding) | type | ×2 | ×5 |  | `src/base/card.ts:10` |
| [`CardTask`](#interface-CardTask) | type | ×2 | ×3 | A wave's task; `commit` the one it landed, absent when it landed none. | `src/base/card.ts:14` |
| [`CardKind`](#interface-CardKind) | type | ×1 | ×2 | The card model: the one view model of every factory event (contract `cards`), its types and `card()`, which builds one.… | `src/base/card.ts:7` |
| [`CardSection`](#interface-CardSection) | type | ×1 | ×4 | One section of a plan's summary; `items` is never empty. | `src/base/card.ts:29` |
| [`CardSpecification`](#interface-CardSpecification) | type | ×1 | ×1 | One specification of a landed plan; `cost` in DOLLARS, unlike `FactoryCard.cost`. | `src/base/card.ts:16-27` |
| [`CardTone`](#interface-CardTone) | type | ×1 | ×5 |  | `src/base/card.ts:8` |
| [`CardCommit`](#interface-CardCommit) | type | ×0 | ×0 | A commit: `sha` short (8 characters), `subject` its subject line. | `src/base/card.ts:12` |

<a id="interface-card"></a>

**`card`** · `src/base/card.ts:74-79` · function · ×17 files · ×63 uses

```ts
export function card(kind: CardKind, tone: CardTone, title: string, draft: Draft = {}): FactoryCard
```

The card with no undefined field, no empty list and no empty text, inside its specifications too.

<a id="interface-FactoryCard"></a>

**`FactoryCard`** · `src/base/card.ts:32-64` · interface · ×13 files · ×59 uses

```ts
export interface FactoryCard
```

Version 1 (contract `cards`). A renderer ignores fields it does not know.

<a id="interface-CardRow"></a>

**`CardRow`** · `src/base/card.ts:9` · type · ×3 files · ×12 uses

```ts
export type CardRow
```

<a id="interface-CardFinding"></a>

**`CardFinding`** · `src/base/card.ts:10` · type · ×2 files · ×5 uses

```ts
export type CardFinding
```

<a id="interface-CardTask"></a>

**`CardTask`** · `src/base/card.ts:14` · type · ×2 files · ×3 uses

```ts
export type CardTask
```

A wave's task; `commit` the one it landed, absent when it landed none.

<a id="interface-CardKind"></a>

**`CardKind`** · `src/base/card.ts:7` · type · ×1 files · ×2 uses

```ts
export type CardKind
```

The card model: the one view model of every factory event (contract `cards`), its types and `card()`, which builds one.
The cards of each event and their text live in `views/cards.ts`; every area may import the model.
- `FactoryCard.cost` is in cents, every other cost in unrounded dollars. A card has no undefined field and no empty
  list: it survives a JSON round trip unchanged

<a id="interface-CardSection"></a>

**`CardSection`** · `src/base/card.ts:29` · type · ×1 files · ×4 uses

```ts
export type CardSection
```

One section of a plan's summary; `items` is never empty.

<a id="interface-CardSpecification"></a>

**`CardSpecification`** · `src/base/card.ts:16-27` · type · ×1 files · ×1 uses

```ts
export type CardSpecification
```

One specification of a landed plan; `cost` in DOLLARS, unlike `FactoryCard.cost`.

<a id="interface-CardTone"></a>

**`CardTone`** · `src/base/card.ts:8` · type · ×1 files · ×5 uses

```ts
export type CardTone
```

<a id="interface-CardCommit"></a>

**`CardCommit`** · `src/base/card.ts:12` · type · ×0 files · ×0 uses

```ts
export type CardCommit
```

A commit: `sha` short (8 characters), `subject` its subject line.
