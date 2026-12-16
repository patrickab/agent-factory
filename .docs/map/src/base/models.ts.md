# `src/base/models.ts`

The user-level list of allowed provider/model ids (models.yaml) and the `/factory models` command.

Stores one list of `provider/model` ids at `<factoryHome>/models.yaml` that every task and repository picks from. Provides load/save with validation and dedupe, `requireModels` (refuses when empty or when a given role/tier model is not listed) and `modelsCommand` (list, add with a TUI picker, remove, set) reporting through `ctx.ui.notify`.

Consumes:
- settings.ts factoryHome
- util.ts errorText, FactoryError, ifMissing, writeAtomic
- Bun.YAML

Provides:
- MODEL_ID, modelsPath, loadModels, saveModels, requireModels
- ModelsCommandContext, modelsCommand

Invariants:
- An empty list is a `refused` error naming /factory models
- saveModels dedupes keeping the first; a missing/empty file loads as []
- Imports no npm package

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/base/settings.ts`](settings.ts.md)
- [`src/base/util.ts`](util.ts.md)

## Imported by

- [`src/actions/actions-settings.ts`](../actions/actions-settings.ts.md)
- [`src/pi/supervisor-session.ts`](../pi/supervisor-session.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/wave/wave-update.ts`](../wave/wave-update.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`requireModels`](#interface-requireModels) | function | ×4 | ×5 | Refuses (`refused`, one sentence) when the list is empty or a given model is not on it, naming it by its key (a role or… | `src/base/models.ts:51-59` |
| [`loadModels`](#interface-loadModels) | function | ×1 | ×2 | A missing or empty file is `[]`. An invalid file throws an `Error` naming the file. | `src/base/models.ts:31-40` |
| [`modelsCommand`](#interface-modelsCommand) | function | ×1 | ×1 | `/factory models [add &lt;id> \| remove &lt;id> \| set &lt;id> ...]`; no args lists them. Reports through `ctx.ui.notify`. | `src/base/models.ts:84-117` |
| [`saveModels`](#interface-saveModels) | function | ×1 | ×1 | Checks each id (`provider/model`, else `invalid`), drops repeats (first one kept), writes atomically. | `src/base/models.ts:43-45` |
| [`MODEL_ID`](#interface-MODEL_ID) | constant | ×0 | ×0 |  | `src/base/models.ts:12` |
| [`ModelsCommandContext`](#interface-ModelsCommandContext) | interface | ×0 | ×0 | What `modelsCommand` uses of Pi's command context (`ExtensionCommandContext` fits it). | `src/base/models.ts:62-70` |
| [`modelsPath`](#interface-modelsPath) | function | ×0 | ×0 |  | `src/base/models.ts:18-20` |

<a id="interface-requireModels"></a>

**`requireModels`** · `src/base/models.ts:51-59` · function · ×4 files · ×5 uses

```ts
export async function requireModels(models: Record<string, string | undefined>): Promise<void>
```

Refuses (`refused`, one sentence) when the list is empty or a given model is not on it, naming it by its key (a
role or a tier). A key without a model passes.

<a id="interface-loadModels"></a>

**`loadModels`** · `src/base/models.ts:31-40` · function · ×1 files · ×2 uses

```ts
export async function loadModels(): Promise<string[]>
```

A missing or empty file is `[]`. An invalid file throws an `Error` naming the file.

<a id="interface-modelsCommand"></a>

**`modelsCommand`** · `src/base/models.ts:84-117` · function · ×1 files · ×1 uses

```ts
export async function modelsCommand(args: string, ctx: ModelsCommandContext): Promise<void>
```

`/factory models [add <id> | remove <id> | set <id> ...]`; no args lists them. Reports through `ctx.ui.notify`.

<a id="interface-saveModels"></a>

**`saveModels`** · `src/base/models.ts:43-45` · function · ×1 files · ×1 uses

```ts
export async function saveModels(models: string[]): Promise<void>
```

Checks each id (`provider/model`, else `invalid`), drops repeats (first one kept), writes atomically.

<a id="interface-MODEL_ID"></a>

**`MODEL_ID`** · `src/base/models.ts:12` · constant · ×0 files · ×0 uses

```ts
export const MODEL_ID
```

<a id="interface-ModelsCommandContext"></a>

**`ModelsCommandContext`** · `src/base/models.ts:62-70` · interface · ×0 files · ×0 uses

```ts
export interface ModelsCommandContext
```

What `modelsCommand` uses of Pi's command context (`ExtensionCommandContext` fits it).

<a id="interface-modelsPath"></a>

**`modelsPath`** · `src/base/models.ts:18-20` · function · ×0 files · ×0 uses

```ts
export function modelsPath(): string
```
