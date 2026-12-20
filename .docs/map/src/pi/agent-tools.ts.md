# `src/pi/agent-tools.ts`

The agent tool table: every factory tool a t3 thread may get, Pi-free, by name. The tool server…

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/agents/tool-server.ts`](../agents/tool-server.ts.md)
- [`src/base/decision-ask.ts`](../base/decision-ask.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/feedback-tool.ts`](feedback-tool.ts.md)
- [`src/pi/git-tool.ts`](git-tool.ts.md)
- [`src/pi/map-tools.ts`](map-tools.ts.md)
- [`src/pi/read-only-bash.ts`](read-only-bash.ts.md)
- [`src/pi/scout-tool.ts`](scout-tool.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/task/review-browser.ts`](../task/review-browser.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/views/agent-view.ts`](../views/agent-view.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`src/agent-call.ts`](../agent-call.ts.md)
- [`src/agents/tool-server-runner.ts`](../agents/tool-server-runner.ts.md)
- [`src/pi/git-tool.ts`](git-tool.ts.md)
- [`src/pi/read-only-bash.ts`](read-only-bash.ts.md)
- [`src/pi/reviewer-tool.ts`](reviewer-tool.ts.md)
- [`src/pi/scout-map-write.ts`](scout-map-write.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`AgentTool`](#interface-AgentTool) | interface | ×4 | ×4 | `parameters`: a JSON schema of type object; `label` and `promptSnippet` serve Pi only. | `src/pi/agent-tools.ts:48-56` |
| [`AGENT_TOOLS`](#interface-AGENT_TOOLS) | constant | ×3 | ×3 |  | `src/pi/agent-tools.ts:351-364` |
| [`AgentToolResult`](#interface-AgentToolResult) | type | ×3 | ×4 |  | `src/pi/agent-tools.ts:45` |
| [`registerAgentTools`](#interface-registerAgentTools) | function | ×2 | ×4 | Registers the table's tools `names` in Pi; never `factory`, whose Pi tool is `registerFactoryTool`'s. | `src/pi/agent-tools.ts:390-396` |
| [`CHILD_ROLES`](#interface-CHILD_ROLES) | constant | ×1 | ×1 |  | `src/pi/agent-tools.ts:96` |
| [`ChildRole`](#interface-ChildRole) | type | ×1 | ×1 |  | `src/pi/agent-tools.ts:97` |
| [`NOTIFY_TOOL`](#interface-NOTIFY_TOOL) | constant | ×1 | ×0 |  | `src/pi/agent-tools.ts:58` |
| [`ReviewerIds`](#interface-ReviewerIds) | interface | ×1 | ×1 | Whose reviewer this is: the wave, the task under review (null: none) and the plan store (null: none). | `src/pi/agent-tools.ts:61-65` |
| [`architectStore`](#interface-architectStore) | constant | ×1 | ×1 |  | `src/pi/agent-tools.ts:94` |
| [`childRole`](#interface-childRole) | function | ×1 | ×1 | Which role child the current values name. | `src/pi/agent-tools.ts:100-104` |
| [`isToolOfRole`](#interface-isToolOfRole) | function | ×1 | ×1 | Whether `role`'s tool list (its factory tools and other tools) names `tool`; an unknown role names none. | `src/pi/agent-tools.ts:367-371` |
| [`notifySupervisorTool`](#interface-notifySupervisorTool) | function | ×1 | ×1 | `notify_supervisor` of the reviewer `ids` names: one quiet notice; the review goes on. | `src/pi/agent-tools.ts:195-213` |
| [`orchestratorIds`](#interface-orchestratorIds) | constant | ×1 | ×1 | Read at each use: a warm pi runs another agent at its next assignment. | `src/pi/agent-tools.ts:75-82` |
| [`registerAgentTool`](#interface-registerAgentTool) | function | ×1 | ×2 | Registers `tool` in Pi; the call's cwd is the pi's own. | `src/pi/agent-tools.ts:374-387` |
| [`reviewerIds`](#interface-reviewerIds) | constant | ×1 | ×1 |  | `src/pi/agent-tools.ts:83-93` |
| [`roleFeedbackContext`](#interface-roleFeedbackContext) | function | ×1 | ×1 | Whose feedback a role child's is: an orchestrator's is its wave's own. | `src/pi/agent-tools.ts:107-110` |
| [`AgentToolCall`](#interface-AgentToolCall) | type | ×0 | ×0 |  | `src/pi/agent-tools.ts:44` |
| [`requiredValue`](#interface-requiredValue) | function | ×0 | ×0 | The value `name` of the current agent; refused when the agent is not one that has it. | `src/pi/agent-tools.ts:68-72` |

<a id="interface-AgentTool"></a>

**`AgentTool`** · `src/pi/agent-tools.ts:48-56` · interface · ×4 files · ×4 uses

```ts
export interface AgentTool
```

`parameters`: a JSON schema of type object; `label` and `promptSnippet` serve Pi only.

<a id="interface-AGENT_TOOLS"></a>

**`AGENT_TOOLS`** · `src/pi/agent-tools.ts:351-364` · constant · ×3 files · ×3 uses

```ts
export const AGENT_TOOLS: readonly AgentTool[]
```

<a id="interface-AgentToolResult"></a>

**`AgentToolResult`** · `src/pi/agent-tools.ts:45` · type · ×3 files · ×4 uses

```ts
export type AgentToolResult
```

<a id="interface-registerAgentTools"></a>

**`registerAgentTools`** · `src/pi/agent-tools.ts:390-396` · function · ×2 files · ×4 uses

```ts
export function registerAgentTools(pi: ExtensionAPI, names: readonly string[]): void
```

Registers the table's tools `names` in Pi; never `factory`, whose Pi tool is `registerFactoryTool`'s.

<a id="interface-CHILD_ROLES"></a>

**`CHILD_ROLES`** · `src/pi/agent-tools.ts:96` · constant · ×1 files · ×1 uses

```ts
export const CHILD_ROLES
```

<a id="interface-ChildRole"></a>

**`ChildRole`** · `src/pi/agent-tools.ts:97` · type · ×1 files · ×1 uses

```ts
export type ChildRole
```

<a id="interface-NOTIFY_TOOL"></a>

**`NOTIFY_TOOL`** · `src/pi/agent-tools.ts:58` · constant · ×1 files · ×0 uses

```ts
export const NOTIFY_TOOL
```

<a id="interface-ReviewerIds"></a>

**`ReviewerIds`** · `src/pi/agent-tools.ts:61-65` · interface · ×1 files · ×1 uses

```ts
export interface ReviewerIds
```

Whose reviewer this is: the wave, the task under review (null: none) and the plan store (null: none).

<a id="interface-architectStore"></a>

**`architectStore`** · `src/pi/agent-tools.ts:94` · constant · ×1 files · ×1 uses

```ts
export const architectStore
```

<a id="interface-childRole"></a>

**`childRole`** · `src/pi/agent-tools.ts:100-104` · function · ×1 files · ×1 uses

```ts
export function childRole(): ChildRole
```

Which role child the current values name.

<a id="interface-isToolOfRole"></a>

**`isToolOfRole`** · `src/pi/agent-tools.ts:367-371` · function · ×1 files · ×1 uses

```ts
export function isToolOfRole(role: string, tool: string): boolean
```

Whether `role`'s tool list (its factory tools and other tools) names `tool`; an unknown role names none.

<a id="interface-notifySupervisorTool"></a>

**`notifySupervisorTool`** · `src/pi/agent-tools.ts:195-213` · function · ×1 files · ×1 uses

```ts
export function notifySupervisorTool(ids: ReviewerIds): AgentTool
```

`notify_supervisor` of the reviewer `ids` names: one quiet notice; the review goes on.

<a id="interface-orchestratorIds"></a>

**`orchestratorIds`** · `src/pi/agent-tools.ts:75-82` · constant · ×1 files · ×1 uses

```ts
export const orchestratorIds
```

Read at each use: a warm pi runs another agent at its next assignment.

<a id="interface-registerAgentTool"></a>

**`registerAgentTool`** · `src/pi/agent-tools.ts:374-387` · function · ×1 files · ×2 uses

```ts
export function registerAgentTool(pi: ExtensionAPI, tool: AgentTool): void
```

Registers `tool` in Pi; the call's cwd is the pi's own.

<a id="interface-reviewerIds"></a>

**`reviewerIds`** · `src/pi/agent-tools.ts:83-93` · constant · ×1 files · ×1 uses

```ts
export const reviewerIds: ReviewerIds
```

<a id="interface-roleFeedbackContext"></a>

**`roleFeedbackContext`** · `src/pi/agent-tools.ts:107-110` · function · ×1 files · ×1 uses

```ts
export function roleFeedbackContext(role: ChildRole): FeedbackContext
```

Whose feedback a role child's is: an orchestrator's is its wave's own.

<a id="interface-AgentToolCall"></a>

**`AgentToolCall`** · `src/pi/agent-tools.ts:44` · type · ×0 files · ×0 uses

```ts
export type AgentToolCall
```

<a id="interface-requiredValue"></a>

**`requiredValue`** · `src/pi/agent-tools.ts:68-72` · function · ×0 files · ×0 uses

```ts
export function requiredValue(name: string, role: string): string
```

The value `name` of the current agent; refused when the agent is not one that has it.
