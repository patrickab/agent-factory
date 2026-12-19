# `src/pi/index.ts`

The factory's Pi extension entry: picks task or supervisor session kind and routes each Pi event to it.

Creates the task session and the supervisor session once, registers card renderers, the `factory` tool and the `/factory` command (supervisor verbs models/show/waves go to the supervisor, the rest to the task session), and registers each Pi event once, dispatching to the current kind. A factory pi or a branch holding a task is `task`; any other is `supervisor` until `/factory start` gives it a task, which ends the supervisor kind for good.

Consumes:
- task-session.ts createTaskSession
- supervisor-session.ts createSupervisorSession, SUPERVISOR_VERBS
- cards-tui.ts registerCardRenderers
- tool.ts registerFactoryTool, isTaskSession
- agent-values.ts isFactoryPi

Provides:
- default extension function (Pi extension entry)

Invariants:
- Session kind is re-evaluated at each session_start (Pi may switch sessions in process)
- A factory pi re-registers the factory tool at each session start so its schema follows the assigned role

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/pi/agent-values.ts`](agent-values.ts.md)
- [`src/pi/cards-tui.ts`](cards-tui.ts.md)
- [`src/pi/map-tools.ts`](map-tools.ts.md)
- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)
- [`src/pi/task-session.ts`](task-session.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)

## Imported by

- [`scripts/tool-sizes.ts`](../../scripts/tool-sizes.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`default`](#interface-default) | function | ×0 | ×0 |  | `src/pi/index.ts:20-79` |

<a id="interface-default"></a>

**`default`** · `src/pi/index.ts:20-79` · function · ×0 files · ×0 uses

```ts
export default function (pi: ExtensionAPI)
```
