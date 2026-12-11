/**
 * `waves.retry`: a blocked or interrupted wave run again (`retryWave`), with its interrupted tasks and those waiting
 * on a red base.
 * - The tip it works from comes from the caller's `RetryBase`: a plan's wave syncs its central branch first, a step of
 *   plan/, which lies above wave (`waveRetryBase` in `plan-store.ts`). A conflict blocks the wave and ends the retry
 * - A stage change is a compare-and-append on the log (`wave-store.ts`), then a poke
 */
import type { WaveDeclaration, WaveStage, WaveView } from "../answers.ts";
import type { RunnerEnv } from "../task/launch.ts";
import { tasksById, type TaskRecord } from "../task/tasks.ts";
import { errorText, FactoryError, oneLine, short } from "../base/util.ts";
import { waveFinal, type NewWaveEvent } from "./wave-record.ts";
import { appendWaveEvents, findWave, pokeWaveRunner } from "./wave-store.ts";
import { reproveWave } from "./wave-proof-gate.ts";
import { approveRestingTask, retryRestingTask } from "./wave-task-steps.ts";
import { isRedOnBase, lookWave, waveTaskViews } from "./wave-views.ts";

/** The tip of the wave's target a retry works from; `conflict` when syncing a plan's central branch conflicts. */
export type RetryBase = (declaration: WaveDeclaration) => Promise<{ commit: string; conflict: string | null }>;

type RetryResult = { wave: WaveView; commit: string; retried: string[]; refused: { id: string; why: string }[] };

/** The wave's stage, `interrupted (<stage> ...)` when no runner drives it. */
function waveStageText(view: WaveView): string {
  return view.interrupted ? `interrupted (${view.stage}, no runner)` : view.stage;
}

/** Appends `ahead` and the stage `to` when the wave is at `from` (compare-and-append), else `refused` naming `what`. */
async function moveWave(id: string, from: WaveStage, to: WaveStage, what: string, ahead: NewWaveEvent[] = []): Promise<void> {
  await appendWaveEvents(id, (fold) => {
    if (fold.stage !== from) throw new FactoryError("refused", `wave ${short(id)} is ${fold.stage}, ${what}`);
    return [...ahead, { kind: "stage", stage: to, reason: null }];
  });
}

export async function retryWave(waveId: string, env: RunnerEnv | undefined, retryBase: RetryBase): Promise<RetryResult> {
  const file = await findWave(waveId);
  const { view } = await lookWave(file.declaration.id);
  const { id } = view;
  if (!view.actions.includes("waves.retry")) throw new FactoryError("refused", `wave ${short(id)} is ${waveStageText(view)}, retry needs blocked (not rejected: rule on it with waves.add or a ruling) or interrupted`);
  const { commit, conflict } = await retryBase(file.declaration);
  if (conflict !== null) {
    const detail = `${conflict}; waves.retry tries again after that merge`;
    await appendWaveEvents(id, (fold) => (waveFinal(fold.stage) ? null : [{ kind: "stage", stage: "blocked", reason: "conflict", detail }]));
    return { wave: (await lookWave(id)).view, commit, retried: [], refused: [] };
  }
  // Blocked with tasks not started or not finished (a launch failed): build again, the runner starts them. Blocked
  // otherwise: review and merge again from the rebase. Interrupted: the runner resumes the stage the log holds.
  if (view.stage === "blocked") {
    // Blocked at its start: queued again, it starts once its branch can.
    const unfinished = view.tasks.some((task) => task.state !== "done" && task.state !== "cancelled");
    let to: WaveStage = unfinished || view.stackedOn.length > 0 ? "building" : "reviewing";
    // An orchestrator that ended without orchestration or without a task: its turn runs again.
    if (file.fold.goal !== undefined && file.fold.orchestration === null) to = "orchestrating";
    if (!file.fold.started) to = "queued";
    // Blocked by a failed gate proof: the target's tip is proven again.
    const reproved = await reproveWave(file.fold, env ?? process.env);
    await moveWave(id, "blocked", to, "retry needs blocked or interrupted", reproved === null ? [] : [reproved]);
  }
  // Its tasks a dead runner left running (`interrupted`) run again through `tasks.retry`'s internals, those waiting
  // on a red base (`BASE_RED`) merge again through `tasks.approve`'s; a refusal is named in the answer and keeps no
  // other from its retry.
  const records = await tasksById();
  const { views } = await waveTaskViews(file.fold, { records });
  const outcomes = await Promise.all(
    [...views.values()]
      .filter((task) => task.interrupted || isRedOnBase(task))
      .map(async (task) => {
        try {
          const record = records.get(task.id) as TaskRecord;
          await (task.interrupted ? retryRestingTask(record, env) : approveRestingTask(record, env));
          return { id: task.id, why: null };
        } catch (error) {
          return { id: task.id, why: oneLine(errorText(error)) };
        }
      }),
  );
  const retried = outcomes.filter((outcome) => outcome.why === null).map((outcome) => outcome.id);
  const refused = outcomes.flatMap((outcome) => (outcome.why === null ? [] : [{ id: outcome.id, why: outcome.why }]));
  await pokeWaveRunner(id, env);
  return { wave: (await lookWave(id)).view, commit, retried, refused };
}
