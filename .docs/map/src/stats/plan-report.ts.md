# `src/stats/plan-report.ts`

A plan's per-wave and per-task numbers, tool failures, cold resumes and map use: `plans.report` and run/report.md.

`waveReport` builds one wave's report (orchestrator/reviewer launches, scouts, cost, time, reviews, rejections, per-task rounds/timeouts/flaky/test selection). `planReport` is the read-only answer for `plans.report`; `writePlanReport` rewrites `run/report.md` of the plan store under a lock after recording cold resumes and writing the map report. Also `toolFailureSummary` (agents' failures from the plan log plus the supervisor's from the factory-home log within the waves' window), decisions of a wave's contract, and map-use counts.

Consumes:
- wave looks/folds/views, wave-task-steps findTask, orchestrator session, contracts
- plan state/store/points/views, architect log, feedback
- task timeline/scouts and TaskView.testSelection (task/task-views.ts)
- TestSelection and selectionText (task/gates.ts)
- cold-resumes.ts, tool-failures.ts, agents/metrics.ts, agents/map-use.ts
- views/plan-answer.ts helpers

Provides:
- waveReport, planReport, writePlanReport
- toolFailureSummary, toolFailureText, coldResumeText, waveDecisions
- WaveReport, TaskReport, WaveWindow types
- TaskReport.testSelection: the task's latest gate selection or null; the run/report.md task line shows it as `, tests 12/103` or `, tests all: <reason>`

Invariants:
- Every cost derives in metrics.ts over agents' runs (a final wave's from its kept record): dollars unrounded, null when unknown
- writePlanReport runs when a wave merges and when the plan lands; `plans.report` writes nothing
- The map section counts overview deliveries/reads/writes only, not file note lines
- An unreadable map-use log fails with the file named

State:
- `<store>/run/report.md`, written atomically under `<factoryHome>/locks/<store>.report`

Facts:
- Imports upward-looking-seeming modules (wave, plan, views) because stats is the same tier as views/notify, above plan

## Directory

- [`src/stats/`](../stats.md)

## Imports

- [`src/agents/agent-roles.ts`](../agents/agent-roles.ts.md)
- [`src/agents/map-use.ts`](../agents/map-use.ts.md)
- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/store.ts`](../base/store.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/architect.ts`](../plan/architect.ts.md)
- [`src/plan/feedback.ts`](../plan/feedback.ts.md)
- [`src/plan/plan-points.ts`](../plan/plan-points.ts.md)
- [`src/plan/plan-state.ts`](../plan/plan-state.ts.md)
- [`src/plan/plan-store.ts`](../plan/plan-store.ts.md)
- [`src/plan/plan-views.ts`](../plan/plan-views.ts.md)
- [`src/stats/cold-resumes.ts`](cold-resumes.ts.md)
- [`src/stats/tool-failures.ts`](tool-failures.ts.md)
- [`src/task/gates.ts`](../task/gates.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/task/tasks.ts`](../task/tasks.ts.md)
- [`src/views/plan-answer.ts`](../views/plan-answer.ts.md)
- [`src/wave/contracts.ts`](../wave/contracts.ts.md)
- [`src/wave/orchestrator-session.ts`](../wave/orchestrator-session.ts.md)
- [`src/wave/orchestrator.ts`](../wave/orchestrator.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Imported by

- [`src/actions/actions-plans.ts`](../actions/actions-plans.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/wave/wave-runner.ts`](../wave/wave-runner.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`toolFailureText`](#interface-toolFailureText) | function | ×2 | ×2 |  | `src/stats/plan-report.ts:191-193` |
| [`writePlanReport`](#interface-writePlanReport) | function | ×2 | ×2 | Rewrites `run/report.md` of the plan's store from its plan state and the state of its waves; nothing for a store that… | `src/stats/plan-report.ts:372-388` |
| [`WaveReport`](#interface-WaveReport) | type | ×1 | ×1 |  | `src/stats/plan-report.ts:59-83` |
| [`WaveWindow`](#interface-WaveWindow) | type | ×1 | ×1 | When a wave ran: null before it started, `ended` null until it ends. | `src/stats/plan-report.ts:167` |
| [`coldResumeText`](#interface-coldResumeText) | function | ×1 | ×1 | Each role's cold resumes and their extra cost. | `src/stats/plan-report.ts:221-223` |
| [`planReport`](#interface-planReport) | function | ×1 | ×1 | Read-only numbers of every wave and task of the plan, from what `waves.get` and `tasks.get` compute; writes nothing. | `src/stats/plan-report.ts:266-313` |
| [`toolFailureSummary`](#interface-toolFailureSummary) | function | ×1 | ×1 | Per role with any, the plan's failed tool calls: its agents' from the plan's log, the supervisor's from the factory… | `src/stats/plan-report.ts:177-189` |
| [`waveDecisions`](#interface-waveDecisions) | function | ×1 | ×1 | The decisions of the wave's own contract, every `decisions` fact of it. | `src/stats/plan-report.ts:391-394` |
| [`waveReport`](#interface-waveReport) | function | ×1 | ×1 | The numbers of `wave` and its agents' runs (a final wave's kept ones); `all` and `records` are a listing's shared reads. | `src/stats/plan-report.ts:118-164` |
| [`ColdResumeSummary`](#interface-ColdResumeSummary) | type | ×0 | ×0 |  | `src/stats/plan-report.ts:210` |
| [`TaskReport`](#interface-TaskReport) | type | ×0 | ×0 |  | `src/stats/plan-report.ts:41-57` |
| [`ToolFailureSummary`](#interface-ToolFailureSummary) | type | ×0 | ×0 |  | `src/stats/plan-report.ts:169` |

<a id="interface-toolFailureText"></a>

**`toolFailureText`** · `src/stats/plan-report.ts:191-193` · function · ×2 files · ×2 uses

```ts
export function toolFailureText(summary: ToolFailureSummary): string
```

<a id="interface-writePlanReport"></a>

**`writePlanReport`** · `src/stats/plan-report.ts:372-388` · function · ×2 files · ×2 uses

```ts
export async function writePlanReport(store: string): Promise<void>
```

Rewrites `run/report.md` of the plan's store from its plan state and the state of its waves; nothing for a store that is no plan.

<a id="interface-WaveReport"></a>

**`WaveReport`** · `src/stats/plan-report.ts:59-83` · type · ×1 files · ×1 uses

```ts
export type WaveReport
```

<a id="interface-WaveWindow"></a>

**`WaveWindow`** · `src/stats/plan-report.ts:167` · type · ×1 files · ×1 uses

```ts
export type WaveWindow
```

When a wave ran: null before it started, `ended` null until it ends.

<a id="interface-coldResumeText"></a>

**`coldResumeText`** · `src/stats/plan-report.ts:221-223` · function · ×1 files · ×1 uses

```ts
export function coldResumeText(summary: ColdResumeSummary): string
```

Each role's cold resumes and their extra cost.

<a id="interface-planReport"></a>

**`planReport`** · `src/stats/plan-report.ts:266-313` · function · ×1 files · ×1 uses

```ts
export async function planReport(store: string)
```

Read-only numbers of every wave and task of the plan, from what `waves.get` and `tasks.get` compute; writes nothing.

<a id="interface-toolFailureSummary"></a>

**`toolFailureSummary`** · `src/stats/plan-report.ts:177-189` · function · ×1 files · ×1 uses

```ts
export async function toolFailureSummary(store: string, windows: readonly WaveWindow[]): Promise<ToolFailureSummary>
```

Per role with any, the plan's failed tool calls: its agents' from the plan's log, the supervisor's from the factory
home's log while the plan's waves ran (from the first start to the last end, open while one has not ended).

<a id="interface-waveDecisions"></a>

**`waveDecisions`** · `src/stats/plan-report.ts:391-394` · function · ×1 files · ×1 uses

```ts
export async function waveDecisions(store: string, wave: WaveFile): Promise<string[]>
```

The decisions of the wave's own contract, every `decisions` fact of it.

<a id="interface-waveReport"></a>

**`waveReport`** · `src/stats/plan-report.ts:118-164` · function · ×1 files · ×1 uses

```ts
export async function waveReport({ declaration, fold }: WaveFile, all: readonly WaveFile[], records: ReadonlyMap<string, TaskRecord>): Promise<{ report: WaveReport; runs: AgentRun[]; window: WaveWindow; orchestratorReads: number | null }>
```

The numbers of `wave` and its agents' runs (a final wave's kept ones); `all` and `records` are a listing's shared reads.

<a id="interface-ColdResumeSummary"></a>

**`ColdResumeSummary`** · `src/stats/plan-report.ts:210` · type · ×0 files · ×0 uses

```ts
export type ColdResumeSummary
```

<a id="interface-TaskReport"></a>

**`TaskReport`** · `src/stats/plan-report.ts:41-57` · type · ×0 files · ×0 uses

```ts
export type TaskReport
```

<a id="interface-ToolFailureSummary"></a>

**`ToolFailureSummary`** · `src/stats/plan-report.ts:169` · type · ×0 files · ×0 uses

```ts
export type ToolFailureSummary
```
