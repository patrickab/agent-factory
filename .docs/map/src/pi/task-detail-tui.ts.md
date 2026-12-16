# `src/pi/task-detail-tui.ts`

Scrollable framed TUI window for a task, orchestrator, reviewer or architect detail.

`showDetail` loads a target through existing actions (`tasks.get`, `tasks.timeline`, `waves.get`, `waves.list`; the architect log is read from disk), renders markdown from views/task-detail.ts in an overlay with a rounded frame, keyboard (j/k/arrows, paging, h/l to step through the widget's targets, Esc/q) and wheel scrolling. `detailTarget` parses `/factory show <text>`.

Consumes:
- tool.ts factoryCall
- views/task-detail.ts renderers
- plan/architect.ts readArchitectLog
- pi-tui Markdown

Provides:
- DetailTarget
- detailTarget(text)
- showDetail(ctx, target, targets)

Invariants:
- Reads only through the CLI child in the session's cwd (except the architect log)
- `orchestrator` without an id works only when exactly one open wave has an orchestrator

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/views/task-detail.ts`](../views/task-detail.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)

## Imported by

- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`DetailTarget`](#interface-DetailTarget) | type | ×1 | ×1 | What a detail window shows. `name`: the name of the row that opened it, in full; absent when no row did (`/factory… | `src/pi/task-detail-tui.ts:25` |
| [`detailTarget`](#interface-detailTarget) | function | ×1 | ×1 | The target `/factory show &lt;text>` names: `&lt;task id>`, `orchestrator [wave id]`, `reviewer &lt;wave id>`, `architect &lt;plan… | `src/pi/task-detail-tui.ts:32-37` |
| [`showDetail`](#interface-showDetail) | function | ×1 | ×2 | Shows `target`; h and l step through `targets` (the rows the widget draws that have a detail, in their order). Resolves… | `src/pi/task-detail-tui.ts:97-155` |

<a id="interface-DetailTarget"></a>

**`DetailTarget`** · `src/pi/task-detail-tui.ts:25` · type · ×1 files · ×1 uses

```ts
export type DetailTarget
```

What a detail window shows. `name`: the name of the row that opened it, in full; absent when no row did (`/factory show`).

<a id="interface-detailTarget"></a>

**`detailTarget`** · `src/pi/task-detail-tui.ts:32-37` · function · ×1 files · ×1 uses

```ts
export function detailTarget(text: string): DetailTarget
```

The target `/factory show <text>` names: `<task id>`, `orchestrator [wave id]`, `reviewer <wave id>`, `architect <plan store>`.

<a id="interface-showDetail"></a>

**`showDetail`** · `src/pi/task-detail-tui.ts:97-155` · function · ×1 files · ×2 uses

```ts
export async function showDetail(ctx: ExtensionContext, target: DetailTarget, targets: readonly DetailTarget[] = []): Promise<void>
```

Shows `target`; h and l step through `targets` (the rows the widget draws that have a detail, in their order). Resolves once the window is closed.
