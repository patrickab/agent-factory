# `src/base/spawn.ts`

Detached spawn of factory runners (optionally in a systemd user scope) with log output, plus stop helpers.

`spawnDetached` starts a runner in its own process group appending output to a log file. If `systemd-run` is on PATH and a user manager is reachable (XDG_RUNTIME_DIR), it wraps the command in a transient user scope outside the caller's control group; if that scope fails within 250 ms (`scopeFails`) the plain spawn is used instead, so the lock is never handed to a dead pid. Also `signalRunner` (group then pid) and `stopProcesses` (SIGTERM, SIGKILL after 10 s, error after 10 s more).

Consumes:
- node built-ins and Bun.which only
- /proc/<pid>/cmdline

Provides:
- RunnerEnv, onPath, spawnDetached, signalRunner, stopProcesses

Invariants:
- Imports nothing outside node built-ins: a task's runner imports it
- startChild waits until the child's cmdline differs from this process's (Bun reports spawn while the fork may still show the parent's command line)
- systemd-run --scope execs the command so the spawned pid and cmdline are the runner's (lockRunner relies on it)

## Directory

- [`src/base/`](../base.md)

## Imported by

- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/agents/tool-server-runner.ts`](../agents/tool-server-runner.ts.md)
- [`src/base/git.ts`](git.ts.md)
- [`src/base/job.ts`](job.ts.md)
- [`src/base/lock.ts`](lock.ts.md)
- [`src/pi/tool.ts`](../pi/tool.ts.md)
- [`src/plan/sync-facts.ts`](../plan/sync-facts.ts.md)
- [`src/plan/target-sync.ts`](../plan/target-sync.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/core-test-kit.ts`](../task/core-test-kit.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/worktree-sync.ts`](../task/worktree-sync.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/release-promotion.ts`](../wave/release-promotion.ts.md)
- [`src/wave/wave-build.ts`](../wave/wave-build.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)
- [`src/workspace/workspace-review.ts`](../workspace/workspace-review.ts.md)
- [`src/workspace/workspace-sync.ts`](../workspace/workspace-sync.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`RunnerEnv`](#interface-RunnerEnv) | type | ×30 | ×64 | The environment of the runners a caller starts (`process.env` when it gives none). | `src/base/spawn.ts:12` |
| [`onPath`](#interface-onPath) | function | ×7 | ×10 | `Bun.which` reads the PATH the process started with unless it is given the current one. | `src/base/spawn.ts:15-17` |
| [`stopProcesses`](#interface-stopProcesses) | function | ×6 | ×6 | Ends the runners `find` lists: SIGTERM, SIGKILL after 10 s, an error after 10 s more. Each pass signals the ones it has… | `src/base/spawn.ts:126-142` |
| [`spawnDetached`](#interface-spawnDetached) | function | ×1 | ×1 | Starts `command` (through `runnerSpawn`) detached in `cwd` with `env`, output appended to `logPath`. Resolves with its… | `src/base/spawn.ts:99-106` |
| [`signalRunner`](#interface-signalRunner) | function | ×0 | ×0 | Signals a runner's process group (it leads one), else the runner alone. | `src/base/spawn.ts:109-120` |

<a id="interface-RunnerEnv"></a>

**`RunnerEnv`** · `src/base/spawn.ts:12` · type · ×30 files · ×64 uses

```ts
export type RunnerEnv
```

The environment of the runners a caller starts (`process.env` when it gives none).

<a id="interface-onPath"></a>

**`onPath`** · `src/base/spawn.ts:15-17` · function · ×7 files · ×10 uses

```ts
export function onPath(binary: string): string | null
```

`Bun.which` reads the PATH the process started with unless it is given the current one.

<a id="interface-stopProcesses"></a>

**`stopProcesses`** · `src/base/spawn.ts:126-142` · function · ×6 files · ×6 uses

```ts
export async function stopProcesses(find: () => Promise<number[]>, what: string): Promise<void>
```

Ends the runners `find` lists: SIGTERM, SIGKILL after 10 s, an error after 10 s more. Each pass signals the ones it
has not yet: a runner that appears meanwhile (a task's runner that ends pokes its wave) is stopped too.

<a id="interface-spawnDetached"></a>

**`spawnDetached`** · `src/base/spawn.ts:99-106` · function · ×1 files · ×1 uses

```ts
export async function spawnDetached(command: string[], env: RunnerEnv, logPath: string, cwd: string): Promise<number | undefined>
```

Starts `command` (through `runnerSpawn`) detached in `cwd` with `env`, output appended to `logPath`. Resolves with its
pid. A scoped spawn that fails before it execs the runner (`scopeFails`) is replaced by the plain one.

<a id="interface-signalRunner"></a>

**`signalRunner`** · `src/base/spawn.ts:109-120` · function · ×0 files · ×0 uses

```ts
export function signalRunner(pid: number, signal: NodeJS.Signals): void
```

Signals a runner's process group (it leads one), else the runner alone.
