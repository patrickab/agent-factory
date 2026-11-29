/** `waves.message`: the supervisor's word to a wave's advisor, read at the start of its next turn on the wave. */
import { decision, waveCard } from "./cards.ts";
import { nonEmpty } from "./core-shared.ts";
import { findWave, lookWave } from "./core-waves.ts";
import { advisorQuestionCause } from "./decisions.ts";
import { feature, spec, WAVE_ID } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { openAdvisorQuestionIndex } from "./notify.ts";
import { appendWaveEvents, readWave, waveFinal, type WaveView } from "./waves.ts";
import { FactoryError } from "./util.ts";

type MessageResult = { wave: WaveView; question: string | null };

/** The text of the advisor's open question in `events`, null when none is open. */
function openQuestion(events: readonly { kind: string }[]): string | null {
  const index = openAdvisorQuestionIndex(events);
  return index === -1 ? null : (events[index] as unknown as { text: string }).text;
}

async function message(params: Record<string, unknown>): Promise<MessageResult> {
  const text = nonEmpty(params.text);
  if (text === undefined) throw new FactoryError("invalid", "waves.message: text must not be empty");
  const id = (await findWave(params.id)).declaration.id;
  let question: string | null = null;
  await appendWaveEvents(id, async (fold) => {
    if (fold.goal === undefined) throw new FactoryError("refused", `wave ${id.slice(0, 8)} was declared with tasks: it has no advisor`);
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${id.slice(0, 8)} is ${fold.stage}: its advisor takes no more turns`);
    // The chooser's fold carries no events: read the log (under the lock) for the open question.
    question = openQuestion((await readWave(id)).events);
    return [{ kind: "message", text }];
  });
  return { wave: (await lookWave(id)).view, question };
}

export const ADVISOR = feature({
  name: "advisor",
  actions: {
    "waves.message": spec(
      "Send a message to the advisor of a wave declared with a goal: an answer to its question, or unasked. The advisor reads it at the start of its next turn on the wave; the message starts no turn. A requirement that changes what the wave builds is waves.update with goal. Refused for a wave declared with tasks and for a merged or cancelled wave. Answers {wave, question}: question is the advisor's question it answers, null when none was open",
      {
        id: WAVE_ID,
        text: { type: "string", description: "The message to the advisor" },
      },
      ["id", "text"],
      true,
      (params, result: MessageResult) =>
        decision(waveCard(result.wave, ""), `message to the advisor of wave ${result.wave.tag}`, typeof params.text === "string" ? params.text : undefined, [
          { label: "read", text: "at the start of the advisor's next turn on the wave" },
        ]),
      (params) => advisorQuestionCause(params.id),
    ),
  },
  get handlers(): Handlers {
    return { "waves.message": message };
  },
  toolBlurb: '"waves.message" answers or tells the advisor of a wave.',
});
