# `src/wave/orchestrator-session.ts`

Reads a wave's orchestrator session for looks: turns, calls, usage, running turn subject, answered coder questions.

Read-side only. `readWaveOrchestrator` finds the orchestrator's latest session from the wave's agent records, reads its entries through agentSessionEntries (Pi file or thread transcript), splits them into turns (one per user message), and derives the running turn's subject from the latest `orchestrator_launch` while the turn lock is held, plus the coder questions its turns answered (matched to turns via `orchestratorTurnAt`).

Consumes:
- orchestrator.ts orchestratorHome and ORCHESTRATOR_TURN_LOCK
- agents/agent-runs agentSessions, agents/thread-transcript agentSessionEntries, agents/metrics callUsage
- task/task-views sessionSummary
- wave-record orchestratorTurnAt and events

Provides:
- readWaveOrchestrator, WaveOrchestrator type
- isWavesAddCall (orchestrator's factory call adding tasks)
- turnsTime

Invariants:
- The running turn is the latest launch's while the turn lock is held, even before its prompt reaches the session
- Null before the orchestrator's session has any entry

Facts:
- Read by wave-views.ts, the orchestrator views of waves.list and the plan report

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/agents/agent-runs.ts`](../agents/agent-runs.ts.md)
- [`src/agents/metrics.ts`](../agents/metrics.ts.md)
- [`src/agents/thread-transcript.ts`](../agents/thread-transcript.ts.md)
- [`src/answers.ts`](../answers.ts.md)
- [`src/base/lock.ts`](../base/lock.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/state.ts`](../task/state.ts.md)
- [`src/task/task-views.ts`](../task/task-views.ts.md)
- [`src/wave/orchestrator.ts`](orchestrator.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)

## Imported by

- [`src/stats/plan-report.ts`](../stats/plan-report.ts.md)
- [`src/views/wave-answers.ts`](../views/wave-answers.ts.md)
- [`src/wave/role-figures.ts`](role-figures.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`WaveOrchestrator`](#interface-WaveOrchestrator) | type | ×3 | ×6 | A wave's orchestrator session as read once per look: its turns, its summary, its running turn's subject, the questions… | `src/wave/orchestrator-session.ts:55` |
| [`isWavesAddCall`](#interface-isWavesAddCall) | constant | ×3 | ×3 | An orchestrator's `factory` call adding tasks to its wave (`waves.add`). | `src/wave/orchestrator-session.ts:24` |
| [`turnsTime`](#interface-turnsTime) | function | ×2 | ×2 |  | `src/wave/orchestrator-session.ts:75-77` |
| [`readWaveOrchestrator`](#interface-readWaveOrchestrator) | function | ×1 | ×1 | The orchestrator of `wave`, null before its first turn; `events`: the wave's log, `waveRecords`: its agent records. | `src/wave/orchestrator-session.ts:58-73` |

<a id="interface-WaveOrchestrator"></a>

**`WaveOrchestrator`** · `src/wave/orchestrator-session.ts:55` · type · ×3 files · ×6 uses

```ts
export type WaveOrchestrator
```

A wave's orchestrator session as read once per look: its turns, its summary, its running turn's subject, the questions its
turns answered, its last recorded launch. Subjects come from the turns recorded by the wave's launches.

<a id="interface-isWavesAddCall"></a>

**`isWavesAddCall`** · `src/wave/orchestrator-session.ts:24` · constant · ×3 files · ×3 uses

```ts
export const isWavesAddCall
```

An orchestrator's `factory` call adding tasks to its wave (`waves.add`).

<a id="interface-turnsTime"></a>

**`turnsTime`** · `src/wave/orchestrator-session.ts:75-77` · function · ×2 files · ×2 uses

```ts
export function turnsTime(turns: SessionTurn[]): number
```

<a id="interface-readWaveOrchestrator"></a>

**`readWaveOrchestrator`** · `src/wave/orchestrator-session.ts:58-73` · function · ×1 files · ×1 uses

```ts
export async function readWaveOrchestrator(wave: WaveDeclaration, events: WaveEvent[], waveRecords: readonly AgentRecord[]): Promise<WaveOrchestrator | null>
```

The orchestrator of `wave`, null before its first turn; `events`: the wave's log, `waveRecords`: its agent records.
