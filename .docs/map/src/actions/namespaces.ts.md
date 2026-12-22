# `src/actions/namespaces.ts`

The namespace list, the ACTIONS table, ActionName types and callAction (params checked once by schema).

NAMESPACES is one line per namespace module (order = action list, tool description and notice order). ACTIONS is built from them and throws on a duplicate name at load. callAction drops null/undefined params, refuses unknown param keys with the action's valid fields, defaults a required `repo` to cwd, validates with a pi-schema validator compiled on first use, runs the action with its context (sender defaults to supervisor), and maps MemoryStoreError and other errors to FactoryError. namespaceNotices turns looked items into every namespace's notices.

Consumes:
- every actions-*.ts module (including actions-insights.ts and actions-grants.ts)
- compile, Validator from @earendil-works/pi-schema
- MemoryStoreError from memory-store
- checked, FactoryError from src/base/util.ts
- MessageSender type from src/wave/wave-task-steps.ts

Provides:
- NAMESPACES, ACTIONS, ActionName, ActionResult, CallOptions (cwd, signal, env, origin, sender), callAction, namespaceNotices

Invariants:
- Only this module and tests import an actions-*.ts module
- A new namespace is one line here; help and notices get the table/notice function as arguments so no namespace imports this module
- Unknown param keys are refused as invalid before the schema check, naming them and listing the action's schema properties as valid fields
- A call without a sender is the supervisor's

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/actions/actions-brainstorm.ts`](actions-brainstorm.ts.md)
- [`src/actions/actions-contexts.ts`](actions-contexts.ts.md)
- [`src/actions/actions-contracts.ts`](actions-contracts.ts.md)
- [`src/actions/actions-decisions.ts`](actions-decisions.ts.md)
- [`src/actions/actions-gates.ts`](actions-gates.ts.md)
- [`src/actions/actions-grants.ts`](actions-grants.ts.md)
- [`src/actions/actions-help.ts`](actions-help.ts.md)
- [`src/actions/actions-insights.ts`](actions-insights.ts.md)
- [`src/actions/actions-map.ts`](actions-map.ts.md)
- [`src/actions/actions-notices.ts`](actions-notices.ts.md)
- [`src/actions/actions-plans.ts`](actions-plans.ts.md)
- [`src/actions/actions-release.ts`](actions-release.ts.md)
- [`src/actions/actions-scouts.ts`](actions-scouts.ts.md)
- [`src/actions/actions-settings.ts`](actions-settings.ts.md)
- [`src/actions/actions-tasks.ts`](actions-tasks.ts.md)
- [`src/actions/actions-waves.ts`](actions-waves.ts.md)
- [`src/actions/actions-workspaces.ts`](actions-workspaces.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)

## Imported by

- [`src/actions/action.ts`](action.ts.md)
- [`src/actions/factory-tool.ts`](factory-tool.ts.md)
- [`src/core.ts`](../core.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`callAction`](#interface-callAction) | function | ×6 | ×9 | Runs the action `name` with `params` (`CallOptions`). Resolves with plain JSON, rejects with a `FactoryError`. | `src/actions/namespaces.ts:131` |
| [`ActionName`](#interface-ActionName) | type | ×4 | ×9 | The name of an action of a namespace in `NAMESPACES`. | `src/actions/namespaces.ts:67` |
| [`ACTIONS`](#interface-ACTIONS) | constant | ×3 | ×12 | Every namespace's actions, in the namespaces' order. Two namespaces naming one action fail on load. | `src/actions/namespaces.ts:75-83` |
| [`ActionResult`](#interface-ActionResult) | type | ×3 | ×3 | What the action `N` answers. | `src/actions/namespaces.ts:72` |
| [`CallOptions`](#interface-CallOptions) | interface | ×2 | ×3 | `cwd`: where relative `repo` params start. `signal`: aborts a `tasks.start` before its runner is spawned. `env`: the… | `src/actions/namespaces.ts:91-97` |
| [`NAMESPACES`](#interface-NAMESPACES) | constant | ×1 | ×1 |  | `src/actions/namespaces.ts:36-54` |
| [`namespaceNotices`](#interface-namespaceNotices) | function | ×0 | ×0 | The notices of each namespace's items in `looked` (by namespace name), in the namespaces' order. | `src/actions/namespaces.ts:57-61` |

<a id="interface-callAction"></a>

**`callAction`** · `src/actions/namespaces.ts:131` · function · ×6 files · ×9 uses

```ts
export async function callAction<N extends ActionName>(name: N, params?: unknown, options?: CallOptions): Promise<ActionResult<N>>
```

Runs the action `name` with `params` (`CallOptions`). Resolves with plain JSON, rejects with a `FactoryError`.

<a id="interface-ActionName"></a>

**`ActionName`** · `src/actions/namespaces.ts:67` · type · ×4 files · ×9 uses

```ts
export type ActionName
```

The name of an action of a namespace in `NAMESPACES`.

<a id="interface-ACTIONS"></a>

**`ACTIONS`** · `src/actions/namespaces.ts:75-83` · constant · ×3 files · ×12 uses

```ts
export const ACTIONS
```

Every namespace's actions, in the namespaces' order. Two namespaces naming one action fail on load.

<a id="interface-ActionResult"></a>

**`ActionResult`** · `src/actions/namespaces.ts:72` · type · ×3 files · ×3 uses

```ts
export type ActionResult<N extends ActionName>
```

What the action `N` answers.

<a id="interface-CallOptions"></a>

**`CallOptions`** · `src/actions/namespaces.ts:91-97` · interface · ×2 files · ×3 uses

```ts
export interface CallOptions
```

`cwd`: where relative `repo` params start. `signal`: aborts a `tasks.start` before its runner is spawned. `env`: the
environment of every runner the action starts (default `process.env`). `origin`: the calling Pi session's id
(`tasks.start` and `waves.start` record it); the CLI gives none. `sender`: who a message to a task is from, the
supervisor unless the orchestrator's `factory` tool calls.

<a id="interface-NAMESPACES"></a>

**`NAMESPACES`** · `src/actions/namespaces.ts:36-54` · constant · ×1 files · ×1 uses

```ts
export const NAMESPACES
```

<a id="interface-namespaceNotices"></a>

**`namespaceNotices`** · `src/actions/namespaces.ts:57-61` · function · ×0 files · ×0 uses

```ts
export function namespaceNotices(looked: LookedItems): Notice[]
```

The notices of each namespace's items in `looked` (by namespace name), in the namespaces' order.
