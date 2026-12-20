# `src/plan/target-sync.ts`

Keeps every branch the factory forked below a repository's target up to date with its source, recursively and without a…

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/spawn.ts`](../base/spawn.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/plan-state.ts`](plan-state.ts.md)
- [`src/plan/plan-store.ts`](plan-store.ts.md)
- [`src/plan/sync-facts.ts`](sync-facts.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Imported by

- [`src/wave/wave-runner.ts`](../wave/wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`syncTarget`](#interface-syncTarget) | function | ×1 | ×1 | Brings every branch of `repo` forked from `target` up to date, recursively: the green target tip into open plan… | `src/plan/target-sync.ts:39-55` |

<a id="interface-syncTarget"></a>

**`syncTarget`** · `src/plan/target-sync.ts:39-55` · function · ×1 files · ×1 uses

```ts
export async function syncTarget(repo: string, target: string, fallbackOrigin: string | null, env: RunnerEnv): Promise<void>
```

Brings every branch of `repo` forked from `target` up to date, recursively: the green target tip into open plan
centrals on it; each central's (or the target's) tip into its orchestrating/building waves (review not begun);
records a WaveSync for each new wave branch tip. Non-blocking per (repo, target): a held lock skips.
