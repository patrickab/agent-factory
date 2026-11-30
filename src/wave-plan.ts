/** The wave's part in its plan: advancing the plan, landing a finished plan, the plan report. */
import { planBranch } from "./feature-plans.ts";
import { writePlanReport } from "./feature-report.ts";
import { advancePlan, planSettled } from "./feature-planner.ts";
import { noteToSupervisor } from "./core-waves.ts";
import { callFactoryTool } from "./factory-tool.ts";
import { errorText, FactoryError } from "./util.ts";
import { readWave, listWaves, waveFinal, type WaveEvent, type WaveFold } from "./waves.ts";
import { log } from "./wave-process.ts";

/** Declares the plan's entries this wave's end lets start (no `env`: a runner has no caller's environment, its waves start with its own); a failed declaration reaches the supervisor once, as a note on this wave. */
export async function advanceWavesPlan(fold: WaveFold, events: readonly WaveEvent[]): Promise<void> {
  if (fold.plan === null) return;
  const { failed } = await advancePlan(fold.plan, { origin: fold.origin ?? undefined });
  for (const { tag, error } of failed) {
    const text = `wave ${tag} of plan ${fold.plan} could not be declared: ${error}`;
    const isNoted = events.some((event) => event.kind === "note" && event.text === text);
    if (!isNoted) await noteToSupervisor(fold.id, text, null, "plan_failed");
  }
}

/** The plan's last wave ended with a merge: `plans.finish` lands the plan; its answer or failure reaches the supervisor as a note (the milestone notice shows the answer). */
export async function landFinishedPlan(fold: WaveFold): Promise<void> {
  // A plan store without `run/plan.md` (a bare contracts store) has nothing to land.
  if (fold.plan === null || (await planBranch(fold.plan)) === undefined) return;
  const waves = (await listWaves(fold.repo)).filter((wave) => wave.declaration.plan === fold.plan);
  if (!(await planSettled(fold.plan))) return;
  const isPlanEnded = waves.every((wave) => waveFinal(wave.fold.stage)) && waves.some((wave) => wave.fold.stage === "merged");
  // Once per plan end: a landing note newer than the last wave's end means it ran; an older one belongs to an earlier end.
  const events = waves.flatMap((wave) => wave.events);
  const endedAt = events.filter((event) => event.kind === "stage" && waveFinal(event.stage)).reduce((latest, event) => (event.at > latest ? event.at : latest), "");
  const isLandingNoted = events.some((event) => event.kind === "note" && (event.by === "plan" || event.by === "plan_failed") && event.at >= endedAt);
  if (!isPlanEnded || isLandingNoted) return;
  try {
    const { result } = await callFactoryTool({ action: "plans.finish", plan: fold.plan }, false, { origin: fold.origin ?? undefined });
    const { target, commit, keptWorktrees, alreadyLanded } = result as { target: string; commit: string; keptWorktrees: string[]; alreadyLanded: boolean };
    // Another wave's runner landed it while this one waited for the plan's lock.
    if (alreadyLanded) return;
    const kept = keptWorktrees.length === 0 ? "" : `; worktrees kept: ${keptWorktrees.join(", ")}`;
    await noteToSupervisor(fold.id, `plan ${fold.plan} landed on ${target} at ${commit}${kept}`, null, "plan");
  } catch (error) {
    await noteToSupervisor(fold.id, `plans.finish of ${fold.plan} did not land: ${errorText(error)}`, null, "plan_failed");
  }
}

/** The wave's plan as one document (`plans.get`'s card text); null for a store without a plan record. */
export async function wavePlanDocument(fold: WaveFold): Promise<string | null> {
  try {
    const { card } = await callFactoryTool({ action: "plans.get", plan: fold.plan }, false, { origin: fold.origin ?? undefined });
    return card.text as string;
  } catch (error) {
    if (error instanceof FactoryError && error.code === "not_found") return null;
    throw error;
  }
}

/** Rewrites the report of the wave's plan, if it has one; a failure is only logged, the next step writes it again. */
export async function rewritePlanReport(id: string): Promise<void> {
  try {
    const { fold } = await readWave(id);
    if (fold.plan !== null) await writePlanReport(fold.plan);
  } catch (error) {
    log(id, `rewriting the plan's report: ${errorText(error)}`);
  }
}
