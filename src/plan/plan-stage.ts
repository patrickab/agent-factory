/**
 * The wave runner's plan stage: after every final wave the plan's approval (dependents of other repositories may start
 * once this wave merged), then landing a finished plan store by store (with their minors waves first), and the plan's
 * document for the orchestrator. Run by the wave runner (`wave-runner.ts`), which hands down `callFactoryTool`
 * (actions/ lies above plan).
 * - A plan lands as a whole: only once every specification in every repository has a merged wave, then its stores in
 *   builds-on order (`planStoresInLandingOrder`)
 * - The plan's dependency checkouts are removed only once every store has landed (`isPlanLanded`), never from what
 *   `plans.finish` answers: a landing may pause between repositories
 * - A landing that waits on uncommitted files of the target's checkout is poked by nothing: the runner of the wave that
 *   ran it keeps looking (`landFinishedPlan` answers true) instead of resting
 */
import { isPlanLanded, lastEndedWave, planStoresInLandingOrder, WAVE_PLAN_STEPS, wavesOfPlan } from "./plan-store.ts";
import { removePlanCheckouts } from "../base/dependency-checkouts.ts";
import { startApprovedPlan } from "./plan-approval.ts";
import type { PlanState } from "../answers.ts";
import { appendPlanEvent, readPlanState } from "./plan-state.ts";
import { MINORS_TASK, openMinorPoints } from "./plan-points.ts";
import { loadSettings, resolveSettings } from "../base/settings.ts";
import { declareWave } from "../wave/wave-declare.ts";
import { errorText, FactoryError } from "../base/util.ts";
import { waveFinal, type WaveFold } from "../wave/wave-record.ts";
import { noteToSupervisor, planNameOf } from "../wave/wave-store.ts";
import type { FactoryToolCall } from "../wave/wave-process.ts";
import type { PlanLanding } from "./plan-landing.ts";

/**
 * Runs the plan's approval first, so a dependent it declares keeps the plan open; a failed approval is noted and the
 * landing is still decided. The plan lands once every wave of each of its stores is final, one merged, and every
 * specification of the plan, in every repository, has a merged wave.
 * Landing: `plans.finish` lands each store not landed yet, in builds-on order, which notes its landing and runs the
 * approval again. A failure stops the sequence and reaches the supervisor as a note. A landing that waits for its
 * proof or declared the store's fix wave pauses it without a note: the proof's runner or the fix wave's final stage
 * pokes the plan stage again, which goes on from that store.
 * Before the first store lands, each store's open minor findings get one minors wave; the plan lands once they are final.
 * Once every store has landed, the plan's dependency checkouts are removed.
 * Answers whether a store's landing waits on uncommitted files of its target's checkout: nothing pokes it, the caller
 * tries again.
 */
export async function landFinishedPlan(fold: WaveFold, callTool: FactoryToolCall): Promise<boolean> {
  // A store without a plan log (a bare contracts store) has nothing to land.
  const plan = fold.plan === null ? null : await readPlanState(fold.plan);
  if (plan === null) return false;
  const origin = fold.origin ?? undefined;
  try {
    await startApprovedPlan(plan.brainstormRepo, planNameOf(plan.plan), { origin, env: process.env });
  } catch (error) {
    await noteToSupervisor(fold.id, `the approval of plan ${planNameOf(plan.plan)} failed: ${errorText(error)}`, null, "plan_failed");
  }
  const shares = await planStoresInLandingOrder(plan);
  const stores = await Promise.all(shares.map((share) => readPlanState(share.store)));
  const storeStates = stores.filter((store) => store !== null);
  // A store the approval has not made yet has no wave for its specifications.
  if (storeStates.length < shares.length) return false;
  const waves = (await Promise.all(storeStates.map(wavesOfPlan))).flat();
  const isEveryWaveFinal = waves.every((wave) => waveFinal(wave.fold.stage));
  const mergedWaves = waves.filter((wave) => wave.fold.stage === "merged");
  const merged = new Set(mergedWaves.flatMap((wave) => wave.declaration.specifications ?? []));
  const isEverySpecificationMerged = shares.every((share) => share.specifications.every((id) => merged.has(id)));
  if (!isEveryWaveFinal || mergedWaves.length === 0 || !isEverySpecificationMerged) return false;

  const unlanded: PlanState[] = [];
  for (const store of storeStates) if (!(await isPlanLanded(store.plan))) unlanded.push(store);
  // Once per plan end: a failed landing since the last wave ended means this end ran; an older one belongs to an earlier end.
  const lastEnded = lastEndedWave(waves);
  // No ended wave, no plan end to land.
  if (lastEnded === undefined) return false;
  const endedAt = lastEnded.fold.spent.since;
  const isEndHandled = unlanded.some((store) => store.landingFailure !== null && store.landingFailure.at >= endedAt);
  if (isEndHandled) return false;
  let isMinorsWaveDeclared = false;
  for (const store of unlanded) if (await declaresMinorsWave(fold, store)) isMinorsWaveDeclared = true;
  if (isMinorsWaveDeclared) return false;

  for (const store of unlanded) {
    let landing: PlanLanding;
    try {
      landing = (await callTool({ action: "plans.finish", plan: store.plan }, "supervisor", { origin })).result as PlanLanding;
    } catch (error) {
      const text = `plan ${planNameOf(plan.plan)}: plans.finish of ${store.plan} (repository ${store.repo}) did not land, the stores after it wait: ${errorText(error)}`;
      await noteToSupervisor(fold.id, text, null, "plan_failed");
      return false;
    }
    if (landing.checkoutCollides !== undefined) return true;
    // Waiting for its proof or its fix wave: their end pokes the plan stage again.
    if (!(await isPlanLanded(store.plan))) return false;
  }
  await removePlanCheckouts(planNameOf(plan.plan));
  return false;
}

/**
 * Declares the store's minors wave (tag `<plan name>/minors`, in the store's repository) when `fixMinors` is on there,
 * open minor points exist and the store has none yet, recorded in the plan log in the same locked step. Answers whether
 * the store has a minors wave now that `plan` did not list. A failed declaration is noted and the store lands without it.
 */
async function declaresMinorsWave(fold: WaveFold, plan: PlanState): Promise<boolean> {
  const planName = planNameOf(plan.plan);
  const after = await appendPlanEvent(plan.plan, async (current) => {
    if (current === null || current.minorsWaves.length > 0 || !resolveSettings([await loadSettings(plan.repo)]).fixMinors) return null;
    const minors = await openMinorPoints(plan.plan);
    if (minors.length === 0) return null;
    const list = minors.map((point) => `- [${point.id}] ${point.file ?? ""}${point.line === null ? "" : `:${point.line}`}: ${point.text} (wave ${point.wave})`).join("\n");
    const taskRequest = `The plan's reviews kept these minor findings. Fix the valid ones. For each one you do not fix, call \`factory_note\` with \`kind: "left"\`, its id (in brackets) as \`point\` and why as \`text\`.\n\n${list}`;
    const title = `fix: the minor findings of plan ${planName}`;
    const params = {
      repo: plan.repo,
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

/** The wave's plan as one document (`plans.get`'s full card text); null for a store without a plan record. */
export async function wavePlanDocument(fold: WaveFold, callTool: FactoryToolCall): Promise<string | null> {
  try {
    const { card } = await callTool({ action: "plans.get", plan: fold.plan, full: true }, "supervisor", { origin: fold.origin ?? undefined });
    return card.text as string;
  } catch (error) {
    if (error instanceof FactoryError && error.code === "not_found") return null;
    throw error;
  }
}
