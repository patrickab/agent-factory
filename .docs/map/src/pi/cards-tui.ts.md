# `src/pi/cards-tui.ts`

Draws FactoryCards in Pi's TUI (notices, brainstorm diffs, factory tool results) with an agent-text switch.

The only module that draws a card. `cardLines` renders a card collapsed (limited rows, finding counts, 8 text lines) or expanded; `CardComponent` caches by width and by the switch state read at render time; `factoryToolRenderers` gives the `factory` tool its call/result rendering; `registerCardRenderers` registers the notice and `brainstorm-diff` message renderers, the notice entry renderer, and the Alt+V shortcut that toggles every card between readable and the agent's text.

Consumes:
- base/card.ts FactoryCard
- brainstorm-session.ts BRAINSTORM_DIFF
- pi-tui Markdown/Text, pi-coding-agent theme
- util.ts dollars, duration, splitTitle

Provides:
- FACTORY_ICON, CARD_SWITCH_KEY, NOTICE_TYPE (`factory-notice`), CardSwitch, CardTheme
- cardLines, agentTextLines, CardComponent
- asCard, detailsCard, contentText
- factoryToolRenderers, registerCardRenderers

Invariants:
- No line is wider than the width it renders at
- A message or entry without a valid v1 card falls back to Pi's own rendering
- The switch is read at render time so a toggle redraws cards already shown
- A notice entry's agent-text view shows its `brief`: exactly what the model has
- The notice message renderer stays for notices from before entries (shown messages)

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/brainstorm-session.ts`](brainstorm-session.ts.md)

## Imported by

- [`src/pi/index.ts`](index.ts.md)
- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`CardSwitch`](#interface-CardSwitch) | interface | ×1 | ×1 | The session's switch: `agentText` shows the agent's text in place of every card. | `src/pi/cards-tui.ts:27-29` |
| [`NOTICE_TYPE`](#interface-NOTICE_TYPE) | constant | ×1 | ×2 | The custom type of a factory notice: its hidden message to the model and its entry in the transcript. | `src/pi/cards-tui.ts:264` |
| [`factoryToolRenderers`](#interface-factoryToolRenderers) | function | ×1 | ×1 | The `factory` tool's `renderCall` and `renderResult`. | `src/pi/cards-tui.ts:243-261` |
| [`registerCardRenderers`](#interface-registerCardRenderers) | function | ×1 | ×1 | The notice and `brainstorm-diff` renderers and the Alt+V switch; answers the switch the `factory` tool's renderers… | `src/pi/cards-tui.ts:273-297` |
| [`CARD_SWITCH_KEY`](#interface-CARD_SWITCH_KEY) | constant | ×0 | ×0 | The key that toggles every card between readable and the agent's text. | `src/pi/cards-tui.ts:17` |
| [`CardComponent`](#interface-CardComponent) | class | ×0 | ×0 | One card, readable or the agent's text as the switch says at render time; `pad` columns on both sides. | `src/pi/cards-tui.ts:214-240` |
| [`CardRenderOptions`](#interface-CardRenderOptions) | interface | ×0 | ×0 |  | `src/pi/cards-tui.ts:31-35` |
| [`CardTheme`](#interface-CardTheme) | type | ×0 | ×0 |  | `src/pi/cards-tui.ts:24` |
| [`FACTORY_ICON`](#interface-FACTORY_ICON) | constant | ×0 | ×0 | The factory's icon, on every card and every `factory` tool call. | `src/pi/cards-tui.ts:15` |
| [`agentTextLines`](#interface-agentTextLines) | function | ×0 | ×0 | The agent's text of a card, as the agent has it in context. | `src/pi/cards-tui.ts:208-211` |
| [`asCard`](#interface-asCard) | function | ×0 | ×0 | A `FactoryCard` of version 1 in `value`, else undefined: a renderer ignores what it does not know. | `src/pi/cards-tui.ts:38-42` |
| [`cardLines`](#interface-cardLines) | function | ×0 | ×0 | The readable card as lines, none wider than `width`. | `src/pi/cards-tui.ts:108-205` |
| [`contentText`](#interface-contentText) | function | ×0 | ×0 | The text of a message's or tool result's content. | `src/pi/cards-tui.ts:50-57` |
| [`detailsCard`](#interface-detailsCard) | function | ×0 | ×0 | The card of a message's or tool result's `details` (`{key, card}` or `{result, card}`). | `src/pi/cards-tui.ts:45-47` |

<a id="interface-CardSwitch"></a>

**`CardSwitch`** · `src/pi/cards-tui.ts:27-29` · interface · ×1 files · ×1 uses

```ts
export interface CardSwitch
```

The session's switch: `agentText` shows the agent's text in place of every card.

<a id="interface-NOTICE_TYPE"></a>

**`NOTICE_TYPE`** · `src/pi/cards-tui.ts:264` · constant · ×1 files · ×2 uses

```ts
export const NOTICE_TYPE
```

The custom type of a factory notice: its hidden message to the model and its entry in the transcript.

<a id="interface-factoryToolRenderers"></a>

**`factoryToolRenderers`** · `src/pi/cards-tui.ts:243-261` · function · ×1 files · ×1 uses

```ts
export function factoryToolRenderers(view: CardSwitch)
```

The `factory` tool's `renderCall` and `renderResult`.

<a id="interface-registerCardRenderers"></a>

**`registerCardRenderers`** · `src/pi/cards-tui.ts:273-297` · function · ×1 files · ×1 uses

```ts
export function registerCardRenderers(pi: ExtensionAPI, view: CardSwitch = { agentText: false }): CardSwitch
```

The notice and `brainstorm-diff` renderers and the Alt+V switch; answers the switch the `factory` tool's renderers share.
A notice's message renderer draws the notices from before their entries, which were shown messages.

<a id="interface-CARD_SWITCH_KEY"></a>

**`CARD_SWITCH_KEY`** · `src/pi/cards-tui.ts:17` · constant · ×0 files · ×0 uses

```ts
export const CARD_SWITCH_KEY
```

The key that toggles every card between readable and the agent's text.

<a id="interface-CardComponent"></a>

**`CardComponent`** · `src/pi/cards-tui.ts:214-240` · class · ×0 files · ×0 uses

```ts
export class CardComponent implements Component
```

One card, readable or the agent's text as the switch says at render time; `pad` columns on both sides.

<a id="interface-CardRenderOptions"></a>

**`CardRenderOptions`** · `src/pi/cards-tui.ts:31-35` · interface · ×0 files · ×0 uses

```ts
export interface CardRenderOptions
```

<a id="interface-CardTheme"></a>

**`CardTheme`** · `src/pi/cards-tui.ts:24` · type · ×0 files · ×0 uses

```ts
export type CardTheme
```

<a id="interface-FACTORY_ICON"></a>

**`FACTORY_ICON`** · `src/pi/cards-tui.ts:15` · constant · ×0 files · ×0 uses

```ts
export const FACTORY_ICON
```

The factory's icon, on every card and every `factory` tool call.

<a id="interface-agentTextLines"></a>

**`agentTextLines`** · `src/pi/cards-tui.ts:208-211` · function · ×0 files · ×0 uses

```ts
export function agentTextLines(text: string, theme: CardTheme, width: number): string[]
```

The agent's text of a card, as the agent has it in context.

<a id="interface-asCard"></a>

**`asCard`** · `src/pi/cards-tui.ts:38-42` · function · ×0 files · ×0 uses

```ts
export function asCard(value: unknown): FactoryCard | undefined
```

A `FactoryCard` of version 1 in `value`, else undefined: a renderer ignores what it does not know.

<a id="interface-cardLines"></a>

**`cardLines`** · `src/pi/cards-tui.ts:108-205` · function · ×0 files · ×0 uses

```ts
export function cardLines(card: FactoryCard, options: CardRenderOptions, theme: CardTheme, width: number): string[]
```

The readable card as lines, none wider than `width`.

<a id="interface-contentText"></a>

**`contentText`** · `src/pi/cards-tui.ts:50-57` · function · ×0 files · ×0 uses

```ts
export function contentText(content: unknown): string
```

The text of a message's or tool result's content.

<a id="interface-detailsCard"></a>

**`detailsCard`** · `src/pi/cards-tui.ts:45-47` · function · ×0 files · ×0 uses

```ts
export function detailsCard(details: unknown): FactoryCard | undefined
```

The card of a message's or tool result's `details` (`{key, card}` or `{result, card}`).
