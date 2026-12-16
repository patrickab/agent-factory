# `src/notify/decisions.ts`

Reads which notice key a supervisor action answers, and keeps the per-session decisions log.

A decision is a supervisor action that settles an open attention notice. This module computes the answered key from state at call time for tasks (`taskCause`), waves (`waveCause`), orchestrator questions and contracts, using the same key functions as notify.ts, and persists decisions as an append-only memory-store Log at `<factoryHome>/decisions/<origin>.jsonl` (card per entry).

Consumes:
- notify.ts waveNotice, taskNotice, orchestratorQuestionKey
- wave/wave-views, wave-store, wave-task-steps, task-views
- memory-store Log/record
- settings.ts factoryHome

Provides:
- Cause, DecisionEntry
- taskCause, waveCause, orchestratorQuestionCause, contractCause
- decisionsPath, appendDecision, readDecisions

Invariants:
- An answer names exactly the notice it settles: keys come from notify.ts functions
- A task of a wave that is not building answers its wave's notice
- Only attention-tone notices count as open
- decisionsPath rejects empty, `.` and `..` origins and URI-encodes the origin

## Directory

- [`src/notify/`](../notify.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/card.ts`](../base/card.ts.md)
- [`src/base/settings.ts`](../base/settings.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/notify/notify.ts`](notify.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/wave/wave-record.ts`](../wave/wave-record.ts.md)
- [`src/wave/wave-store.ts`](../wave/wave-store.ts.md)
- [`src/wave/wave-task-steps.ts`](../wave/wave-task-steps.ts.md)
- [`src/wave/wave-views.ts`](../wave/wave-views.ts.md)

## Imported by

- [`src/actions/action.ts`](../actions/action.ts.md)
- [`src/actions/actions-contracts.ts`](../actions/actions-contracts.ts.md)
- [`src/actions/actions-decisions.ts`](../actions/actions-decisions.ts.md)
- [`src/actions/actions-tasks.ts`](../actions/actions-tasks.ts.md)
- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)
- [`src/actions/factory-tool.ts`](../actions/factory-tool.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`Cause`](#interface-Cause) | type | ×2 | ×4 | What a decision answers: the notice key it settles, absent when it settles nothing open. | `src/notify/decisions.ts:23` |
| [`waveCause`](#interface-waveCause) | function | ×2 | ×5 | The cause of an action on wave `id`. `stages`: only a wave in one of them is settled (null: not a decision). | `src/notify/decisions.ts:61-66` |
| [`appendDecision`](#interface-appendDecision) | function | ×1 | ×1 |  | `src/notify/decisions.ts:97-99` |
| [`contractCause`](#interface-contractCause) | function | ×1 | ×1 | The latest rejection or block among the waves of `plan` that list the contract `name`. | `src/notify/decisions.ts:75-86` |
| [`orchestratorQuestionCause`](#interface-orchestratorQuestionCause) | function | ×1 | ×1 | The cause of `waves.message` on wave `id`: the orchestrator's open question. | `src/notify/decisions.ts:69-72` |
| [`readDecisions`](#interface-readDecisions) | function | ×1 | ×1 | The decisions of `origin` in the order they were taken; none without a log. | `src/notify/decisions.ts:102-105` |
| [`taskCause`](#interface-taskCause) | function | ×1 | ×4 | The cause of an action on task `id`. `asked`: only a task in `waiting_answer` or `blocked` is settled (null: not a… | `src/notify/decisions.ts:52-58` |
| [`DecisionEntry`](#interface-DecisionEntry) | type | ×0 | ×0 | One decision of a session, as `decisions.list` answers it. | `src/notify/decisions.ts:26` |
| [`decisionsPath`](#interface-decisionsPath) | function | ×0 | ×0 |  | `src/notify/decisions.ts:88-91` |

<a id="interface-Cause"></a>

**`Cause`** · `src/notify/decisions.ts:23` · type · ×2 files · ×4 uses

```ts
export type Cause
```

What a decision answers: the notice key it settles, absent when it settles nothing open.

<a id="interface-waveCause"></a>

**`waveCause`** · `src/notify/decisions.ts:61-66` · function · ×2 files · ×5 uses

```ts
export async function waveCause(id: string, stages?: readonly WaveStage[]): Promise<Cause | null>
```

The cause of an action on wave `id`. `stages`: only a wave in one of them is settled (null: not a decision).

<a id="interface-appendDecision"></a>

**`appendDecision`** · `src/notify/decisions.ts:97-99` · function · ×1 files · ×1 uses

```ts
export async function appendDecision(origin: string, card: FactoryCard): Promise<void>
```

<a id="interface-contractCause"></a>

**`contractCause`** · `src/notify/decisions.ts:75-86` · function · ×1 files · ×1 uses

```ts
export async function contractCause(plan: string, name: string): Promise<Cause>
```

The latest rejection or block among the waves of `plan` that list the contract `name`.

<a id="interface-orchestratorQuestionCause"></a>

**`orchestratorQuestionCause`** · `src/notify/decisions.ts:69-72` · function · ×1 files · ×1 uses

```ts
export async function orchestratorQuestionCause(id: string): Promise<Cause>
```

The cause of `waves.message` on wave `id`: the orchestrator's open question.

<a id="interface-readDecisions"></a>

**`readDecisions`** · `src/notify/decisions.ts:102-105` · function · ×1 files · ×1 uses

```ts
export async function readDecisions(origin: string): Promise<DecisionEntry[]>
```

The decisions of `origin` in the order they were taken; none without a log.

<a id="interface-taskCause"></a>

**`taskCause`** · `src/notify/decisions.ts:52-58` · function · ×1 files · ×4 uses

```ts
export async function taskCause(id: string, asked = false): Promise<Cause | null>
```

The cause of an action on task `id`. `asked`: only a task in `waiting_answer` or `blocked` is settled (null: not a
decision). A wave's pending task (no record yet) answers its wave's notice.

<a id="interface-DecisionEntry"></a>

**`DecisionEntry`** · `src/notify/decisions.ts:26` · type · ×0 files · ×0 uses

```ts
export type DecisionEntry
```

One decision of a session, as `decisions.list` answers it.

<a id="interface-decisionsPath"></a>

**`decisionsPath`** · `src/notify/decisions.ts:88-91` · function · ×0 files · ×0 uses

```ts
export function decisionsPath(origin: string): string
```
