# `src/agents/agent-roles.ts`

The one role table ROLES (contexts, tools, extension, plan value) from which every role list derives.

There is one row each for coder, documenter, reviewer, scout, orchestrator, architect and committer. A row holds the system prompt parts (plus fastSystem for coder and documenter), firstMessages per context role (the reviewer also has `reviewer-fit`), the tools, the optional Pi extension module and the `planValue` env name. A read-only role's system prompt starts with its role-file text.

Consumes:
- prompt constants from src/agents/prompts.ts
- agentConfig, factoryExtensions from src/base/settings.ts
- ContextPart type from src/agents/context-launcher.ts

Provides:
- ROLES, AGENT_ROLES, AgentRole, ContextRole, ToolRole, SUPERVISOR_TOOLS, roleTools
- visibleTools, extensionArgs, FACTORY_TOOLS
- AGENT_ROLE_ENV, VISIBILITY_TOOL, CACHE_RETENTION

Invariants:
- A new role is one row plus its tools module; key order = AGENT_ROLES order
- Tool names are literals: modules registering them import launchers which import this module
- Imports only node:, prompts, settings and types: the scout runner, the coder's pi and the pi-slot host load it
- A role's factoryTools holds "factory" exactly when its actions list is non-empty
- A read-only role's system parts begin with its role-file text (then PROMPT_READ_ONLY_SHELL for the roles with a shell); threadBriefing relies on these being the only role-file texts
- A row without `extension` loads no factory extension: its factory tool calls are refused
- An action only the supervisor may call is offered only when listed in SUPERVISOR_TOOLS
- factoryTools is the one allow-list isToolOfRole checks for thread tool grants and calls; no second thread-only list

Facts:
- The orchestrator's factory actions: waves.add, tasks.update, tasks.retry, tasks.cancel, tasks.message, waves.table, insights
- The reviewer's factory actions are waves.table and insights; decisions.list and decisions.record are supervisor-only
- Coder and documenter factoryTools include scout for their t3 threads; a coder's Pi never loads a scout tool, so Pi coders do not see it
- The committer has only read, grep, find, ls (no bash, no factory tools); its first message is the `diff` input under "## The change" then `instruction`

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/context-launcher.ts`](context-launcher.ts.md)
- [`src/agents/prompts.ts`](prompts.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)

## Imported by

- [`scripts/tool-sizes.ts`](../../scripts/tool-sizes.ts.md)
- [`src/actions/factory-tool.ts`](../actions/factory-tool.ts.md)
- [`src/agents/agent-contexts.ts`](agent-contexts.ts.md)
- [`src/agents/agent-runs.ts`](agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](context-launcher.ts.md)
- [`src/agents/context-map.ts`](context-map.ts.md)
- [`src/agents/map-use.ts`](map-use.ts.md)
- [`src/agents/role-child.ts`](role-child.ts.md)
- [`src/agents/scouts.ts`](scouts.ts.md)
- [`src/cli.ts`](../cli.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/agent-values.ts`](../pi/agent-values.ts.md)
- [`src/pi/factory-agent.ts`](../pi/factory-agent.ts.md)
- [`src/pi/map-tools.ts`](../pi/map-tools.ts.md)
- [`src/pi/tool.ts`](../pi/tool.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/pool/pi-slot-host-runner.ts`](../pool/pi-slot-host-runner.ts.md)
- [`src/stats/cold-resumes.ts`](../stats/cold-resumes.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/wave-test-kit.ts`](../wave/wave-test-kit.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`AgentRole`](#interface-AgentRole) | type | ×12 | ×23 |  | `src/agents/agent-roles.ts:215` |
| [`ROLES`](#interface-ROLES) | constant | ×9 | ×13 |  | `src/agents/agent-roles.ts:102-213` |
| [`AGENT_ROLE_ENV`](#interface-AGENT_ROLE_ENV) | constant | ×8 | ×14 |  | `src/agents/agent-roles.ts:284` |
| [`AGENT_ROLES`](#interface-AGENT_ROLES) | constant | ×4 | ×9 |  | `src/agents/agent-roles.ts:216` |
| [`ToolRole`](#interface-ToolRole) | type | ×4 | ×10 | A role that sees tools: an agent role, or the user's own pi. | `src/agents/agent-roles.ts:222` |
| [`RoleRow`](#interface-RoleRow) | interface | ×3 | ×6 | - `fastSystem`: the system prompt of a fast-lane task, for the roles a task runs as | `src/agents/agent-roles.ts:51-58` |
| [`CACHE_RETENTION`](#interface-CACHE_RETENTION) | constant | ×2 | ×3 | The one cache retention of every agent's pi. | `src/agents/agent-roles.ts:288` |
| [`roleTools`](#interface-roleTools) | function | ×2 | ×2 | The tools and `factory` actions a role may use. | `src/agents/agent-roles.ts:277-282` |
| [`ContextRole`](#interface-ContextRole) | type | ×1 | ×1 | One launch context: a role, or a role's message kind where its first message differs. | `src/agents/agent-roles.ts:219` |
| [`SUPERVISOR_TOOLS`](#interface-SUPERVISOR_TOOLS) | constant | ×1 | ×1 | The user's own pi: it loads the plugin directly, without the visibility filter. The rest is reached by `help {about}`… | `src/agents/agent-roles.ts:229-274` |
| [`VISIBILITY_TOOL`](#interface-VISIBILITY_TOOL) | constant | ×1 | ×4 |  | `src/agents/agent-roles.ts:285` |
| [`extensionArgs`](#interface-extensionArgs) | function | ×1 | ×1 | The pi argv part every factory pi gets: only the factory's extensions, no context files, skills, prompts or themes. | `src/agents/agent-roles.ts:308-311` |
| [`visibleTools`](#interface-visibleTools) | function | ×1 | ×1 | The subset of `loaded` that the role's model sees; the configured hidden tools never. | `src/agents/agent-roles.ts:298-305` |
| [`FACTORY_TOOLS`](#interface-FACTORY_TOOLS) | constant | ×0 | ×0 | Every tool a factory extension registers. | `src/agents/agent-roles.ts:291-295` |
| [`RoleTools`](#interface-RoleTools) | interface | ×0 | ×0 | - `actions`: the `factory` tool's actions the role may call; literals (`as const`, `satisfies`), which… | `src/agents/agent-roles.ts:39-43` |

<a id="interface-AgentRole"></a>

**`AgentRole`** · `src/agents/agent-roles.ts:215` · type · ×12 files · ×23 uses

```ts
export type AgentRole
```

<a id="interface-ROLES"></a>

**`ROLES`** · `src/agents/agent-roles.ts:102-213` · constant · ×9 files · ×13 uses

```ts
export const ROLES
```

<a id="interface-AGENT_ROLE_ENV"></a>

**`AGENT_ROLE_ENV`** · `src/agents/agent-roles.ts:284` · constant · ×8 files · ×14 uses

```ts
export const AGENT_ROLE_ENV
```

<a id="interface-AGENT_ROLES"></a>

**`AGENT_ROLES`** · `src/agents/agent-roles.ts:216` · constant · ×4 files · ×9 uses

```ts
export const AGENT_ROLES
```

<a id="interface-ToolRole"></a>

**`ToolRole`** · `src/agents/agent-roles.ts:222` · type · ×4 files · ×10 uses

```ts
export type ToolRole
```

A role that sees tools: an agent role, or the user's own pi.

<a id="interface-RoleRow"></a>

**`RoleRow`** · `src/agents/agent-roles.ts:51-58` · interface · ×3 files · ×6 uses

```ts
export interface RoleRow
```

- `fastSystem`: the system prompt of a fast-lane task, for the roles a task runs as
- `firstMessages`: the first message per context role: the role's own, plus a message kind where it differs
- `extension`: the factory extension module `pi/factory-agent.ts` runs for the role; absent: the role has no factory tool
- `planValue`: the agent value naming the role's plan store; without one, a coder kind's plan is its task's

<a id="interface-CACHE_RETENTION"></a>

**`CACHE_RETENTION`** · `src/agents/agent-roles.ts:288` · constant · ×2 files · ×3 uses

```ts
export const CACHE_RETENTION: "short" | "long"
```

The one cache retention of every agent's pi.

<a id="interface-roleTools"></a>

**`roleTools`** · `src/agents/agent-roles.ts:277-282` · function · ×2 files · ×2 uses

```ts
export function roleTools(role: ToolRole): RoleTools
```

The tools and `factory` actions a role may use.

<a id="interface-ContextRole"></a>

**`ContextRole`** · `src/agents/agent-roles.ts:219` · type · ×1 files · ×1 uses

```ts
export type ContextRole
```

One launch context: a role, or a role's message kind where its first message differs.

<a id="interface-SUPERVISOR_TOOLS"></a>

**`SUPERVISOR_TOOLS`** · `src/agents/agent-roles.ts:229-274` · constant · ×1 files · ×1 uses

```ts
export const SUPERVISOR_TOOLS
```

The user's own pi: it loads the plugin directly, without the visibility filter.
The rest is reached by `help {about}` and the CLI; it holds every action the factory calls itself as "supervisor".
The `factory` tool leaves out the repair-marked ones (`offeredActions`); they stay callable.

<a id="interface-VISIBILITY_TOOL"></a>

**`VISIBILITY_TOOL`** · `src/agents/agent-roles.ts:285` · constant · ×1 files · ×4 uses

```ts
export const VISIBILITY_TOOL
```

<a id="interface-extensionArgs"></a>

**`extensionArgs`** · `src/agents/agent-roles.ts:308-311` · function · ×1 files · ×1 uses

```ts
export function extensionArgs(): string[]
```

The pi argv part every factory pi gets: only the factory's extensions, no context files, skills, prompts or themes.

<a id="interface-visibleTools"></a>

**`visibleTools`** · `src/agents/agent-roles.ts:298-305` · function · ×1 files · ×1 uses

```ts
export function visibleTools(role: AgentRole, loaded: readonly string[]): string[]
```

The subset of `loaded` that the role's model sees; the configured hidden tools never.

<a id="interface-FACTORY_TOOLS"></a>

**`FACTORY_TOOLS`** · `src/agents/agent-roles.ts:291-295` · constant · ×0 files · ×0 uses

```ts
export const FACTORY_TOOLS: ReadonlySet<string>
```

Every tool a factory extension registers.

<a id="interface-RoleTools"></a>

**`RoleTools`** · `src/agents/agent-roles.ts:39-43` · interface · ×0 files · ×0 uses

```ts
export interface RoleTools
```

- `actions`: the `factory` tool's actions the role may call; literals (`as const`, `satisfies`), which `actions/factory-tool.ts` checks are actions
- `factoryTools`: tools of factory extensions the role sees; holds "factory" exactly when it has actions
- `otherTools`: tools of pi and other extensions; "every-loaded" = every loaded non-factory, non-hidden tool; a list
  gets the configured reading tools beside it
