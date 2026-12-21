/**
 * `waves.retry`: a blocked or interrupted wave run again (`retryWave`), with its interrupted tasks.
 * - The tip it works from comes from the caller's `RetryBase`: a plan's wave syncs its central branch first, a step of
 *   plan/, which lies above wave (`waveRetryBase` in `plan-store.ts`). A conflict blocks the wave and ends the retry
 * - A stage change is a compare-and-append on the log (`wave-store.ts`), then a poke
 * - Automatic retry (`retryOnGreenTarget`, from the wave's runner): a wave blocked by gates is retried once per target
 *   tip whose first passing gate proof ended after the block; a wave whose own work fails blocks again after that proof,
 *   so it waits for the next tip. No diagnosis of whose failure it was
 */
import type { WaveDeclaration, WaveStage, WaveView } from "../answers.ts";
import type { RunnerEnv } from "../task/launch.ts";
import { tasksById, type TaskRecord } from "../task/tasks.ts";
import { errorText, FactoryError, oneLine, short } from "../base/util.ts";
import { isBlockedByGates, waveFinal, type NewWaveEvent, type WaveFold } from "./wave-record.ts";
import { appendWaveEvents, findWave, noteToSupervisor, pokeWaveRunner } from "./wave-store.ts";
import { reproveWave } from "./wave-proof-gate.ts";
import { proofsOfCommit, type ProofView } from "./gates-prove.ts";
import { git } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import { retryRestingTask } from "./wave-task-steps.ts";
import { lookWave, waveTaskViews } from "./wave-views.ts";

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
  // Its tasks a dead runner left running (`interrupted`) run again through `tasks.retry`'s internals; a refusal is
  // named in the answer and keeps no other from its retry.
  const records = await tasksById();
  const { views } = await waveTaskViews(file.fold, { records });
  const outcomes = await Promise.all(
    [...views.values()]
      .filter((task) => task.interrupted)
      .map(async (task) => {
        try {
          const record = records.get(task.id) as TaskRecord;
          await retryRestingTask(record, env);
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

/** Whether a wave blocked by gates gets its one automatic retry on a tip: the tip's first passing proof ended after the block. */
export function isRetryDue(fold: Pick<WaveFold, "stage" | "reason" | "spent">, tipProofs: readonly Pick<ProofView, "state" | "endedAt">[]): boolean {
  if (!isBlockedByGates(fold)) return false;
  const passedAt = tipProofs.flatMap((proof) => (proof.state === "passed" || proof.state === "flaky") && proof.endedAt !== null ? [proof.endedAt] : []);
  const firstPassedAt = passedAt.sort().at(0);
  return firstPassedAt !== undefined && firstPassedAt > fold.spent.since;
}

/**
 * Retries a wave blocked by gates through `retryWave` when the tip of one of `branches` (the branches it descends from)
 * is due (`isRetryDue`); a retry that did not end blocked again notes it to the supervisor. Resolves whether it retried.
 */
export async function retryOnGreenTarget(fold: WaveFold, branches: readonly string[], env: RunnerEnv, retryBase: RetryBase): Promise<boolean> {
  if (!isBlockedByGates(fold)) return false;
  for (const branch of branches) {
    const tip = await git(runCommand, fold.repo, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]);
    if (!isRetryDue(fold, await proofsOfCommit(fold.repo, tip))) continue;
    const { wave } = await retryWave(fold.id, env, retryBase);
    if (wave.stage !== "blocked") await noteToSupervisor(fold.id, `${branch} at ${short(tip)} passed its gate proof: retried`, null, "retry");
    return true;
  }
  return false;
}
