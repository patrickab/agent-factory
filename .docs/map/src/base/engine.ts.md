# `src/base/engine.ts`

The t3 engine of this process, through `harness-bridge/t3` only: no t3 type reaches the factory.

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/base/settings.ts`](settings.ts.md)
- [`src/base/util.ts`](util.ts.md)

## Imported by

- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/agents/thread-transcript.ts`](../agents/thread-transcript.ts.md)
- [`src/agents/tool-server-runner.ts`](../agents/tool-server-runner.ts.md)
- [`src/task/reviewer.ts`](../task/reviewer.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`connectEngine`](#interface-connectEngine) | function | ×7 | ×8 | The engine of this process; null when it is not configured or cannot be reached. | `src/base/engine.ts:21-31` |

<a id="interface-connectEngine"></a>

**`connectEngine`** · `src/base/engine.ts:21-31` · function · ×7 files · ×8 uses

```ts
export function connectEngine(log: (line: string) => void): Promise<Engine | null>
```

The engine of this process; null when it is not configured or cannot be reached.
