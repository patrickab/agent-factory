# `src/pi/defaults-command.ts`

`/factory-defaults`: shows a repository's tier models and role tiers and where each comes from; changes nothing.

Pi command. Resolves the cwd's primary repo, requires it to be registered (`repos.list`), and shows in one notification each tier's model and each role's tier(s) marked `repository` (set in the committed settings) or `factory default`, the factory.yaml branch and short commit they come from, and that settings change by a commit of factory.yaml's `settings` section on the default branch.

Consumes:
- tool.ts factoryCall (repos.list, settings.get)
- actions/action.ts primaryOf
- answers.ts TIERS, MODEL_ROLES

Provides:
- defaultsCommand(ctx)

Invariants:
- No action runs in process: all through the CLI child
- Writes no setting: settings live in the repo's committed factory.yaml

## Directory

- [`src/pi/`](../pi.md)

## Imports

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/tool.ts`](tool.ts.md)

## Imported by

- [`src/pi/supervisor-session.ts`](supervisor-session.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`defaultsCommand`](#interface-defaultsCommand) | function | ×1 | ×1 |  | `src/pi/defaults-command.ts:12-32` |

<a id="interface-defaultsCommand"></a>

**`defaultsCommand`** · `src/pi/defaults-command.ts:12-32` · function · ×1 files · ×1 uses

```ts
export async function defaultsCommand(ctx: ExtensionCommandContext): Promise<void>
```
