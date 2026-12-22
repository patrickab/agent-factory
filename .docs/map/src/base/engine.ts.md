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
- [`src/workspace/workspace-review-runner.ts`](../workspace/workspace-review-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`agentEngine`](#interface-agentEngine) | function | ×6 | ×7 | The engine agents run on as threads: null unless `engine.agents` is true and the engine is reached. | `src/base/engine.ts:23-30` |
| [`connectEngine`](#interface-connectEngine) | function | ×2 | ×2 | The engine of this process; null when it is not configured or cannot be reached. | `src/base/engine.ts:39-49` |

<a id="interface-agentEngine"></a>

**`agentEngine`** · `src/base/engine.ts:23-30` · function · ×6 files · ×7 uses

```ts
export async function agentEngine(log: (line: string) => void): Promise<Engine | null>
```

The engine agents run on as threads: null unless `engine.agents` is true and the engine is reached.

<a id="interface-connectEngine"></a>

**`connectEngine`** · `src/base/engine.ts:39-49` · function · ×2 files · ×2 uses

```ts
export function connectEngine(log: (line: string) => void): Promise<Engine | null>
```

The engine of this process; null when it is not configured or cannot be reached.
