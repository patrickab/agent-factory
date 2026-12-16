# `src/base/store-test-kit.ts`

Test kit: seeds and reads memory stores synchronously in memory-store's on-disk format.

`writeStore` overwrites the given memories/docs of a store under a test root and declares directories (other files stay); `readStore` returns active (non-retired) facts, descriptions and updated times. Not production code.

Consumes:
- memory-store's on-disk format (.memory_store marker, <path>.json with facts)

Provides:
- StoreSeed, writeStore, readStore

Invariants:
- Seeded fact ids are f<k> counted from the newest (f0)
- A test sets MEMORY_STORE_ROOT to the same folder it passes as root
- readStore skips JSON files without a facts array (factory run/ files)

## Directory

- [`src/base/`](../base.md)

## Imported by

- [`src/scenarios/scenario-kit.ts`](../scenarios/scenario-kit.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`StoreSeed`](#interface-StoreSeed) | type | ×1 | ×1 |  | `src/base/store-test-kit.ts:10` |
| [`writeStore`](#interface-writeStore) | function | ×1 | ×1 |  | `src/base/store-test-kit.ts:27-39` |
| [`readStore`](#interface-readStore) | function | ×0 | ×0 |  | `src/base/store-test-kit.ts:50-69` |

<a id="interface-StoreSeed"></a>

**`StoreSeed`** · `src/base/store-test-kit.ts:10` · type · ×1 files · ×1 uses

```ts
export type StoreSeed
```

<a id="interface-writeStore"></a>

**`writeStore`** · `src/base/store-test-kit.ts:27-39` · function · ×1 files · ×1 uses

```ts
export function writeStore(root: string, store: string, data: StoreSeed): void
```

<a id="interface-readStore"></a>

**`readStore`** · `src/base/store-test-kit.ts:50-69` · function · ×0 files · ×0 uses

```ts
export function readStore(root: string, store: string): StoreSeed
```
