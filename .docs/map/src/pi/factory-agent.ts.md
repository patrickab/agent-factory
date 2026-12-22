# `src/pi/factory-agent.ts`

The extension every factory pi loads first: role tool visibility, every role's extension, run-fact recording.

One pi serves any role: the role (`FACTORY_AGENT_ROLE`) is read from the assignment at each call. Registers a model-only visibility tool whose `prepareLoadout` hides every tool the role does not use, activates the role's tools before each agent start, blocks calls of tools not visible to the role, puts the assignment's system prompt into the append-system-prompt section, forces an offset on unranged reads, records failed tool calls, records the session's model prices and context changes as run facts, and loads each role's extension through `registerVariants` (each tool name registered once; calls dispatch to the current role's variant; handlers run only for their variant).

Consumes:
- agents/agent-roles.ts ROLES, visibleTools, VISIBILITY_TOOL
- agent-values.ts agentValue, assignmentSystemPrompt
- stats/tool-failures.ts recordToolFailures
- task/tasks.ts sessionTask
- base/run-facts.ts recordRunFact (prices, context_change facts keyed by Pi session id)
- Pi's ctx.model.cost, ctx.getContextUsage, calculateContextTokens, session_compact tokensBefore

Provides:
- default extension function
- registerVariants(pi, variants, current, load)

Invariants:
- A variant without a called tool refuses the call with `is not a tool of this agent`
- A role without an extension (the committer) is no variant: every factory tool call of it is refused
- Without an assignment nothing is shown (no agent runs)
- Tools a variant registers after loading (at session_start) reach pi as they are
- Prices are recorded once per session and model (in-memory set), at an assistant message_end
- A context change counts only for context_prune/context_fold with result details.ok === true, or a compaction; its afterTokens is the first non-zero response context once applied (a fold applies at the next agent_start); pending changes at session_shutdown are recorded with afterTokens null
- Recording never alters what the agent sees and never throws (recordRunFact)

State:
- Pending context changes and priced model keys live in memory for the pi process

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)
- [`src/stats/tool-failures.ts`](../stats/tool-failures.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)

## Imported by

- [`scripts/tool-sizes.ts`](../../scripts/tool-sizes.ts.md)
- [`src/pi/reviewer-tool.ts`](reviewer-tool.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`registerVariants`](#interface-registerVariants) | function | ×1 | ×1 | Loads each variant's registrations into `pi` so that every tool name is registered once. | `src/pi/factory-agent.ts:101-140` |
| [`default`](#interface-default) | function | ×0 | ×0 |  | `src/pi/factory-agent.ts:142-201` |

<a id="interface-registerVariants"></a>

**`registerVariants`** · `src/pi/factory-agent.ts:101-140` · function · ×1 files · ×1 uses

```ts
export function registerVariants<Variant extends string>(
  pi: ExtensionAPI,
  variants: readonly Variant[],
  current: () => Variant | undefined,
  load: (variant: Variant, variantPi: ExtensionAPI) => void,
): void
```

Loads each variant's registrations into `pi` so that every tool name is registered once.
- A call of a tool runs the variant `current()` names; a variant without that tool refuses the call
- A variant's event handlers run only while it is current
- A tool a variant registers after loading (at `session_start`) reaches `pi` as it is

<a id="interface-default"></a>

**`default`** · `src/pi/factory-agent.ts:142-201` · function · ×0 files · ×0 uses

```ts
export default async function (pi: ExtensionAPI)
```
