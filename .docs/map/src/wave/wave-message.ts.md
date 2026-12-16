# `src/wave/wave-message.ts`

waves.message: a supervisor message to a wave's orchestrator, one `message` event, poking a live wave.

`messageOrchestrator` appends a `message` event under the log lock after refusing a wave with no orchestrator or a final one; reads the open orchestrator question from the log (the chooser's fold carries no events) and returns its text. Answering an open question records the orchestrator's `answer_wait` span. Pokes a building or orchestrating wave so the orchestrator's turn runs at once.

Consumes:
- wave-record openOrchestratorQuestionIndex, waveFinal
- wave-store appendWaveEvents/pokeWave/readWave/findWave
- wave-views lookWave
- base/run-facts recordRunFact

Provides:
- messageOrchestrator → {wave, question}

Invariants:
- Empty text is `invalid`; a wave declared with tasks (no goal) or a final wave refuses
- A failed poke is ignored: the message waits in the log for the next turn
- An answered open question records one `answer_wait` span for `orchestrator:<wave>` from the question note's `at` to the message's append

## Directory

- [`src/wave/`](../wave.md)

## Imports

- [`src/answers.ts`](../answers.ts.md)
- [`src/base/run-facts.ts`](../base/run-facts.ts.md)
- [`src/base/util.ts`](../base/util.ts.md)
- [`src/task/launch.ts`](../task/launch.ts.md)
- [`src/wave/wave-record.ts`](wave-record.ts.md)
- [`src/wave/wave-store.ts`](wave-store.ts.md)
- [`src/wave/wave-views.ts`](wave-views.ts.md)

## Imported by

- [`src/actions/actions-waves.ts`](../actions/actions-waves.ts.md)

## Interfaces

| Name | Kind | Imported by (files) | Uses | Description | Location |
| --- | --- | --- | --- | --- | --- |
| [`messageOrchestrator`](#interface-messageOrchestrator) | function | ×1 | ×1 |  | `src/wave/wave-message.ts:25-43` |

<a id="interface-messageOrchestrator"></a>

**`messageOrchestrator`** · `src/wave/wave-message.ts:25-43` · function · ×1 files · ×1 uses

```ts
export async function messageOrchestrator(waveId: string, message: string, env: RunnerEnv | undefined): Promise<{ wave: WaveView; question: string | null }>
```
