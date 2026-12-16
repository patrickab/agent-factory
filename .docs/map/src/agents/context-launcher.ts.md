# `src/agents/context-launcher.ts`

Renders a role's system prompt and first message from the role table and launcher inputs.

Parts are a string (a prompts.ts fragment, named by export), `{file: [names], heading, otherwise}` (first existing file under root, e.g. AGENTS.md/CLAUDE.md) or `{input, heading}` (omitted when empty). Configured fragment files (agentConfig().prompts, fastPrompts in the fast lane) lead the system prompt; a missing file or a key naming no role throws. System parts are marked stable, first-message parts volatile. Returns {system, first, parts} for the context record; `factParts` turns recorded parts into run-fact parts with their kind.

Consumes:
- ROLES, AGENT_ROLES from src/agents/agent-roles.ts
- prompts.ts exports (matched by value to name fragments)
- contextPart from src/agents/agent-contexts.ts
- agentConfig, agentConfigPath from src/base/settings.ts
- ContextPartKind type from src/answers.ts
- PromptPartInput type from src/base/run-facts.ts

Provides:
- compose, ContextInput (the named inputs a launcher supplies), ContextPart, ContextInputs
- factParts: context part records as run-fact parts, each in exactly one ContextPartKind

Invariants:
- A part string must be a string export of prompts.ts, else compose throws
- Lane `fast` needs a role row with fastSystem
- Imports only node:, plain modules, settings and packages (run-facts as type only): scout runner and coder's Pi load it
- Part kind: mapIndex/mapViews inputs map; contracts/earlierContracts/ownContracts/planContracts inputs contracts; other stable parts systemPrompt; volatile prompts.ts fragments other; else brief

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/agent-contexts.ts`](agent-contexts.ts.md)
- [`src/agents/agent-roles.ts`](agent-roles.ts.md)
- [`src/agents/prompts.ts`](prompts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)

## Imported by

- [`src/agents/agent-roles.ts`](agent-roles.ts.md)
- [`src/agents/context-map.ts`](context-map.ts.md)
- [`src/agents/role-child.ts`](role-child.ts.md)
- [`src/agents/scout-runner.ts`](scout-runner.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/ops.ts`](../task/ops.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`compose`](#interface-compose) | function | ×7 | ×7 | The `role`'s system prompt and first message from `inputs`, and their parts. | `src/agents/context-launcher.ts:128-138` |
| [`factParts`](#interface-factParts) | function | ×3 | ×3 | Recorded context parts as run-fact parts, each in exactly one kind. | `src/agents/context-launcher.ts:123-125` |
| [`ContextInput`](#interface-ContextInput) | type | ×2 | ×2 | The named inputs a launcher supplies. | `src/agents/context-launcher.ts:22-48` |
| [`ContextInputs`](#interface-ContextInputs) | type | ×1 | ×1 |  | `src/agents/context-launcher.ts:55` |
| [`ContextPart`](#interface-ContextPart) | type | ×1 | ×11 |  | `src/agents/context-launcher.ts:50-53` |

<a id="interface-compose"></a>

**`compose`** · `src/agents/context-launcher.ts:128-138` · function · ×7 files · ×7 uses

```ts
export async function compose(role: ContextRole, inputs: ContextInputs): Promise<{ system: string; first: string; parts: ContextPartRecord[] }>
```

The `role`'s system prompt and first message from `inputs`, and their parts.

<a id="interface-factParts"></a>

**`factParts`** · `src/agents/context-launcher.ts:123-125` · function · ×3 files · ×3 uses

```ts
export function factParts(parts: readonly ContextPartRecord[]): PromptPartInput[]
```

Recorded context parts as run-fact parts, each in exactly one kind.

<a id="interface-ContextInput"></a>

**`ContextInput`** · `src/agents/context-launcher.ts:22-48` · type · ×2 files · ×2 uses

```ts
export type ContextInput
```

The named inputs a launcher supplies.

<a id="interface-ContextInputs"></a>

**`ContextInputs`** · `src/agents/context-launcher.ts:55` · type · ×1 files · ×1 uses

```ts
export type ContextInputs
```

<a id="interface-ContextPart"></a>

**`ContextPart`** · `src/agents/context-launcher.ts:50-53` · type · ×1 files · ×11 uses

```ts
export type ContextPart
```
