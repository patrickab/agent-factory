/**
 * The answer of `plans.get` (`planAnswer`) and what the plan's views and report share of it: a plan's stage, its waves
 * and the specifications each wave serves, with their costs.
 */
import { ANSWER_VERSIONS, type PlanAnswer, type PlanSpecification, type PlanStageFields, type PlanState, type SpecificationState, type Unknown, type WaveState } from "../answers.ts";
import { cost, sumKnown, unknownRuns } from "../agents/metrics.ts";
import { FactoryError, nonEmpty, short } from "../base/util.ts";
import type { WaveFile } from "../wave/wave-record.ts";
import { lookWave, waveTaskViews } from "../wave/wave-views.ts";
import { readPlanState } from "../plan/plan-state.ts";
import { planSpecifications, wavesOfPlan } from "../plan/plan-store.ts";

/** The plan of the store `store` and its waves, oldest first; `not_found` when the store is no plan. */
export async function planWaves(action: string, store: string): Promise<{ plan: PlanState; waves: WaveFile[] }> {
  const given = nonEmpty(store);
  const plan = given === undefined ? null : await readPlanState(given);
  if (plan === null) throw new FactoryError("not_found", `${action}: ${given ?? "(none)"} is no plan store; give the plan store <repo dir>/<plan name>`);
  const waves = await wavesOfPlan(plan);
  return { plan, waves };
}

export function planStageFields({ stage, landed, landingFailure, minorsWaves }: PlanState): PlanStageFields {
  return { stage, landed, landingFailure, minorsWaves };
}

/** The plan's stage in one line, alike in `plans.get`, `plans.report` and `run/report.md`. */
export function planStageText({ stage, landed, landingFailure }: PlanStageFields): string {
  if (stage === "landed" && landed !== null) return `landed ${short(landed.commit)} on ${landed.target}`;
  if (stage === "landing_failed" && landingFailure !== null) return `landing failed: ${landingFailure.reason}`;
  return "open";
}

/** The ids of `declared` that are specifications of the plan: an id removed from the brainstorm since serves none. */
export function servedSpecifications(declared: string[] | undefined, specifications: readonly { id: string }[]): string[] {
  const known = new Set(specifications.map((specification) => specification.id));
  return (declared ?? []).filter((id) => known.has(id));
}

/** A wave counts whole in every specification it serves, so their costs need not add up to the plan's total. */
export function specificationState(specification: PlanSpecification, waves: readonly { tag: string; cost: number | null; specifications: string[] }[]): SpecificationState {
  const serving = waves.filter((wave) => wave.specifications.includes(specification.id));
  return { cost: sumKnown(serving.map((wave) => wave.cost)), waves: serving.map((wave) => wave.tag) };
}

/** The plan's specifications with their state and every wave of the plan with its tasks, computed from the waves' logs. */
export async function planAnswer(store: string): Promise<PlanAnswer> {
  const { plan, waves } = await planWaves("plans.get", store);
  const specifications = await planSpecifications(plan.plan);
  const unknown: Unknown[] = [];
  const states = await Promise.all(
    waves.map(async ({ declaration, fold }): Promise<WaveState> => {
      const look = await lookWave(declaration.id);
      const { view } = look;
      // A final wave's numbers are its kept record's.
      const runs = fold.kept?.runs ?? look.runs;
      unknown.push(...unknownRuns(runs));
      const { views } = await waveTaskViews(fold);
      const declaredFiles = new Map(fold.tasks.map((task) => [task.key, task.files ?? []]));
      const tasks = view.tasks.map(({ key, title, state }) => ({ key, title, state, commit: views.get(key)?.merged ?? null, files: declaredFiles.get(key) ?? [] }));
      return { id: declaration.id, tag: declaration.tag, title: declaration.title, stage: view.stage, specifications: servedSpecifications(declaration.specifications, specifications), cost: cost(runs), tasks };
    }),
  );
  const specificationStates = specifications.map((specification) => ({ ...specification, ...specificationState(specification, states) }));
  return { version: ANSWER_VERSIONS["plans.get"], plan: plan.plan, ...planStageFields(plan), specifications: specificationStates, waves: states, unknown };
}
