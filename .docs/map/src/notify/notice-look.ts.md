# `src/notify/notice-look.ts`

`notices.pending`: claims what is due to a Pi session and answers with notices, retries, tree and watch info.

`lookNotices` gathers a session's tasks, waves and peers (`noticeInputs`), claims retries for interrupted work (answering those only, so the plugin retries and looks again), otherwise builds pending notices (waves, tasks, scouts, gate proofs, land hooks, architect plans, settings changes by other sessions, peer notes), groups blocks of one cause among the undelivered ones, claims them once via `claimNotices`, folds old informing ones per plan, and returns settled ids, reported scouts, dirs to watch and the settings last seen. State only the plugin process knows (skip sets, last turn time, seen settings) comes in the request and goes back in the answer.

Consumes:
- notify.ts pendingNotices, groupBlockedTasks, peerNotices, foldedNotices, isFoldable
- notified.ts claimNotices, readDelivered
- views/tree-input.ts noticeInputs
- scouts, proofs, land hooks, architect views, settings files

Provides:
- lookNotices(request, namespaceNotices)
- LookRequest, SeenSettings types

Invariants:
- Every answered notice was claimed here: a key reaches one session once across sessions, processes and restarts
- A look that claims interrupted work answers those retries only
- Notices are ordered with peer/settings notes first because a look's last message starts its turn and a peer note never does
- Only this session's claims are folded
- Each wave gets `noticedAt`: the latest sending time of its `wave:<id>:` keys in notified.jsonl, so its next notice shows only what changed since
- A held block group is not claimed: a later look (file change or the plugin's 60 s fallback) delivers it

## Directory

- [`src/notify/`](../notify.md)

## Imports

- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/notified.ts`](notified.ts.md)
- [`src/notify/notify.ts`](notify.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)
- [`src/views/view-rows.ts`](../views/view-rows.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`src/actions/actions-notices.ts`](../actions/actions-notices.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`SeenSettings`](#interface-SeenSettings) | type | ×1 | ×1 | Each repository's stored settings as a session last saw them: JSON by key. | `src/notify/notice-look.ts:38` |
| [`lookNotices`](#interface-lookNotices) | function | ×1 | ×1 | `notices.pending`: what is due to a session claimed, with what the plugin draws and watches. | `src/notify/notice-look.ts:143-190` |
| [`LookRequest`](#interface-LookRequest) | type | ×0 | ×0 | What a session's look reads from the plugin process. | `src/notify/notice-look.ts:44-50` |

<a id="interface-SeenSettings"></a>

**`SeenSettings`** · `src/notify/notice-look.ts:38` · type · ×1 files · ×1 uses

```ts
export type SeenSettings
```

Each repository's stored settings as a session last saw them: JSON by key.

<a id="interface-lookNotices"></a>

**`lookNotices`** · `src/notify/notice-look.ts:143-190` · function · ×1 files · ×1 uses

```ts
export async function lookNotices(request: LookRequest, namespaceNotices: NamespaceNotices): Promise<NoticeLook>
```

`notices.pending`: what is due to a session claimed, with what the plugin draws and watches.

<a id="interface-LookRequest"></a>

**`LookRequest`** · `src/notify/notice-look.ts:44-50` · type · ×0 files · ×0 uses

```ts
export type LookRequest
```

What a session's look reads from the plugin process.
