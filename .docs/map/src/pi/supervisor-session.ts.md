# `src/pi/supervisor-session.ts`

The supervisor (task-less) session part of the extension: notifier, waves widget, brainstorm tools, commands.

Used while a Pi session holds no task. Registers the `scout` tool, supervisor `map_read`, tool-failure recording and `/factory-defaults` (outside a factory pi); on session start starts the notifier (sends notices as `factory-notice` messages, only a startsTurn one triggers a turn) and registers brainstorm tools; draws the mouse-scrollable waves widget in the TUI only; handles `/factory models|show|waves`; injects the brainstorm diff before user turns. `end()` runs when the session gets a task: notifier stops and widget goes.

Consumes:
- notifier.ts startNotifier
- brainstorm-session.ts
- scout-tool.ts
- map-tools.ts registerSupervisorMapRead
- task-detail-tui.ts showDetail
- views/session-widget.ts, views/view-rows.ts
- base/models.ts modelsCommand
- defaults-command.ts

Provides:
- SupervisorSession interface, createSupervisorSession(pi, scouts)
- SUPERVISOR_VERBS = models, show, waves

Invariants:
- All state is this session's: none shared with the task kind
- The widget exists only in the interactive TUI, not RPC/JSON/print
- The old notifier stops before the new one starts, with no await between
- A factory pi never registers scout/map/failure hooks here (factory-agent.ts does)

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/base/models.ts`](../base/models.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/brainstorm-session.ts`](brainstorm-session.ts.md)
- [`src/pi/defaults-command.ts`](defaults-command.ts.md)
- [`src/pi/map-tools.ts`](map-tools.ts.md)
- [`src/pi/notifier.ts`](notifier.ts.md)
- [`src/pi/scout-tool.ts`](scout-tool.ts.md)
- [`src/pi/task-detail-tui.ts`](task-detail-tui.ts.md)
- [`src/stats/tool-failures.ts`](../stats/tool-failures.ts.md)
- [`src/views/session-widget.ts`](../views/session-widget.ts.md)
- [`src/views/view-rows.ts`](../views/view-rows.ts.md)

## Imported by

- [`src/pi/index.ts`](index.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`SUPERVISOR_VERBS`](#interface-SUPERVISOR_VERBS) | constant | ×1 | ×1 | The `/factory` verbs of a supervisor; every other verb is the task session's. | `src/pi/supervisor-session.ts:31` |
| [`createSupervisorSession`](#interface-createSupervisorSession) | function | ×1 | ×1 | The supervisor session of `pi`; `scouts` is the extension's scout tracker. | `src/pi/supervisor-session.ts:66-229` |
| [`SupervisorSession`](#interface-SupervisorSession) | interface | ×0 | ×0 | The supervisor session's part of the extension: `pi/index.ts` runs its hooks while the session holds no task. | `src/pi/supervisor-session.ts:54-63` |

<a id="interface-SUPERVISOR_VERBS"></a>

**`SUPERVISOR_VERBS`** · `src/pi/supervisor-session.ts:31` · constant · ×1 files · ×1 uses

```ts
export const SUPERVISOR_VERBS: readonly string[]
```

The `/factory` verbs of a supervisor; every other verb is the task session's.

<a id="interface-createSupervisorSession"></a>

**`createSupervisorSession`** · `src/pi/supervisor-session.ts:66-229` · function · ×1 files · ×1 uses

```ts
export function createSupervisorSession(pi: ExtensionAPI, scouts: ScoutTracker): SupervisorSession
```

The supervisor session of `pi`; `scouts` is the extension's scout tracker.

<a id="interface-SupervisorSession"></a>

**`SupervisorSession`** · `src/pi/supervisor-session.ts:54-63` · interface · ×0 files · ×0 uses

```ts
export interface SupervisorSession
```

The supervisor session's part of the extension: `pi/index.ts` runs its hooks while the session holds no task.
