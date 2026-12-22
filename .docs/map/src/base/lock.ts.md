# `src/base/lock.ts`

Pid-lock helpers for runners: re-exports memory-store locks, finds a lock's runner, starts and hands off runners.

Re-exports memory-store's `lockFile`, `lockHeld`, `procStart`, `unlockFile`, `withLock` and adds factory specifics: `procAlive`, `lockRunner` (pid from lock file whose /proc cmdline contains the runner id), `handLockFile` (rewrites the lock to a spawned child's pid, only if this process holds it) and `startRunner` (spawn `bun <argv>` detached with runner-only env stripped, then hand over the lock; release it on failure). A lock file holds `<pid> <start time>`; a stale holder is taken over by the next lockFile.

Consumes:
- memory-store lock primitives and writeAtomic
- run.ts RUNNER_ONLY_ENV
- spawn.ts onPath, spawnDetached

Provides:
- lockFile, lockHeld, procStart, unlockFile, withLock (re-exports)
- procAlive, lockRunner, handLockFile, startRunner

Invariants:
- startRunner is the one way a runner starts; it requires `bun` on PATH
- A runner's liveness is the process the lock names running with the runner's id among its args
- A held lock throws memory-store's MemoryStoreError `busy`

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/base/run.ts`](run.ts.md)
- [`src/base/spawn.ts`](spawn.ts.md)

## Imported by

- [`scripts/backfill-wave-tables.ts`](../../scripts/backfill-wave-tables.ts.md)
- [`src/agents/scout-runner.ts`](../agents/scout-runner.ts.md)
- [`src/agents/tool-server-runner.ts`](../agents/tool-server-runner.ts.md)
- [`src/agents/tool-server.ts`](../agents/tool-server.ts.md)
- [`src/base/dependency-checkouts.ts`](dependency-checkouts.ts.md)
- [`src/base/job.ts`](job.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/target-sync.ts`](../plan/target-sync.ts.md)
- [`src/pool/pi-slot-host-runner.ts`](../pool/pi-slot-host-runner.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/pool/pool.ts`](../pool/pool.ts.md)
- [`src/release.ts`](../release.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/core-test-kit.ts`](../task/core-test-kit.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/orchestrator-session.ts`](../wave/orchestrator-session.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/wave-remove.ts`](../wave/wave-remove.ts.md)
- [`src/wave/wave-runner.ts`](../wave/wave-runner.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/wave/wave-test-kit.ts`](../wave/wave-test-kit.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)
- [`src/workspace/workspaces.ts`](../workspace/workspaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`unlockFile`](#interface-unlockFile) | re-export | ×12 | ×17 |  | `src/base/lock.ts:18` |
| [`withLock`](#interface-withLock) | re-export | ×12 | ×13 |  | `src/base/lock.ts:18` |
| [`lockFile`](#interface-lockFile) | re-export | ×8 | ×8 |  | `src/base/lock.ts:18` |
| [`lockHeld`](#interface-lockHeld) | re-export | ×7 | ×11 |  | `src/base/lock.ts:18` |
| [`startRunner`](#interface-startRunner) | function | ×5 | ×5 | Starts `bun &lt;argv>` detached in `cwd` (`spawnDetached`), output appended to `log`, with `env` less the runner-only… | `src/base/lock.ts:47-61` |
| [`lockRunner`](#interface-lockRunner) | function | ×4 | ×4 | The runner holding the lock file `path`: its pid when that process runs with `id` among its arguments, else null. | `src/base/lock.ts:30-34` |
| [`handLockFile`](#interface-handLockFile) | function | ×1 | ×1 | Passes the lock file `path` to the process `pid` (a runner this process spawned); only while this process holds it. | `src/base/lock.ts:37-40` |
| [`procAlive`](#interface-procAlive) | function | ×1 | ×1 | Liveness from `/proc`: the pid runs and its start time is `start`, which a reused pid never repeats. | `src/base/lock.ts:25-27` |
| [`procStart`](#interface-procStart) | re-export | ×1 | ×1 |  | `src/base/lock.ts:18` |

<a id="interface-unlockFile"></a>

**`unlockFile`** · `src/base/lock.ts:18` · re-export · ×12 files · ×17 uses

<a id="interface-withLock"></a>

**`withLock`** · `src/base/lock.ts:18` · re-export · ×12 files · ×13 uses

<a id="interface-lockFile"></a>

**`lockFile`** · `src/base/lock.ts:18` · re-export · ×8 files · ×8 uses

<a id="interface-lockHeld"></a>

**`lockHeld`** · `src/base/lock.ts:18` · re-export · ×7 files · ×11 uses

<a id="interface-startRunner"></a>

**`startRunner`** · `src/base/lock.ts:47-61` · function · ×5 files · ×5 uses

```ts
export async function startRunner(runner: { lock: string; argv: string[]; env: RunnerEnv; vars?: RunnerEnv; log: string; cwd: string }): Promise<void>
```

Starts `bun <argv>` detached in `cwd` (`spawnDetached`), output appended to `log`, with `env` less the runner-only
variables plus `vars`, and hands it the lock file `lock`, which the caller holds. A runner that does not start
releases the lock and throws.

<a id="interface-lockRunner"></a>

**`lockRunner`** · `src/base/lock.ts:30-34` · function · ×4 files · ×4 uses

```ts
export async function lockRunner(path: string, id: string): Promise<number | null>
```

The runner holding the lock file `path`: its pid when that process runs with `id` among its arguments, else null.

<a id="interface-handLockFile"></a>

**`handLockFile`** · `src/base/lock.ts:37-40` · function · ×1 files · ×1 uses

```ts
export async function handLockFile(path: string, pid: number): Promise<void>
```

Passes the lock file `path` to the process `pid` (a runner this process spawned); only while this process holds it.

<a id="interface-procAlive"></a>

**`procAlive`** · `src/base/lock.ts:25-27` · function · ×1 files · ×1 uses

```ts
export async function procAlive(pid: number, start: string): Promise<boolean>
```

Liveness from `/proc`: the pid runs and its start time is `start`, which a reused pid never repeats.

<a id="interface-procStart"></a>

**`procStart`** · `src/base/lock.ts:18` · re-export · ×1 files · ×1 uses
