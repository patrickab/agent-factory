# `src/views/view-fixtures.ts`

Deterministic fixture views for view tests, plus the published answer samples and answer-shape regeneration.

Fixture builders (task, wave, waveTask, waveFold, proof, agent, waveLook, planView, review, workspace, FINDINGS, EMPTY_TABLE for kept records) with fixed ids and clock. `answerSamples` builds one full answer of each published action (`waves.list`, `brainstorm.get`, `plans.get`, `insights`, `workspaces.get`, `workspaces.list`) through the factory's own pure functions or literal fixtures; `scripts/answer-samples.ts` writes them out, so a change here needs that script run again. `sampleShapes`/`answerPaths` compute key-path shapes and `regeneratedShapes` merges them into `answer-shapes.json`.

Consumes:
- view-rows.ts factoryTree/agentTable
- plan-answer.ts, brainstorm-graph, wave-store planNameOf
- insightsOf and InsightWave from stats/insights.ts
- RunFacts and LaunchFact types (base/run-facts.ts), ToolFailure type (stats/tool-failures.ts)
- ANSWER_VERSIONS and answer types (answers.ts)

Provides:
- fixtures: task, wave, waveTask, waveFold, waveLook, planView, proof, agent, review, workspace, FINDINGS, EMPTY_TABLE, ids
- answerSamples, sampleShapes, answerPaths, regeneratedShapes, AnswerShape(s)

Invariants:
- Same version: committed shape paths are kept so a removed or retyped path keeps failing the check; new paths are added
- Raised version or a new action: the sample's shape replaces the entry; a lowered version is refused
- Every sample is deterministic and JSON-safe
- A sample without its own `version` (the bare WorkspaceView of workspaces.get) takes ANSWER_VERSIONS["workspaces.get"] in its shape
- The brainstorm sample shows agent spans, an active agent (end null), a done task with commit and nonzero cacheWrite/cacheRead (contract brainstorm-graph-timeline)
- The insights sample (scope all, two merged waves of the landed fixture plan) has coder rounds, scout outliers and a trend point, so every nested path but lanes is published
- The insights sample's run facts cover only factory/w1 (launches, spans, a task gate, one rate-limit incident, spec inputs) and w1 serves specification-1; its coder handle must match insightWave's task ids
- The insights sample's tool-failure log holds one failure and one bash probe (exit 1, no output), so both failures and probes are published; table rows carry probes
- The first listed waves.list wave carries a structured orchestrator ask and an `actions` task waiting_answer with a free-text ask, so both ask paths (object and null decision) are published (contract decision-ask)
- The workspaces.get sample is an open workspace in conflict (gates refusal, done review, path set), so its committed shape holds every object member: a later sample showing them non-null needs no version raise; workspaces.list holds it too plus a second conflict workspace with a running review
- The waves.list sample's `workspaces` is the workspaces.list sample's, but its tree input holds no workspace: the committed tree.now[] shapes come from wave rows, and a workspace row (count, time, type null) would be a retype

## Directory

- [`src/views/`](../views.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/plan/brainstorm-graph.ts`](../plan/brainstorm-graph.ts.md)
- [`src/stats/insights.ts`](../stats/insights.ts.md)
- [`src/stats/tool-failures.ts`](../stats/tool-failures.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/views/plan-answer.ts`](plan-answer.ts.md)
- [`src/views/view-rows.ts`](view-rows.ts.md)
- [`src/wave/gates-prove.ts`](../wave/gates-prove.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)

## Imported by

- [`scripts/answer-samples.ts`](../../scripts/answer-samples.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`AnswerShapes`](#interface-AnswerShapes) | type | ×1 | ×1 | The shape file `answer-shapes.json`: one shape per action. | `src/views/view-fixtures.ts:512` |
| [`answerSamples`](#interface-answerSamples) | function | ×1 | ×1 | One full answer of each published action, over one fixture brainstorm, plan, waves and workspaces. | `src/views/view-fixtures.ts:497-507` |
| [`regeneratedShapes`](#interface-regeneratedShapes) | function | ×1 | ×1 | The shape file after regenerating it from the samples' shapes (contract `answer-version`): | `src/views/view-fixtures.ts:543-551` |
| [`sampleShapes`](#interface-sampleShapes) | function | ×1 | ×1 | The shape of each published sample, as JSON carries it; a `workspaces.get` view carries no version of its own. | `src/views/view-fixtures.ts:531-535` |
| [`AnswerShape`](#interface-AnswerShape) | type | ×0 | ×0 | An answer's shape: its version and each key path (`waves[].tasks[].key`) to the JSON types seen there, sorted and… | `src/views/view-fixtures.ts:510` |
| [`EMPTY_TABLE`](#interface-EMPTY_TABLE) | constant | ×0 | ×0 | A kept wave's table without agents, for fixtures whose readers ignore it. | `src/views/view-fixtures.ts:25` |
| [`FINDINGS`](#interface-FINDINGS) | constant | ×0 | ×0 |  | `src/views/view-fixtures.ts:185-188` |
| [`NOW`](#interface-NOW) | constant | ×0 | ×0 |  | `src/views/view-fixtures.ts:215` |
| [`PLAN`](#interface-PLAN) | constant | ×0 | ×0 |  | `src/views/view-fixtures.ts:214` |
| [`SESSION`](#interface-SESSION) | constant | ×0 | ×0 |  | `src/views/view-fixtures.ts:23` |
| [`TASK_ID`](#interface-TASK_ID) | constant | ×0 | ×0 |  | `src/views/view-fixtures.ts:21` |
| [`WAVE_ID`](#interface-WAVE_ID) | constant | ×0 | ×0 |  | `src/views/view-fixtures.ts:22` |
| [`agent`](#interface-agent) | function | ×0 | ×0 |  | `src/views/view-fixtures.ts:217-238` |
| [`answerPaths`](#interface-answerPaths) | function | ×0 | ×0 | Every key path of a JSON answer to its types; the elements of an array merge into one shape under `[]`. | `src/views/view-fixtures.ts:519-528` |
| [`planView`](#interface-planView) | function | ×0 | ×0 | A plan whose architect's one turn ended done; `usage` holds the architect's cost. | `src/views/view-fixtures.ts:263-274` |
| [`proof`](#interface-proof) | function | ×0 | ×0 |  | `src/views/view-fixtures.ts:192-212` |
| [`review`](#interface-review) | constant | ×0 | ×0 |  | `src/views/view-fixtures.ts:173-183` |
| [`task`](#interface-task) | function | ×0 | ×0 |  | `src/views/view-fixtures.ts:27-65` |
| [`wave`](#interface-wave) | function | ×0 | ×0 |  | `src/views/view-fixtures.ts:86-125` |
| [`waveFold`](#interface-waveFold) | function | ×0 | ×0 | An ended wave as its fold keeps it: merged at `spent.since`, with its kept record of one done task and its coder. | `src/views/view-fixtures.ts:130-171` |
| [`waveLook`](#interface-waveLook) | function | ×0 | ×0 | A wave's look as the tree reads it: the default wave with an agent of each type (orchestrator, reviewer, a coder per… | `src/views/view-fixtures.ts:241-260` |
| [`waveTask`](#interface-waveTask) | constant | ×0 | ×0 |  | `src/views/view-fixtures.ts:68-84` |
| [`workspace`](#interface-workspace) | function | ×0 | ×0 | An open workspace refused at its gates, its fields apart from `over`. | `src/views/view-fixtures.ts:460-462` |

<a id="interface-AnswerShapes"></a>

**`AnswerShapes`** · `src/views/view-fixtures.ts:512` · type · ×1 files · ×1 uses

```ts
export type AnswerShapes
```

The shape file `answer-shapes.json`: one shape per action.

<a id="interface-answerSamples"></a>

**`answerSamples`** · `src/views/view-fixtures.ts:497-507` · function · ×1 files · ×1 uses

```ts
export function answerSamples(): AnswerSamples
```

One full answer of each published action, over one fixture brainstorm, plan, waves and workspaces.

<a id="interface-regeneratedShapes"></a>

**`regeneratedShapes`** · `src/views/view-fixtures.ts:543-551` · function · ×1 files · ×1 uses

```ts
export function regeneratedShapes(committed: AnswerShapes, fresh: AnswerShapes): AnswerShapes
```

The shape file after regenerating it from the samples' shapes (contract `answer-version`):
- Same version: the committed paths stay as they are, so a removed or retyped path keeps failing the check; new paths are added
- Raised version, or an action not committed yet: the samples' shape replaces the entry
- Lowered version: refused

<a id="interface-sampleShapes"></a>

**`sampleShapes`** · `src/views/view-fixtures.ts:531-535` · function · ×1 files · ×1 uses

```ts
export function sampleShapes(samples: AnswerSamples): AnswerShapes
```

The shape of each published sample, as JSON carries it; a `workspaces.get` view carries no version of its own.

<a id="interface-AnswerShape"></a>

**`AnswerShape`** · `src/views/view-fixtures.ts:510` · type · ×0 files · ×0 uses

```ts
export type AnswerShape
```

An answer's shape: its version and each key path (`waves[].tasks[].key`) to the JSON types seen there, sorted and joined by `|`.

<a id="interface-EMPTY_TABLE"></a>

**`EMPTY_TABLE`** · `src/views/view-fixtures.ts:25` · constant · ×0 files · ×0 uses

```ts
export const EMPTY_TABLE: WaveTable
```

A kept wave's table without agents, for fixtures whose readers ignore it.

<a id="interface-FINDINGS"></a>

**`FINDINGS`** · `src/views/view-fixtures.ts:185-188` · constant · ×0 files · ×0 uses

```ts
export const FINDINGS: WaveView["reviews"][number]["findings"]
```

<a id="interface-NOW"></a>

**`NOW`** · `src/views/view-fixtures.ts:215` · constant · ×0 files · ×0 uses

```ts
export const NOW
```

<a id="interface-PLAN"></a>

**`PLAN`** · `src/views/view-fixtures.ts:214` · constant · ×0 files · ×0 uses

```ts
export const PLAN
```

<a id="interface-SESSION"></a>

**`SESSION`** · `src/views/view-fixtures.ts:23` · constant · ×0 files · ×0 uses

```ts
export const SESSION
```

<a id="interface-TASK_ID"></a>

**`TASK_ID`** · `src/views/view-fixtures.ts:21` · constant · ×0 files · ×0 uses

```ts
export const TASK_ID
```

<a id="interface-WAVE_ID"></a>

**`WAVE_ID`** · `src/views/view-fixtures.ts:22` · constant · ×0 files · ×0 uses

```ts
export const WAVE_ID
```

<a id="interface-agent"></a>

**`agent`** · `src/views/view-fixtures.ts:217-238` · function · ×0 files · ×0 uses

```ts
export function agent(over: Partial<AgentRow> & Pick<AgentRow, "id" | "type">): AgentRow
```

<a id="interface-answerPaths"></a>

**`answerPaths`** · `src/views/view-fixtures.ts:519-528` · function · ×0 files · ×0 uses

```ts
export function answerPaths(answer: unknown): Record<string, string>
```

Every key path of a JSON answer to its types; the elements of an array merge into one shape under `[]`.

<a id="interface-planView"></a>

**`planView`** · `src/views/view-fixtures.ts:263-274` · function · ×0 files · ×0 uses

```ts
export function planView(over: Partial<PlanView> = {}): PlanView
```

A plan whose architect's one turn ended done; `usage` holds the architect's cost.

<a id="interface-proof"></a>

**`proof`** · `src/views/view-fixtures.ts:192-212` · function · ×0 files · ×0 uses

```ts
export function proof(over: Partial<ProofView> = {}): ProofView
```

<a id="interface-review"></a>

**`review`** · `src/views/view-fixtures.ts:173-183` · constant · ×0 files · ×0 uses

```ts
export const review
```

<a id="interface-task"></a>

**`task`** · `src/views/view-fixtures.ts:27-65` · function · ×0 files · ×0 uses

```ts
export function task(over: Partial<TaskView> = {}): TaskView
```

<a id="interface-wave"></a>

**`wave`** · `src/views/view-fixtures.ts:86-125` · function · ×0 files · ×0 uses

```ts
export function wave(over: Partial<WaveView> = {}): WaveView
```

<a id="interface-waveFold"></a>

**`waveFold`** · `src/views/view-fixtures.ts:130-171` · function · ×0 files · ×0 uses

```ts
export function waveFold(over: Partial<EndedFold> = {}): EndedFold
```

An ended wave as its fold keeps it: merged at `spent.since`, with its kept record of one done task and its coder.

<a id="interface-waveLook"></a>

**`waveLook`** · `src/views/view-fixtures.ts:241-260` · function · ×0 files · ×0 uses

```ts
export function waveLook(over: Partial<TreeWave> = {}): TreeWave
```

A wave's look as the tree reads it: the default wave with an agent of each type (orchestrator, reviewer, a coder per started task, a scout).

<a id="interface-waveTask"></a>

**`waveTask`** · `src/views/view-fixtures.ts:68-84` · constant · ×0 files · ×0 uses

```ts
export const waveTask
```

<a id="interface-workspace"></a>

**`workspace`** · `src/views/view-fixtures.ts:460-462` · function · ×0 files · ×0 uses

```ts
export function workspace(over: Partial<WorkspaceView> = {}): WorkspaceView
```

An open workspace refused at its gates, its fields apart from `over`.
