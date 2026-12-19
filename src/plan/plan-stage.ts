/**
 * The wave runner's plan stage: after every final wave the plan's approval (dependents of other repositories may start
 * once this wave merged), then landing a finished store (with its minors wave first), and the plan's document for the
 * orchestrator. Run by the wave runner (`wave-runner.ts`), which hands down `callFactoryTool` (actions/ lies above plan).
 * - A store lands only its repository's whole share: every specification of its repository has a wave in it
 */
import { planNameOf, planSpecifications, WAVE_PLAN_STEPS, wavesOfPlan } from "./plan-store.ts";
import { startApprovedPlan } from "./plan-approval.ts";
import { lastEndedWave } from "./plan-landing.ts";
import type { PlanState } from "../answers.ts";
import { appendPlanEvent, readPlanState } from "./plan-state.ts";
import { MINORS_TASK, openMinorPoints } from "./plan-points.ts";
import { loadSettings, resolveSettings } from "../base/settings.ts";
import { declareWave } from "../wave/wave-declare.ts";
import { errorText, FactoryError } from "../base/util.ts";
import { waveFinal, type WaveFold } from "../wave/wave-record.ts";
import { noteToSupervisor } from "../wave/wave-store.ts";
import type { FactoryToolCall } from "../wave/wave-process.ts";

/**
 * Runs the plan's approval first, so a dependent it declares keeps the store open; a failed approval is noted and the
 * landing is still decided. The store lands once its waves are final, one merged, and every specification of its
 * repository has a wave in it (its share lands as a whole).
 * Landing: `plans.finish` lands the plan, which notes its landing and runs the
 * approval again; a failure reaches the supervisor as a note. A landing that waits for its proof notes nothing: the
 * proof's runner pokes the wave again once it ends. Nor does a landing stop that declared the plan's fix wave: the
 * landing runs again once that wave is final, and the wave's own notices tell a fix that blocks.
 * Before landing, the plan's open minor findings get one minors wave; the plan lands once it is final.
 */
export async function landFinishedPlan(fold: WaveFold, callTool: FactoryToolCall): Promise<void> {
  // A store without a plan log (a bare contracts store) has nothing to land.
  const plan = fold.plan === null ? null : await readPlanState(fold.plan);
  if (plan === null) return;
  const origin = fold.origin ?? undefined;
  try {
    await startApprovedPlan(plan.brainstormRepo, planNameOf(plan.plan), { origin, env: process.env });
  } catch (error) {
    await noteToSupervisor(fold.id, `the approval of plan ${planNameOf(plan.plan)} failed: ${errorText(error)}`, null, "plan_failed");
  }
  const waves = await wavesOfPlan(plan);
  const isPlanEnded = waves.every((wave) => waveFinal(wave.fold.stage)) && waves.some((wave) => wave.fold.stage === "merged");
  if (!isPlanEnded) return;
  const withWave = new Set(waves.flatMap((wave) => wave.declaration.specifications ?? []));
  const isShareWhole = (await planSpecifications(plan.plan)).every((specification) => withWave.has(specification.id));
  if (!isShareWhole) return;
  // Once per plan end: a landing or failed landing since the last wave ended means it ran; an older one belongs to an earlier end.
  const endedAt = lastEndedWave(waves)!.fold.spent.since;
  const isEndHandled = [plan.landed?.at, plan.landingFailure?.at].some((at) => at !== undefined && at >= endedAt);
  if (isEndHandled) return;
  if (await declaresMinorsWave(fold, plan)) return;
  try {
    await callTool({ action: "plans.finish", plan: fold.plan }, "supervisor", { origin });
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
      const declared = await declareWave(params, { cwd: undefined, env: process.env, origin: fold.origin ?? undefined }, WAVE_PLAN_STEPS);
      return { kind: "minors_declared", wave: declared.wave.id };
    } catch (error) {
      await noteToSupervisor(fold.id, `the minors wave of plan ${planName} was not declared: ${errorText(error)}`, null, "plan_failed");
      return null;
    }
  });
  return (after?.minorsWaves.length ?? 0) > plan.minorsWaves.length;
}

/** The wave's plan as one document (`plans.get`'s card text); null for a store without a plan record. */
export async function wavePlanDocument(fold: WaveFold, callTool: FactoryToolCall): Promise<string | null> {
  try {
    const { card } = await callTool({ action: "plans.get", plan: fold.plan }, "supervisor", { origin: fold.origin ?? undefined });
    return card.text as string;
  } catch (error) {
    if (error instanceof FactoryError && error.code === "not_found") return null;
    throw error;
  }
}
