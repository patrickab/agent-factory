/**
 * `waves.message`: a message to a wave's orchestrator (`messageOrchestrator`), one `message` event on its log.
 * - Pokes a building or orchestrating wave so its orchestrator's turn comes at once (an orchestrating one waiting on
 *   its question takes it then); any other reads it at the start of its next turn
 * - Answers the orchestrator's open question it answers, read from the log under its lock
 * - Answering it records the orchestrator's `answer_wait` span (contract run-facts) from the question's event on
 */
import type { WaveView } from "../answers.ts";
import type { RunnerEnv } from "../task/launch.ts";
import { FactoryError, nonEmpty } from "../base/util.ts";
import { recordRunFact } from "../base/run-facts.ts";
import { openOrchestratorQuestionIndex, waveFinal } from "./wave-record.ts";
import { appendWaveEvents, findWave, pokeWave, readWave } from "./wave-store.ts";
import { lookWave } from "./wave-views.ts";

type OpenQuestion = { text: string; at: string };

/** The orchestrator's open question in `events`, null when none is open. */
function openQuestion(events: readonly { kind: string }[]): OpenQuestion | null {
  const index = openOrchestratorQuestionIndex(events);
  // SAFETY: the index names an orchestrator `question` event, which carries its text and time.
  return index === -1 ? null : (events[index] as unknown as OpenQuestion);
}

export async function messageOrchestrator(waveId: string, message: string, env: RunnerEnv | undefined): Promise<{ wave: WaveView; question: string | null }> {
  const text = nonEmpty(message);
  if (text === undefined) throw new FactoryError("invalid", "waves.message: text must not be empty");
  const id = (await findWave(waveId)).declaration.id;
  let question: OpenQuestion | null = null;
  let isPoked = false;
  await appendWaveEvents(id, async (fold) => {
    if (fold.goal === undefined) throw new FactoryError("refused", `wave ${id.slice(0, 8)} was declared with tasks: it has no orchestrator`);
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${id.slice(0, 8)} is ${fold.stage}: its orchestrator takes no more turns`);
    // The chooser's fold carries no events: read the log (under the lock) for the open question.
    question = openQuestion((await readWave(id)).events);
    isPoked = fold.stage === "building" || fold.stage === "orchestrating";
    return [{ kind: "message", text }];
  });
  const answered = question as OpenQuestion | null;
  if (answered !== null) await recordRunFact({ fact: "span", wave: id, kind: "answer_wait", agent: `orchestrator:${id}`, startedAt: answered.at, endedAt: new Date().toISOString() });
  if (isPoked) await pokeWave(id, env).catch(() => undefined);
  return { wave: (await lookWave(id)).view, question: answered?.text ?? null };
}
