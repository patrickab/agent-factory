# `src/task/runner.ts`

Detached per-message process that runs a task's agent (Pi or t3 thread) in a pi-slot until the task rests.

Entry `bun runner.ts <taskId> <sessionDir> <sessionId> <inboxPath> <role> <message>` (started by launch.ts `sendCommand`). `runTaskCommand` leases a pi-slot, records the agent launch, context and run facts, then either hands the run to `runThreadTask` (thread-task.ts) when agents run on the t3 engine (engine.agents true), or starts the agent in the slot's warm pi and feeds it inbox lines until it is idle and the task rests. Before releasing the lease it commits the task's work; on exit it pokes the task's wave and releases the task lock.

Consumes:
- pi-slots acquireSlot, pi-slot-host startAgent/recordLaunch/isAssistantEnd
- base/engine.ts agentEngine; thread-task.ts runThreadTask, LEAVES_REST
- pi/task-session.ts sessionWave, retitleSessionTask (handed to the thread task)
- plan/sync-facts.ts as a whole, handed to the thread task as its SyncFacts (the task tier may not import the plan tier)
- tasks.ts readTask, session-inbox.ts, state.ts rebuild/isResting
- merge.ts commitRestingWork/saveDeadTaskWork
- wave-store pokeWave/readWave/waveSlotDependencies, wave/contracts contractCheck
- agents compose/factParts/recordContext/recordAgentLaunch

Provides:
- runTaskCommand, taskLaunch (also a runner entry via import.meta.main)

Invariants:
- The inbox offset is stored before the send: a line is never sent twice
- The lease is released only after the task's work is committed on its branch
- A wave's task's slot links its wave declaration's dependencies; a task outside a wave links none
- A command that leaves rest (plain message, /factory retry|reviewed) must be followed by a new factory-state before the runner may end
- No inbox line is sent while the task merges
- A merged or cancelled wave is not poked
- A missing recorded coder model fails the run (`failed`)
- Every run records a launch fact (system parts, slot wait) before the agent starts, Pi or thread; the context record's launch and first answer only on the start run
- SIGTERM aborts the Pi run or interrupts the thread run

Facts:
- A changed contract goes to a plain message's prompt and to a started coder round as a follow-up
- Dialog extension UI requests from pi are auto-cancelled
- Exit code 1 on the Pi path when refused, lost, or the agent never answered; the thread path exits 0

## Directory

- [`src/task/`](../task.md)

## Imports

- [`src/agents/agent-contexts.ts`](../agents/agent-contexts.ts.md)
- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](../agents/context-launcher.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/engine.ts`](../base/engine.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/session-move.ts`](../base/session-move.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pi/task-session.ts`](../pi/task-session.ts.md)
- [`src/plan/sync-facts.ts`](../plan/sync-facts.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/pool/pi-slots.ts`](../pool/pi-slots.ts.md)
- [`src/task/launch.ts`](launch.ts.md)
- [`src/task/merge.ts`](merge.ts.md)
- [`src/task/session-inbox.ts`](session-inbox.ts.md)
- [`src/task/state.ts`](state.ts.md)
- [`src/task/tasks.ts`](tasks.ts.md)
- [`src/task/thread-task.ts`](thread-task.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`runTaskCommand`](#interface-runTaskCommand) | function | ×0 | ×0 | Runs the message to the task's rest in a pi-slot, sending the lines of `inboxPath` meanwhile, and resolves with the… | `src/task/runner.ts:85-372` |
| [`taskLaunch`](#interface-taskLaunch) | function | ×0 | ×0 | The task's settings and agents: the `/factory start` payload's in `message`, else the recorded `factory-task` entry's;… | `src/task/runner.ts:63-67` |

<a id="interface-runTaskCommand"></a>

**`runTaskCommand`** · `src/task/runner.ts:85-372` · function · ×0 files · ×0 uses

```ts
export async function runTaskCommand(taskId: string, sessionDir: string, sessionId: string, inboxPath: string, role: TaskRole, command: string): Promise<number>
```

Runs the message to the task's rest in a pi-slot, sending the lines of `inboxPath` meanwhile, and resolves with the
runner's exit code. The slot's lease is released only after the task's work is committed on its branch.

<a id="interface-taskLaunch"></a>

**`taskLaunch`** · `src/task/runner.ts:63-67` · function · ×0 files · ×0 uses

```ts
export async function taskLaunch(sessionDir: string, sessionId: string, message: string): Promise<TaskLaunch | undefined>
```

The task's settings and agents: the `/factory start` payload's in `message`, else the recorded `factory-task` entry's; undefined before either.
