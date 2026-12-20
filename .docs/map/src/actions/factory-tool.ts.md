# `src/actions/factory-tool.ts`

The `factory` Pi tool built from ACTIONS: role-scoped description, merged schema, call and view.

offeredActions(role): the role's declared actions (ROLES / SUPERVISOR_TOOLS), supervisor minus repair actions. factoryToolDescription/Parameters merge every offered action's params into one schema (differing shapes become anyOf; description from PARAM_DESCRIPTIONS). callFactoryTool rejects an action not declared for the role as "unknown"; for an orchestrator it forces its own wave (waves.add `id`, else `wave` where declared, keeping a task `id` it passed, which then names a key or id in that wave), takes origin from the wave's declaring session and sends as sender `orchestrator`, reads the cause (decides) before running, appends a decision card when a cause exists (log failure ignored). actionView never throws: a failing view yields a receipt telling the agent not to repeat the action.

Consumes:
- ACTIONS, callAction, NAMESPACES, CallOptions from src/actions/namespaces.ts
- ROLES, SUPERVISOR_TOOLS, roleTools from src/agents/agent-roles.ts
- appendDecision from src/notify/decisions.ts
- findWave from src/wave/wave-store.ts
- present from src/views/cards.ts

Provides:
- callFactoryTool, actionView, hasView, offeredActions, agentActions(role), factoryToolDescription, factoryToolParameters

Invariants:
- Core side only: src/pi/ reads description and schema from `factory --tool-spec` and imports no core module
- A declared action name that is not an action fails the type check
- Only the orchestrator role's calls carry sender `orchestrator`; every other caller is the supervisor
- An orchestrator's `id` passes only to actions declaring both `id` and `wave`, always with its own wave; elsewhere it is dropped

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/actions/namespaces.ts`](namespaces.ts.md)
- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/decisions.ts`](../notify/decisions.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`scripts/tool-sizes.ts`](../../scripts/tool-sizes.ts.md)
- [`src/cli.ts`](../cli.ts.md)
- [`src/plan/architect-runner.ts`](../plan/architect-runner.ts.md)
- [`src/wave/wave-runner.ts`](../wave/wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`callFactoryTool`](#interface-callFactoryTool) | function | ×3 | ×5 | Runs one `factory` tool call: `result` the full view, `card` and `text` its view (`actionView`). An action the agent is… | `src/actions/factory-tool.ts:90-102` |
| [`actionView`](#interface-actionView) | function | ×1 | ×2 | The card of `name`'s result from its view, and the agent's text of it; with a cause (`decisions.ts`) the card is a… | `src/actions/factory-tool.ts:135-150` |
| [`factoryToolDescription`](#interface-factoryToolDescription) | function | ×1 | ×1 | The opening sentence, the blurb of each namespace offering an action (namespaces' order), how answers work. | `src/actions/factory-tool.ts:23-32` |
| [`factoryToolParameters`](#interface-factoryToolParameters) | function | ×1 | ×1 | `action` and every param key of `actions` once, described by `PARAM_DESCRIPTIONS` else its first action. Keys whose… | `src/actions/factory-tool.ts:63-81` |
| [`hasView`](#interface-hasView) | function | ×1 | ×1 | Whether an agent may call `name`: it has a view. | `src/actions/factory-tool.ts:38-40` |
| [`offeredActions`](#interface-offeredActions) | function | ×1 | ×1 | The actions the `factory` tool offers `role`: its callable ones, the supervisor's but the repair actions. | `src/actions/factory-tool.ts:52-55` |
| [`ToolCallOptions`](#interface-ToolCallOptions) | type | ×0 | ×0 | `wave`: the orchestrator's own wave, required for its calls. | `src/actions/factory-tool.ts:84` |
| [`agentActions`](#interface-agentActions) | function | ×0 | ×0 | The actions `role` may call: its declared list. A declared name that is no action fails the type check here. | `src/actions/factory-tool.ts:46-49` |

<a id="interface-callFactoryTool"></a>

**`callFactoryTool`** · `src/actions/factory-tool.ts:90-102` · function · ×3 files · ×5 uses

```ts
export async function callFactoryTool(params: unknown, role: ToolRole, options: ToolCallOptions): Promise<{ text: string; result: unknown; card: FactoryCard }>
```

Runs one `factory` tool call: `result` the full view, `card` and `text` its view (`actionView`). An action the agent
is not offered (a timeline, one its role does not declare) is as unknown as a made-up one.

<a id="interface-actionView"></a>

**`actionView`** · `src/actions/factory-tool.ts:135-150` · function · ×1 files · ×2 uses

```ts
export function actionView(name: string, params: unknown, result: unknown, cause: Cause | null = null): { card: FactoryCard; text: string }
```

The card of `name`'s result from its view, and the agent's text of it; with a cause (`decisions.ts`) the
card is a decision, answering the notice key the cause names. A view that fails is a receipt, never a failure.

<a id="interface-factoryToolDescription"></a>

**`factoryToolDescription`** · `src/actions/factory-tool.ts:23-32` · function · ×1 files · ×1 uses

```ts
export function factoryToolDescription(actions: readonly ActionName[]): string
```

The opening sentence, the blurb of each namespace offering an action (namespaces' order), how answers work.

<a id="interface-factoryToolParameters"></a>

**`factoryToolParameters`** · `src/actions/factory-tool.ts:63-81` · function · ×1 files · ×1 uses

```ts
export function factoryToolParameters(actions: readonly ActionName[]): { type: "object"; required: ["action"]; properties: Record<string, JsonSchema> }
```

`action` and every param key of `actions` once, described by `PARAM_DESCRIPTIONS` else its first action. Keys whose
shapes differ become `anyOf` the distinct shapes, so every action's arguments pass; the core checks each call exactly.

<a id="interface-hasView"></a>

**`hasView`** · `src/actions/factory-tool.ts:38-40` · function · ×1 files · ×1 uses

```ts
export function hasView(name: string): boolean
```

Whether an agent may call `name`: it has a view.

<a id="interface-offeredActions"></a>

**`offeredActions`** · `src/actions/factory-tool.ts:52-55` · function · ×1 files · ×1 uses

```ts
export function offeredActions(role: ToolRole): ActionName[]
```

The actions the `factory` tool offers `role`: its callable ones, the supervisor's but the repair actions.

<a id="interface-ToolCallOptions"></a>

**`ToolCallOptions`** · `src/actions/factory-tool.ts:84` · type · ×0 files · ×0 uses

```ts
export type ToolCallOptions
```

`wave`: the orchestrator's own wave, required for its calls.

<a id="interface-agentActions"></a>

**`agentActions`** · `src/actions/factory-tool.ts:46-49` · function · ×0 files · ×0 uses

```ts
export function agentActions(role: ToolRole): ActionName[]
```

The actions `role` may call: its declared list. A declared name that is no action fails the type check here.
