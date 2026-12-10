/** The wave's part in its plan: landing a finished plan, the plan report. */
import { lastEndedWave, planNameOf, wavesOfPlan } from "./feature-plans.ts";
import type { PlanState } from "./answers.ts";
import { appendPlanEvent, readPlanState } from "./plan-state.ts";
import { writePlanReport } from "./feature-report.ts";
import { noteToSupervisor } from "./core-waves.ts";
import { MINORS_TASK, openMinorPoints } from "./feature-points.ts";
import { loadSettings, resolveSettings } from "./settings.ts";
import { WAVE_START_HANDLERS } from "./wave-start.ts";
import { callFactoryTool } from "./factory-tool.ts";
import { errorText, FactoryError } from "./util.ts";
import { readWave, waveFinal, type WaveFold } from "./waves.ts";
import { log } from "./wave-process.ts";

/**
 * The plan's last wave ended with a merge: `plans.finish` lands the plan, which notes its landing and runs the
 * approval again; a failure reaches the supervisor as a note. A landing that waits for its proof notes nothing: the
 * proof's runner pokes the wave again once it ends. Nor does a landing stop that declared the plan's fix wave: the
 * landing runs again once that wave is final, and the wave's own notices tell a fix that blocks.
 * Before landing, the plan's open minor findings get one minors wave; the plan lands once it is final.
 */
export async function landFinishedPlan(fold: WaveFold): Promise<void> {
  // A store without a plan log (a bare contracts store) has nothing to land.
  const plan = fold.plan === null ? null : await readPlanState(fold.plan);
  if (plan === null) return;
  const waves = await wavesOfPlan(plan);
  const isPlanEnded = waves.every((wave) => waveFinal(wave.fold.stage)) && waves.some((wave) => wave.fold.stage === "merged");
  if (!isPlanEnded) return;
  // Once per plan end: a landing or failed landing since the last wave ended means it ran; an older one belongs to an earlier end.
  const endedAt = lastEndedWave(waves)!.fold.spent.since;
  const isEndHandled = [plan.landed?.at, plan.landingFailure?.at].some((at) => at !== undefined && at >= endedAt);
  if (isEndHandled) return;
  if (await declaresMinorsWave(fold, plan)) return;
  try {
    await callFactoryTool({ action: "plans.finish", plan: fold.plan }, "supervisor", { origin: fold.origin ?? undefined });
  } catch (error) {
    await noteToSupervisor(fold.id, `plans.finish of ${fold.plan} did not land: ${errorText(error)}`, null, "plan_failed");
  }
}

/**
 * Declares the plan's minors wave (tag `<plan name>/minors`) when `fixMinors` is on, open minor points exist and the
 * plan has none yet, recorded in the plan log in the same locked step. Answers whether the plan has a minors wave now
 * that `plan` did not list. A failed declaration is noted and the plan lands without it.
 */
async function declaresMinorsWave(fold: WaveFold, plan: PlanState): Promise<boolean> {
  const planName = planNameOf(plan.plan);
  const after = await appendPlanEvent(plan.plan, async (current) => {
    if (current === null || current.minorsWaves.length > 0 || !resolveSettings([await loadSettings(fold.repo)]).fixMinors) return null;
    const minors = await openMinorPoints(plan.plan);
    if (minors.length === 0) return null;
    const list = minors.map((point) => `- [${point.id}] ${point.file ?? ""}${point.line === null ? "" : `:${point.line}`}: ${point.text} (wave ${point.wave})`).join("\n");
    const taskRequest = `The plan's reviews kept these minor findings. Fix the valid ones. For each one you do not fix, call \`factory_note\` with \`kind: "left"\`, its id (in brackets) as \`point\` and why as \`text\`.\n\n${list}`;
    const title = `fix: the minor findings of plan ${planName}`;
    const params = {
      repo: fold.repo,
      tag: `${planName}/minors`,
      title,
      request: "Fix of minor findings: reject only for a blocker or major finding.",
      plan: plan.plan,
      tasks: [{ key: MINORS_TASK, title, request: taskRequest, model: "small" }],
    };
    try {
      const declared = (await WAVE_START_HANDLERS["waves.start"](params, { cwd: undefined, signal: undefined, env: process.env, origin: fold.origin ?? undefined })) as { wave: { id: string } };
      return { kind: "minors_declared", wave: declared.wave.id };
    } catch (error) {
      await noteToSupervisor(fold.id, `the minors wave of plan ${planName} was not declared: ${errorText(error)}`, null, "plan_failed");
      return null;
    }
  });
  return (after?.minorsWaves.length ?? 0) > plan.minorsWaves.length;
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

/** Rewrites the report of the wave's plan, if it has one; a failure is only logged: it must not fail the runner's step. */
export async function rewritePlanReport(id: string): Promise<void> {
  try {
    const { fold } = await readWave(id);
    if (fold.plan !== null) await writePlanReport(fold.plan);
  } catch (error) {
    log(id, `rewriting the plan's report: ${errorText(error)}`);
  }
}
