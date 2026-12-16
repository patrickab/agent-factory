# `src/notify/notified.ts`

The exactly-once record of notice sendings (notified.jsonl) with compare-and-append claiming.

Keeps `<factoryHome>/notified.jsonl`, a memory-store Log with one `sending` item per sending. `readDelivered` folds it into per-key counts and times; `claimNotices` records a sending for each notice whose key has been sent exactly `sent` times (default 0) in one `appendWith`, so two racing sessions make a delivery once.

Consumes:
- settings.ts factoryHome
- memory-store Log, record, line
- notify.ts Notice type

Provides:
- Sending, notifiedPath, readDelivered, claimNotices

Invariants:
- Claim is written before the send: a crash loses at most one sending, never doubles one
- A key's first line is its delivery, more are reminders

## Directory

- [`src/notify/`](../notify.md)

## Imports

- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/notify/notify.ts`](notify.ts.md)

## Imported by

- [`src/actions/actions-notices.ts`](../actions/actions-notices.ts.md)
- [`src/notify/notice-look.ts`](notice-look.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`claimNotices`](#interface-claimNotices) | function | ×2 | ×3 | Records a sending of each of `notices` whose key was sent `sent` times so far (0 when unset: a first delivery) and… | `src/notify/notified.ts:39-48` |
| [`Sending`](#interface-Sending) | type | ×1 | ×1 | How often a notice was sent and when, first and last (epoch ms). | `src/notify/notified.ts:23` |
| [`readDelivered`](#interface-readDelivered) | function | ×1 | ×1 |  | `src/notify/notified.ts:25-33` |
| [`notifiedPath`](#interface-notifiedPath) | function | ×0 | ×0 |  | `src/notify/notified.ts:14-16` |

<a id="interface-claimNotices"></a>

**`claimNotices`** · `src/notify/notified.ts:39-48` · function · ×2 files · ×3 uses

```ts
export async function claimNotices<N extends Pick<Notice, "key"> & { sent?: number }>(notices: readonly N[]): Promise<N[]>
```

Records a sending of each of `notices` whose key was sent `sent` times so far (0 when unset: a first delivery) and
answers them, in order; one sent meanwhile by another session is left out.

<a id="interface-Sending"></a>

**`Sending`** · `src/notify/notified.ts:23` · type · ×1 files · ×1 uses

```ts
export type Sending
```

How often a notice was sent and when, first and last (epoch ms).

<a id="interface-readDelivered"></a>

**`readDelivered`** · `src/notify/notified.ts:25-33` · function · ×1 files · ×1 uses

```ts
export async function readDelivered(): Promise<Map<string, Sending>>
```

<a id="interface-notifiedPath"></a>

**`notifiedPath`** · `src/notify/notified.ts:14-16` · function · ×0 files · ×0 uses

```ts
export function notifiedPath(): string
```
