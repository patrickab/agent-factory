# `src/pi`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                   | Description |
| ------------------------------------------------------ | --- |
| [`agent-values.ts`](pi/agent-values.ts.md)             | Agent values a factory pi's tools and hooks read, taken only from the slot host's assignment file. |
| [`brainstorm-session.ts`](pi/brainstorm-session.ts.md) | Brainstorm tool and per-turn change diff, scoped to the session's own records, for a marked brainstorm session. |
| [`cards-tui.ts`](pi/cards-tui.ts.md)                   | Draws FactoryCards in Pi's TUI (notices, brainstorm diffs, factory tool results) with an agent-text switch. |
| [`defaults-command.ts`](pi/defaults-command.ts.md)     | `/factory-defaults`: shows a repository's tier models and role tiers and stores a pick via settings.set. |
| [`factory-agent.ts`](pi/factory-agent.ts.md)           | The extension every factory pi loads first: role tool visibility, every role's extension, run-fact recording. |
| [`feedback-tool.ts`](pi/feedback-tool.ts.md)           | The `feedback` tool: an agent reports what cost runtime or context; stored in the plan's brainstorm. |
| [`git-tool.ts`](pi/git-tool.ts.md)                     | A read-only `git` tool for scouts, and `gitRefusal`, the shared read-only git command check. |
| [`index.ts`](pi/index.ts.md)                           | The factory's Pi extension entry: picks task or supervisor session kind and routes each Pi event to it. |
| [`map-tools.ts`](pi/map-tools.ts.md)                   | `map_read` and `map_write` tools over the repo-map package, with context from the caller, never the model. |
| [`notifier.ts`](pi/notifier.ts.md)                     | Delivers factory notices into a Pi session: watches files, calls `notices.pending`, sends, feeds the widget. |
| [`read-only-bash.ts`](pi/read-only-bash.ts.md)         | Read-only guard for `bash` in non-writing roles: refuses commands that write, before they run. |
| [`reviewer-tool.ts`](pi/reviewer-tool.ts.md)           | Tools of the role children (reviewer, orchestrator, architect), picked per call from the agent's values. |
| [`scout-map-write.ts`](pi/scout-map-write.ts.md)       | The scout's factory tools: map_read/map_write, read-only git, and the read-only bash guard. |
| [`scout-tool.ts`](pi/scout-tool.ts.md)                 | The `scout` tool and scout tracker: starts scouts via the CLI child, waits, and holds a coder's turn for reports. |
| [`supervisor-session.ts`](pi/supervisor-session.ts.md) | The supervisor (task-less) session part of the extension: notifier, waves widget, brainstorm tools, commands. |
| [`task-detail-tui.ts`](pi/task-detail-tui.ts.md)       | Scrollable framed TUI window for a task, orchestrator, reviewer or architect detail. |
| [`task-session.ts`](pi/task-session.ts.md)             | A factory task's own Pi session: round pipeline hooks, output limits, worktree guard, task tools and task verbs. |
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
- [`src/pool/`](pool.md)
- [`src/scenarios/`](scenarios.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`AGENT_VALUE_NAMES`](pi/agent-values.ts.md#interface-AGENT_VALUE_NAMES) | constant | ×1 | ×1 | Every variable name an agent's tools or hooks read as an agent value. | `src/pi/agent-values.ts:24-44` |
| [`ASSIGNMENT_ENV`](pi/agent-values.ts.md#interface-ASSIGNMENT_ENV) | constant | ×1 | ×1 | Set only in the environment of a host's pi: the absolute path of the assignment file. | `src/pi/agent-values.ts:16` |
| [`startNotifier`](pi/notifier.ts.md#interface-startNotifier) | function | ×1 | ×1 |  | `src/pi/notifier.ts:58-224` |

**`AGENT_VALUE_NAMES`** · `src/pi/agent-values.ts:24-44` · constant · ×1 files · ×1 uses

```ts
export const AGENT_VALUE_NAMES: readonly string[]
```

Every variable name an agent's tools or hooks read as an agent value.

**`ASSIGNMENT_ENV`** · `src/pi/agent-values.ts:16` · constant · ×1 files · ×1 uses

```ts
export const ASSIGNMENT_ENV
```

Set only in the environment of a host's pi: the absolute path of the assignment file.

**`startNotifier`** · `src/pi/notifier.ts:58-224` · function · ×1 files · ×1 uses

```ts
export function startNotifier(options: NotifierOptions): Notifier
```
