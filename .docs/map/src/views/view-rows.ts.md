# `src/views/view-rows.ts`

The factory tree and agents table view model (contract factory-tree) every surface renders; pure.

`factoryTree(input, now)` builds three groups: `now` (work at it or waiting for a ruling, open workspaces included), `plans` (brainstorm row, then open plans and open waves without a plan), `history` (ended plans, waves without a plan, finished tasks outside a wave), with a header (active count, session cost, per-task averages over the last 10 ended plans) and `unknown`. `agentTable` gives the agents of one window with a foot of per-type sums and session totals. Input is `TreeInput` (state files only). Raw numbers and nested rows: formatting, widths and open state belong to the surface.

Consumes:
- WaveLook (wave/wave-views.ts), EndedFold (wave/wave-record.ts), RECENT_WAVES_MS (wave/wave-store.ts)
- recordGraph (plan/brainstorm-graph.ts), MapReport (agents/map-use.ts)
- agents/metrics aggregates
- cards.ts slotWait/unreachableTasks, agent-view.ts scrub
- WorkspaceView (answers.ts) in TreeInput.workspaces

Provides:
- factoryTree, agentTable, TreeInput, TreeWave, PlanIdentity, LISTED_WINDOW

Invariants:
- Row ids start with their group (`now/`, `plans/`, `history/`): a wave may stand in `now` and under its plan
- A plan is a brainstorm plan: its stores share one identity (TreeInput.planIdentities); a store no plan record claims is a plan of its own
- The table's totals and the header cost are the session's runs (`sessionRuns`), so they agree by construction
- Open rows order by needs-ruling first, then oldest first; history by newest end first
- Every row text is whitespace-collapsed and scrubbed (`rowText`)
- A workspace row (id `workspace:<id>`, kind workspace) stands in `now` only: title split into prefix/description, status its state, cost its own, its branch the one fact; type, detail, count and time null
- A workspace's mark: attention in conflict or with a refused lastLand (sorts first), working while landing or reviewing, else waiting
- A workspace's cost is not in the header's session cost or the agents table

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/agents/map-use.ts`](../agents/map-use.ts.md)
- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/brainstorm-graph.ts`](../plan/brainstorm-graph.ts.md)
- [`src/views/agent-view.ts`](agent-view.ts.md)
- [`src/views/cards.ts`](cards.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Imported by

- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/pi/notifier.ts`](../pi/notifier.ts.md)
- [`src/pi/supervisor-session.ts`](../pi/supervisor-session.ts.md)
- [`src/views/tree-input.ts`](tree-input.ts.md)
- [`src/views/view-fixtures.ts`](view-fixtures.ts.md)
- [`src/views/wave-answers.ts`](wave-answers.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`TreeInput`](#interface-TreeInput) | type | ×5 | ×9 | What `factoryTree` and `agentTable` are built from: state files only. `ended`: the folds of the session's ended waves… | `src/views/view-rows.ts:464-476` |
| [`LISTED_WINDOW`](#interface-LISTED_WINDOW) | constant | ×4 | ×4 | The agents window of a listing without `all`: its waves' window. | `src/views/view-rows.ts:44` |
| [`agentTable`](#interface-agentTable) | function | ×3 | ×3 | The agents of `input.window`: every agent of the listed waves, and each plan agent and agent outside a wave that is… | `src/views/view-rows.ts:550-558` |
| [`factoryTree`](#interface-factoryTree) | function | ×3 | ×3 | `now`: ISO time, the end of everything still open. | `src/views/view-rows.ts:506-544` |
| [`TreeWave`](#interface-TreeWave) | type | ×2 | ×3 | A wave for the tree: its view with its agents and runs and when it began and ended. | `src/views/view-rows.ts:41` |
| [`PlanIdentity`](#interface-PlanIdentity) | type | ×1 | ×2 | A brainstorm plan (contract waves-list-answer, tree): `key` `&lt;basename of the brainstorm repo>/&lt;plan_name>`, `name` its… | `src/views/view-rows.ts:456` |

<a id="interface-TreeInput"></a>

**`TreeInput`** · `src/views/view-rows.ts:464-476` · type · ×5 files · ×9 uses

```ts
export type TreeInput
```

What `factoryTree` and `agentTable` are built from: state files only. `ended`: the folds of the session's ended waves
left out of `waves`; `unknown`: those of them whose record could not be read or computed; `maps`, `planIdentities`:
by plan store, every store of `waves`, `ended` and `plans` has its identity; `others`: the agents outside the waves and plans (`sessionAgents`);
`workspaces`: the open workspaces of the listing; `window`: which agents the table's rows are; `at`: ISO, when it was read.

<a id="interface-LISTED_WINDOW"></a>

**`LISTED_WINDOW`** · `src/views/view-rows.ts:44` · constant · ×4 files · ×4 uses

```ts
export const LISTED_WINDOW: Window
```

The agents window of a listing without `all`: its waves' window.

<a id="interface-agentTable"></a>

**`agentTable`** · `src/views/view-rows.ts:550-558` · function · ×3 files · ×3 uses

```ts
export function agentTable(read: TreeInput, now: string): AgentTable
```

The agents of `input.window`: every agent of the listed waves, and each plan agent and agent outside a wave that is
active or started within the window before `now` (all of them for window `all`). `now`: ISO time.

<a id="interface-factoryTree"></a>

**`factoryTree`** · `src/views/view-rows.ts:506-544` · function · ×3 files · ×3 uses

```ts
export function factoryTree(read: TreeInput, now: string): FactoryTree
```

`now`: ISO time, the end of everything still open.

<a id="interface-TreeWave"></a>

**`TreeWave`** · `src/views/view-rows.ts:41` · type · ×2 files · ×3 uses

```ts
export type TreeWave
```

A wave for the tree: its view with its agents and runs and when it began and ended.

<a id="interface-PlanIdentity"></a>

**`PlanIdentity`** · `src/views/view-rows.ts:456` · type · ×1 files · ×2 uses

```ts
export type PlanIdentity
```

A brainstorm plan (contract waves-list-answer, tree): `key` `<basename of the brainstorm repo>/<plan_name>`, `name` its `plan_name`; a store no plan record claims: `key` the store.
