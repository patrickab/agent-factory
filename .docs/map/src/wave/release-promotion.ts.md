# `src/wave/release-promotion.ts`

The factory's release against its repository's master (`release.status`) and a promotion started by an action…

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/job.ts`](../base/job.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)

## Imported by

- [`src/actions/actions-release.ts`](../actions/actions-release.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`Promotion`](#interface-Promotion) | interface | ×1 | ×2 |  | `src/wave/release-promotion.ts:31-44` |
| [`ReleaseStatus`](#interface-ReleaseStatus) | interface | ×1 | ×2 |  | `src/wave/release-promotion.ts:46-62` |
| [`releaseStatus`](#interface-releaseStatus) | function | ×1 | ×1 | The current release against master's head of the factory's repository `repo`. | `src/wave/release-promotion.ts:119-143` |
| [`startPromotion`](#interface-startPromotion) | function | ×1 | ×1 | `release.promote`: starts the promotion of master's head of `repo`; answers it running. | `src/wave/release-promotion.ts:155-168` |

<a id="interface-Promotion"></a>

**`Promotion`** · `src/wave/release-promotion.ts:31-44` · interface · ×1 files · ×2 uses

```ts
export interface Promotion
```

<a id="interface-ReleaseStatus"></a>

**`ReleaseStatus`** · `src/wave/release-promotion.ts:46-62` · interface · ×1 files · ×2 uses

```ts
export interface ReleaseStatus
```

<a id="interface-releaseStatus"></a>

**`releaseStatus`** · `src/wave/release-promotion.ts:119-143` · function · ×1 files · ×1 uses

```ts
export async function releaseStatus(repo: string): Promise<ReleaseStatus>
```

The current release against master's head of the factory's repository `repo`.

<a id="interface-startPromotion"></a>

**`startPromotion`** · `src/wave/release-promotion.ts:155-168` · function · ×1 files · ×1 uses

```ts
export async function startPromotion(repo: string, env: RunnerEnv): Promise<Promotion>
```

`release.promote`: starts the promotion of master's head of `repo`; answers it running.
