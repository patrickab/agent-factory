# `src/base/job.ts`

Detached job lifecycle (pid lock, start, read state, stop, run) for proofs, land hooks, scouts, architect.

Generic lifecycle for detached runners other than a task's and a wave's. A `JobKind` supplies paths, record reader, ended/origin predicates; this module takes the lock, runs `declare`, hands the lock to the spawned runner, derives state (`ended`/`running`/`interrupted`) and stops or runs the job. The lock is read BEFORE the record, and a runner writes its end before releasing the lock, so a dead runner reads `interrupted`, never `running`.

Consumes:
- lock.ts lockFile, lockHeld, lockRunner, startRunner, unlockFile
- spawn.ts stopProcesses, RunnerEnv
- util.ts errorText

Provides:
- JobKind, Job, JobState types
- startJob, readJob, jobsOf, stopJob, runJob

Invariants:
- Lock is read before the record in readJob
- runJob writes the end (inside run) before unlocking and exiting
- startJob unlocks and rethrows when declare fails; startRunner releases the lock itself when the runner does not start, then discard runs

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/base/lock.ts`](lock.ts.md)
- [`src/base/spawn.ts`](spawn.ts.md)
- [`src/base/util.ts`](util.ts.md)

## Imported by

- [`src/agents/scout-runner.ts`](../agents/scout-runner.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/plan/architect-runner.ts`](../plan/architect-runner.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/release-promotion.ts`](../wave/release-promotion.ts.md)
- [`src/workspace/workspace-land-runner.ts`](../workspace/workspace-land-runner.ts.md)
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](../workspace/workspace-review-runner.ts.md)
- [`src/workspace/workspace-review.ts`](../workspace/workspace-review.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`JobKind`](#interface-JobKind) | interface | ×7 | ×7 | A kind of detached job; its own module (proofs, land hooks, scouts, architect) owns its paths and its record. | `src/base/job.ts:16-31` |
| [`runJob`](#interface-runJob) | function | ×7 | ×7 | The runner process's main: `run` writes the kind's end, then the lock is given up and the process exits. | `src/base/job.ts:90-100` |
| [`startJob`](#interface-startJob) | function | ×7 | ×9 | Starts job `id`'s runner under its lock: `declare` runs while this process holds it, `discard` undoes it when the… | `src/base/job.ts:40-66` |
| [`readJob`](#interface-readJob) | function | ×6 | ×8 |  | `src/base/job.ts:68-73` |
| [`jobsOf`](#interface-jobsOf) | function | ×2 | ×2 | The jobs Pi session `origin` started; a job whose record does not read is skipped. | `src/base/job.ts:76-79` |
| [`Job`](#interface-Job) | interface | ×1 | ×1 |  | `src/base/job.ts:33-37` |
| [`stopJob`](#interface-stopJob) | function | ×1 | ×1 |  | `src/base/job.ts:81-87` |
| [`JobState`](#interface-JobState) | type | ×0 | ×0 |  | `src/base/job.ts:13` |

<a id="interface-JobKind"></a>

**`JobKind`** · `src/base/job.ts:16-31` · interface · ×7 files · ×7 uses

```ts
export interface JobKind<JobRecord>
```

A kind of detached job; its own module (proofs, land hooks, scouts, architect) owns its paths and its record.

<a id="interface-runJob"></a>

**`runJob`** · `src/base/job.ts:90-100` · function · ×7 files · ×7 uses

```ts
export async function runJob<R>(kind: JobKind<R>, id: string, run: () => Promise<void>): Promise<never>
```

The runner process's main: `run` writes the kind's end, then the lock is given up and the process exits.

<a id="interface-startJob"></a>

**`startJob`** · `src/base/job.ts:40-66` · function · ×7 files · ×9 uses

```ts
export async function startJob<R>(
  kind: JobKind<R>,
  id: string,
  launch: {
    env: RunnerEnv;
    vars?: RunnerEnv;
    cwd: string;
    args?: string[];
    /** Writes the declaration; runs while the starter holds the lock. */
    declare?: () => Promise<void>;
    /** Undoes the declaration when the runner did not start. */
    discard?: () => Promise<void>;
  },
): Promise<void>
```

Starts job `id`'s runner under its lock: `declare` runs while this process holds it, `discard` undoes it when the runner did not start.

<a id="interface-readJob"></a>

**`readJob`** · `src/base/job.ts:68-73` · function · ×6 files · ×8 uses

```ts
export async function readJob<R>(kind: JobKind<R>, id: string): Promise<Job<R>>
```

<a id="interface-jobsOf"></a>

**`jobsOf`** · `src/base/job.ts:76-79` · function · ×2 files · ×2 uses

```ts
export async function jobsOf<R>(kind: JobKind<R>, origin: string): Promise<Job<R>[]>
```

The jobs Pi session `origin` started; a job whose record does not read is skipped.

<a id="interface-Job"></a>

**`Job`** · `src/base/job.ts:33-37` · interface · ×1 files · ×1 uses

```ts
export interface Job<JobRecord>
```

<a id="interface-stopJob"></a>

**`stopJob`** · `src/base/job.ts:81-87` · function · ×1 files · ×1 uses

```ts
export async function stopJob<R>(kind: JobKind<R>, id: string): Promise<void>
```

<a id="interface-JobState"></a>

**`JobState`** · `src/base/job.ts:13` · type · ×0 files · ×0 uses

```ts
export type JobState
```
