# `src/release.ts`

Release promotion, rollback and status: the current factory code is releases/current, moved only by promote.

`bun src/release.ts promote|rollback|status <repo> [commit]`. promote builds `<home>/releases/<commit>` (git archive + bun install --frozen-lockfile, under .building-* then renamed), refuses non-forward moves, runs the scenario tests (`bun test src/scenarios`) as `sound`, runs the one-time scripts (scripts/(migrate|remove|drop|backfill)-*.ts) the range adds once ever (recorded in one-time-scripts.done before the run), checks the release's own CLI reads live state (help, waves.list, tasks.list), then atomically switches `previous` and `current` symlinks and prunes releases older than 30 days not in use. rollback swaps the links and names scripts that stay applied. All under publish.lock.

Consumes:
- git, withLock, runCommand, factoryHome from src/base
- src/scenarios/ tests
- src/cli.ts of the release

Provides:
- promote, rollback, status
- SCENARIOS_DIR (used by scripts/changed-tests.ts)
- package.json scripts promote, rollback, release-status

Invariants:
- A release folder is always whole (renamed once complete) and reused, never rebuilt
- A failing one-time script or check leaves current unchanged; scripts never rerun
- Open Pi sessions keep the release they started with until /reload

## Directory

- [`src/`](../src.md)

## Imports

- [`src/base/git.ts`](base/git.ts.md)
- [`src/base/lock.ts`](base/lock.ts.md)
- [`src/base/run.ts`](base/run.ts.md)
- [`src/base/settings.ts`](base/settings.ts.md)
- [`src/base/util.ts`](base/util.ts.md)

## Imported by

- [`scripts/changed-tests.ts`](../scripts/changed-tests.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`SCENARIOS_DIR`](#interface-SCENARIOS_DIR) | constant | ×1 | ×1 | The end-to-end scenario tests, relative to the repository. | `src/release.ts:152` |
| [`ReleaseChecks`](#interface-ReleaseChecks) | interface | ×0 | ×0 | What a release passes before it becomes current. | `src/release.ts:108-113` |
| [`promote`](#interface-promote) | function | ×0 | ×0 | Promote (contract `factory-release`): builds the release of `commit` of `repo` and, when it moves forward and passes… | `src/release.ts:160-189` |
| [`rollback`](#interface-rollback) | function | ×0 | ×0 | Rollback: swaps `current` and `previous`. One-time scripts of the release it leaves stay applied; it names them. | `src/release.ts:192-210` |
| [`status`](#interface-status) | function | ×0 | ×0 | Status: the current and previous release and the commits of `repo`'s `HEAD` that wait for a promotion. | `src/release.ts:213-224` |

<a id="interface-SCENARIOS_DIR"></a>

**`SCENARIOS_DIR`** · `src/release.ts:152` · constant · ×1 files · ×1 uses

```ts
export const SCENARIOS_DIR
```

The end-to-end scenario tests, relative to the repository.

<a id="interface-ReleaseChecks"></a>

**`ReleaseChecks`** · `src/release.ts:108-113` · interface · ×0 files · ×0 uses

```ts
export interface ReleaseChecks
```

What a release passes before it becomes current.

<a id="interface-promote"></a>

**`promote`** · `src/release.ts:160-189` · function · ×0 files · ×0 uses

```ts
export async function promote(repo: string, commit: string, checks: ReleaseChecks = RELEASE_CHECKS): Promise<string>
```

Promote (contract `factory-release`): builds the release of `commit` of `repo` and, when it moves forward and
passes `checks`, makes it current. Answers what it did, one line each.

<a id="interface-rollback"></a>

**`rollback`** · `src/release.ts:192-210` · function · ×0 files · ×0 uses

```ts
export async function rollback(repo: string): Promise<string>
```

Rollback: swaps `current` and `previous`. One-time scripts of the release it leaves stay applied; it names them.

<a id="interface-status"></a>

**`status`** · `src/release.ts:213-224` · function · ×0 files · ×0 uses

```ts
export async function status(repo: string): Promise<string>
```

Status: the current and previous release and the commits of `repo`'s `HEAD` that wait for a promotion.
