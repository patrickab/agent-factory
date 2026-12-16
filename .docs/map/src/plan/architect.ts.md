# `src/plan/architect.ts`

The plan architect: a read-only Pi child that writes contracts between specifications; job, log and turn runner.

Pending when the plan record says `architect: yes` and no turn ended done (`architectPending`, a DECISION GATE). `startArchitect` starts the detached runner as a job (`architectJob`, id = store) whose record is `<factoryHome>/architects/<store encoded>/log.jsonl` (launch/turn/end events); a job ends when its latest turn has an `end`. A turn runs in a pi-slot at the central branch's tip, composes a brief (goal map, plan document, existing contracts), runs `runRoleChild("architect")` and takes the details of the last successful `architect_done`. A turn that edits the worktree or ends without `architect_done` fails. Tier from the repo's `architect` role, thinking fixed `medium`.

Consumes:
- base/job.ts JobKind, startJob
- agents/role-child.ts runRoleChild, withRoleSlot, composedPrompt
- agents/context-launcher.ts compose, context-map.ts goalMap
- wave/contracts.ts
- plan-store.ts planRecordOf, plan-state.ts
- settings.ts roleTier, loadSettings

Provides:
- ARCHITECT_PLAN_ENV, ARCHITECT_DONE_TOOL, ArchitectEvent
- architectJob, architectDir, readArchitectLog, appendArchitectEvent
- architectPending, architectContracts, startArchitect, runArchitect

Invariants:
- A done turn is final: architectPending is false forever after
- Each turn has its own directory (fresh Pi session and brief.md) and a pi-slot released after the turn
- startArchitect returns false when a runner already holds the lock (busy)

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
| [`ARCHITECT_PLAN_ENV`](#interface-ARCHITECT_PLAN_ENV) | constant | ×2 | ×3 |  | `src/plan/architect.ts:34` |
| [`ArchitectEvent`](#interface-ArchitectEvent) | type | ×2 | ×2 |  | `src/plan/architect.ts:39-43` |
| [`architectJob`](#interface-architectJob) | constant | ×2 | ×3 | The architect of a plan store as a detached job: its record is the store's `log.jsonl`. | `src/plan/architect.ts:63-77` |
| [`architectPending`](#interface-architectPending) | function | ×2 | ×2 | Whether the store's plan record asks for the architect and no turn of it ended done. | `src/plan/architect.ts:85-91` |
| [`readArchitectLog`](#interface-readArchitectLog) | function | ×2 | ×2 |  | `src/plan/architect.ts:52-55` |
| [`ARCHITECT_DONE_TOOL`](#interface-ARCHITECT_DONE_TOOL) | constant | ×1 | ×3 |  | `src/plan/architect.ts:35` |
| [`architectContracts`](#interface-architectContracts) | function | ×1 | ×1 | The contracts of each specification from the store's last done architect turn; empty before one. | `src/plan/architect.ts:94-97` |
| [`runArchitect`](#interface-runArchitect) | function | ×1 | ×1 | Runs one architect turn between its `turn` and `end` events; answers why it failed, null when done. | `src/plan/architect.ts:175-185` |
| [`startArchitect`](#interface-startArchitect) | function | ×1 | ×1 | Starts the store's detached architect runner; false when one lives. | `src/plan/architect.ts:100-108` |
| [`appendArchitectEvent`](#interface-appendArchitectEvent) | function | ×0 | ×0 |  | `src/plan/architect.ts:79-81` |
| [`architectDir`](#interface-architectDir) | constant | ×0 | ×0 |  | `src/plan/architect.ts:47` |

<a id="interface-ARCHITECT_PLAN_ENV"></a>

**`ARCHITECT_PLAN_ENV`** · `src/plan/architect.ts:34` · constant · ×2 files · ×3 uses

```ts
export const ARCHITECT_PLAN_ENV
```

<a id="interface-ArchitectEvent"></a>

**`ArchitectEvent`** · `src/plan/architect.ts:39-43` · type · ×2 files · ×2 uses

```ts
export type ArchitectEvent
```

<a id="interface-architectJob"></a>

**`architectJob`** · `src/plan/architect.ts:63-77` · constant · ×2 files · ×3 uses

```ts
export const architectJob: JobKind<ArchitectEvent[]>
```

The architect of a plan store as a detached job: its record is the store's `log.jsonl`.

<a id="interface-architectPending"></a>

**`architectPending`** · `src/plan/architect.ts:85-91` · function · ×2 files · ×2 uses

```ts
export async function architectPending(store: string): Promise<boolean>
```

Whether the store's plan record asks for the architect and no turn of it ended done.

<a id="interface-readArchitectLog"></a>

**`readArchitectLog`** · `src/plan/architect.ts:52-55` · function · ×2 files · ×2 uses

```ts
export async function readArchitectLog(store: string): Promise<ArchitectEvent[]>
```

<a id="interface-ARCHITECT_DONE_TOOL"></a>

**`ARCHITECT_DONE_TOOL`** · `src/plan/architect.ts:35` · constant · ×1 files · ×3 uses

```ts
export const ARCHITECT_DONE_TOOL
```

<a id="interface-architectContracts"></a>

**`architectContracts`** · `src/plan/architect.ts:94-97` · function · ×1 files · ×1 uses

```ts
export async function architectContracts(store: string): Promise<SpecificationContracts[]>
```

The contracts of each specification from the store's last done architect turn; empty before one.

<a id="interface-runArchitect"></a>

**`runArchitect`** · `src/plan/architect.ts:175-185` · function · ×1 files · ×1 uses

```ts
export async function runArchitect(input: ArchitectInput, log: (text: string) => void): Promise<string | null>
```

Runs one architect turn between its `turn` and `end` events; answers why it failed, null when done.

<a id="interface-startArchitect"></a>

**`startArchitect`** · `src/plan/architect.ts:100-108` · function · ×1 files · ×1 uses

```ts
export async function startArchitect(store: string, origin: string | null): Promise<boolean>
```

Starts the store's detached architect runner; false when one lives.

<a id="interface-appendArchitectEvent"></a>

**`appendArchitectEvent`** · `src/plan/architect.ts:79-81` · function · ×0 files · ×0 uses

```ts
export async function appendArchitectEvent(store: string, event: Distribute<ArchitectEvent>): Promise<void>
```

<a id="interface-architectDir"></a>

**`architectDir`** · `src/plan/architect.ts:47` · constant · ×0 files · ×0 uses

```ts
export const architectDir
```
