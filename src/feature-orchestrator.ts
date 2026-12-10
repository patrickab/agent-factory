/**
 * `waves.message`: the supervisor's word to a wave's orchestrator, read at the start of its next turn on the wave.
 * A building or orchestrating wave is poked so the turn comes at once (an orchestrating one waiting on its question
 * takes it then); a wave past building answers with a notice (`notify.ts`).
 */
import { decision, waveCard } from "./cards.ts";
import { nonEmpty, type CallContext } from "./core-shared.ts";
import { findWave } from "./core-waves.ts";
import { lookWave } from "./wave-views.ts";
import { orchestratorQuestionCause } from "./decisions.ts";
import { feature, spec, WAVE_ID } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { pokeWave } from "./wave-poke.ts";
import type { WaveView } from "./answers.ts";
import { appendWaveEvents, openOrchestratorQuestionIndex, readWave, waveFinal } from "./waves.ts";
import { FactoryError } from "./util.ts";

type MessageResult = { wave: WaveView; question: string | null };

/** The text of the orchestrator's open question in `events`, null when none is open. */
function openQuestion(events: readonly { kind: string }[]): string | null {
  const index = openOrchestratorQuestionIndex(events);
  return index === -1 ? null : (events[index] as unknown as { text: string }).text;
}

async function message(params: Record<string, unknown>, context: CallContext): Promise<MessageResult> {
  const text = nonEmpty(params.text);
  if (text === undefined) throw new FactoryError("invalid", "waves.message: text must not be empty");
  const id = (await findWave(params.id)).declaration.id;
  let question: string | null = null;
  let isPoked = false;
  await appendWaveEvents(id, async (fold) => {
    if (fold.goal === undefined) throw new FactoryError("refused", `wave ${id.slice(0, 8)} was declared with tasks: it has no orchestrator`);
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${id.slice(0, 8)} is ${fold.stage}: its orchestrator takes no more turns`);
    // The chooser's fold carries no events: read the log (under the lock) for the open question.
    question = openQuestion((await readWave(id)).events);
    isPoked = fold.stage === "building" || fold.stage === "orchestrating";
    return [{ kind: "message", text }];
  });
  if (isPoked) await pokeWave(id, context.env).catch(() => undefined);
  return { wave: (await lookWave(id)).view, question };
}

export const ORCHESTRATOR = feature({
  name: "orchestrator",
  actions: {
    "waves.message": spec(
      { summary: "Send a message to a wave's orchestrator: an answer to its question, or unasked", help: "- A building or orchestrating wave's orchestrator takes a turn for it at once (an orchestrating wave without a task waits for this answer); any other reads it at the start of its next turn; a wave that reviews, merges or waits for approval answers with a notice instead\n- A requirement that changes what the wave builds is waves.update with goal\n- Answers `{wave, question}`: question is the orchestrator's open question it answers, null when none was open\n- Refused: empty text; a wave declared with tasks (no orchestrator); a merged or cancelled wave" },
      {
        id: WAVE_ID,
        text: { type: "string", description: "The message" },
      },
      ["id", "text"],
      true,
      (params, result: MessageResult) =>
        decision(waveCard(result.wave, ""), `message to the orchestrator of wave ${result.wave.tag}`, typeof params.text === "string" ? params.text : undefined, [
          { label: "read", text: "building, orchestrating: a turn at once; reviewing, merging: a notice; else the orchestrator's next turn" },
        ]),
      (params) => orchestratorQuestionCause(params.id),
    ),
  },
  get handlers(): Handlers {
    return { "waves.message": message };
  },
});
