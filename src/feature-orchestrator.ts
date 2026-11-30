/**
 * `waves.message`: the supervisor's word to a wave's orchestrator, read at the start of its next turn on the wave.
 * A building wave is poked so the turn comes at once; a wave past building answers with a notice (`notify.ts`).
 */
import { decision, waveCard } from "./cards.ts";
import { nonEmpty, type CallContext } from "./core-shared.ts";
import { findWave } from "./core-waves.ts";
import { lookWave } from "./wave-views.ts";
import { orchestratorQuestionCause } from "./decisions.ts";
import { feature, spec, WAVE_ID } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { openOrchestratorQuestionIndex } from "./notify.ts";
import { pokeWave } from "./wave-poke.ts";
import { appendWaveEvents, readWave, waveFinal, type WaveView } from "./waves.ts";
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
  let isBuilding = false;
  await appendWaveEvents(id, async (fold) => {
    if (fold.goal === undefined) throw new FactoryError("refused", `wave ${id.slice(0, 8)} was declared with tasks: it has no orchestrator`);
    if (waveFinal(fold.stage)) throw new FactoryError("refused", `wave ${id.slice(0, 8)} is ${fold.stage}: its orchestrator takes no more turns`);
    // The chooser's fold carries no events: read the log (under the lock) for the open question.
    question = openQuestion((await readWave(id)).events);
    isBuilding = fold.stage === "building";
    return [{ kind: "message", text }];
  });
  if (isBuilding) await pokeWave(id, context.env).catch(() => undefined);
  return { wave: (await lookWave(id)).view, question };
}

export const ORCHESTRATOR = feature({
  name: "orchestrator",
  actions: {
    "waves.message": spec(
      "Send a message to the orchestrator of a wave declared with a goal: an answer to its question, or unasked. A building wave's orchestrator takes a turn for it at once, any other reads it at the start of its next turn; a wave that reviews, merges or waits for approval answers with a notice instead. A requirement that changes what the wave builds is waves.update with goal. Refused for a wave declared with tasks and for a merged or cancelled wave. Answers {wave, question}: question is the orchestrator's question it answers, null when none was open",
      {
        id: WAVE_ID,
        text: { type: "string", description: "The message to the orchestrator" },
      },
      ["id", "text"],
      true,
      (params, result: MessageResult) =>
        decision(waveCard(result.wave, ""), `message to the orchestrator of wave ${result.wave.tag}`, typeof params.text === "string" ? params.text : undefined, [
          { label: "read", text: "building: a turn at once; reviewing, merging, waiting_approve: a notice; else the orchestrator's next turn" },
        ]),
      (params) => orchestratorQuestionCause(params.id),
    ),
  },
  get handlers(): Handlers {
    return { "waves.message": message };
  },
  toolBlurb: '"waves.message" answers or tells the orchestrator of a wave.',
});
