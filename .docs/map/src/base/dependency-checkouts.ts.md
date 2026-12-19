# `src/base/dependency-checkouts.ts`

Cross-repository dependencies of a plan wave as read-only shared checkouts, linked into every directory where the…

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](git.ts.md)
- [`src/base/lock.ts`](lock.ts.md)
- [`src/base/run.ts`](run.ts.md)
- [`src/base/settings.ts`](settings.ts.md)

## Imported by

- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-stage.ts`](../plan/plan-stage.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`linkDependencies`](#interface-linkDependencies) | function | ×3 | ×3 | Makes `&lt;dir>/.deps/` hold exactly a link per dependency to its shared read-only checkout of `plan` (the plan name),… | `src/base/dependency-checkouts.ts:28-37` |
| [`removePlanCheckouts`](#interface-removePlanCheckouts) | function | ×1 | ×1 | Removes every shared checkout of `plan` (git worktree remove in its repository, then the folder). | `src/base/dependency-checkouts.ts:40-49` |

<a id="interface-linkDependencies"></a>

**`linkDependencies`** · `src/base/dependency-checkouts.ts:28-37` · function · ×3 files · ×3 uses

```ts
export async function linkDependencies(dir: string, plan: string, dependencies: readonly WaveDependency[]): Promise<void>
```

Makes `<dir>/.deps/` hold exactly a link per dependency to its shared read-only checkout of `plan` (the plan name), creating checkouts that are missing.

<a id="interface-removePlanCheckouts"></a>

**`removePlanCheckouts`** · `src/base/dependency-checkouts.ts:40-49` · function · ×1 files · ×1 uses

```ts
export async function removePlanCheckouts(plan: string): Promise<void>
```

Removes every shared checkout of `plan` (git worktree remove in its repository, then the folder).
