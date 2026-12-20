# `src/agents/context-launcher.ts`

Renders a role's system prompt and first message from the role table and launcher inputs.

A part is one of three kinds: a string (a prompts.ts fragment, named by its export), `{file, heading, otherwise}` (the first existing file under root, e.g. AGENTS.md) or `{input, heading}` (left out when empty). Configured fragment files lead the system prompt. System parts are stable and first-message parts volatile. threadBriefing gives a t3 thread the system parts its role file does not hold, so the role's system prompt stays the same in every repository.

Consumes:
- ROLES, AGENT_ROLES from src/agents/agent-roles.ts
- prompts.ts exports (matched by value to name fragments; the read-only role-file texts for threadBriefing)
- contextPart from src/agents/agent-contexts.ts; agentConfig, agentConfigPath from src/base/settings.ts
- ContextPartKind from src/answers.ts; PromptPartInput type from src/base/run-facts.ts

Provides:
- compose, ContextInput, ContextPart, ContextInputs
- factParts: context part records as run-fact parts, each in exactly one ContextPartKind
- threadBriefing: stable parts that are not role-file text, joined (empty when none)

Invariants:
- A part string must be a string export of prompts.ts, else compose throws
- Lane `fast` needs a role row with fastSystem
- Imports only node:, plain modules, settings and packages (run-facts as type only): scout runner and coder's Pi load it
- Part kind: mapIndex/mapViews inputs map; contract inputs contracts; other stable parts systemPrompt; volatile prompts.ts fragments other; else brief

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
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`compose`](#interface-compose) | function | ×7 | ×7 | The `role`'s system prompt and first message from `inputs`, and their parts. | `src/agents/context-launcher.ts:138-148` |
| [`factParts`](#interface-factParts) | function | ×3 | ×3 | Recorded context parts as run-fact parts, each in exactly one kind. | `src/agents/context-launcher.ts:125-127` |
| [`ContextInput`](#interface-ContextInput) | type | ×2 | ×2 | The named inputs a launcher supplies. | `src/agents/context-launcher.ts:24-50` |
| [`threadBriefing`](#interface-threadBriefing) | function | ×2 | ×2 | The system parts of `parts` that are not role file text, joined: a thread's first-turn briefing; empty when none. | `src/agents/context-launcher.ts:133-135` |
| [`ContextInputs`](#interface-ContextInputs) | type | ×1 | ×1 |  | `src/agents/context-launcher.ts:57` |
| [`ContextPart`](#interface-ContextPart) | type | ×1 | ×11 |  | `src/agents/context-launcher.ts:52-55` |

<a id="interface-compose"></a>

**`compose`** · `src/agents/context-launcher.ts:138-148` · function · ×7 files · ×7 uses

```ts
export async function compose(role: ContextRole, inputs: ContextInputs): Promise<{ system: string; first: string; parts: ContextPartRecord[] }>
```

The `role`'s system prompt and first message from `inputs`, and their parts.

<a id="interface-factParts"></a>

**`factParts`** · `src/agents/context-launcher.ts:125-127` · function · ×3 files · ×3 uses

```ts
export function factParts(parts: readonly ContextPartRecord[]): PromptPartInput[]
```

Recorded context parts as run-fact parts, each in exactly one kind.

<a id="interface-ContextInput"></a>

**`ContextInput`** · `src/agents/context-launcher.ts:24-50` · type · ×2 files · ×2 uses

```ts
export type ContextInput
```

The named inputs a launcher supplies.

<a id="interface-threadBriefing"></a>

**`threadBriefing`** · `src/agents/context-launcher.ts:133-135` · function · ×2 files · ×2 uses

```ts
export function threadBriefing(parts: readonly ContextPartRecord[]): string
```

The system parts of `parts` that are not role file text, joined: a thread's first-turn briefing; empty when none.

<a id="interface-ContextInputs"></a>

**`ContextInputs`** · `src/agents/context-launcher.ts:57` · type · ×1 files · ×1 uses

```ts
export type ContextInputs
```

<a id="interface-ContextPart"></a>

**`ContextPart`** · `src/agents/context-launcher.ts:52-55` · type · ×1 files · ×11 uses

```ts
export type ContextPart
```
