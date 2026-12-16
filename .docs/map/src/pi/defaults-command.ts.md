# `src/pi/defaults-command.ts`

`/factory-defaults`: shows a repository's tier models and role tiers and stores a pick via settings.set.

Interactive Pi command. Resolves the cwd's primary repo, requires it to be registered (`repos.list`), shows tiers and roles with their source (repository or factory default) from `settings.get`, lets the user pick a model for a tier (from `models.get`) or a tier list for a role (coder takes preset tier lists), and writes the new stored settings through `settings.set`; choosing "factory default" removes the stored key.

Consumes:
- tool.ts factoryCall (repos.list, models.get, settings.get, settings.set)
- actions/action.ts primaryOf
- answers.ts TIERS, MODEL_ROLES
- settings.ts WAVE_TIERS

Provides:
- defaultsCommand(ctx)

Invariants:
- No action runs in process: all through the CLI child
- Coder tier lists offered are fixed presets; the last tier is a task's default

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)

## Imported by

- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`defaultsCommand`](#interface-defaultsCommand) | function | ×1 | ×1 |  | `src/pi/defaults-command.ts:27-57` |

<a id="interface-defaultsCommand"></a>

**`defaultsCommand`** · `src/pi/defaults-command.ts:27-57` · function · ×1 files · ×1 uses

```ts
export async function defaultsCommand(ctx: ExtensionCommandContext): Promise<void>
```
