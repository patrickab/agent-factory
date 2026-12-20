# `src/pi/thread-supervisors.ts`

Delivery of factory notices to thread supervisors (contract supervisor-delivery, Notice delivery): one notifier…

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/agents/tool-server.ts`](../agents/tool-server.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/pi/notifier.ts`](notifier.ts.md)

## Imported by

- [`src/agents/tool-server-runner.ts`](../agents/tool-server-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`startThreadSupervisors`](#interface-startThreadSupervisors) | function | ×1 | ×1 |  | `src/pi/thread-supervisors.ts:44-103` |
| [`ThreadSupervisorsOptions`](#interface-ThreadSupervisorsOptions) | interface | ×0 | ×0 |  | `src/pi/thread-supervisors.ts:22-25` |

<a id="interface-startThreadSupervisors"></a>

**`startThreadSupervisors`** · `src/pi/thread-supervisors.ts:44-103` · function · ×1 files · ×1 uses

```ts
export function startThreadSupervisors(options: ThreadSupervisorsOptions): { stop(): void }
```

<a id="interface-ThreadSupervisorsOptions"></a>

**`ThreadSupervisorsOptions`** · `src/pi/thread-supervisors.ts:22-25` · interface · ×0 files · ×0 uses

```ts
export interface ThreadSupervisorsOptions
```
