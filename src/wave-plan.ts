/** The wave's part in its plan: landing a finished plan, the plan report. */
import { startApprovedPlan } from "./feature-brainstorm.ts";
import { planNameOf, readPlan } from "./feature-plans.ts";
import { writePlanReport } from "./feature-report.ts";
import { noteToSupervisor } from "./core-waves.ts";
import { callFactoryTool } from "./factory-tool.ts";
import { errorText, FactoryError } from "./util.ts";
import { readWave, listWaves, waveFinal, type WaveFold } from "./waves.ts";
import { log } from "./wave-process.ts";

/**
 * The plan's last wave ended with a merge: `plans.finish` lands the plan; its answer or failure reaches the supervisor as a note (the milestone notice shows the answer).
 * Once landed, the approval runs again: specifications of other repositories that waited on this store get their wave.
 */
export async function landFinishedPlan(fold: WaveFold): Promise<void> {
  // A plan store without `run/plan.md` (a bare contracts store) has nothing to land.
  const plan = fold.plan === null ? undefined : await readPlan(fold.plan);
  if (plan === undefined) return;
  const waves = (await listWaves(fold.repo)).filter((wave) => wave.declaration.plan === fold.plan);
  const isPlanEnded = waves.every((wave) => waveFinal(wave.fold.stage)) && waves.some((wave) => wave.fold.stage === "merged");
  // Once per plan end: a landing note newer than the last wave's end means it ran; an older one belongs to an earlier end.
  const events = waves.flatMap((wave) => wave.events);
  const endedAt = events.filter((event) => event.kind === "stage" && waveFinal(event.stage)).reduce((latest, event) => (event.at > latest ? event.at : latest), "");
  const isLandingNoted = events.some((event) => event.kind === "note" && (event.by === "plan" || event.by === "plan_failed") && event.at >= endedAt);
  if (!isPlanEnded || isLandingNoted) return;
  try {
    const { result } = await callFactoryTool({ action: "plans.finish", plan: fold.plan }, "supervisor", { origin: fold.origin ?? undefined });
    const { target, commit, alreadyLanded } = result as { target: string; commit: string; alreadyLanded: boolean };
    // Another wave's runner landed it while this one waited for the plan's lock.
    if (alreadyLanded) return;
    await noteToSupervisor(fold.id, `plan ${fold.plan} landed on ${target} at ${commit}`, null, "plan");
  } catch (error) {
    await noteToSupervisor(fold.id, `plans.finish of ${fold.plan} did not land: ${errorText(error)}`, null, "plan_failed");
    return;
  }
  try {
    await startApprovedPlan(plan.brainstorm, planNameOf(plan.store), { origin: fold.origin ?? undefined });
  } catch (error) {
    await noteToSupervisor(fold.id, `plan ${fold.plan} landed, but its approval did not start the waiting specifications: ${errorText(error)}`, null, "plan_failed");
  }
}

/** The wave's plan as one document (`plans.get`'s card text); null for a store without a plan record. */
export async function wavePlanDocument(fold: WaveFold): Promise<string | null> {
  try {
    const { card } = await callFactoryTool({ action: "plans.get", plan: fold.plan }, "supervisor", { origin: fold.origin ?? undefined });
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
