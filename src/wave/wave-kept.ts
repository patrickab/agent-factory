/**
 * The kept record of a final wave: its runs and its tasks' facts as its look computed them and its table (`keptOf`, the
 * one builder), recorded once as a `kept` event (`recordWaveKept`) so a reader outside the listing needs its fold alone.
 * - Its and its tasks' scouts still running are cancelled before the record: no run writes after it
 * - Recorded by the wave runner at a final stage (`wave-process.ts`); computed for a final wave without one by the tree's
 *   input (`views/tree-input.ts`)
 */
import type { AgentRun } from "../answers.ts";
import { FactoryError } from "../base/util.ts";
import { cancelScouts } from "../agents/scouts.ts";
import type { Kept } from "../agents/metrics.ts";
import { appendWaveEvent, readWave } from "./wave-store.ts";
import { lookWave, type WaveLook } from "./wave-views.ts";
import { computeWaveTable } from "./wave-table.ts";

/** The kept record of a final wave from its look: its runs and its tasks' facts, exactly what the look computed, and its table. */
export async function keptOf(look: WaveLook): Promise<Kept> {
  const { view, runs, began, ended } = look;
  if (ended === null) throw new FactoryError("refused", `wave ${view.id} has no kept record before its final stage, it is ${view.stage}`);
  const tasks = view.tasks.map(({ key, id, role, state, time }) => ({ key, id, role, state, time }));
  return { runs: runs.map(agentRun), tasks, began: began ?? view.createdAt, ended, table: await computeWaveTable(look) };
}

/** A run without the view fields of its row. */
function agentRun({ id, type, origin, plan, wave, task, started, time, usage, firstTurn, active }: AgentRun): AgentRun {
  return { id, type, origin, plan, wave, task, started, time, usage, firstTurn, active };
}

/** Records the final wave `id`'s kept record (a `kept` event), its and its tasks' running scouts cancelled first. */
export async function recordWaveKept(id: string): Promise<void> {
  const { fold } = await readWave(id);
  await cancelScouts({ kind: "wave", id });
  for (const task of fold.tasks) if (task.started) await cancelScouts({ kind: "task", id: task.id });
  await appendWaveEvent(id, { kind: "kept", ...(await keptOf(await lookWave(id))) });
}
