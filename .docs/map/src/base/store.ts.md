# `src/base/store.ts`

The one in-process wrapper over the memory-store library: apply, create, read, facts, ls.

Only place calling memory-store in-process. `apply`/`create` throw `FactoryError failed` naming each failed op; `read` returns per-path text without headers (null for not found); `facts` and `ls` return empty/null only for a missing store/path or undeclared directory, other MemoryStoreErrors propagate.

Consumes:
- memory-store package
- util.ts FactoryError

Provides:
- memoryStoreRoot, apply, create, read, facts, ls

Invariants:
- Imports only Bun, node:, plain plugin modules and memory-store: the task runner and the scout's Pi child load it
- `read` finds each path's `## <path>` header in order after the previous one
- memoryStoreRoot is MEMORY_STORE_ROOT else ~/.pi/memory_store

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/base/util.ts`](util.ts.md)

## Imported by

- [`src/agents/map-use.ts`](../agents/map-use.ts.md)
- [`src/base/run-facts.ts`](run-facts.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/plan/brainstorm.ts`](../plan/brainstorm.ts.md)
- [`src/plan/owner-notes.ts`](../plan/owner-notes.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-state.ts`](../plan/plan-state.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/stats/cold-resumes.ts`](../stats/cold-resumes.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/stats/tool-failures.ts`](../stats/tool-failures.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`memoryStoreRoot`](#interface-memoryStoreRoot) | function | ×11 | ×15 | Where memory-store keeps its stores: `MEMORY_STORE_ROOT`, else `~/.pi/memory_store`. | `src/base/store.ts:19-21` |
| [`ls`](#interface-ls) | function | ×5 | ×7 | The listing of `dir` (the store's root when omitted): the CLI's text, its subdirectories, its memories then documents,… | `src/base/store.ts:81-90` |
| [`facts`](#interface-facts) | function | ×3 | ×4 | The facts of the memory `path`, newest first; none when it does not exist. | `src/base/store.ts:67-75` |
| [`apply`](#interface-apply) | function | ×1 | ×1 | Applies `ops` to `store`; ops that succeed stay applied when others fail. | `src/base/store.ts:33-38` |
| [`create`](#interface-create) | function | ×1 | ×1 | Creates `store` when missing and declares `dirs` in it; idempotent. | `src/base/store.ts:41-43` |
| [`read`](#interface-read) | function | ×0 | ×0 | The texts of `paths`, in one read, each without its header; null for one that is not found. Each path's section starts… | `src/base/store.ts:49-64` |

<a id="interface-memoryStoreRoot"></a>

**`memoryStoreRoot`** · `src/base/store.ts:19-21` · function · ×11 files · ×15 uses

```ts
export function memoryStoreRoot(): string
```

Where memory-store keeps its stores: `MEMORY_STORE_ROOT`, else `~/.pi/memory_store`.

<a id="interface-ls"></a>

**`ls`** · `src/base/store.ts:81-90` · function · ×5 files · ×7 uses

```ts
export async function ls(store: string, dir?: string): Promise<{ text: string; dirs: string[]; facts: string[]; stores: string[] } | null>
```

The listing of `dir` (the store's root when omitted): the CLI's text, its subdirectories, its memories then
documents, the stores nested in it; null when it does not exist.

<a id="interface-facts"></a>

**`facts`** · `src/base/store.ts:67-75` · function · ×3 files · ×4 uses

```ts
export async function facts(store: string, path: string): Promise<{ id: string; text: string }[]>
```

The facts of the memory `path`, newest first; none when it does not exist.

<a id="interface-apply"></a>

**`apply`** · `src/base/store.ts:33-38` · function · ×1 files · ×1 uses

```ts
export async function apply(store: string, ops: unknown[]): Promise<MemoryOpResult[]>
```

Applies `ops` to `store`; ops that succeed stay applied when others fail.

<a id="interface-create"></a>

**`create`** · `src/base/store.ts:41-43` · function · ×1 files · ×1 uses

```ts
export async function create(store: string, dirs: readonly string[]): Promise<void>
```

Creates `store` when missing and declares `dirs` in it; idempotent.

<a id="interface-read"></a>

**`read`** · `src/base/store.ts:49-64` · function · ×0 files · ×0 uses

```ts
export async function read(store: string, paths: readonly string[], withIds = false): Promise<(string | null)[]>
```

The texts of `paths`, in one read, each without its header; null for one that is not found. Each path's section
starts at its `## <path>` header, found in order after the one before. `withIds`: keep the `[<id>] ` of each fact.
