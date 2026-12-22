# `src/pi`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                   | Description |
| ------------------------------------------------------ | --- |
| [`agent-tools.ts`](pi/agent-tools.ts.md)               | The agent tool table: every factory tool a t3 thread may get, Pi-free, by name. The tool server… |
| [`agent-values.ts`](pi/agent-values.ts.md)             | Agent values a factory agent's tools and hooks read, from the slot host's assignment file. |
| [`brainstorm-session.ts`](pi/brainstorm-session.ts.md) | Brainstorm tool and change digests, scoped to the session's own records, for Pi and thread supervisor sessions. |
| [`cards-tui.ts`](pi/cards-tui.ts.md)                   | Draws FactoryCards in Pi's TUI (notices, brainstorm diffs, factory tool results) with an agent-text switch. |
| [`defaults-command.ts`](pi/defaults-command.ts.md)     | `/factory-defaults`: shows a repository's tier models and role tiers and where each comes from; changes nothing. |
| [`factory-agent.ts`](pi/factory-agent.ts.md)           | The extension every factory pi loads first: role tool visibility, every role's extension, run-fact recording. |
| [`feedback-tool.ts`](pi/feedback-tool.ts.md)           | The `feedback` tool: an agent reports what cost runtime or context; stored in the plan's brainstorm. |
| [`git-tool.ts`](pi/git-tool.ts.md)                     | The read-only `git` tool of the agent tool table, and `gitRefusal`, the shared read-only git command check. |
| [`index.ts`](pi/index.ts.md)                           | The factory's Pi extension entry: picks task or supervisor session kind and routes each Pi event to it. |
| [`map-tools.ts`](pi/map-tools.ts.md)                   | `map_read` and `map_write` tools over memory-store's repo map, with context from the caller, never the model. |
| [`notifier.ts`](pi/notifier.ts.md)                     | Delivers factory notices into a Pi session: watches files, calls `notices.pending`, sends, feeds the widget. |
| [`read-only-bash.ts`](pi/read-only-bash.ts.md)         | Read-only guard for `bash` in non-writing roles, and the read-only `bash` tool t3 threads get instead of a built-in. |
| [`reviewer-tool.ts`](pi/reviewer-tool.ts.md)           | Pi tools of the role children (reviewer, orchestrator, architect) and the Pi-free effects of their turn-ending tools. |
| [`scout-map-write.ts`](pi/scout-map-write.ts.md)       | The scout's factory tools in Pi: map_read, map_write and git from the agent tool table, plus the read-only bash guard. |
| [`scout-tool.ts`](pi/scout-tool.ts.md)                 | The `scout` tool and scout tracker: starts scouts via the CLI child, waits, and holds a coder's turn for reports. |
| [`supervisor-session.ts`](pi/supervisor-session.ts.md) | The supervisor (task-less) session part of the extension: notifier, waves widget, brainstorm tools, commands. |
| [`task-detail-tui.ts`](pi/task-detail-tui.ts.md)       | Scrollable framed TUI window for a task, orchestrator, reviewer or architect detail. |
| [`task-session.ts`](pi/task-session.ts.md)             | A factory task's own Pi session: round pipeline, output limits, worktree guard, target sync, task tools and verbs. |
| [`thread-supervisors.ts`](pi/thread-supervisors.ts.md) | Delivery of factory notices to thread supervisors (contract supervisor-delivery, Notice delivery): one notifier… |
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
- [`src/task/`](task.md)
- [`src/wave/`](wave.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`AGENT_TOOLS`](pi/agent-tools.ts.md#interface-AGENT_TOOLS) | constant | ×2 | ×2 |  | `src/pi/agent-tools.ts:514-529` |
| [`ASSIGNMENT_ENV`](pi/agent-values.ts.md#interface-ASSIGNMENT_ENV) | constant | ×2 | ×2 | Set only in the environment of a host's pi (and by an agent call): the absolute path of the assignment file. | `src/pi/agent-values.ts:18` |
| [`AgentTool`](pi/agent-tools.ts.md#interface-AgentTool) | interface | ×2 | ×3 | `parameters`: a JSON schema of type object; `label` and `promptSnippet` serve Pi only. | `src/pi/agent-tools.ts:68-76` |
| [`SUPERVISOR_AGENT_TOOLS`](pi/agent-tools.ts.md#interface-SUPERVISOR_AGENT_TOOLS) | constant | ×2 | ×2 |  | `src/pi/agent-tools.ts:531` |
| [`AGENT_VALUE_NAMES`](pi/agent-values.ts.md#interface-AGENT_VALUE_NAMES) | constant | ×1 | ×1 | Every variable name an agent's tools or hooks read as an agent value. | `src/pi/agent-values.ts:26-49` |
| [`AgentToolResult`](pi/agent-tools.ts.md#interface-AgentToolResult) | type | ×1 | ×2 |  | `src/pi/agent-tools.ts:65` |
| [`OrchestrationDoneParams`](pi/reviewer-tool.ts.md#interface-OrchestrationDoneParams) | type | ×1 | ×1 |  | `src/pi/reviewer-tool.ts:91` |
| [`isToolOfRole`](pi/agent-tools.ts.md#interface-isToolOfRole) | function | ×1 | ×1 | Whether `role`'s tool list (its factory tools and other tools) names `tool`; an unknown role names none. | `src/pi/agent-tools.ts:534-538` |
| [`recordArchitecture`](pi/reviewer-tool.ts.md#interface-recordArchitecture) | function | ×1 | ×1 | `architect_done`'s effect: checks the decisions and that the plan's store `store` holds every contract named. | `src/pi/reviewer-tool.ts:171-179` |
| [`recordOrchestration`](pi/reviewer-tool.ts.md#interface-recordOrchestration) | function | ×1 | ×1 | `orchestration_done`'s effect: checks the closing and adds its decisions as a fact of the wave's own contract; answers… | `src/pi/reviewer-tool.ts:157-168` |
| [`retitleSessionTask`](pi/task-session.ts.md#interface-retitleSessionTask) | function | ×1 | ×1 | Sets the title of the task in the Pi session `sessionId`: its record and, for a wave's task, the wave's `update` event. | `src/pi/task-session.ts:144-157` |
| [`sessionWave`](pi/task-session.ts.md#interface-sessionWave) | function | ×1 | ×1 | The wave of the task in the Pi session `sessionId` (null: none) and why the task's merge must not land now… | `src/pi/task-session.ts:124-141` |
| [`startNotifier`](pi/notifier.ts.md#interface-startNotifier) | function | ×1 | ×1 |  | `src/pi/notifier.ts:58-221` |
| [`startThreadSupervisors`](pi/thread-supervisors.ts.md#interface-startThreadSupervisors) | function | ×1 | ×1 |  | `src/pi/thread-supervisors.ts:44-103` |

**`AGENT_TOOLS`** · `src/pi/agent-tools.ts:514-529` · constant · ×2 files · ×2 uses

```ts
export const AGENT_TOOLS: readonly AgentTool[]
```

**`ASSIGNMENT_ENV`** · `src/pi/agent-values.ts:18` · constant · ×2 files · ×2 uses

```ts
export const ASSIGNMENT_ENV
```

Set only in the environment of a host's pi (and by an agent call): the absolute path of the assignment file.

**`AgentTool`** · `src/pi/agent-tools.ts:68-76` · interface · ×2 files · ×3 uses

```ts
export interface AgentTool
```

`parameters`: a JSON schema of type object; `label` and `promptSnippet` serve Pi only.

**`SUPERVISOR_AGENT_TOOLS`** · `src/pi/agent-tools.ts:531` · constant · ×2 files · ×2 uses

```ts
export const SUPERVISOR_AGENT_TOOLS: readonly AgentTool[]
```

**`AGENT_VALUE_NAMES`** · `src/pi/agent-values.ts:26-49` · constant · ×1 files · ×1 uses

```ts
export const AGENT_VALUE_NAMES: readonly string[]
```

Every variable name an agent's tools or hooks read as an agent value.

**`AgentToolResult`** · `src/pi/agent-tools.ts:65` · type · ×1 files · ×2 uses

```ts
export type AgentToolResult
```

**`OrchestrationDoneParams`** · `src/pi/reviewer-tool.ts:91` · type · ×1 files · ×1 uses

```ts
export type OrchestrationDoneParams
```

**`isToolOfRole`** · `src/pi/agent-tools.ts:534-538` · function · ×1 files · ×1 uses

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

**`retitleSessionTask`** · `src/pi/task-session.ts:144-157` · function · ×1 files · ×1 uses

```ts
export async function retitleSessionTask(sessionId: string, title: string): Promise<void>
```

Sets the title of the task in the Pi session `sessionId`: its record and, for a wave's task, the wave's `update` event.

**`sessionWave`** · `src/pi/task-session.ts:124-141` · function · ×1 files · ×1 uses

```ts
export async function sessionWave(sessionId: string): Promise<{ id: string; mergeRefusal: string | null; testFiles: string[]; key: string | null; plan: string | null } | null>
```

The wave of the task in the Pi session `sessionId` (null: none) and why the task's merge must not land now
(`mergeRefusal`, null when it may; invariant 2): a task of a wave whose review began (`reviewBegan`) would bring commits onto the wave's branch that
its gates and reviewer never saw, or that are lost once it merged. The plugin asks right before a task merges, so
no path (an action, a `/factory` command typed into the session, a resume) gets past it. A task outside a wave
merges as before. `testFiles`: the test files the wave's task names now, read at every call so a `tasks.update`
holds for the next round. `key` (null when the wave lists no such task) and `plan` name the task's gate runs and merge
in the run facts.

**`startNotifier`** · `src/pi/notifier.ts:58-221` · function · ×1 files · ×1 uses

```ts
export function startNotifier(options: NotifierOptions): Notifier
```

**`startThreadSupervisors`** · `src/pi/thread-supervisors.ts:44-103` · function · ×1 files · ×1 uses

```ts
export function startThreadSupervisors(options: ThreadSupervisorsOptions): { stop(): void }
```
