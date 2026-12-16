# `src/pi/scout-tool.ts`

The `scout` tool and scout tracker: starts scouts via the CLI child, waits, and holds a coder's turn for reports.

`registerScoutTool` registers `scout` (schema taken from the `scouts.start` action spec); variants: supervisor/coder (wait optional, tier choosable) and a factory agent's (`isReview`: always waits, no tier/repo). `createScoutTracker` starts scouts through `callFactoryToolChild`, polls `scouts.get`, claims a supervisor's waited report with `notices.claim` so the notifier does not deliver it twice, and for a coder keeps `owed` scouts that `held` (the agent_before_settle hook) waits for before the turn ends, returning report messages. Refused inside a scout's own pi.

Consumes:
- tool.ts callFactoryToolChild, factoryCall, factoryView, cliJsonSync
- views/cards.ts present, scoutCard, scoutEndTitle
- agent-values.ts isScoutPi
- answers.ts FINAL_SCOUT_STATES

Provides:
- SCOUT_TOOL_NAME, SCOUT_REPORT_TYPE, SCOUT_TOOL_DESCRIPTION
- ScoutTracker, ScoutToolOptions, ScoutReportDraft
- createScoutTracker, registerScoutTool, scoutEnded, scoutReportText

Invariants:
- One report per scout: waited call and notifier claim the same key in the core
- A waited call ends after 15 min at the latest, answering what it has
- A scout starts no scout
- The notifier skips scouts a call waits for (`waiting`)

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)

## Imported by

- [`src/pi/reviewer-tool.ts`](reviewer-tool.ts.md)
- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)
- [`src/pi/task-session.ts`](task-session.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ScoutTracker`](#interface-ScoutTracker) | interface | ×3 | ×3 |  | `src/pi/scout-tool.ts:48-55` |
| [`createScoutTracker`](#interface-createScoutTracker) | function | ×2 | ×3 |  | `src/pi/scout-tool.ts:72-134` |
| [`registerScoutTool`](#interface-registerScoutTool) | function | ×2 | ×3 | Registers `scout`; answers the tracker the extension holds the turn end with. `isReview`: a factory agent's scout,… | `src/pi/scout-tool.ts:140-175` |
| [`SCOUT_REPORT_TYPE`](#interface-SCOUT_REPORT_TYPE) | constant | ×0 | ×0 | The custom message that carries a scout's report to a coder. | `src/pi/scout-tool.ts:21` |
| [`SCOUT_TOOL_DESCRIPTION`](#interface-SCOUT_TOOL_DESCRIPTION) | constant | ×0 | ×0 |  | `src/pi/scout-tool.ts:23-30` |
| [`SCOUT_TOOL_NAME`](#interface-SCOUT_TOOL_NAME) | constant | ×0 | ×0 |  | `src/pi/scout-tool.ts:19` |
| [`ScoutReportDraft`](#interface-ScoutReportDraft) | type | ×0 | ×0 |  | `src/pi/scout-tool.ts:57` |
| [`ScoutToolOptions`](#interface-ScoutToolOptions) | interface | ×0 | ×0 |  | `src/pi/scout-tool.ts:41-46` |
| [`scoutEnded`](#interface-scoutEnded) | function | ×0 | ×0 |  | `src/pi/scout-tool.ts:59-61` |
| [`scoutReportText`](#interface-scoutReportText) | function | ×0 | ×0 | `factory: scout &lt;id> reported` (or how it ended) and its card's text. | `src/pi/scout-tool.ts:64-67` |

<a id="interface-ScoutTracker"></a>

**`ScoutTracker`** · `src/pi/scout-tool.ts:48-55` · interface · ×3 files · ×3 uses

```ts
export interface ScoutTracker
```

<a id="interface-createScoutTracker"></a>

**`createScoutTracker`** · `src/pi/scout-tool.ts:72-134` · function · ×2 files · ×3 uses

```ts
export function createScoutTracker(options: ScoutToolOptions): ScoutTracker
```

<a id="interface-registerScoutTool"></a>

**`registerScoutTool`** · `src/pi/scout-tool.ts:140-175` · function · ×2 files · ×3 uses

```ts
export function registerScoutTool(pi: ExtensionAPI, tracker: ScoutTracker, isReview = false): void
```

Registers `scout`; answers the tracker the extension holds the turn end with.
`isReview`: a factory agent's scout, which always waits and explores the agent's own folder (its pi-slot).

<a id="interface-SCOUT_REPORT_TYPE"></a>

**`SCOUT_REPORT_TYPE`** · `src/pi/scout-tool.ts:21` · constant · ×0 files · ×0 uses

```ts
export const SCOUT_REPORT_TYPE
```

The custom message that carries a scout's report to a coder.

<a id="interface-SCOUT_TOOL_DESCRIPTION"></a>

**`SCOUT_TOOL_DESCRIPTION`** · `src/pi/scout-tool.ts:23-30` · constant · ×0 files · ×0 uses

```ts
export const SCOUT_TOOL_DESCRIPTION
```

<a id="interface-SCOUT_TOOL_NAME"></a>

**`SCOUT_TOOL_NAME`** · `src/pi/scout-tool.ts:19` · constant · ×0 files · ×0 uses

```ts
export const SCOUT_TOOL_NAME
```

<a id="interface-ScoutReportDraft"></a>

**`ScoutReportDraft`** · `src/pi/scout-tool.ts:57` · type · ×0 files · ×0 uses

```ts
export type ScoutReportDraft
```

<a id="interface-ScoutToolOptions"></a>

**`ScoutToolOptions`** · `src/pi/scout-tool.ts:41-46` · interface · ×0 files · ×0 uses

```ts
export interface ScoutToolOptions
```

<a id="interface-scoutEnded"></a>

**`scoutEnded`** · `src/pi/scout-tool.ts:59-61` · function · ×0 files · ×0 uses

```ts
export function scoutEnded(scout: ScoutView): boolean
```

<a id="interface-scoutReportText"></a>

**`scoutReportText`** · `src/pi/scout-tool.ts:64-67` · function · ×0 files · ×0 uses

```ts
export function scoutReportText(scout: ScoutView): string
```

`factory: scout <id> reported` (or how it ended) and its card's text.
