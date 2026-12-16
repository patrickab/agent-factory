# `src/views/session-widget.ts`

Pure drawing and click model of the session widget: the factory tree and agents table on one grid, windowed by height.

`widgetLines` draws the `FactoryTree` and `AgentTable` of view-rows.ts on one column grid (marks, time, context, tier, type, name, prefix, description, cost, status), with an `Agents` section (closed by default, sortable columns) and `Now`/`Plans`/`History` sections. Returns painted lines with click ranges; `clicked`, `windowed`, `scrolled`, `dragged` update `WidgetState` (depth, toggled rows, sort, height, scroll). `cardsToRule` counts a session's attention notices not replaced by a later notice of the same subject nor answered by a decision card. Pure: no I/O, no colours (the canvas's `paint`), no clock (`frame` passed in).

Consumes:
- FactoryTree, AgentTable, TreeRow, Window types (answers.ts)
- dollars/duration/kiloTokens/plural (base/util.ts)

Provides:
- widgetLines, clicked, windowed, scrolled, dragged, initialWidgetState, cardsToRule
- WidgetState, WidgetClick, WidgetLine, WidgetView, WidgetCanvas, AGENT_COLUMNS, AgentColumn, AGENTS_ROW, SPINNER_FRAME_MS, MIN_WIDGET_LINES, columnTitle

Invariants:
- It builds no row itself: rows come from view-rows.ts
- A painted line's visible text is no wider than the canvas (counted per code point); the first click range holding a column wins
- Pi sets no widget height: the surface draws a window of the lines (first line always kept)
- A quiet contract, reviewer note or fix-task notice (`wave:<id>:<contract|note|fix>:<n>`) never replaces an open ruling
- AGENT_COLUMNS is the one home of that enumeration

State:
- WidgetState is kept per Pi session by the surface, not here

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/pi/supervisor-session.ts`](../pi/supervisor-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`MIN_WIDGET_LINES`](#interface-MIN_WIDGET_LINES) | constant | ×1 | ×1 | The header line and one more. | `src/views/session-widget.ts:521` |
| [`SPINNER_FRAME_MS`](#interface-SPINNER_FRAME_MS) | constant | ×1 | ×2 | Milliseconds a frame of `SPINNER` stays. | `src/views/session-widget.ts:91` |
| [`WidgetCanvas`](#interface-WidgetCanvas) | interface | ×1 | ×1 |  | `src/views/session-widget.ts:146-151` |
| [`WidgetLine`](#interface-WidgetLine) | interface | ×1 | ×1 |  | `src/views/session-widget.ts:132-139` |
| [`WidgetState`](#interface-WidgetState) | interface | ×1 | ×1 | What the user set by mouse; the surface keeps one per Pi session. | `src/views/session-widget.ts:109-118` |
| [`WidgetTone`](#interface-WidgetTone) | type | ×1 | ×1 |  | `src/views/session-widget.ts:21` |
| [`WidgetView`](#interface-WidgetView) | interface | ×1 | ×1 |  | `src/views/session-widget.ts:140-145` |
| [`cardsToRule`](#interface-cardsToRule) | function | ×1 | ×1 | The count of a session branch's cards waiting for a ruling: per subject the latest `factory-notice`, when its card's… | `src/views/session-widget.ts:41-61` |
| [`clicked`](#interface-clicked) | function | ×1 | ×2 | The state after `click`; `detail` leaves it as it is. | `src/views/session-widget.ts:156-172` |
| [`dragged`](#interface-dragged) | function | ×1 | ×1 | The state while the upper edge is dragged to the screen row `screenY`; `from` is where the button went down. | `src/views/session-widget.ts:543-546` |
| [`initialWidgetState`](#interface-initialWidgetState) | function | ×1 | ×2 | Depth `default`, nothing toggled, sorted by `started` ascending, height null, scroll 0. | `src/views/session-widget.ts:121-123` |
| [`scrolled`](#interface-scrolled) | function | ×1 | ×1 | The state after the wheel moved `delta` lines over `total` lines. | `src/views/session-widget.ts:536-540` |
| [`widgetLines`](#interface-widgetLines) | function | ×1 | ×1 | Every line of the widget, top to bottom. None when every group and the table have no rows and `rulings` is 0. | `src/views/session-widget.ts:360-432` |
| [`windowed`](#interface-windowed) | function | ×1 | ×1 | The lines drawn: all when `height` is null or holds them; else the first line, then `height - 1` lines from `1 +… | `src/views/session-widget.ts:529-533` |
| [`AGENTS_ROW`](#interface-AGENTS_ROW) | constant | ×0 | ×0 | The id of the `Agents` section's row in `WidgetState.toggled`. | `src/views/session-widget.ts:100` |
| [`AGENT_COLUMNS`](#interface-AGENT_COLUMNS) | constant | ×0 | ×0 | The agents table's columns in the order drawn. The one home of this enumeration. | `src/views/session-widget.ts:97` |
| [`AgentColumn`](#interface-AgentColumn) | type | ×0 | ×0 |  | `src/views/session-widget.ts:98` |
| [`WidgetClick`](#interface-WidgetClick) | type | ×0 | ×0 |  | `src/views/session-widget.ts:125-130` |
| [`WidgetDepth`](#interface-WidgetDepth) | type | ×0 | ×0 |  | `src/views/session-widget.ts:23` |
| [`columnTitle`](#interface-columnTitle) | constant | ×0 | ×0 | The head text of a column: `cacheHit` reads `cache`. | `src/views/session-widget.ts:244` |

<a id="interface-MIN_WIDGET_LINES"></a>

**`MIN_WIDGET_LINES`** · `src/views/session-widget.ts:521` · constant · ×1 files · ×1 uses

```ts
export const MIN_WIDGET_LINES
```

The header line and one more.

<a id="interface-SPINNER_FRAME_MS"></a>

**`SPINNER_FRAME_MS`** · `src/views/session-widget.ts:91` · constant · ×1 files · ×2 uses

```ts
export const SPINNER_FRAME_MS
```

Milliseconds a frame of `SPINNER` stays.

<a id="interface-WidgetCanvas"></a>

**`WidgetCanvas`** · `src/views/session-widget.ts:146-151` · interface · ×1 files · ×1 uses

```ts
export interface WidgetCanvas
```

<a id="interface-WidgetLine"></a>

**`WidgetLine`** · `src/views/session-widget.ts:132-139` · interface · ×1 files · ×1 uses

```ts
export interface WidgetLine
```

<a id="interface-WidgetState"></a>

**`WidgetState`** · `src/views/session-widget.ts:109-118` · interface · ×1 files · ×1 uses

```ts
export interface WidgetState
```

What the user set by mouse; the surface keeps one per Pi session.

<a id="interface-WidgetTone"></a>

**`WidgetTone`** · `src/views/session-widget.ts:21` · type · ×1 files · ×1 uses

```ts
export type WidgetTone
```

<a id="interface-WidgetView"></a>

**`WidgetView`** · `src/views/session-widget.ts:140-145` · interface · ×1 files · ×1 uses

```ts
export interface WidgetView
```

<a id="interface-cardsToRule"></a>

**`cardsToRule`** · `src/views/session-widget.ts:41-61` · function · ×1 files · ×1 uses

```ts
export function cardsToRule(branch: Iterable<unknown>): number
```

The count of a session branch's cards waiting for a ruling: per subject the latest `factory-notice`, when its card's
tone is `attention` (a quiet contract, reviewer note or fix-task notice replaces none) and no `factory` tool result after it carries a decision card that answers that subject.

<a id="interface-clicked"></a>

**`clicked`** · `src/views/session-widget.ts:156-172` · function · ×1 files · ×2 uses

```ts
export function clicked(state: WidgetState, click: WidgetClick): WidgetState
```

The state after `click`; `detail` leaves it as it is.

<a id="interface-dragged"></a>

**`dragged`** · `src/views/session-widget.ts:543-546` · function · ×1 files · ×1 uses

```ts
export function dragged(state: WidgetState, from: { lines: number; screenY: number }, screenY: number, maxLines: number): WidgetState
```

The state while the upper edge is dragged to the screen row `screenY`; `from` is where the button went down.

<a id="interface-initialWidgetState"></a>

**`initialWidgetState`** · `src/views/session-widget.ts:121-123` · function · ×1 files · ×2 uses

```ts
export function initialWidgetState(): WidgetState
```

Depth `default`, nothing toggled, sorted by `started` ascending, height null, scroll 0.

<a id="interface-scrolled"></a>

**`scrolled`** · `src/views/session-widget.ts:536-540` · function · ×1 files · ×1 uses

```ts
export function scrolled(state: WidgetState, delta: number, total: number): WidgetState
```

The state after the wheel moved `delta` lines over `total` lines.

<a id="interface-widgetLines"></a>

**`widgetLines`** · `src/views/session-widget.ts:360-432` · function · ×1 files · ×1 uses

```ts
export function widgetLines(view: WidgetView, state: WidgetState, canvas: WidgetCanvas): WidgetLine[]
```

Every line of the widget, top to bottom. None when every group and the table have no rows and `rulings` is 0.

<a id="interface-windowed"></a>

**`windowed`** · `src/views/session-widget.ts:529-533` · function · ×1 files · ×1 uses

```ts
export function windowed(lines: readonly WidgetLine[], state: Pick<WidgetState, "height" | "scroll">): WidgetLine[]
```

The lines drawn: all when `height` is null or holds them; else the first line, then `height - 1` lines from `1 + scroll` on.

<a id="interface-AGENTS_ROW"></a>

**`AGENTS_ROW`** · `src/views/session-widget.ts:100` · constant · ×0 files · ×0 uses

```ts
export const AGENTS_ROW
```

The id of the `Agents` section's row in `WidgetState.toggled`.

<a id="interface-AGENT_COLUMNS"></a>

**`AGENT_COLUMNS`** · `src/views/session-widget.ts:97` · constant · ×0 files · ×0 uses

```ts
export const AGENT_COLUMNS
```

The agents table's columns in the order drawn. The one home of this enumeration.

<a id="interface-AgentColumn"></a>

**`AgentColumn`** · `src/views/session-widget.ts:98` · type · ×0 files · ×0 uses

```ts
export type AgentColumn
```

<a id="interface-WidgetClick"></a>

**`WidgetClick`** · `src/views/session-widget.ts:125-130` · type · ×0 files · ×0 uses

```ts
export type WidgetClick
```

<a id="interface-WidgetDepth"></a>

**`WidgetDepth`** · `src/views/session-widget.ts:23` · type · ×0 files · ×0 uses

```ts
export type WidgetDepth
```

<a id="interface-columnTitle"></a>

**`columnTitle`** · `src/views/session-widget.ts:244` · constant · ×0 files · ×0 uses

```ts
export const columnTitle
```

The head text of a column: `cacheHit` reads `cache`.
