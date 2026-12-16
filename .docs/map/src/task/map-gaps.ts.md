# `src/task/map-gaps.ts`

Map gaps a change leaves: headerless code files, overviews made stale and stale file notes, via repo-map at a commit.

`mapGaps` reads the pages of every directory above the changed paths at a commit (repo-map `readPage` through `pageOrNull`) and returns code files without a header comment, stale overviews whose reason lies on a path of the change, and stale notes. `staleNotes` is the one rule a task's merge is refused by; `confirmCarriedNotes` stores notes carried from moved files under their new paths.

Consumes:
- repo-map (noteStates, confirmNotes, StoreOptions)
- pageOrNull (agents/context-map.ts)

Provides:
- mapGaps, staleNotes, confirmCarriedNotes, MapGaps, NO_MAP_GAPS, StaleOverview

Invariants:
- A path the page does not list (deleted, test, ignored) is never headerless
- A directory with no overview or absent at the commit is no gap
- Only files of the module tree with content count as stale notes; on the working tree a tracked file removed from disk has none
- Header comments are asked only for code extensions

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/context-map.ts`](../agents/context-map.ts.md)

## Imported by

- [`src/task/merge.ts`](merge.ts.md)
- [`src/task/ops.ts`](ops.ts.md)
- [`src/task/pipeline.ts`](pipeline.ts.md)
- [`src/task/state.ts`](state.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`MapGaps`](#interface-MapGaps) | type | ×2 | ×3 |  | `src/task/map-gaps.ts:19` |
| [`NO_MAP_GAPS`](#interface-NO_MAP_GAPS) | constant | ×1 | ×3 |  | `src/task/map-gaps.ts:20` |
| [`confirmCarriedNotes`](#interface-confirmCarriedNotes) | function | ×1 | ×1 | Store under its new path the note each of `paths` carries from a moved file, checked against the working tree; the… | `src/task/map-gaps.ts:51-58` |
| [`mapGaps`](#interface-mapGaps) | function | ×1 | ×1 | The gaps the change of `paths` leaves in the map of `repositoryDir` at `options.commit`. | `src/task/map-gaps.ts:61-73` |
| [`staleNotes`](#interface-staleNotes) | function | ×1 | ×1 | The paths among `paths` whose note is stale, sorted; `options.commit` absent: the working tree. Paths that are no file… | `src/task/map-gaps.ts:42-48` |
| [`StaleOverview`](#interface-StaleOverview) | type | ×0 | ×0 |  | `src/task/map-gaps.ts:18` |

<a id="interface-MapGaps"></a>

**`MapGaps`** · `src/task/map-gaps.ts:19` · type · ×2 files · ×3 uses

```ts
export type MapGaps
```

<a id="interface-NO_MAP_GAPS"></a>

**`NO_MAP_GAPS`** · `src/task/map-gaps.ts:20` · constant · ×1 files · ×3 uses

```ts
export const NO_MAP_GAPS: MapGaps
```

<a id="interface-confirmCarriedNotes"></a>

**`confirmCarriedNotes`** · `src/task/map-gaps.ts:51-58` · function · ×1 files · ×1 uses

```ts
export async function confirmCarriedNotes(repositoryDir: string, paths: readonly string[], options: StoreOptions & { author: Author }): Promise<string[]>
```

Store under its new path the note each of `paths` carries from a moved file, checked against the working tree; the confirmed paths.

<a id="interface-mapGaps"></a>

**`mapGaps`** · `src/task/map-gaps.ts:61-73` · function · ×1 files · ×1 uses

```ts
export async function mapGaps(repositoryDir: string, paths: string[], options: StoreOptions & { commit: string }): Promise<MapGaps>
```

The gaps the change of `paths` leaves in the map of `repositoryDir` at `options.commit`.

<a id="interface-staleNotes"></a>

**`staleNotes`** · `src/task/map-gaps.ts:42-48` · function · ×1 files · ×1 uses

```ts
export async function staleNotes(repositoryDir: string, paths: readonly string[], options: StoreOptions & { commit?: string }): Promise<string[]>
```

The paths among `paths` whose note is stale, sorted; `options.commit` absent: the working tree.
Paths that are no file of the module tree (test files, excluded, deleted) are left out by `noteStates`.

<a id="interface-StaleOverview"></a>

**`StaleOverview`** · `src/task/map-gaps.ts:18` · type · ×0 files · ×0 uses

```ts
export type StaleOverview
```
