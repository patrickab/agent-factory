# `src/base/run.ts`

Runs pipeline commands in their own process group with bounded output, timeouts and cancel.

The command runner of the pipeline (hooks, gates, git, reviewer child). Each command runs detached in its own process group with a clean env (`commandEnv` strips `RUNNER_ONLY_ENV`, adds no-editor git vars), a kill/timeout path (SIGTERM, SIGKILL after 5 s, group SIGKILL on finish), a bounded tail of combined output (64k chars) and optional leading stdout up to `maxStdoutChars`. A command that exited but left a daemon holding its pipes is ended after a 1 s drain (`pipesLeftOpen`). `CommandRunner` adds cancel/reset and an uncancellable `cleanup` exec. Timeouts are recorded through a per-process sink (`recordTimeoutsIn`).

Consumes:
- answers.ts Timeout type
- node:child_process

Provides:
- Exec, CommandOptions, CommandResult types
- runCommand, CommandRunner
- commandEnv, RUNNER_ONLY_ENV
- recordTimeoutsIn, timedOut, timeoutText

Invariants:
- A command never inherits FACTORY_TASK_SESSION, FACTORY_TASK_LOCK, FACTORY_TASK_WAVE
- Memory per command is bounded
- After cancel(), run() commands do not start and report killed until reset(); cleanup() is unaffected
- pi.exec is deliberately not used (reports a killed command as exit 0, kills only the direct child)

## Directory

- [`src/base/`](../base.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)

## Imported by

- [`scripts/changed-tests.ts`](../../scripts/changed-tests.ts.md)
- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/actions/actions-gates.ts`](../actions/actions-gates.ts.md)
- [`src/actions/actions-settings.ts`](../actions/actions-settings.ts.md)
- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/agents/scout-runner.ts`](../agents/scout-runner.ts.md)
- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/base/config.ts`](config.ts.md)
- [`src/base/dependency-checkouts.ts`](dependency-checkouts.ts.md)
- [`src/base/git.ts`](git.ts.md)
- [`src/base/lock.ts`](lock.ts.md)
- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/pi/thread-supervisors.ts`](../pi/thread-supervisors.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/plan/plan-approval.ts`](../plan/plan-approval.ts.md)
- [`src/plan/plan-landing.ts`](../plan/plan-landing.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/sync-facts.ts`](../plan/sync-facts.ts.md)
- [`src/plan/target-sync.ts`](../plan/target-sync.ts.md)
- [`src/pool/pi-slots-folder.ts`](../pool/pi-slots-folder.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/pool/test-slots.ts`](../pool/test-slots.ts.md)
- [`src/release.ts`](../release.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/task/land-hook.ts`](../task/land-hook.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/ops.ts`](../task/ops.ts.md)
- [`src/task/review-browser.ts`](../task/review-browser.ts.md)
- [`src/task/runner.ts`](../task/runner.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-steps.ts`](../task/task-steps.ts.md)
- [`src/task/thread-task.ts`](../task/thread-task.ts.md)
- [`src/task/worktree-sync.ts`](../task/worktree-sync.ts.md)
- [`src/views/brainstorm-answer.ts`](../views/brainstorm-answer.ts.md)
- [`src/views/cards.ts`](../views/cards.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/release-promotion.ts`](../wave/release-promotion.ts.md)
- [`src/wave/review-each.ts`](../wave/review-each.ts.md)
- [`src/wave/review-preview.ts`](../wave/review-preview.ts.md)
- [`src/wave/role-figures.ts`](../wave/role-figures.ts.md)
- [`src/wave/wave-cancel.ts`](../wave/wave-cancel.ts.md)
- [`src/wave/wave-declare.ts`](../wave/wave-declare.ts.md)
- [`src/wave/wave-fixes.ts`](../wave/wave-fixes.ts.md)
- [`src/wave/wave-process.ts`](../wave/wave-process.ts.md)
- [`src/wave/wave-queue.ts`](../wave/wave-queue.ts.md)
- [`src/wave/wave-remove.ts`](../wave/wave-remove.ts.md)
- [`src/wave/wave-retry.ts`](../wave/wave-retry.ts.md)
- [`src/wave/wave-runner.ts`](../wave/wave-runner.ts.md)
- [`src/wave/wave-task-start.ts`](../wave/wave-task-start.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/workspace/workspace-land.ts`](../workspace/workspace-land.ts.md)
- [`src/workspace/workspace-review-runner.ts`](../workspace/workspace-review-runner.ts.md)
- [`src/workspace/workspace-review.ts`](../workspace/workspace-review.ts.md)
- [`src/workspace/workspace-sync.ts`](../workspace/workspace-sync.ts.md)
- [`src/workspace/workspaces.ts`](../workspace/workspaces.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`runCommand`](#interface-runCommand) | constant | ×45 | ×198 | Runs one command in its own process group, nothing can cancel it. For callers that need no `CommandRunner`. | `src/base/run.ts:156` |
| [`Exec`](#interface-Exec) | type | ×11 | ×69 |  | `src/base/run.ts:53` |
| [`CommandResult`](#interface-CommandResult) | interface | ×7 | ×17 |  | `src/base/run.ts:37-51` |
| [`CommandRunner`](#interface-CommandRunner) | class | ×4 | ×5 |  | `src/base/run.ts:158-188` |
| [`recordTimeoutsIn`](#interface-recordTimeoutsIn) | function | ×3 | ×4 | Where this process records the timeouts that end a step: a task's session (its Pi), a wave's log (its runner). | `src/base/run.ts:58-60` |
| [`timedOut`](#interface-timedOut) | function | ×2 | ×3 | Records that `what` ran into its limit `ms`; answers it as text for the step's error. | `src/base/run.ts:67-70` |
| [`RUNNER_ONLY_ENV`](#interface-RUNNER_ONLY_ENV) | constant | ×1 | ×1 | The runners' own variables (`runner.ts`, `wave-runner.ts`), never passed on to a command or another runner. | `src/base/run.ts:19` |
| [`timeoutText`](#interface-timeoutText) | function | ×1 | ×1 |  | `src/base/run.ts:62-64` |
| [`CommandOptions`](#interface-CommandOptions) | interface | ×0 | ×0 |  | `src/base/run.ts:28-35` |
| [`commandEnv`](#interface-commandEnv) | function | ×0 | ×0 | The environment of a command: the process's without `RUNNER_ONLY_ENV`, plus `NO_EDITOR_ENV` and `extra`. | `src/base/run.ts:22-26` |

<a id="interface-runCommand"></a>

**`runCommand`** · `src/base/run.ts:156` · constant · ×45 files · ×198 uses

```ts
export const runCommand: Exec
```

Runs one command in its own process group, nothing can cancel it. For callers that need no `CommandRunner`.

<a id="interface-Exec"></a>

**`Exec`** · `src/base/run.ts:53` · type · ×11 files · ×69 uses

```ts
export type Exec
```

<a id="interface-CommandResult"></a>

**`CommandResult`** · `src/base/run.ts:37-51` · interface · ×7 files · ×17 uses

```ts
export interface CommandResult
```

<a id="interface-CommandRunner"></a>

**`CommandRunner`** · `src/base/run.ts:158-188` · class · ×4 files · ×5 uses

```ts
export class CommandRunner
```

<a id="interface-recordTimeoutsIn"></a>

**`recordTimeoutsIn`** · `src/base/run.ts:58-60` · function · ×3 files · ×4 uses

```ts
export function recordTimeoutsIn(record: (timeout: Timeout) => void): void
```

Where this process records the timeouts that end a step: a task's session (its Pi), a wave's log (its runner).

<a id="interface-timedOut"></a>

**`timedOut`** · `src/base/run.ts:67-70` · function · ×2 files · ×3 uses

```ts
export function timedOut(what: string, ms: number): string
```

Records that `what` ran into its limit `ms`; answers it as text for the step's error.

<a id="interface-RUNNER_ONLY_ENV"></a>

**`RUNNER_ONLY_ENV`** · `src/base/run.ts:19` · constant · ×1 files · ×1 uses

```ts
export const RUNNER_ONLY_ENV
```

The runners' own variables (`runner.ts`, `wave-runner.ts`), never passed on to a command or another runner.

<a id="interface-timeoutText"></a>

**`timeoutText`** · `src/base/run.ts:62-64` · function · ×1 files · ×1 uses

```ts
export function timeoutText({ what, ms }: Timeout): string
```

<a id="interface-CommandOptions"></a>

**`CommandOptions`** · `src/base/run.ts:28-35` · interface · ×0 files · ×0 uses

```ts
export interface CommandOptions
```

<a id="interface-commandEnv"></a>

**`commandEnv`** · `src/base/run.ts:22-26` · function · ×0 files · ×0 uses

```ts
export function commandEnv(base: Record<string, string | undefined>, extra: Record<string, string> = {}): Record<string, string | undefined>
```

The environment of a command: the process's without `RUNNER_ONLY_ENV`, plus `NO_EDITOR_ENV` and `extra`.
