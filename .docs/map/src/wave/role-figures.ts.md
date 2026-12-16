# `src/wave/role-figures.ts`

The role figures of a wave's table (contract agent-table) that come from the wave's records and git, one function per…

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/scouts.ts`](../agents/scouts.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/git.ts`](../base/git.ts.md)
- [`src/base/run.ts`](../base/run.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/wave/orchestrator-session.ts`](orchestrator-session.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)

## Imported by

- [`src/wave/wave-table.ts`](wave-table.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`coderFigures`](#interface-coderFigures) | function | ×1 | ×1 | A coder's (or documenter's) lines changed by its merged commit and its rounds after the first. | `src/wave/role-figures.ts:29-36` |
| [`orchestratorFigures`](#interface-orchestratorFigures) | function | ×1 | ×1 | The orchestrator's tasks cut by its `waves.add` calls, their longest `after` chain and its relay turns by outcome. | `src/wave/role-figures.ts:39-45` |
| [`reviewerFigures`](#interface-reviewerFigures) | function | ×1 | ×1 | The reviewer's findings, verdicts and tokens over the wave's task and wave reviews; `repo` holds their trees. | `src/wave/role-figures.ts:63-74` |
| [`scoutFigures`](#interface-scoutFigures) | function | ×1 | ×1 | A scout's tokens for its one report; null without a report or a known usage. | `src/wave/role-figures.ts:98-101` |

<a id="interface-coderFigures"></a>

**`coderFigures`** · `src/wave/role-figures.ts:29-36` · function · ×1 files · ×1 uses

```ts
export async function coderFigures(task: Pick<TaskView, "repo" | "merged" | "rounds">): Promise<Pick<CoderFigures, "linesChanged" | "rounds">>
```

A coder's (or documenter's) lines changed by its merged commit and its rounds after the first.

<a id="interface-orchestratorFigures"></a>

**`orchestratorFigures`** · `src/wave/role-figures.ts:39-45` · function · ×1 files · ×1 uses

```ts
export function orchestratorFigures(wave: Pick<WaveFile, "fold" | "events">, turns: WaveOrchestrator["turns"]): Pick<OrchestratorFigures, "tasksCut" | "longestChain" | "relays">
```

The orchestrator's tasks cut by its `waves.add` calls, their longest `after` chain and its relay turns by outcome.

<a id="interface-reviewerFigures"></a>

**`reviewerFigures`** · `src/wave/role-figures.ts:63-74` · function · ×1 files · ×1 uses

```ts
export async function reviewerFigures(repo: string, fold: Pick<WaveFold, "reviews" | "taskReviews">): Promise<ReviewerFigures>
```

The reviewer's findings, verdicts and tokens over the wave's task and wave reviews; `repo` holds their trees.

<a id="interface-scoutFigures"></a>

**`scoutFigures`** · `src/wave/role-figures.ts:98-101` · function · ×1 files · ×1 uses

```ts
export function scoutFigures(scout: Pick<ScoutView, "report" | "usage">): ScoutFigures
```

A scout's tokens for its one report; null without a report or a known usage.
