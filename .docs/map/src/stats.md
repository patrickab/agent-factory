# `src/stats`

?

## Parent

- [`src/`](../src.md)

## Contents

| Name                                                  | Description |
| ----------------------------------------------------- | --- |
| [`cold-resumes.ts`](stats/cold-resumes.ts.md)         | Detects requests sent after the prompt cache expired and records them per plan in run/cold-resumes.jsonl. |
| [`insights-errors.ts`](stats/insights-errors.ts.md)   | The `insights` answer's failure sections (contract insights-sections): failed tool calls per tool from the tool-failure… |
| [`insights-roles.ts`](stats/insights-roles.ts.md)     | The per-role sections of the `insights` answer (contract insights-sections): context cost, tool input share,… |
| [`insights-runtime.ts`](stats/insights-runtime.ts.md) | The `runtime` section of the `insights` answer (contract insights-sections): each covered wave's wall time split into… |
| [`insights-specs.ts`](stats/insights-specs.ts.md)     | The `specifications` section of the `insights` answer (contract insights-sections): per specification served by the… |
| [`insights.ts`](stats/insights.ts.md)                 | The `insights` answer (contract insights-answer): what the waves' tables hold, aggregated per role, per task and per… |
| [`plan-report.ts`](stats/plan-report.ts.md)           | A plan's per-wave and per-task numbers, tool failures, cold resumes and map use: `plans.report` and run/report.md. |
| [`tool-failures.ts`](stats/tool-failures.ts.md)       | Records agents' failed tool calls to a jsonl log and reads them back. |

## Imports from

- [`src/`](../src.md)
- [`src/agents/`](agents.md)
- [`src/base/`](base.md)
- [`src/plan/`](plan.md)
- [`src/task/`](task.md)
- [`src/views/`](views.md)
- [`src/wave/`](wave.md)

## Imported by

- [`src/actions/`](actions.md)
- [`src/pi/`](pi.md)
- [`src/views/`](views.md)
- [`src/wave/`](wave.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`recordToolFailures`](stats/tool-failures.ts.md#interface-recordToolFailures) | function | ×2 | ×2 | Records every failed tool call of `pi`, attributed to the role and plan `attribute` names at its end (null: nothing is… | `src/stats/tool-failures.ts:27-52` |
| [`toolFailureText`](stats/plan-report.ts.md#interface-toolFailureText) | function | ×2 | ×2 |  | `src/stats/plan-report.ts:191-193` |
| [`writePlanReport`](stats/plan-report.ts.md#interface-writePlanReport) | function | ×2 | ×2 | Rewrites `run/report.md` of the plan's store from its plan state and the state of its waves; nothing for a store that… | `src/stats/plan-report.ts:372-388` |
| [`InsightWave`](stats/insights.ts.md#interface-InsightWave) | type | ×1 | ×1 | One wave as the core reads it. `began`/`ended` ISO, `ended` null while it runs; `titles`: its tasks' titles by key. | `src/stats/insights.ts:34-45` |
| [`ToolFailure`](stats/tool-failures.ts.md#interface-ToolFailure) | type | ×1 | ×1 |  | `src/stats/tool-failures.ts:19` |
| [`WaveReport`](stats/plan-report.ts.md#interface-WaveReport) | type | ×1 | ×1 |  | `src/stats/plan-report.ts:59-83` |
| [`WaveWindow`](stats/plan-report.ts.md#interface-WaveWindow) | type | ×1 | ×1 | When a wave ran: null before it started, `ended` null until it ends. | `src/stats/plan-report.ts:167` |
| [`coldResumeText`](stats/plan-report.ts.md#interface-coldResumeText) | function | ×1 | ×1 | Each role's cold resumes and their extra cost. | `src/stats/plan-report.ts:221-223` |
| [`insights`](stats/insights.ts.md#interface-insights) | function | ×1 | ×1 | The `insights` answer: every final wave with a kept record, or the wave `wave` (an id or its prefix; `not_found` when… | `src/stats/insights.ts:93-104` |
| [`insightsOf`](stats/insights.ts.md#interface-insightsOf) | function | ×1 | ×1 | The `Insights` of `input`'s waves. | `src/stats/insights.ts:60-90` |
| [`planReport`](stats/plan-report.ts.md#interface-planReport) | function | ×1 | ×1 | Read-only numbers of every wave and task of the plan, from what `waves.get` and `tasks.get` compute; writes nothing. | `src/stats/plan-report.ts:266-313` |
| [`toolFailureSummary`](stats/plan-report.ts.md#interface-toolFailureSummary) | function | ×1 | ×1 | Per role with any, the plan's failed tool calls: its agents' from the plan's log, the supervisor's from the factory… | `src/stats/plan-report.ts:177-189` |
| [`waveDecisions`](stats/plan-report.ts.md#interface-waveDecisions) | function | ×1 | ×1 | The decisions of the wave's own contract, every `decisions` fact of it. | `src/stats/plan-report.ts:391-394` |
| [`waveReport`](stats/plan-report.ts.md#interface-waveReport) | function | ×1 | ×1 | The numbers of `wave` and its agents' runs (a final wave's kept ones); `all` and `records` are a listing's shared reads. | `src/stats/plan-report.ts:118-164` |

**`recordToolFailures`** · `src/stats/tool-failures.ts:27-52` · function · ×2 files · ×2 uses

```ts
export function recordToolFailures(
  pi: ExtensionAPI,
  attribute: (ctx: ExtensionContext) => Promise<{ role: string; plan: string | null } | null>,
): void
```

Records every failed tool call of `pi`, attributed to the role and plan `attribute` names at its end (null: nothing is recorded).

**`toolFailureText`** · `src/stats/plan-report.ts:191-193` · function · ×2 files · ×2 uses

```ts
export function toolFailureText(summary: ToolFailureSummary): string
```

**`writePlanReport`** · `src/stats/plan-report.ts:372-388` · function · ×2 files · ×2 uses

```ts
export async function writePlanReport(store: string): Promise<void>
```

Rewrites `run/report.md` of the plan's store from its plan state and the state of its waves; nothing for a store that is no plan.

**`InsightWave`** · `src/stats/insights.ts:34-45` · type · ×1 files · ×1 uses

```ts
export type InsightWave
```

One wave as the core reads it. `began`/`ended` ISO, `ended` null while it runs; `titles`: its tasks' titles by key.

**`ToolFailure`** · `src/stats/tool-failures.ts:19` · type · ×1 files · ×1 uses

```ts
export type ToolFailure
```

**`WaveReport`** · `src/stats/plan-report.ts:59-83` · type · ×1 files · ×1 uses

```ts
export type WaveReport
```

**`WaveWindow`** · `src/stats/plan-report.ts:167` · type · ×1 files · ×1 uses

```ts
export type WaveWindow
```

When a wave ran: null before it started, `ended` null until it ends.

**`coldResumeText`** · `src/stats/plan-report.ts:221-223` · function · ×1 files · ×1 uses

```ts
export function coldResumeText(summary: ColdResumeSummary): string
```

Each role's cold resumes and their extra cost.

**`insights`** · `src/stats/insights.ts:93-104` · function · ×1 files · ×1 uses

```ts
export async function insights(wave?: string): Promise<Insights>
```

The `insights` answer: every final wave with a kept record, or the wave `wave` (an id or its prefix; `not_found` when none).

**`insightsOf`** · `src/stats/insights.ts:60-90` · function · ×1 files · ×1 uses

```ts
export function insightsOf(input: InsightsInput): Insights
```

The `Insights` of `input`'s waves.

**`planReport`** · `src/stats/plan-report.ts:266-313` · function · ×1 files · ×1 uses

```ts
export async function planReport(store: string)
```

Read-only numbers of every wave and task of the plan, from what `waves.get` and `tasks.get` compute; writes nothing.

**`toolFailureSummary`** · `src/stats/plan-report.ts:177-189` · function · ×1 files · ×1 uses

```ts
export async function toolFailureSummary(store: string, windows: readonly WaveWindow[]): Promise<ToolFailureSummary>
```

Per role with any, the plan's failed tool calls: its agents' from the plan's log, the supervisor's from the factory
home's log while the plan's waves ran (from the first start to the last end, open while one has not ended).

**`waveDecisions`** · `src/stats/plan-report.ts:391-394` · function · ×1 files · ×1 uses

```ts
export async function waveDecisions(store: string, wave: WaveFile): Promise<string[]>
```

The decisions of the wave's own contract, every `decisions` fact of it.

**`waveReport`** · `src/stats/plan-report.ts:118-164` · function · ×1 files · ×1 uses

```ts
export async function waveReport({ declaration, fold }: WaveFile, all: readonly WaveFile[], records: ReadonlyMap<string, TaskRecord>): Promise<{ report: WaveReport; runs: AgentRun[]; window: WaveWindow; orchestratorReads: number | null }>
```

The numbers of `wave` and its agents' runs (a final wave's kept ones); `all` and `records` are a listing's shared reads.
