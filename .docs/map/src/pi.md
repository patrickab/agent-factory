# `src/pi`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                   | Description |
| ------------------------------------------------------ | --- |
| [`agent-tools.ts`](pi/agent-tools.ts.md)               | The agent tool table: every factory tool a t3 thread may get, Pi-free, by name. The tool server… |
| [`agent-values.ts`](pi/agent-values.ts.md)             | Agent values a factory agent's tools and hooks read, from the slot host's assignment file or a thread record. |
| [`brainstorm-session.ts`](pi/brainstorm-session.ts.md) | Brainstorm tool and per-turn change diff, scoped to the session's own records, for a marked brainstorm session. |
| [`cards-tui.ts`](pi/cards-tui.ts.md)                   | Draws FactoryCards in Pi's TUI (notices, brainstorm diffs, factory tool results) with an agent-text switch. |
| [`defaults-command.ts`](pi/defaults-command.ts.md)     | `/factory-defaults`: shows a repository's tier models and role tiers and stores a pick via settings.set. |
| [`factory-agent.ts`](pi/factory-agent.ts.md)           | The extension every factory pi loads first: role tool visibility, every role's extension, run-fact recording. |
| [`feedback-tool.ts`](pi/feedback-tool.ts.md)           | The `feedback` tool: an agent reports what cost runtime or context; stored in the plan's brainstorm. |
| [`git-tool.ts`](pi/git-tool.ts.md)                     | The read-only `git` tool of the agent tool table, and `gitRefusal`, the shared read-only git command check. |
| [`index.ts`](pi/index.ts.md)                           | The factory's Pi extension entry: picks task or supervisor session kind and routes each Pi event to it. |
| [`map-tools.ts`](pi/map-tools.ts.md)                   | `map_read` and `map_write` tools over the repo-map package, with context from the caller, never the model. |
| [`notifier.ts`](pi/notifier.ts.md)                     | Delivers factory notices into a Pi session: watches files, calls `notices.pending`, sends, feeds the widget. |
| [`read-only-bash.ts`](pi/read-only-bash.ts.md)         | Read-only guard for `bash` in non-writing roles, and the read-only `bash` tool t3 threads get instead of a built-in. |
| [`reviewer-tool.ts`](pi/reviewer-tool.ts.md)           | Pi tools of the role children (reviewer, orchestrator, architect) and the Pi-free effects of their turn-ending tools. |
| [`scout-map-write.ts`](pi/scout-map-write.ts.md)       | The scout's factory tools in Pi: map_read, map_write and git from the agent tool table, plus the read-only bash guard. |
| [`scout-tool.ts`](pi/scout-tool.ts.md)                 | The `scout` tool and scout tracker: starts scouts via the CLI child, waits, and holds a coder's turn for reports. |
| [`supervisor-session.ts`](pi/supervisor-session.ts.md) | The supervisor (task-less) session part of the extension: notifier, waves widget, brainstorm tools, commands. |
| [`task-detail-tui.ts`](pi/task-detail-tui.ts.md)       | Scrollable framed TUI window for a task, orchestrator, reviewer or architect detail. |
| [`task-session.ts`](pi/task-session.ts.md)             | A factory task's own Pi session: round pipeline, output limits, worktree guard, target sync, task tools and verbs. |
| [`tool.ts`](pi/tool.ts.md)                             | The `factory` tool in Pi and `factoryCall`: every action runs in a CLI child of the checkout on disk. |

## Imports from

- [`src/`](../src.md)
- [`src/actions/`](actions.md)
- [`src/agents/`](agents.md)
- [`src/base/`](base.md)
- [`src/notify/`](notify.md)
- [`src/plan/`](plan.md)
- [`src/stats/`](stats.md)
- [`src/task/`](task.md)
- [`src/views/`](views.md)
- [`src/wave/`](wave.md)

## Imported by

- [`scripts/`](../scripts.md)
- [`src/`](../src.md)
- [`src/agents/`](agents.md)
- [`src/plan/`](plan.md)
- [`src/pool/`](pool.md)
- [`src/scenarios/`](scenarios.md)
- [`src/wave/`](wave.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`AGENT_TOOLS`](pi/agent-tools.ts.md#interface-AGENT_TOOLS) | constant | ×2 | ×2 |  | `src/pi/agent-tools.ts:351-364` |
| [`ASSIGNMENT_ENV`](pi/agent-values.ts.md#interface-ASSIGNMENT_ENV) | constant | ×2 | ×2 | Set only in the environment of a host's pi (and by an agent call): the absolute path of the assignment file. | `src/pi/agent-values.ts:18` |
| [`AGENT_VALUE_NAMES`](pi/agent-values.ts.md#interface-AGENT_VALUE_NAMES) | constant | ×1 | ×1 | Every variable name an agent's tools or hooks read as an agent value. | `src/pi/agent-values.ts:26-49` |
| [`AgentTool`](pi/agent-tools.ts.md#interface-AgentTool) | interface | ×1 | ×1 | `parameters`: a JSON schema of type object; `label` and `promptSnippet` serve Pi only. | `src/pi/agent-tools.ts:48-56` |
| [`AgentToolResult`](pi/agent-tools.ts.md#interface-AgentToolResult) | type | ×1 | ×2 |  | `src/pi/agent-tools.ts:45` |
| [`OrchestrationDoneParams`](pi/reviewer-tool.ts.md#interface-OrchestrationDoneParams) | type | ×1 | ×1 |  | `src/pi/reviewer-tool.ts:91` |
| [`isToolOfRole`](pi/agent-tools.ts.md#interface-isToolOfRole) | function | ×1 | ×1 | Whether `role`'s tool list (its factory tools and other tools) names `tool`; an unknown role names none. | `src/pi/agent-tools.ts:367-371` |
| [`recordArchitecture`](pi/reviewer-tool.ts.md#interface-recordArchitecture) | function | ×1 | ×1 | `architect_done`'s effect: checks the decisions and that the plan's store `store` holds every contract named. | `src/pi/reviewer-tool.ts:171-179` |
| [`recordOrchestration`](pi/reviewer-tool.ts.md#interface-recordOrchestration) | function | ×1 | ×1 | `orchestration_done`'s effect: checks the closing and adds its decisions as a fact of the wave's own contract; answers… | `src/pi/reviewer-tool.ts:157-168` |
| [`startNotifier`](pi/notifier.ts.md#interface-startNotifier) | function | ×1 | ×1 |  | `src/pi/notifier.ts:58-224` |

**`AGENT_TOOLS`** · `src/pi/agent-tools.ts:351-364` · constant · ×2 files · ×2 uses

```ts
export const AGENT_TOOLS: readonly AgentTool[]
```

**`ASSIGNMENT_ENV`** · `src/pi/agent-values.ts:18` · constant · ×2 files · ×2 uses

```ts
export const ASSIGNMENT_ENV
```

Set only in the environment of a host's pi (and by an agent call): the absolute path of the assignment file.

**`AGENT_VALUE_NAMES`** · `src/pi/agent-values.ts:26-49` · constant · ×1 files · ×1 uses

```ts
export const AGENT_VALUE_NAMES: readonly string[]
```

Every variable name an agent's tools or hooks read as an agent value.

**`AgentTool`** · `src/pi/agent-tools.ts:48-56` · interface · ×1 files · ×1 uses

```ts
export interface AgentTool
```

`parameters`: a JSON schema of type object; `label` and `promptSnippet` serve Pi only.

**`AgentToolResult`** · `src/pi/agent-tools.ts:45` · type · ×1 files · ×2 uses

```ts
export type AgentToolResult
```

**`OrchestrationDoneParams`** · `src/pi/reviewer-tool.ts:91` · type · ×1 files · ×1 uses

```ts
export type OrchestrationDoneParams
```

**`isToolOfRole`** · `src/pi/agent-tools.ts:367-371` · function · ×1 files · ×1 uses

```ts
export function isToolOfRole(role: string, tool: string): boolean
```

Whether `role`'s tool list (its factory tools and other tools) names `tool`; an unknown role names none.

**`recordArchitecture`** · `src/pi/reviewer-tool.ts:171-179` · function · ×1 files · ×1 uses

```ts
export async function recordArchitecture(store: string, params: ArchitectDoneParams): Promise<{ decisions: WaveDecision[]; specifications: SpecificationContracts[] }>
```

`architect_done`'s effect: checks the decisions and that the plan's store `store` holds every contract named.

**`recordOrchestration`** · `src/pi/reviewer-tool.ts:157-168` · function · ×1 files · ×1 uses

```ts
export async function recordOrchestration(params: OrchestrationDoneParams, ids: { wave: string; plan: string }): Promise<OrchestrationClosing>
```

`orchestration_done`'s effect: checks the closing and adds its decisions as a fact of the wave's own contract; answers
the closing. Throws `invalid` for a blank summary, an entry without a valid audience or an incomplete decision.

**`startNotifier`** · `src/pi/notifier.ts:58-224` · function · ×1 files · ×1 uses

```ts
export function startNotifier(options: NotifierOptions): Notifier
```
