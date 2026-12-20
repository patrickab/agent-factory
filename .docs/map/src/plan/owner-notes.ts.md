# `src/plan/owner-notes.ts`

The plan's owner notes (contract `owner-notes`): `owner-notes.md` in the plan's store, what the owner of the change…

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`src/plan/plan-landing.ts`](plan-landing.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`appendOwnerNotes`](#interface-appendOwnerNotes) | function | ×1 | ×2 | Appends the owner entries of `waves` to the plan's owner notes, creating the file with its four sections when the first… | `src/plan/owner-notes.ts:57-70` |
| [`ownerNotesPath`](#interface-ownerNotesPath) | constant | ×1 | ×1 |  | `src/plan/owner-notes.ts:25` |

<a id="interface-appendOwnerNotes"></a>

**`appendOwnerNotes`** · `src/plan/owner-notes.ts:57-70` · function · ×1 files · ×2 uses

```ts
export async function appendOwnerNotes(store: string, waves: readonly WaveFile[]): Promise<number>
```

Appends the owner entries of `waves` to the plan's owner notes, creating the file with its four sections when the
first entry comes; answers how many it appended.

<a id="interface-ownerNotesPath"></a>

**`ownerNotesPath`** · `src/plan/owner-notes.ts:25` · constant · ×1 files · ×1 uses

```ts
export const ownerNotesPath
```
