# `src/actions/action.ts`

`action()` and `namespace()` declarations, shared param schemas and helpers, and the action-list text.

An action is one typed value (summary, help, pi-schema params, mutates, optional repair, run, view, decides). `obj(params)` becomes the spec's JSON schema (required keys unless `opt()`). Also ActionContext {cwd, signal, env, origin, sender}, PARAM_DESCRIPTIONS (tool-schema text for keys several actions share), shared REPO/ID/WAVE_ID/TAG schemas, WAVE_TASK_ITEM, repoPath/primaryOf/tagParam, and agentActions (one line per action, or one action in full).

Consumes:
- @earendil-works/pi-schema
- TASK_ROLES from src/answers.ts
- primaryCheckout from src/base/git.ts
- WAVE_TIERS from src/base/settings.ts
- TASK_BODY_PROPERTIES from src/task/task-shape.ts
- isTaskTag from src/task/tasks.ts
- agentError from src/views/agent-view.ts
- Cause type from src/notify/decisions.ts
- Notice type from src/notify/notify.ts
- MessageSender type from src/wave/wave-task-steps.ts

Provides:
- action, namespace, Namespace, ActionSpec, AnyAction, ActionContext
- REPO, ID, WAVE_ID, TAG, TAG_FILTER, WAVE_TASK_ITEM, WAIT_TIMEOUT_MS
- repoPath, primaryOf, tagParam, agentActions

Invariants:
- A `repo` param is a path inside the repository, relative to the caller's cwd
- Without a `view` an action is never offered to an agent
- A key shared by two or more offered actions needs a PARAM_DESCRIPTIONS entry that is true for all (e.g. `about`: help and decisions.record)
- ActionContext.sender is always set: who a message to a task is from (supervisor or orchestrator)
- WAVE_ID's description (id, unique prefix or tag) matches what findWave in src/wave/wave-store.ts resolves

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/namespaces.ts`](namespaces.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/task-shape.ts`](../task/task-shape.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/views/agent-view.ts`](../views/agent-view.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)

## Imported by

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
- [`src/actions/factory-tool.ts`](factory-tool.ts.md)
- [`src/actions/namespaces.ts`](namespaces.ts.md)
- [`src/cli.ts`](../cli.ts.md)
- [`src/core.ts`](../core.ts.md)
- [`src/pi/defaults-command.ts`](../pi/defaults-command.ts.md)
- [`src/pi/supervisor-session.ts`](../pi/supervisor-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`action`](#interface-action) | function | ×17 | ×61 | An action; its JSON keeps the key order clients print: summary, help, params, mutates, repair. | `src/actions/action.ts:80-92` |
| [`namespace`](#interface-namespace) | function | ×17 | ×17 | `declared` as it is, its action names and types inferred for `ActionName` and `ActionResult`. | `src/actions/action.ts:104-106` |
| [`primaryOf`](#interface-primaryOf) | function | ×10 | ×19 | The primary checkout of the repository `repo` is in. | `src/actions/action.ts:171-178` |
| [`REPO`](#interface-REPO) | constant | ×8 | ×16 |  | `src/actions/action.ts:137` |
| [`ActionSpec`](#interface-ActionSpec) | interface | ×3 | ×2 | What an action's JSON holds. | `src/actions/action.ts:45-53` |
| [`AnyAction`](#interface-AnyAction) | type | ×2 | ×4 | An action as the core and the `factory` tool call it: params checked by the schema, result plain JSON. | `src/actions/action.ts:65` |
| [`TAG`](#interface-TAG) | constant | ×2 | ×3 |  | `src/actions/action.ts:156` |
| [`WAVE_ID`](#interface-WAVE_ID) | constant | ×2 | ×9 |  | `src/actions/action.ts:139` |
| [`agentActions`](#interface-agentActions) | function | ×2 | ×3 | The action list, one line per action: `name {params} - summary`. With `name`: that action's summary and every param in… | `src/actions/action.ts:223-230` |
| [`repoPath`](#interface-repoPath) | function | ×2 | ×2 | `repo` resolved against `cwd`; a relative one without `cwd` is `invalid`. | `src/actions/action.ts:164-168` |
| [`tagParam`](#interface-tagParam) | function | ×2 | ×5 | A tag param, `invalid` unless it is segments joined by `/` (`isTaskTag`). | `src/actions/action.ts:181-184` |
| [`ActionContext`](#interface-ActionContext) | interface | ×1 | ×1 | `cwd`: where relative `repo` params start. `signal`: aborts a `tasks.start` before its runner is spawned. `env`: the… | `src/actions/action.ts:33-39` |
| [`ID`](#interface-ID) | constant | ×1 | ×8 |  | `src/actions/action.ts:138` |
| [`JsonSchema`](#interface-JsonSchema) | type | ×1 | ×5 | A JSON schema as an action's spec holds it: read by the help text and the `factory` tool's merged parameters. | `src/actions/action.ts:42` |
| [`Namespace`](#interface-Namespace) | interface | ×1 | ×1 | A namespace module's one value: its actions, its notices and its sentences of the `factory` tool's description. | `src/actions/action.ts:95-101` |
| [`PARAM_DESCRIPTIONS`](#interface-PARAM_DESCRIPTIONS) | constant | ×1 | ×1 | The tool schema's description of each param key two or more offered actions declare: true for every one of them. | `src/actions/action.ts:111-135` |
| [`TAG_FILTER`](#interface-TAG_FILTER) | constant | ×1 | ×2 |  | `src/actions/action.ts:157` |
| [`WAIT_TIMEOUT_MS`](#interface-WAIT_TIMEOUT_MS) | constant | ×1 | ×5 |  | `src/actions/action.ts:161` |
| [`WAVE_TASK_ITEM`](#interface-WAVE_TASK_ITEM) | constant | ×1 | ×2 | One task of `waves.start` / `waves.add`. | `src/actions/action.ts:155` |
| [`Action`](#interface-Action) | interface | ×0 | ×0 | Methods, so an action of any params and result is an `AnyAction`. | `src/actions/action.ts:56-62` |

<a id="interface-action"></a>

**`action`** · `src/actions/action.ts:80-92` · function · ×17 files · ×61 uses

```ts
export function action<const P extends Properties, R>(declared: ActionDeclaration<P, R>): Action<StaticObject<P>, R>
```

An action; its JSON keeps the key order clients print: summary, help, params, mutates, repair.

<a id="interface-namespace"></a>

**`namespace`** · `src/actions/action.ts:104-106` · function · ×17 files · ×17 uses

```ts
export function namespace<const Actions extends Record<string, AnyAction>>(declared: Namespace<Actions>): Namespace<Actions>
```

`declared` as it is, its action names and types inferred for `ActionName` and `ActionResult`.

<a id="interface-primaryOf"></a>

**`primaryOf`** · `src/actions/action.ts:171-178` · function · ×10 files · ×19 uses

```ts
export async function primaryOf(repo: string, cwd: string | undefined): Promise<string>
```

The primary checkout of the repository `repo` is in.

<a id="interface-REPO"></a>

**`REPO`** · `src/actions/action.ts:137` · constant · ×8 files · ×16 uses

```ts
export const REPO
```

<a id="interface-ActionSpec"></a>

**`ActionSpec`** · `src/actions/action.ts:45-53` · interface · ×3 files · ×2 uses

```ts
export interface ActionSpec
```

What an action's JSON holds.

<a id="interface-AnyAction"></a>

**`AnyAction`** · `src/actions/action.ts:65` · type · ×2 files · ×4 uses

```ts
export type AnyAction
```

An action as the core and the `factory` tool call it: params checked by the schema, result plain JSON.

<a id="interface-TAG"></a>

**`TAG`** · `src/actions/action.ts:156` · constant · ×2 files · ×3 uses

```ts
export const TAG
```

<a id="interface-WAVE_ID"></a>

**`WAVE_ID`** · `src/actions/action.ts:139` · constant · ×2 files · ×9 uses

```ts
export const WAVE_ID
```

<a id="interface-agentActions"></a>

**`agentActions`** · `src/actions/action.ts:223-230` · function · ×2 files · ×3 uses

```ts
export function agentActions(actions: Readonly<Record<string, ActionSpec>>, name?: string): string
```

The action list, one line per action: `name {params} - summary`. With `name`: that action's summary and every param
in full (type, bounds, description, nested fields), then its `help` text.

<a id="interface-repoPath"></a>

**`repoPath`** · `src/actions/action.ts:164-168` · function · ×2 files · ×2 uses

```ts
export function repoPath(repo: string, cwd: string | undefined): string
```

`repo` resolved against `cwd`; a relative one without `cwd` is `invalid`.

<a id="interface-tagParam"></a>

**`tagParam`** · `src/actions/action.ts:181-184` · function · ×2 files · ×5 uses

```ts
export function tagParam(name: ActionName, tag: string | undefined): string | undefined
```

A tag param, `invalid` unless it is segments joined by `/` (`isTaskTag`).

<a id="interface-ActionContext"></a>

**`ActionContext`** · `src/actions/action.ts:33-39` · interface · ×1 files · ×1 uses

```ts
export interface ActionContext
```

`cwd`: where relative `repo` params start. `signal`: aborts a `tasks.start` before its runner is spawned. `env`: the
environment of every runner the action starts. `origin`: the calling Pi session's id. `sender`: who a message to a
task is from.

<a id="interface-ID"></a>

**`ID`** · `src/actions/action.ts:138` · constant · ×1 files · ×8 uses

```ts
export const ID
```

<a id="interface-JsonSchema"></a>

**`JsonSchema`** · `src/actions/action.ts:42` · type · ×1 files · ×5 uses

```ts
export type JsonSchema
```

A JSON schema as an action's spec holds it: read by the help text and the `factory` tool's merged parameters.

<a id="interface-Namespace"></a>

**`Namespace`** · `src/actions/action.ts:95-101` · interface · ×1 files · ×1 uses

```ts
export interface Namespace<Actions extends Record<string, AnyAction>>
```

A namespace module's one value: its actions, its notices and its sentences of the `factory` tool's description.

<a id="interface-PARAM_DESCRIPTIONS"></a>

**`PARAM_DESCRIPTIONS`** · `src/actions/action.ts:111-135` · constant · ×1 files · ×1 uses

```ts
export const PARAM_DESCRIPTIONS: Readonly<Record<string, string>>
```

The tool schema's description of each param key two or more offered actions declare: true for every one of them.

<a id="interface-TAG_FILTER"></a>

**`TAG_FILTER`** · `src/actions/action.ts:157` · constant · ×1 files · ×2 uses

```ts
export const TAG_FILTER
```

<a id="interface-WAIT_TIMEOUT_MS"></a>

**`WAIT_TIMEOUT_MS`** · `src/actions/action.ts:161` · constant · ×1 files · ×5 uses

```ts
export const WAIT_TIMEOUT_MS
```

<a id="interface-WAVE_TASK_ITEM"></a>

**`WAVE_TASK_ITEM`** · `src/actions/action.ts:155` · constant · ×1 files · ×2 uses

```ts
export const WAVE_TASK_ITEM
```

One task of `waves.start` / `waves.add`.

<a id="interface-Action"></a>

**`Action`** · `src/actions/action.ts:56-62` · interface · ×0 files · ×0 uses

```ts
export interface Action<P, R> extends ActionSpec
```

Methods, so an action of any params and result is an `AnyAction`.
