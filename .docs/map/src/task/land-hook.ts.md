# `src/task/land-hook.ts`

Push of a landed target and the detached `hooks.after_land` job, once per landing.

After a target branch fast-forwards for a plan landing or a lone task merge: `pushLanded` pushes the branch to its upstream (unless `push: false`), returning a PushOutcome line and git's error line if refused; `startLandHook` starts the detached runner of `hooks.after_land` (also carrying a refused push so the declaring session hears of it). The module is also its own runner entry (`import.meta.main`) built on `base/job.ts`.

Consumes:
- JobKind/startJob/runJob/jobsOf (base/job.ts)
- git helper, runCommand, hookTimeoutMs/FactoryConfig (base/config.ts)
- factoryHome for `land-hooks/`

Provides:
- pushLanded, startLandHook, endedLandHooksOf, landHookEnv, landHooksDir
- LandHook, LandHookEnd, PushOutcome types

Invariants:
- Once per landing, also across restarts: id = hash of (repo, branch, commit), the declaration `<id>.json` is created exclusively (flag wx) before the job starts; a failed start removes it
- No commands and no refused push: no start
- Commands run in order; the first failing one ends the run with its exit code (127 when it cannot start)
- The runner writes `<id>.exit` before runJob releases its lock
- Push disables git terminal prompts

State:
- `<factoryHome>/land-hooks/<id>.json|.log|.exit|.runner.lock`

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/base/config.ts`](../base/config.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/job.ts`](../base/job.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)
- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/task/ops.ts`](ops.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`pushLanded`](#interface-pushLanded) | function | ×2 | ×2 | Pushes `branch`, landed at `commit`, to its upstream; null with `push: false`. | `src/task/land-hook.ts:133-143` |
| [`startLandHook`](#interface-startLandHook) | function | ×2 | ×2 | Starts the detached runner of `hook` in its repository with `env` plus `landHookEnv`, once per landing. Nothing to run… | `src/task/land-hook.ts:112-123` |
| [`LandHookEnd`](#interface-LandHookEnd) | interface | ×1 | ×2 |  | `src/task/land-hook.ts:46-53` |
| [`endedLandHooksOf`](#interface-endedLandHooksOf) | function | ×1 | ×1 | The ended hooks `origin` declared. | `src/task/land-hook.ts:146-157` |
| [`landHooksDir`](#interface-landHooksDir) | constant | ×1 | ×1 |  | `src/task/land-hook.ts:64` |
| [`LandHook`](#interface-LandHook) | interface | ×0 | ×0 |  | `src/task/land-hook.ts:24-36` |
| [`PushOutcome`](#interface-PushOutcome) | interface | ×0 | ×0 | What a landing's push did. | `src/task/land-hook.ts:39-44` |
| [`landHookEnv`](#interface-landHookEnv) | function | ×0 | ×0 | The variables the hook's commands get on top of the caller's environment. | `src/task/land-hook.ts:88-91` |

<a id="interface-pushLanded"></a>

**`pushLanded`** · `src/task/land-hook.ts:133-143` · function · ×2 files · ×2 uses

```ts
export async function pushLanded(repo: string, branch: string, commit: string, config: FactoryConfig): Promise<PushOutcome | null>
```

Pushes `branch`, landed at `commit`, to its upstream; null with `push: false`.

<a id="interface-startLandHook"></a>

**`startLandHook`** · `src/task/land-hook.ts:112-123` · function · ×2 files · ×2 uses

```ts
export async function startLandHook(hook: LandHook, env: RunnerEnv): Promise<void>
```

Starts the detached runner of `hook` in its repository with `env` plus `landHookEnv`, once per landing. Nothing to
run or tell (no commands, no refused push): no start.

<a id="interface-LandHookEnd"></a>

**`LandHookEnd`** · `src/task/land-hook.ts:46-53` · interface · ×1 files · ×2 uses

```ts
export interface LandHookEnd extends LandHook
```

<a id="interface-endedLandHooksOf"></a>

**`endedLandHooksOf`** · `src/task/land-hook.ts:146-157` · function · ×1 files · ×1 uses

```ts
export async function endedLandHooksOf(origin: string): Promise<LandHookEnd[]>
```

The ended hooks `origin` declared.

<a id="interface-landHooksDir"></a>

**`landHooksDir`** · `src/task/land-hook.ts:64` · constant · ×1 files · ×1 uses

```ts
export const landHooksDir
```

<a id="interface-LandHook"></a>

**`LandHook`** · `src/task/land-hook.ts:24-36` · interface · ×0 files · ×0 uses

```ts
export interface LandHook
```

<a id="interface-PushOutcome"></a>

**`PushOutcome`** · `src/task/land-hook.ts:39-44` · interface · ×0 files · ×0 uses

```ts
export interface PushOutcome
```

What a landing's push did.

<a id="interface-landHookEnv"></a>

**`landHookEnv`** · `src/task/land-hook.ts:88-91` · function · ×0 files · ×0 uses

```ts
export function landHookEnv(hook: LandHook): Record<string, string>
```

The variables the hook's commands get on top of the caller's environment.
