# `src/plan/plan-views.ts`

A plan's own agents (architect turns, plan scouts) as client views, built from job and agent records.

`planLook` builds a plan's view (architect agent row plus scouts, usage, architect view) and the last recorded fact of each agent's run; `planView` is its view alone. The private `readArchitect` reads the architect job's log and the plan's agent records, pairing each turn with its session by time window and deriving state (end event, else running if the job lock is held and it is the latest turn, else interrupted), time, summary and usage; sessions are read through sessionSummary/agentSessionEntries, so a thread architect reads like a Pi one. `architectNoticePlans` and `sessionPlanViews` filter plans by the Pi session of their architect turns.

Consumes:
- architect.ts architectJob
- base/job.ts readJob
- agents/agent-runs.ts readAgentRecords, agentSessionIds
- agents/thread-transcript.ts agentSessionEntries
- agents/metrics.ts runsUsage, sumKnown
- task/task-views.ts readScouts, sessionSummary, summarize, scoutLastFacts
- wave/wave-views.ts agentRow, scoutAgentRow, byStarted

Provides:
- planView, planLook (view plus lastFacts by agent handle), planViews
- architectNoticePlans(origin), sessionPlanViews(origin)

Invariants:
- A turn records its launch after its `turn` event and before the next turn's; a turn without one has no session yet
- An interrupted turn ends at its session's last entry; without entries its end is unknown
- A turn's usage is unknown when its session has no entries and it is not running
- The architect's last fact is the end of its latest turn that is not running and has a known end
- The architect row's sessionIds come from the plan's agent records under handle `architect:<store>`
- lastFacts stays internal: PlanView carries no end field

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/agents/thread-transcript.ts`](../agents/thread-transcript.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/job.ts`](../base/job.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/plan/architect.ts`](architect.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Imported by

- [`src/notify/notice-look.ts`](../notify/notice-look.ts.md)
- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/views/brainstorm-answer.ts`](../views/brainstorm-answer.ts.md)
- [`src/views/plan-card.ts`](../views/plan-card.ts.md)
- [`src/views/tree-input.ts`](../views/tree-input.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`planView`](#interface-planView) | function | ×3 | ×3 | The plan's agents of `store`, null when it has neither an architect turn nor a scout. | `src/plan/plan-views.ts:16-18` |
| [`architectNoticePlans`](#interface-architectNoticePlans) | function | ×1 | ×1 | The plans whose architect's latest turn is of the Pi session `origin`. | `src/plan/plan-views.ts:94-96` |
| [`planLook`](#interface-planLook) | function | ×1 | ×1 | `planView` and the time of the last fact its records hold of each agent's run, by handle: the architect's last ended… | `src/plan/plan-views.ts:24-37` |
| [`sessionPlanViews`](#interface-sessionPlanViews) | function | ×1 | ×1 | The plans whose architect had a turn of the Pi session `origin`. | `src/plan/plan-views.ts:99-101` |
| [`planViews`](#interface-planViews) | function | ×0 | ×0 | Every plan with an architect turn. | `src/plan/plan-views.ts:89-91` |

<a id="interface-planView"></a>

**`planView`** · `src/plan/plan-views.ts:16-18` · function · ×3 files · ×3 uses

```ts
export async function planView(store: string): Promise<PlanView | null>
```

The plan's agents of `store`, null when it has neither an architect turn nor a scout.

<a id="interface-architectNoticePlans"></a>

**`architectNoticePlans`** · `src/plan/plan-views.ts:94-96` · function · ×1 files · ×1 uses

```ts
export async function architectNoticePlans(origin: string): Promise<PlanView[]>
```

The plans whose architect's latest turn is of the Pi session `origin`.

<a id="interface-planLook"></a>

**`planLook`** · `src/plan/plan-views.ts:24-37` · function · ×1 files · ×1 uses

```ts
export async function planLook(store: string): Promise<{ view: PlanView; lastFacts: Map<string, string> } | null>
```

`planView` and the time of the last fact its records hold of each agent's run, by handle: the architect's last ended
turn, each scout's end; an agent without one is absent.

<a id="interface-sessionPlanViews"></a>

**`sessionPlanViews`** · `src/plan/plan-views.ts:99-101` · function · ×1 files · ×1 uses

```ts
export async function sessionPlanViews(origin: string): Promise<PlanView[]>
```

The plans whose architect had a turn of the Pi session `origin`.

<a id="interface-planViews"></a>

**`planViews`** · `src/plan/plan-views.ts:89-91` · function · ×0 files · ×0 uses

```ts
export async function planViews(): Promise<PlanView[]>
```

Every plan with an architect turn.
