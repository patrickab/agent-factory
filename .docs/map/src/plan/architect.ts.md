# `src/plan/architect.ts`

The plan architect: a read-only child that writes contracts between specifications; job, log and turn runner.

Pending when the plan record says `architect: yes` and no turn ended done (`architectPending`, a DECISION GATE). `startArchitect` starts the detached runner as a job (`architectJob`, id = store) whose record is `<factoryHome>/architects/<store encoded>/log.jsonl` (launch/turn/end events). A turn runs in a pi-slot at the central branch's tip, composes a brief, runs `runRoleChild("architect")` and takes its result: on a t3 thread the typed handoff checked by the caller-supplied `recordArchitecture`, on Pi the details of the last successful `architect_done`. Tier from the repo's `architect` role, thinking fixed `medium`.

Consumes:
- base/job.ts JobKind, startJob
- agents/role-child.ts runRoleChild (RoleRun.handoff), withRoleSlot, composedPrompt
- agents/context-launcher.ts compose, context-map.ts goalMap
- wave/contracts.ts
- plan-store.ts planRecordOf, plan-state.ts
- settings.ts roleTier, loadSettings
- roles/architect.role.md handoff schema (mirrors ARCHITECT_DONE_PARAMS)

Provides:
- ARCHITECT_PLAN_ENV, ARCHITECT_DONE_TOOL, ArchitectEvent, RecordArchitecture
- architectJob, architectDir, readArchitectLog, appendArchitectEvent
- architectPending, architectContracts, startArchitect, runArchitect(input, log, recordArchitecture)

Invariants:
- A done turn is final: architectPending is false forever after
- Each turn has its own directory (session and brief.md) and a pi-slot released after the turn
- startArchitect returns false when a runner already holds the lock (busy)
- Never imports pi/: the handoff check comes in as a parameter from the runner entry
- A turn that edits the worktree, ends without a result, or whose handoff the check refuses ends failed

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/context-launcher.ts`](../agents/context-launcher.ts.md)
- [`src/agents/context-map.ts`](../agents/context-map.ts.md)
- [`src/agents/map-use.ts`](../agents/map-use.ts.md)
- [`src/agents/role-child.ts`](../agents/role-child.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/job.ts`](../base/job.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/plan-state.ts`](plan-state.ts.md)
- [`src/plan/plan-store.ts`](plan-store.ts.md)
- [`src/pool/pi-slot-host.ts`](../pool/pi-slot-host.ts.md)
- [`src/task/merge.ts`](../task/merge.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)

## Imported by

- [`src/pi/agent-tools.ts`](../pi/agent-tools.ts.md)
- [`src/pi/agent-values.ts`](../pi/agent-values.ts.md)
- [`src/pi/reviewer-tool.ts`](../pi/reviewer-tool.ts.md)
- [`src/pi/task-detail-tui.ts`](../pi/task-detail-tui.ts.md)
- [`src/plan/architect-runner.ts`](architect-runner.ts.md)
- [`src/plan/plan-approval.ts`](plan-approval.ts.md)
- [`src/plan/plan-views.ts`](plan-views.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/views/task-detail.ts`](../views/task-detail.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`ARCHITECT_PLAN_ENV`](#interface-ARCHITECT_PLAN_ENV) | constant | ×2 | ×3 |  | `src/plan/architect.ts:36` |
| [`ArchitectEvent`](#interface-ArchitectEvent) | type | ×2 | ×2 |  | `src/plan/architect.ts:43-47` |
| [`architectJob`](#interface-architectJob) | constant | ×2 | ×3 | The architect of a plan store as a detached job: its record is the store's `log.jsonl`. | `src/plan/architect.ts:67-81` |
| [`architectPending`](#interface-architectPending) | function | ×2 | ×2 | Whether the store's plan record asks for the architect and no turn of it ended done. | `src/plan/architect.ts:89-95` |
| [`readArchitectLog`](#interface-readArchitectLog) | function | ×2 | ×2 |  | `src/plan/architect.ts:56-59` |
| [`ARCHITECT_DONE_TOOL`](#interface-ARCHITECT_DONE_TOOL) | constant | ×1 | ×3 |  | `src/plan/architect.ts:37` |
| [`architectContracts`](#interface-architectContracts) | function | ×1 | ×1 | The contracts of each specification from the store's last done architect turn; empty before one. | `src/plan/architect.ts:98-101` |
| [`runArchitect`](#interface-runArchitect) | function | ×1 | ×1 | Runs one architect turn between its `turn` and `end` events; answers why it failed, null when done. | `src/plan/architect.ts:181-191` |
| [`startArchitect`](#interface-startArchitect) | function | ×1 | ×1 | Starts the store's detached architect runner; false when one lives. | `src/plan/architect.ts:104-112` |
| [`RecordArchitecture`](#interface-RecordArchitecture) | type | ×0 | ×0 | `architect_done`'s check of a thread's handoff against the plan's store; throws why it is refused. | `src/plan/architect.ts:42` |
| [`appendArchitectEvent`](#interface-appendArchitectEvent) | function | ×0 | ×0 |  | `src/plan/architect.ts:83-85` |
| [`architectDir`](#interface-architectDir) | constant | ×0 | ×0 |  | `src/plan/architect.ts:51` |

<a id="interface-ARCHITECT_PLAN_ENV"></a>

**`ARCHITECT_PLAN_ENV`** · `src/plan/architect.ts:36` · constant · ×2 files · ×3 uses

```ts
export const ARCHITECT_PLAN_ENV
```

<a id="interface-ArchitectEvent"></a>

**`ArchitectEvent`** · `src/plan/architect.ts:43-47` · type · ×2 files · ×2 uses

```ts
export type ArchitectEvent
```

<a id="interface-architectJob"></a>

**`architectJob`** · `src/plan/architect.ts:67-81` · constant · ×2 files · ×3 uses

```ts
export const architectJob: JobKind<ArchitectEvent[]>
```

The architect of a plan store as a detached job: its record is the store's `log.jsonl`.

<a id="interface-architectPending"></a>

**`architectPending`** · `src/plan/architect.ts:89-95` · function · ×2 files · ×2 uses

```ts
export async function architectPending(store: string): Promise<boolean>
```

Whether the store's plan record asks for the architect and no turn of it ended done.

<a id="interface-readArchitectLog"></a>

**`readArchitectLog`** · `src/plan/architect.ts:56-59` · function · ×2 files · ×2 uses

```ts
export async function readArchitectLog(store: string): Promise<ArchitectEvent[]>
```

<a id="interface-ARCHITECT_DONE_TOOL"></a>

**`ARCHITECT_DONE_TOOL`** · `src/plan/architect.ts:37` · constant · ×1 files · ×3 uses

```ts
export const ARCHITECT_DONE_TOOL
```

<a id="interface-architectContracts"></a>

**`architectContracts`** · `src/plan/architect.ts:98-101` · function · ×1 files · ×1 uses

```ts
export async function architectContracts(store: string): Promise<SpecificationContracts[]>
```

The contracts of each specification from the store's last done architect turn; empty before one.

<a id="interface-runArchitect"></a>

**`runArchitect`** · `src/plan/architect.ts:181-191` · function · ×1 files · ×1 uses

```ts
export async function runArchitect(input: ArchitectInput, log: (text: string) => void, recordArchitecture: RecordArchitecture): Promise<string | null>
```

Runs one architect turn between its `turn` and `end` events; answers why it failed, null when done.

<a id="interface-startArchitect"></a>

**`startArchitect`** · `src/plan/architect.ts:104-112` · function · ×1 files · ×1 uses

```ts
export async function startArchitect(store: string, origin: string | null): Promise<boolean>
```

Starts the store's detached architect runner; false when one lives.

<a id="interface-RecordArchitecture"></a>

**`RecordArchitecture`** · `src/plan/architect.ts:42` · type · ×0 files · ×0 uses

```ts
export type RecordArchitecture
```

`architect_done`'s check of a thread's handoff against the plan's store; throws why it is refused.

<a id="interface-appendArchitectEvent"></a>

**`appendArchitectEvent`** · `src/plan/architect.ts:83-85` · function · ×0 files · ×0 uses

```ts
export async function appendArchitectEvent(store: string, event: Distribute<ArchitectEvent>): Promise<void>
```

<a id="interface-architectDir"></a>

**`architectDir`** · `src/plan/architect.ts:51` · constant · ×0 files · ×0 uses

```ts
export const architectDir
```
