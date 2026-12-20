# `src/pi/scout-tool.ts`

The `scout` tool and scout tracker: starts scouts via the CLI child, waits, and holds a coder's turn for reports.

`registerScoutTool` registers `scout` (schema from the `scouts.start` action spec) for a supervisor/coder (wait optional, tier choosable) or, with `isReview`, a factory agent (`REVIEW_SCOUT`: always waits, no wait/repo/tier). The factory agent's variant is Pi-free (`REVIEW_SCOUT`, `reviewScoutCall`) so the agent tool table builds a thread's `scout` from it. `createScoutTracker` starts scouts through `callFactoryToolChild`, polls `scouts.get`, claims a supervisor's waited report with `notices.claim`, and for a coder keeps owed scouts that `held` waits for before the turn ends.

Consumes:
- tool.ts callFactoryToolChild, factoryCall, factoryView, cliJsonSync
- views/cards.ts present, scoutCard, scoutEndTitle
- agent-values.ts isScoutPi, agentChildEnv
- answers.ts FINAL_SCOUT_STATES

Provides:
- ScoutTracker with call(params, signal, ctx) and callAs(params, signal, {cwd, origin}) for callers without Pi's ctx
- REVIEW_SCOUT (spec; parameters() reads the schema from the CLI) and reviewScoutCall(tracker, params, signal, caller)
- createScoutTracker, registerScoutTool, scoutEnded, scoutReportText
- SCOUT_TOOL_NAME, SCOUT_REPORT_TYPE, SCOUT_TOOL_DESCRIPTION, ScoutCaller, ScoutToolOptions, ScoutReportDraft

Invariants:
- One report per scout: waited call and notifier claim the same key in the core
- A waited call ends after 15 min at the latest, answering what it has; a factory agent's late report is given up
- A scout starts no scout
- The notifier skips scouts a call waits for (`waiting`)
- A call's origin is the caller's session: Pi's session id, or a thread's engine session id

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

- [`src/pi/agent-tools.ts`](agent-tools.ts.md)
- [`src/pi/reviewer-tool.ts`](reviewer-tool.ts.md)
- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)
- [`src/pi/task-session.ts`](task-session.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ScoutTracker`](#interface-ScoutTracker) | interface | ×3 | ×3 |  | `src/pi/scout-tool.ts:53-62` |
| [`createScoutTracker`](#interface-createScoutTracker) | function | ×3 | ×4 |  | `src/pi/scout-tool.ts:79-144` |
| [`registerScoutTool`](#interface-registerScoutTool) | function | ×2 | ×3 | Registers `scout`; answers the tracker the extension holds the turn end with. `isReview`: a factory agent's scout… | `src/pi/scout-tool.ts:181-205` |
| [`REVIEW_SCOUT`](#interface-REVIEW_SCOUT) | constant | ×1 | ×5 | A factory agent's scout: it always waits and explores the agent's own folder (its pi-slot or thread workspace). | `src/pi/scout-tool.ts:152-164` |
| [`reviewScoutCall`](#interface-reviewScoutCall) | function | ×1 | ×1 | A factory agent's `scout` call through `tracker`: it waits, and a report that is late is given up. | `src/pi/scout-tool.ts:170-175` |
| [`SCOUT_REPORT_TYPE`](#interface-SCOUT_REPORT_TYPE) | constant | ×0 | ×0 | The custom message that carries a scout's report to a coder. | `src/pi/scout-tool.ts:23` |
| [`SCOUT_TOOL_DESCRIPTION`](#interface-SCOUT_TOOL_DESCRIPTION) | constant | ×0 | ×0 |  | `src/pi/scout-tool.ts:25-32` |
| [`SCOUT_TOOL_NAME`](#interface-SCOUT_TOOL_NAME) | constant | ×0 | ×0 |  | `src/pi/scout-tool.ts:21` |
| [`ScoutCaller`](#interface-ScoutCaller) | type | ×0 | ×0 | Who calls `scout`: the cwd the scout explores and the session its notices and joins are recorded for. | `src/pi/scout-tool.ts:41` |
| [`ScoutReportDraft`](#interface-ScoutReportDraft) | type | ×0 | ×0 |  | `src/pi/scout-tool.ts:64` |
| [`ScoutToolOptions`](#interface-ScoutToolOptions) | interface | ×0 | ×0 |  | `src/pi/scout-tool.ts:46-51` |
| [`scoutEnded`](#interface-scoutEnded) | function | ×0 | ×0 |  | `src/pi/scout-tool.ts:66-68` |
| [`scoutReportText`](#interface-scoutReportText) | function | ×0 | ×0 | `factory: scout &lt;id> reported` (or how it ended) and its card's text. | `src/pi/scout-tool.ts:71-74` |

<a id="interface-ScoutTracker"></a>

**`ScoutTracker`** · `src/pi/scout-tool.ts:53-62` · interface · ×3 files · ×3 uses

```ts
export interface ScoutTracker
```

<a id="interface-createScoutTracker"></a>

**`createScoutTracker`** · `src/pi/scout-tool.ts:79-144` · function · ×3 files · ×4 uses

```ts
export function createScoutTracker(options: ScoutToolOptions): ScoutTracker
```

<a id="interface-registerScoutTool"></a>

**`registerScoutTool`** · `src/pi/scout-tool.ts:181-205` · function · ×2 files · ×3 uses

```ts
export function registerScoutTool(pi: ExtensionAPI, tracker: ScoutTracker, isReview = false): void
```

Registers `scout`; answers the tracker the extension holds the turn end with.
`isReview`: a factory agent's scout (`REVIEW_SCOUT`).

<a id="interface-REVIEW_SCOUT"></a>

**`REVIEW_SCOUT`** · `src/pi/scout-tool.ts:152-164` · constant · ×1 files · ×5 uses

```ts
export const REVIEW_SCOUT
```

A factory agent's scout: it always waits and explores the agent's own folder (its pi-slot or thread workspace).

<a id="interface-reviewScoutCall"></a>

**`reviewScoutCall`** · `src/pi/scout-tool.ts:170-175` · function · ×1 files · ×1 uses

```ts
export async function reviewScoutCall(tracker: ScoutTracker, params: unknown, signal: AbortSignal | undefined, caller: ScoutCaller): Promise<ScoutCallAnswer>
```

A factory agent's `scout` call through `tracker`: it waits, and a report that is late is given up.

<a id="interface-SCOUT_REPORT_TYPE"></a>

**`SCOUT_REPORT_TYPE`** · `src/pi/scout-tool.ts:23` · constant · ×0 files · ×0 uses

```ts
export const SCOUT_REPORT_TYPE
```

The custom message that carries a scout's report to a coder.

<a id="interface-SCOUT_TOOL_DESCRIPTION"></a>

**`SCOUT_TOOL_DESCRIPTION`** · `src/pi/scout-tool.ts:25-32` · constant · ×0 files · ×0 uses

```ts
export const SCOUT_TOOL_DESCRIPTION
```

<a id="interface-SCOUT_TOOL_NAME"></a>

**`SCOUT_TOOL_NAME`** · `src/pi/scout-tool.ts:21` · constant · ×0 files · ×0 uses

```ts
export const SCOUT_TOOL_NAME
```

<a id="interface-ScoutCaller"></a>

**`ScoutCaller`** · `src/pi/scout-tool.ts:41` · type · ×0 files · ×0 uses

```ts
export type ScoutCaller
```

Who calls `scout`: the cwd the scout explores and the session its notices and joins are recorded for.

<a id="interface-ScoutReportDraft"></a>

**`ScoutReportDraft`** · `src/pi/scout-tool.ts:64` · type · ×0 files · ×0 uses

```ts
export type ScoutReportDraft
```

<a id="interface-ScoutToolOptions"></a>

**`ScoutToolOptions`** · `src/pi/scout-tool.ts:46-51` · interface · ×0 files · ×0 uses

```ts
export interface ScoutToolOptions
```

<a id="interface-scoutEnded"></a>

**`scoutEnded`** · `src/pi/scout-tool.ts:66-68` · function · ×0 files · ×0 uses

```ts
export function scoutEnded(scout: ScoutView): boolean
```

<a id="interface-scoutReportText"></a>

**`scoutReportText`** · `src/pi/scout-tool.ts:71-74` · function · ×0 files · ×0 uses

```ts
export function scoutReportText(scout: ScoutView): string
```

`factory: scout <id> reported` (or how it ended) and its card's text.
