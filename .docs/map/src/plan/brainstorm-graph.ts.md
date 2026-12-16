# `src/plan/brainstorm-graph.ts`

Pure relation graph of brainstorm records, waves, tasks and agents with status, cost, tokens and timeline.

`brainstormGraph` builds nodes (idea, question, decision, plan, specification, point, feedback, wave, task, agent) linked by `from`, lists links to unknown ids in `missing`, and derives each node's status from questions, plan stores and live work below. It also draws the timeline gigachad-bot's plan view renders (contract brainstorm-graph-timeline): spans on waves, tasks and agents, a merged task's commit, and each agent under the node it worked for. `recordGraph` is the graph of records alone.

Consumes:
- answers.ts graph, record, state and wave stage types
- agents/metrics.ts runsUsage
- util.ts cacheHitRate
- input gathered by views/brainstorm-answer.ts brainstormAnswer

Provides:
- brainstormGraph(input), recordGraph(logs)
- GraphTaskInput (span, commit), GraphWaveInput (span), GraphPlanInput, GraphAgentInput (lastFact), PlanStatus, BrainstormGraphInput

Invariants:
- Pure: no I/O
- `from` may hold cycles: every walk keeps a visited set
- A cancelled plan's specification without live work reads cancelled and is no planning for nodes above it
- Plan, wave and task cost/tokens sum the agents below them, each agent once even when reached on several paths
- A plan's agents hang under every wave of the plan that serves a specification, under its plan records while there is none
- Agent inputs are sorted by run.started before drafting, so agent nodes of one parent are in start order
- An agent's span end is null while active, else its lastFact raised to its start when missing or earlier
- An agent node's `agent` carries its run's Pi sessionIds
- Orchestrator and reviewer nodes get an empty title

## Directory

- [`src/plan/`](../plan.md)

## Imports

- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)

## Imported by

- [`src/plan/plan-approval.ts`](plan-approval.ts.md)
- [`src/views/brainstorm-answer.ts`](../views/brainstorm-answer.ts.md)
- [`src/views/view-fixtures.ts`](../views/view-fixtures.ts.md)
- [`src/views/view-rows.ts`](../views/view-rows.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`GraphAgentInput`](#interface-GraphAgentInput) | type | ×2 | ×3 | An agent's run belongs to its plan (`planName`) or to the wave or task `parentId`. `lastFact`: the time of the last… | `src/plan/brainstorm-graph.ts:37` |
| [`GraphTaskInput`](#interface-GraphTaskInput) | type | ×2 | ×2 | `span` null before the task started; `commit` once its change merged. | `src/plan/brainstorm-graph.ts:24` |
| [`brainstormGraph`](#interface-brainstormGraph) | function | ×2 | ×2 |  | `src/plan/brainstorm-graph.ts:56-193` |
| [`recordGraph`](#interface-recordGraph) | function | ×2 | ×2 | The graph of the brainstorm records alone, without the work they reached. | `src/plan/brainstorm-graph.ts:196-198` |
| [`GraphPlanInput`](#interface-GraphPlanInput) | type | ×1 | ×1 |  | `src/plan/brainstorm-graph.ts:32` |
| [`GraphWaveInput`](#interface-GraphWaveInput) | type | ×1 | ×1 | `span` null before the wave started. | `src/plan/brainstorm-graph.ts:26` |
| [`PlanStatus`](#interface-PlanStatus) | type | ×1 | ×1 | A plan's status from its stores: `planned` names none, `building` names some not all landed, `landed` all landed,… | `src/plan/brainstorm-graph.ts:31` |
| [`BrainstormGraphInput`](#interface-BrainstormGraphInput) | type | ×0 | ×0 |  | `src/plan/brainstorm-graph.ts:38` |

<a id="interface-GraphAgentInput"></a>

**`GraphAgentInput`** · `src/plan/brainstorm-graph.ts:37` · type · ×2 files · ×3 uses

```ts
export type GraphAgentInput
```

An agent's run belongs to its plan (`planName`) or to the wave or task `parentId`. `lastFact`: the time of the last
fact its records hold of its run, null when they hold none.

<a id="interface-GraphTaskInput"></a>

**`GraphTaskInput`** · `src/plan/brainstorm-graph.ts:24` · type · ×2 files · ×2 uses

```ts
export type GraphTaskInput
```

`span` null before the task started; `commit` once its change merged.

<a id="interface-brainstormGraph"></a>

**`brainstormGraph`** · `src/plan/brainstorm-graph.ts:56-193` · function · ×2 files · ×2 uses

```ts
export function brainstormGraph(input: BrainstormGraphInput): BrainstormGraph
```

<a id="interface-recordGraph"></a>

**`recordGraph`** · `src/plan/brainstorm-graph.ts:196-198` · function · ×2 files · ×2 uses

```ts
export function recordGraph(logs: BrainstormLook["logs"]): BrainstormGraph
```

The graph of the brainstorm records alone, without the work they reached.

<a id="interface-GraphPlanInput"></a>

**`GraphPlanInput`** · `src/plan/brainstorm-graph.ts:32` · type · ×1 files · ×1 uses

```ts
export type GraphPlanInput
```

<a id="interface-GraphWaveInput"></a>

**`GraphWaveInput`** · `src/plan/brainstorm-graph.ts:26` · type · ×1 files · ×1 uses

```ts
export type GraphWaveInput
```

`span` null before the wave started.

<a id="interface-PlanStatus"></a>

**`PlanStatus`** · `src/plan/brainstorm-graph.ts:31` · type · ×1 files · ×1 uses

```ts
export type PlanStatus
```

A plan's status from its stores: `planned` names none, `building` names some not all landed, `landed` all landed,
`cancelled` every store has waves, all cancelled, and none landed.

<a id="interface-BrainstormGraphInput"></a>

**`BrainstormGraphInput`** · `src/plan/brainstorm-graph.ts:38` · type · ×0 files · ×0 uses

```ts
export type BrainstormGraphInput
```
