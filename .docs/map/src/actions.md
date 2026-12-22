# `src/actions`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                        | Description |
| ----------------------------------------------------------- | --- |
| [`action.ts`](actions/action.ts.md)                         | `action()` and `namespace()` declarations, shared param schemas and helpers, and the action-list text. |
| [`actions-brainstorm.ts`](actions/actions-brainstorm.ts.md) | Brainstorm namespace: brainstorm.get, brainstorm.call (as the user), brainstorm.open, and architect-turn notices. |
| [`actions-contexts.ts`](actions/actions-contexts.ts.md)     | contexts.get: the recorded launch contexts and cache share of an agent by handle &lt;type>:&lt;id>. |
| [`actions-contracts.ts`](actions/actions-contracts.ts.md)   | contracts.apply: change one contract fact (a memory-store op) and tell the waves that list it. |
| [`actions-decisions.ts`](actions/actions-decisions.ts.md)   | The decisions namespace: lists a session's decisions and records ones the supervisor took on the owner's behalf. |
| [`actions-gates.ts`](actions/actions-gates.ts.md)           | gates.prove: run a branch's merge_gates in the background, plus notices of ended/interrupted proofs. |
| [`actions-grants.ts`](actions/actions-grants.ts.md)         | The grants namespace: the CLI-only steps through which a thread outside the factory's process (a gigachad thread)… |
| [`actions-help.ts`](actions/actions-help.ts.md)             | help: one action's full text, or every action one line each. |
| [`actions-insights.ts`](actions/actions-insights.ts.md)     | The insights namespace: `insights`, the waves' tables aggregated (`stats/insights.ts`, contracts insights-answer and… |
| [`actions-map.ts`](actions/actions-map.ts.md)               | The map namespace: `map.agentView`, what an agent of a role sees of a repository's map (`agentMapView`), part by part… |
| [`actions-notices.ts`](actions/actions-notices.ts.md)       | notices.pending and notices.claim: the notifier's look in the core, claiming what is due to a session. |
| [`actions-plans.ts`](actions/actions-plans.ts.md)           | plans.finish, plans.get, plans.report, points.close, and the land-hook notice. |
| [`actions-release.ts`](actions/actions-release.ts.md)       | The release namespace: `release.status`, the factory's release against its repository's master, and `release.promote`,… |
| [`actions-scouts.ts`](actions/actions-scouts.ts.md)         | scouts.start and scouts.get over the scout domain, plus the supervisor's notice of an ended scout. |
| [`actions-settings.ts`](actions/actions-settings.ts.md)     | Settings namespace: models.get/set, repos.list/add, branches.list, settings.get/set, config.get/write. |
| [`actions-tasks.ts`](actions/actions-tasks.ts.md)           | tasks.* actions: list, get, timeline, diff, start, retry, cancel, remove, message, wait, update. |
| [`actions-waves.ts`](actions/actions-waves.ts.md)           | waves.* actions: start, add, get, table, list, retry, cancel, remove, message, update. |
| [`actions-workspaces.ts`](actions/actions-workspaces.ts.md) | The workspaces namespace (contract `workspaces`): an outside agent's long-lived worktree, opened, read, synced, landed,… |
| [`factory-tool.ts`](actions/factory-tool.ts.md)             | The `factory` Pi tool built from ACTIONS: role-scoped description, merged schema, call and view. |
| [`namespaces.ts`](actions/namespaces.ts.md)                 | The namespace list, the ACTIONS table, ActionName types and callAction (params checked once by schema). |

## Imports from

- [`src/`](../src.md)
- [`src/agents/`](agents.md)
- [`src/base/`](base.md)
- [`src/notify/`](notify.md)
- [`src/plan/`](plan.md)
- [`src/stats/`](stats.md)
- [`src/task/`](task.md)
- [`src/views/`](views.md)
- [`src/wave/`](wave.md)
- [`src/workspace/`](workspace.md)

## Imported by

- [`scripts/`](../scripts.md)
- [`src/`](../src.md)
- [`src/pi/`](pi.md)
- [`src/plan/`](plan.md)
- [`src/wave/`](wave.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`callAction`](actions/namespaces.ts.md#interface-callAction) | function | ×5 | ×8 | Runs the action `name` with `params` (`CallOptions`). Resolves with plain JSON, rejects with a `FactoryError`. | `src/actions/namespaces.ts:131` |
| [`ActionResult`](actions/namespaces.ts.md#interface-ActionResult) | type | ×3 | ×3 | What the action `N` answers. | `src/actions/namespaces.ts:72` |
| [`callFactoryTool`](actions/factory-tool.ts.md#interface-callFactoryTool) | function | ×3 | ×5 | Runs one `factory` tool call: `result` the full view, `card` and `text` its view (`actionView`). An action the agent is… | `src/actions/factory-tool.ts:90-102` |
| [`ACTIONS`](actions/namespaces.ts.md#interface-ACTIONS) | constant | ×2 | ×6 | Every namespace's actions, in the namespaces' order. Two namespaces naming one action fail on load. | `src/actions/namespaces.ts:75-83` |
| [`ActionName`](actions/namespaces.ts.md#interface-ActionName) | type | ×2 | ×1 | The name of an action of a namespace in `NAMESPACES`. | `src/actions/namespaces.ts:67` |
| [`primaryOf`](actions/action.ts.md#interface-primaryOf) | function | ×2 | ×2 | The primary checkout of the repository `repo` is in. | `src/actions/action.ts:171-178` |
| [`ActionSpec`](actions/action.ts.md#interface-ActionSpec) | interface | ×1 | ×0 | What an action's JSON holds. | `src/actions/action.ts:45-53` |
| [`CallOptions`](actions/namespaces.ts.md#interface-CallOptions) | interface | ×1 | ×0 | `cwd`: where relative `repo` params start. `signal`: aborts a `tasks.start` before its runner is spawned. `env`: the… | `src/actions/namespaces.ts:91-97` |
| [`actionView`](actions/factory-tool.ts.md#interface-actionView) | function | ×1 | ×2 | The card of `name`'s result from its view, and the agent's text of it; with a cause (`decisions.ts`) the card is a… | `src/actions/factory-tool.ts:135-150` |
| [`agentActions`](actions/action.ts.md#interface-agentActions) | function | ×1 | ×1 | The action list, one line per action: `name {params} - summary`. With `name`: that action's summary and every param in… | `src/actions/action.ts:223-230` |
| [`factoryToolDescription`](actions/factory-tool.ts.md#interface-factoryToolDescription) | function | ×1 | ×1 | The opening sentence, the blurb of each namespace offering an action (namespaces' order), how answers work. | `src/actions/factory-tool.ts:23-32` |
| [`factoryToolParameters`](actions/factory-tool.ts.md#interface-factoryToolParameters) | function | ×1 | ×1 | `action` and every param key of `actions` once, described by `PARAM_DESCRIPTIONS` else its first action. Keys whose… | `src/actions/factory-tool.ts:63-81` |
| [`hasView`](actions/factory-tool.ts.md#interface-hasView) | function | ×1 | ×1 | Whether an agent may call `name`: it has a view. | `src/actions/factory-tool.ts:38-40` |
| [`offeredActions`](actions/factory-tool.ts.md#interface-offeredActions) | function | ×1 | ×1 | The actions the `factory` tool offers `role`: its callable ones, the supervisor's but the repair actions. | `src/actions/factory-tool.ts:52-55` |

**`callAction`** · `src/actions/namespaces.ts:131` · function · ×5 files · ×8 uses

```ts
export async function callAction<N extends ActionName>(name: N, params?: unknown, options?: CallOptions): Promise<ActionResult<N>>
```

Runs the action `name` with `params` (`CallOptions`). Resolves with plain JSON, rejects with a `FactoryError`.

**`ActionResult`** · `src/actions/namespaces.ts:72` · type · ×3 files · ×3 uses

```ts
export type ActionResult<N extends ActionName>
```

What the action `N` answers.

**`callFactoryTool`** · `src/actions/factory-tool.ts:90-102` · function · ×3 files · ×5 uses

```ts
export async function callFactoryTool(params: unknown, role: ToolRole, options: ToolCallOptions): Promise<{ text: string; result: unknown; card: FactoryCard }>
```

Runs one `factory` tool call: `result` the full view, `card` and `text` its view (`actionView`). An action the agent
is not offered (a timeline, one its role does not declare) is as unknown as a made-up one.

**`ACTIONS`** · `src/actions/namespaces.ts:75-83` · constant · ×2 files · ×6 uses

```ts
export const ACTIONS
```

Every namespace's actions, in the namespaces' order. Two namespaces naming one action fail on load.

**`ActionName`** · `src/actions/namespaces.ts:67` · type · ×2 files · ×1 uses

```ts
export type ActionName
```

The name of an action of a namespace in `NAMESPACES`.

**`primaryOf`** · `src/actions/action.ts:171-178` · function · ×2 files · ×2 uses

```ts
export async function primaryOf(repo: string, cwd: string | undefined): Promise<string>
```

The primary checkout of the repository `repo` is in.

**`ActionSpec`** · `src/actions/action.ts:45-53` · interface · ×1 files · ×0 uses

```ts
export interface ActionSpec
```

What an action's JSON holds.

**`CallOptions`** · `src/actions/namespaces.ts:91-97` · interface · ×1 files · ×0 uses

```ts
export interface CallOptions
```

`cwd`: where relative `repo` params start. `signal`: aborts a `tasks.start` before its runner is spawned. `env`: the
environment of every runner the action starts (default `process.env`). `origin`: the calling Pi session's id
(`tasks.start` and `waves.start` record it); the CLI gives none. `sender`: who a message to a task is from, the
supervisor unless the orchestrator's `factory` tool calls.

**`actionView`** · `src/actions/factory-tool.ts:135-150` · function · ×1 files · ×2 uses

```ts
export function actionView(name: string, params: unknown, result: unknown, cause: Cause | null = null): { card: FactoryCard; text: string }
```

The card of `name`'s result from its view, and the agent's text of it; with a cause (`decisions.ts`) the
card is a decision, answering the notice key the cause names. A view that fails is a receipt, never a failure.

**`agentActions`** · `src/actions/action.ts:223-230` · function · ×1 files · ×1 uses

```ts
export function agentActions(actions: Readonly<Record<string, ActionSpec>>, name?: string): string
```

The action list, one line per action: `name {params} - summary`. With `name`: that action's summary and every param
in full (type, bounds, description, nested fields), then its `help` text.

**`factoryToolDescription`** · `src/actions/factory-tool.ts:23-32` · function · ×1 files · ×1 uses

```ts
export function factoryToolDescription(actions: readonly ActionName[]): string
```

The opening sentence, the blurb of each namespace offering an action (namespaces' order), how answers work.

**`factoryToolParameters`** · `src/actions/factory-tool.ts:63-81` · function · ×1 files · ×1 uses

```ts
export function factoryToolParameters(actions: readonly ActionName[]): { type: "object"; required: ["action"]; properties: Record<string, JsonSchema> }
```

`action` and every param key of `actions` once, described by `PARAM_DESCRIPTIONS` else its first action. Keys whose
shapes differ become `anyOf` the distinct shapes, so every action's arguments pass; the core checks each call exactly.

**`hasView`** · `src/actions/factory-tool.ts:38-40` · function · ×1 files · ×1 uses

```ts
export function hasView(name: string): boolean
```

Whether an agent may call `name`: it has a view.

**`offeredActions`** · `src/actions/factory-tool.ts:52-55` · function · ×1 files · ×1 uses

```ts
export function offeredActions(role: ToolRole): ActionName[]
```

The actions the `factory` tool offers `role`: its callable ones, the supervisor's but the repair actions.
