# `src/agents/scout-runner.ts`

Detached runner of one scout: queue slot, role child in a pi-slot at the snapshot, report.md with MEMORY section.

`bun scout-runner.ts <scout dir>` through runJob. takeSlot waits (under queue.lock) until fewer than SCOUT_LIMIT of the caller's scouts run, then records `running`. It leases a pi-slot at the caller-folder snapshot commit (refs/factory/scouts/<id>), builds the brief (scoutBrief: taskMap over `writes` at the declaration's commit, concern, numbered questions, report budget) in the slot, records delivered overviews in map-use, and runs the role child with env values (scout dir, map store, commit, id). Result: cancelled on SIGTERM/null/cancel; failed on a non-settled end or empty text; else report.md = the last assistant text plus a MEMORY section built from written.jsonl (not from the model), state done. The snapshot ref is always deleted at exit.

Consumes:
- src/agents/scouts.ts (readScout, recordScoutState, runningScouts, writtenLog, SCOUT_LIMIT, env names)
- compose from src/agents/context-launcher.ts
- taskMap, deliveredUses from src/agents/context-map.ts
- runRoleChild, withRoleSlot, composedPrompt from src/agents/role-child.ts
- runJob from src/base/job.ts
- saveDeadTaskWork from src/task/merge.ts
- messageText from src/task/state.ts
- readTask from src/task/tasks.ts (a task caller's wave)

Provides:
- scoutBrief (exported), the scout runner process entry (spawned by scouts.ts)

Invariants:
- A final scout state is never overwritten (recordScoutState)
- The brief is the first message itself (the host has no @file inlining); prompt.md only keeps it
- A scout whose caller is not a session runs as a child (never queues for the pi-slot cap)
- Run facts (passed as RoleLaunch.facts): wave = a wave caller's id, a task caller's task record's wave (null when the task is gone), else null; plan = the declaration's plan
- Recording the facts never fails a scout: a failed task read gives wave null

## Directory

- [`src/agents/`](../agents.md)

## Imports

- [`src/agents/agent-runs.ts`](agent-runs.ts.md)
- [`src/agents/context-launcher.ts`](context-launcher.ts.md)
- [`src/agents/context-map.ts`](context-map.ts.md)
- [`src/agents/map-use.ts`](map-use.ts.md)
- [`src/agents/prompts.ts`](prompts.ts.md)
- [`src/agents/role-child.ts`](role-child.ts.md)
- [`src/agents/scouts.ts`](scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/job.ts`](../base/job.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`scoutBrief`](#interface-scoutBrief) | function | ×0 | ×0 | The scout's brief: the declaration's parts, filled with the map of the directories it may write (the index of… | `src/agents/scout-runner.ts:67-75` |

<a id="interface-scoutBrief"></a>

**`scoutBrief`** · `src/agents/scout-runner.ts:67-75` · function · ×0 files · ×0 uses

```ts
export async function scoutBrief(declaration: ScoutDeclaration, root: string): Promise<ComposedPrompt & { delivered: DeliveredOverview[] }>
```

The scout's brief: the declaration's parts, filled with the map of the directories it may write (the index of
directories and their description views at its declaration's commit), concern, numbered questions and the report
budget of its length; and the overviews it delivered.
