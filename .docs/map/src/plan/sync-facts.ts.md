# `src/plan/sync-facts.ts`

The facts a target sync is built from (contract target-sync), deterministic and without a model: whether a target…

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/plan/brainstorm.ts`](brainstorm.ts.md)
- [`src/plan/plan-state.ts`](plan-state.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/wave-fixes.ts`](../wave/wave-fixes.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/plan/target-sync.ts`](target-sync.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/workspace/workspace-sync.ts`](../workspace/workspace-sync.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`targetGate`](#interface-targetGate) | function | ×2 | ×2 | Whether `commit` of `target` may be synced. A commit no plan landed is proven (`baseProof`, which skips a wave's merge… | `src/plan/sync-facts.ts:33-44` |
| [`affectedFiles`](#interface-affectedFiles) | function | ×1 | ×2 | The changed files that matter to the touched ones, sorted: changed ∩ touched, plus each changed file a touched file… | `src/plan/sync-facts.ts:69-77` |
| [`changedFiles`](#interface-changedFiles) | function | ×1 | ×2 | Files `from..to` changes, sorted. | `src/plan/sync-facts.ts:56-58` |
| [`syncMessage`](#interface-syncMessage) | function | ×1 | ×1 | The message of an affected sync: `conflicts` first (resolving them comes before one's own work), the waves merged in… | `src/plan/sync-facts.ts:92-104` |
| [`SYNC_DIFF_LINES`](#interface-SYNC_DIFF_LINES) | constant | ×0 | ×0 | Lines of diff one sync message shows at most, over all its files. | `src/plan/sync-facts.ts:26` |
| [`SyncMessageInput`](#interface-SyncMessageInput) | interface | ×0 | ×0 |  | `src/plan/sync-facts.ts:79-85` |
| [`TargetGate`](#interface-TargetGate) | type | ×0 | ×0 |  | `src/plan/sync-facts.ts:21` |
| [`touchedFiles`](#interface-touchedFiles) | function | ×0 | ×0 | Files changed since `base` in `root`: committed plus uncommitted (tracked and untracked), sorted. | `src/plan/sync-facts.ts:61-63` |

<a id="interface-targetGate"></a>

**`targetGate`** · `src/plan/sync-facts.ts:33-44` · function · ×2 files · ×2 uses

```ts
export async function targetGate(repo: string, target: string, commit: string, fallbackOrigin: string | null, env: RunnerEnv): Promise<TargetGate>
```

Whether `commit` of `target` may be synced. A commit no plan landed is proven (`baseProof`, which skips a wave's merge commit; a
passed, flaky or running proof reused) with `fallbackOrigin` told of its end: every commit the factory authored is
green already, so the author of an unproven commit is outside it.

<a id="interface-affectedFiles"></a>

**`affectedFiles`** · `src/plan/sync-facts.ts:69-77` · function · ×1 files · ×2 uses

```ts
export async function affectedFiles(repo: string, commit: string | null, changed: readonly string[], touched: readonly string[]): Promise<string[]>
```

The changed files that matter to the touched ones, sorted: changed ∩ touched, plus each changed file a touched file
imports (repo-map's imports, read at `commit` of `repo`, null = its working tree). Empty = unaffected.

<a id="interface-changedFiles"></a>

**`changedFiles`** · `src/plan/sync-facts.ts:56-58` · function · ×1 files · ×2 uses

```ts
export async function changedFiles(cwd: string, from: string, to: string): Promise<string[]>
```

Files `from..to` changes, sorted.

<a id="interface-syncMessage"></a>

**`syncMessage`** · `src/plan/sync-facts.ts:92-104` · function · ×1 files · ×1 uses

```ts
export async function syncMessage({ cwd, from, to, files, conflicts }: SyncMessageInput): Promise<string>
```

The message of an affected sync: `conflicts` first (resolving them comes before one's own work), the waves merged
in `from..to` with the specifications they served, the subjects of the commits touching `files`, then each file's
diff, cut at `SYNC_DIFF_LINES` in total; a file cut or left out is named with the `git diff` that shows it.

<a id="interface-SYNC_DIFF_LINES"></a>

**`SYNC_DIFF_LINES`** · `src/plan/sync-facts.ts:26` · constant · ×0 files · ×0 uses

```ts
export const SYNC_DIFF_LINES
```

Lines of diff one sync message shows at most, over all its files.

<a id="interface-SyncMessageInput"></a>

**`SyncMessageInput`** · `src/plan/sync-facts.ts:79-85` · interface · ×0 files · ×0 uses

```ts
export interface SyncMessageInput
```

<a id="interface-TargetGate"></a>

**`TargetGate`** · `src/plan/sync-facts.ts:21` · type · ×0 files · ×0 uses

```ts
export type TargetGate
```

<a id="interface-touchedFiles"></a>

**`touchedFiles`** · `src/plan/sync-facts.ts:61-63` · function · ×0 files · ×0 uses

```ts
export async function touchedFiles(root: string, base: string): Promise<string[]>
```

Files changed since `base` in `root`: committed plus uncommitted (tracked and untracked), sorted.
