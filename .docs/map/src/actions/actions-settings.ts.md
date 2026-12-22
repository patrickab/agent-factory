# `src/actions/actions-settings.ts`

Settings namespace: models.get/set, repos.list/add, branches.list, settings.get/set, config.get/write.

What a repository is set up with. `settings.get` answers the committed `settings` section of factory.yaml on the default branch (stored), it over the defaults (resolved), the defaults, and `source` {path, branch, commit} or null; its card's first row says where the values come from and each value not committed is marked `(default)`. `settings.set` stays declared with its params for clients (gigachad reads them) but is `mutates: false` and always refused. `config.get` returns factory.yaml text or a drafted one; `config.write` validates with parseFactoryYaml, requires the repo be registered, refuses an existing file without overwrite, never commits. `repos.add` registers through registerRepo.

Consumes:
- committedSettings, resolveSettings, registeredRepos, registerRepo, settingsSchema from src/base/settings.ts
- loadModels, saveModels from src/base/models.ts
- parseFactoryYaml from src/base/config.ts
- initDraft from src/base/draft.ts
- localBranches from src/base/git.ts
- SettingsSource, StoredSettings from src/answers.ts

Provides:
- Actions models.get, models.set, repos.list, repos.add, branches.list, settings.get, settings.set, config.get, config.write

Invariants:
- settings.set always throws FactoryError `refused` and changes nothing (contract settings-actions)
- settings.get answer keeps {stored, resolved, defaults} and adds `source` (additive change)
- config.write writes the working copy only and commits nothing

## Directory

- [`src/actions/`](../actions.md)

## Imports

- [`src/actions/action.ts`](action.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/draft.ts`](../base/draft.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/models.ts`](../base/models.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)

## Imported by

- [`src/actions/namespaces.ts`](namespaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`SETTINGS`](#interface-SETTINGS) | constant | ×1 | ×1 |  | `src/actions/actions-settings.ts:46-184` |

<a id="interface-SETTINGS"></a>

**`SETTINGS`** · `src/actions/actions-settings.ts:46-184` · constant · ×1 files · ×1 uses

```ts
export const SETTINGS
```
