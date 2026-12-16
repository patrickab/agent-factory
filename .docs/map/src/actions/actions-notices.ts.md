# `src/actions/actions-notices.ts`

notices.pending and notices.claim: the notifier's look in the core, claiming what is due to a session.

Built by noticesNamespace(namespaceNotices) (namespaces.ts passes it). `pending` claims due notices and answers {retries, notices, tree, tasks, settled, scouts, watch, settings} via lookNotices; skip sets and last-seen settings come from the plugin. `claim` claims a waited scout's report key. Neither has a view, so no role's factory tool offers them; the plugin calls them through factoryCall.

Consumes:
- lookNotices, SeenSettings from src/notify/notice-look.ts
- claimNotices from src/notify/notified.ts
- scoutNoticeKey, NamespaceNotices from src/notify/notify.ts

Provides:
- Actions notices.pending, notices.claim

Invariants:
- Every notice answered by pending is claimed: no other call answers it again (exactly-once delivery)

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/notify/notified.ts`](../notify/notified.ts.md)
- [`src/notify/notify.ts`](../notify/notify.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`noticesNamespace`](#interface-noticesNamespace) | function | ×1 | ×1 | The namespace; `namespaceNotices` (`namespaces.ts`) turns the items a look read into every namespace's notices. | `src/actions/actions-notices.ts:20-65` |

<a id="interface-noticesNamespace"></a>

**`noticesNamespace`** · `src/actions/actions-notices.ts:20-65` · function · ×1 files · ×1 uses

```ts
export function noticesNamespace(namespaceNotices: NamespaceNotices)
```

The namespace; `namespaceNotices` (`namespaces.ts`) turns the items a look read into every namespace's notices.
