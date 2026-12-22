# `src/task/land-hook.ts`

Pushes landed targets and plan branches to their upstream; runs the detached `hooks.after_land` job once per landing.

After a target branch fast-forwards for a plan landing or a lone task merge: `pushLanded` pushes the branch to its upstream (unless `push: false`), returning a PushOutcome line and git's error line if refused; `startLandHook` starts the detached runner of `hooks.after_land` (also carrying a refused push so the declaring session hears of it). `pushPlanBranch` reuses the same push mechanics for a plan branch at a merged commit, so another repository's plan can pin it by git. The module is also its own runner entry (`import.meta.main`) built on `base/job.ts`.

Consumes:
- JobKind/startJob/runJob/jobsOf (base/job.ts)
- git helper, runCommand, hookTimeoutMs/FactoryConfig (base/config.ts)
- factoryHome for `land-hooks/`

Provides:
- pushLanded, pushPlanBranch, startLandHook, endedLandHooksOf, landHookEnv, landHooksDir
- LandHook, LandHookEnd, PushOutcome types

Invariants:
- Once per landing, also across restarts: id = hash of (repo, branch, commit), the declaration `<id>.json` is created exclusively (flag wx) before the job starts; a failed start removes it
- No commands and no refused push: no start
- Commands run in order; the first failing one ends the run with its exit code (127 when it cannot start)
- The runner writes `<id>.exit` before runJob releases its lock
- Every push disables git terminal prompts and is bounded by hookTimeoutMs
- pushPlanBranch pushes `<commit>:refs/heads/<branch>` (no force) to the remote of the target's upstream and never throws for push: false, no upstream or a refused push: it answers `<remote>/<branch> at <commit>` or a `not pushed: ...` reason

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
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/task/ops.ts`](ops.ts.md)
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`pushLanded`](#interface-pushLanded) | function | ×3 | ×3 | Pushes `branch`, landed at `commit`, to its upstream; null with `push: false`. | `src/task/land-hook.ts:144-151` |
| [`startLandHook`](#interface-startLandHook) | function | ×3 | ×3 | Starts the detached runner of `hook` in its repository with `env` plus `landHookEnv`, once per landing. Nothing to run… | `src/task/land-hook.ts:114-125` |
| [`LandHookEnd`](#interface-LandHookEnd) | interface | ×1 | ×2 |  | `src/task/land-hook.ts:48-55` |
| [`endedLandHooksOf`](#interface-endedLandHooksOf) | function | ×1 | ×1 | The ended hooks `origin` declared. | `src/task/land-hook.ts:166-177` |
| [`landHooksDir`](#interface-landHooksDir) | constant | ×1 | ×1 |  | `src/task/land-hook.ts:66` |
| [`pushPlanBranch`](#interface-pushPlanBranch) | function | ×1 | ×1 | Pushes `commit` as `refs/heads/&lt;branch>` to the remote of `target`'s upstream; answers the pushed ref… | `src/task/land-hook.ts:157-163` |
| [`LandHook`](#interface-LandHook) | interface | ×0 | ×0 |  | `src/task/land-hook.ts:26-38` |
| [`PushOutcome`](#interface-PushOutcome) | interface | ×0 | ×0 | What a landing's push did. | `src/task/land-hook.ts:41-46` |
| [`landHookEnv`](#interface-landHookEnv) | function | ×0 | ×0 | The variables the hook's commands get on top of the caller's environment. | `src/task/land-hook.ts:90-93` |

<a id="interface-pushLanded"></a>

**`pushLanded`** · `src/task/land-hook.ts:144-151` · function · ×3 files · ×3 uses

```ts
export async function pushLanded(repo: string, branch: string, commit: string, config: FactoryConfig): Promise<PushOutcome | null>
```

Pushes `branch`, landed at `commit`, to its upstream; null with `push: false`.

<a id="interface-startLandHook"></a>

**`startLandHook`** · `src/task/land-hook.ts:114-125` · function · ×3 files · ×3 uses

```ts
export async function startLandHook(hook: LandHook, env: RunnerEnv): Promise<void>
```

Starts the detached runner of `hook` in its repository with `env` plus `landHookEnv`, once per landing. Nothing to
run or tell (no commands, no refused push): no start.

<a id="interface-LandHookEnd"></a>

**`LandHookEnd`** · `src/task/land-hook.ts:48-55` · interface · ×1 files · ×2 uses

```ts
export interface LandHookEnd extends LandHook
```

<a id="interface-endedLandHooksOf"></a>

**`endedLandHooksOf`** · `src/task/land-hook.ts:166-177` · function · ×1 files · ×1 uses

```ts
export async function endedLandHooksOf(origin: string): Promise<LandHookEnd[]>
```

The ended hooks `origin` declared.

<a id="interface-landHooksDir"></a>

**`landHooksDir`** · `src/task/land-hook.ts:66` · constant · ×1 files · ×1 uses

```ts
export const landHooksDir
```

<a id="interface-pushPlanBranch"></a>

**`pushPlanBranch`** · `src/task/land-hook.ts:157-163` · function · ×1 files · ×1 uses

```ts
export async function pushPlanBranch(repo: string, branch: string, target: string, commit: string, config: FactoryConfig): Promise<string>
```

Pushes `commit` as `refs/heads/<branch>` to the remote of `target`'s upstream; answers the pushed ref
(`<remote>/<branch> at <commit>`) or why it was not pushed.

<a id="interface-LandHook"></a>

**`LandHook`** · `src/task/land-hook.ts:26-38` · interface · ×0 files · ×0 uses

```ts
export interface LandHook
```

<a id="interface-PushOutcome"></a>

**`PushOutcome`** · `src/task/land-hook.ts:41-46` · interface · ×0 files · ×0 uses

```ts
export interface PushOutcome
```

What a landing's push did.

<a id="interface-landHookEnv"></a>

**`landHookEnv`** · `src/task/land-hook.ts:90-93` · function · ×0 files · ×0 uses

```ts
export function landHookEnv(hook: LandHook): Record<string, string>
```

The variables the hook's commands get on top of the caller's environment.
