/**
 * The detached process that drives one wave to rest: `bun wave-runner.ts <wave id>`. No Pi session: the pure steps
 * (`git.ts`, `rebaseWorktree`, `mergeTask`, `review-each.ts`, the merge queue) with the runner's own `Exec`.
 * - Holds the wave's lock for its life (one runner per wave) and loops: clear the poke marker, read the log, act on the
 *   stage (`step`: `build` for orchestrating and building, `review`, `merge`)
 * - Resumable from the log: a stopping runner records no stage change, the next one runs that step again from its start
 * - Never rests while a background job (an orchestrator turn, a task review) runs, and awaits them before it ends
 * - A started wave not yet final syncs its repository's target down every forked branch each step (`syncTarget`); a
 *   failing sync is only logged, it never stops the wave's own step
 * - A wave blocked by gates is retried once its target's tip passed a gate proof (`retryOnGreenTarget`); a passing
 *   proof's end pokes it
 * - The process's composition root: it hands its stages what lies above wave (`callFactoryTool`, the plan's steps,
 *   `orchestration_done`'s effect on an orchestrator thread's closing)
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { afterLook, pokeQueuedAfter, startQueuedWave } from "./wave-queue.ts";
import { cancelWaveWork } from "./wave-cancel.ts";
import { recordTimeoutsIn } from "../base/run.ts";
import { errorText, FactoryError, isBusy } from "../base/util.ts";
import { awaitsWaveRuling, waveRests, waveFinal, waveTasksMerged, type WaveFold } from "./wave-record.ts";
import { clearPoke, lockWave, waveLockPath, wavePokePath, appendWaveEvents, readWave } from "./wave-store.ts";
import { unlockFile } from "../base/lock.ts";
import type { WaveStage } from "../answers.ts";
import { MARKER_POLL_MS, type Next, runner, stopping, stopRunner, log, choice, moveStage, releaseReviewSlot, isJobRunning, settleJobs } from "./wave-process.ts";
import { build, findingLine, rule } from "./wave-build.ts";
import { suiteRulingDetail, review, merge } from "./wave-review.ts";
import { landFinishedPlan, wavePlanDocument } from "../plan/plan-stage.ts";
import { recordWavePoints } from "../plan/plan-points.ts";
import { readPlanState } from "../plan/plan-state.ts";
import { syncTarget } from "../plan/target-sync.ts";
import { waveRetryBase } from "../plan/plan-store.ts";
import { retryOnGreenTarget } from "./wave-retry.ts";
import { writePlanReport } from "../stats/plan-report.ts";
import { callFactoryTool } from "../actions/factory-tool.ts";
import { recordOrchestration, type OrchestrationDoneParams } from "../pi/reviewer-tool.ts";
import type { RecordClosing } from "./orchestrator.ts";

/** The handoff was checked against the role file's schema, the parameters of `orchestration_done`. */
const recordClosing: RecordClosing = (handoff, ids) => recordOrchestration(handoff as OrchestrationDoneParams, ids);

/**
 * How long a building wave waits for a poke before it looks at its tasks again. `FACTORY_WAVE_POLL_MS` (tests only)
 * sets it: a test proves a poke wakes the runner, not this poll.
 */
const POLL_MS = Number(process.env.FACTORY_WAVE_POLL_MS) || 10_000;

/** How long a runner waits for the lock: a poke that started it hands it over right after the spawn. */
const HAND_WAIT_MS = 10_000;

/** How often a running review looks at the log for a stage change. */
const STAGE_POLL_MS = 250;

/**
 * Runs `act` while watching the wave's log: once the wave left `stage` (a `waves.add` moved it back to `building`,
 * the wave was removed) the running commands are killed, so the step ends at once; its stage change then loses its
 * compare-and-append. The commands run again afterwards unless the runner stops.
 */
async function whileAt<T>(id: string, stage: WaveStage, act: () => Promise<T>): Promise<T> {
  let done = false;
  const watch = (async () => {
    while (!done) {
      await Bun.sleep(STAGE_POLL_MS);
      if (done) return;
      const now = await readWave(id).then(
        (file) => file.fold.stage,
        (error: unknown) => (error instanceof FactoryError && error.code === "not_found" ? "removed" : stage),
      );
      if (now !== stage) {
        log(id, `the wave left ${stage} (${now}): stopping the running step`);
        runner.cancel();
        return;
      }
    }
  })();
  try {
    return await act();
  } finally {
    done = true;
    await watch;
    if (!stopping) runner.reset();
  }
}

// DECISION GATE: Which stage runs next (start, ruling, orchestrate, build, review, merge): factory, from the wave's stage and events
/**
 * One look at the wave and the step its stage asks for. `queued`: starts when every wave it waits for has merged
 * its tasks (`startQueuedWave`), else rests until one of them pokes it. Tasks merged or final: pokes the waves that
 * came after it and advances its plan (before the merge, so they start stacked on it); a final one also lands its plan,
 * and waits instead of resting while that landing waits on uncommitted files of the target's checkout (nothing pokes it).
 */
async function step(id: string): Promise<Next> {
  const { fold, events } = await readWave(id);
  if (fold.stage === "queued") return (await startQueuedWave(id)) ? "again" : "rest";
  if (waveTasksMerged(fold.stage) || waveFinal(fold.stage)) {
    for (const failure of await pokeQueuedAfter(id, process.env)) log(id, `poking a queued wave failed: ${failure}`);
  }
  const isLandingWaiting = waveFinal(fold.stage) && (await landFinishedPlan(fold, callFactoryTool));
  if (fold.started && !waveFinal(fold.stage)) {
    const { never } = await afterLook(fold);
    if (never !== null) {
      await cancelStranded(fold, never);
      return "again";
    }
    await syncRepositoryTarget(fold);
  }
  if (awaitsWaveRuling(fold.stage, fold.goal !== undefined, events)) {
    const findings = (fold.reviews.at(-1)?.findings ?? []).map(findingLine);
    const detail = fold.reason === "rejected" ? [fold.detail ?? "", ...findings].join("\n") : await suiteRulingDetail(fold);
    await rule(fold, null, detail, recordClosing);
    return "again";
  }
  if (waveRests(fold.stage)) {
    if (await retriedOnGreenTarget(fold)) return "again";
    return isLandingWaiting ? "wait" : "rest";
  }
  if (fold.stage === "orchestrating" || fold.stage === "building") return build(fold, callFactoryTool, (planned) => wavePlanDocument(planned, callFactoryTool), recordClosing);
  const choose = fold.stage === "reviewing" ? await whileAt(id, "reviewing", () => review(fold)) : await merge(fold, recordWavePoints);
  const chosen = await moveStage(fold, fold.stage, choose);
  if (chosen?.to === "merged") await rewritePlanReport(id);
  // The review folder is released unless the wave goes on to merge, also when the runner is stopping.
  if (chosen?.to !== "merging") await releaseReviewSlot();
  return "again";
}

/** The repository target the wave's branch descends from: its plan's target, else its own. */
async function repositoryTarget(fold: WaveFold): Promise<string> {
  const plan = fold.plan === null ? null : await readPlanState(fold.plan);
  return plan?.target ?? fold.target;
}

/** Syncs the repository target the wave's branch descends from; a failure is only logged. */
async function syncRepositoryTarget(fold: WaveFold): Promise<void> {
  try {
    await syncTarget(fold.repo, await repositoryTarget(fold), fold.origin, process.env);
  } catch (error) {
    log(fold.id, `syncing the target: ${errorText(error)}`);
  }
}

/** Whether the wave, blocked by gates, was retried on a green tip of its repository target or its own; a failure is only logged. */
async function retriedOnGreenTarget(fold: WaveFold): Promise<boolean> {
  try {
    const branches = [...new Set([await repositoryTarget(fold), fold.target])];
    return await retryOnGreenTarget(fold, branches, process.env, waveRetryBase);
  } catch (error) {
    log(fold.id, `retrying on a green target: ${errorText(error)}`);
    return false;
  }
}

/** Rewrites the report of the wave's plan, if it has one; a failure is only logged: it must not fail the runner's step. */
async function rewritePlanReport(id: string): Promise<void> {
  try {
    const { fold } = await readWave(id);
    if (fold.plan !== null) await writePlanReport(fold.plan);
  } catch (error) {
    log(id, `rewriting the plan's report: ${errorText(error)}`);
  }
}

/** Cancels a wave stacked on a cancelled wave: its work first, so a runner dying in between repeats the step. */
async function cancelStranded(fold: WaveFold, never: string): Promise<void> {
  const failures = await cancelWaveWork(fold.id, process.env);
  for (const failure of failures) log(fold.id, `cancelling the wave's work failed: ${failure}`);
  const detail = failures.length === 0 ? never : `${never}; the clean-up failed: ${failures.join("; ")}`;
  await moveStage(fold, fold.stage, choice("cancelled", null, detail));
}

/** Waits until a poke marker appears, `POLL_MS` passes or the runner stops. */
async function waitForPoke(id: string): Promise<void> {
  const deadline = Date.now() + POLL_MS;
  while (!stopping && Date.now() < deadline && !existsSync(wavePokePath(id))) await Bun.sleep(MARKER_POLL_MS);
}

/** Whether this process holds the wave's lock now: taken, or handed by the poke that started it (waited for). */
async function takeLock(id: string): Promise<boolean> {
  const deadline = Date.now() + HAND_WAIT_MS;
  for (;;) {
    if ((await readFile(waveLockPath(id), "utf8").catch(() => "")).split(" ")[0] === String(process.pid)) return true;
    try {
      await lockWave(id);
      return true;
    } catch (error) {
      if (!isBusy(error)) throw error;
    }
    if (Date.now() >= deadline) return false;
    await Bun.sleep(20);
  }
}

/** Runs the wave until it rests (or the runner stops); the caller holds the lock. */
async function drive(id: string): Promise<void> {
  while (!stopping) {
    await clearPoke(id);
    let next: Next;
    try {
      next = await step(id);
    } catch (error) {
      log(id, `step: ${errorText(error)}`);
      // A removed wave has nothing left to drive.
      if (error instanceof FactoryError && error.code === "not_found") return;
      next = "wait";
    }
    // A background job still runs: its end pokes the wave, so the runner waits for it instead of resting.
    if (next === "rest" && !isJobRunning()) return;
    if (next !== "again") await waitForPoke(id);
  }
}

export async function runWave(id: string): Promise<number> {
  if (!(await takeLock(id))) {
    log(id, "another runner holds the wave");
    return 0;
  }
  // Not awaited: the step goes on, and its own event says what became of it.
  recordTimeoutsIn((timeout) => void appendWaveEvents(id, [{ kind: "timeout", ...timeout }]).catch((error: unknown) => log(id, `recording a timeout: ${errorText(error)}`)));
  const stop = (signal: NodeJS.Signals) => {
    log(id, `${signal}, stopping`);
    stopRunner();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  try {
    for (;;) {
      await drive(id);
      await unlockFile(waveLockPath(id));
      // A poke that found the lock still taken left its marker for this runner: look again if nobody else took over.
      if (stopping || !existsSync(wavePokePath(id))) return 0;
      try {
        await lockWave(id);
      } catch (error) {
        if (isBusy(error)) return 0;
        throw error;
      }
    }
  } finally {
    await settleJobs();
    await releaseReviewSlot().catch((error: unknown) => log(id, `releasing the review folder: ${errorText(error)}`));
    await unlockFile(waveLockPath(id)).catch(() => undefined);
    recordTimeoutsIn(() => undefined);
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
  }
}

if (import.meta.main) {
  const [id] = process.argv.slice(2);
  if (!id) {
    console.error("usage: bun wave-runner.ts <wave id>");
    process.exit(2);
  }
  runWave(id)
    .catch((error: unknown) => {
      log(id, errorText(error));
      return 1;
    })
    .then((code) => process.exit(code));
}
