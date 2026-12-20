# `src/pi/notifier.ts`

Delivers factory notices into a Pi session: watches files, calls `notices.pending`, sends, feeds the widget.

`startNotifier` runs looks (one `notices.pending` call via `factoryCall`) whenever watched dirs/files change (debounced 500 ms) plus a 60 s fallback for dead runners; looks never overlap. It keeps what only this process knows (final delivered tasks/waves skipped while their file stamp is unchanged, reported scouts, settled peers, settings seen) and passes it into each call; makes claimed retries (`waves.retry`/`tasks.retry`) and looks again; sends each notice's brief with the notice itself, only the last starting a turn when any needs an answer; calls `onWaves` with the tree input.

Consumes:
- tool.ts factoryCall (notices.pending, waves.retry, tasks.retry)
- wave/wave-store.ts wavePath
- views/view-rows.ts TreeInput
- util.ts fileStamp

Provides:
- NotifierOptions, Notifier
- startNotifier(options)

Invariants:
- File stamps are taken BEFORE the read that finds a record final: a later write makes the next look read it again
- A failed retry is not repeated; the next look reports the interruption
- A session that became a task's own delivers nothing (isTaskSession checked every look)
- `.log` files are not watched triggers
- `send` gets the notice's brief as the agent's text, never its full text

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/base/util.ts`](../base/util.ts.md)
- [`src/core.ts`](../core.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)
- [`src/views/view-rows.ts`](../views/view-rows.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)
- [`src/pi/thread-supervisors.ts`](thread-supervisors.ts.md)
- [`src/scenarios/scenario-kit.ts`](../scenarios/scenario-kit.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`startNotifier`](#interface-startNotifier) | function | ×3 | ×3 |  | `src/pi/notifier.ts:58-224` |
| [`Notifier`](#interface-Notifier) | interface | ×2 | ×2 |  | `src/pi/notifier.ts:43-47` |
| [`NotifierOptions`](#interface-NotifierOptions) | interface | ×0 | ×0 |  | `src/pi/notifier.ts:25-41` |

<a id="interface-startNotifier"></a>

**`startNotifier`** · `src/pi/notifier.ts:58-224` · function · ×3 files · ×3 uses

```ts
export function startNotifier(options: NotifierOptions): Notifier
```

<a id="interface-Notifier"></a>

**`Notifier`** · `src/pi/notifier.ts:43-47` · interface · ×2 files · ×2 uses

```ts
export interface Notifier
```

<a id="interface-NotifierOptions"></a>

**`NotifierOptions`** · `src/pi/notifier.ts:25-41` · interface · ×0 files · ×0 uses

```ts
export interface NotifierOptions
```
