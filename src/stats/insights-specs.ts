/**
 * The `specifications` section of the `insights` answer (contract insights-sections): per specification served by the
 * scope's waves, its recorded inputs (contract run-facts `PlanSpecInputs`) against its waves, tasks, rounds, cost and duration.
 * - A specification is keyed by its plan and id: a wave serving two specifications counts in both
 * - Tasks and rounds count as `insights.ts` does: tasks that left `pending`, rounds 1 + the coder's or documenter's later rounds
 * - Pure: the shell (`insights.ts`) reads the waves and facts
 */
import type { AgentType, SpecificationOutcome } from "../answers.ts";
import { sumKnown } from "../agents/metrics.ts";
import type { PlanSpecInputs, RunFacts } from "../base/run-facts.ts";
import type { InsightWave } from "./insights.ts";

const TASK_ROLES_WITH_ROUNDS: readonly AgentType[] = ["coder", "documenter"];

/** One outcome per (plan, specification) served by `waves`, in the order of first appearance. */
export function specificationsOf(waves: readonly InsightWave[], facts: RunFacts): SpecificationOutcome[] {
  const served = new Map<string, { plan: string; id: string; waves: InsightWave[] }>();
  for (const wave of waves) {
    for (const id of wave.specifications) {
      const key = `${wave.plan}\n${id}`;
      const entry = served.get(key) ?? { plan: wave.plan, id, waves: [] };
      entry.waves.push(wave);
      served.set(key, entry);
    }
  }
  return [...served.values()].map(({ plan, id, waves: specWaves }) => outcomeOf(plan, id, specWaves, facts.specInputs));
}

function outcomeOf(plan: string, id: string, waves: readonly InsightWave[], specInputs: readonly PlanSpecInputs[]): SpecificationOutcome {
  const startedTasks = waves.flatMap((wave) => wave.tasks.filter((task) => task.state !== "pending").map((task) => ({ wave, task })));
  const rounds = startedTasks.reduce((sum, { wave, task }) => sum + roundsOf(wave, task.id), 0);
  const rowCosts = waves.flatMap((wave) => wave.table.rows.map((row) => row.cost));
  return { plan, id, inputs: inputsOf(plan, id, specInputs), waves: waves.length, tasks: startedTasks.length, rounds, cost: sumKnown(rowCosts), durationMs: durationOf(waves) };
}

function inputsOf(plan: string, id: string, specInputs: readonly PlanSpecInputs[]): SpecificationOutcome["inputs"] {
  const planInputs = specInputs.find((inputs) => inputs.plan === plan);
  const specification = planInputs?.specifications.find((spec) => spec.id === id);
  if (planInputs === undefined || specification === undefined) return null;
  const { requirements, textChars, estimate } = specification;
  return { at: planInputs.at, requirements, textChars, estimate, repo: planInputs.repo };
}

/** The task's rounds from its coder or documenter row; 0 without one. */
function roundsOf(wave: InsightWave, taskId: string): number {
  const agentRun = wave.runs.find((run) => run.task === taskId && TASK_ROLES_WITH_ROUNDS.includes(run.type));
  const agentRow = wave.table.rows.find((row) => row.id === agentRun?.id);
  return agentRow === undefined ? 0 : 1 + (agentRow.coder?.rounds.length ?? 0);
}

export { roundsOf };

/** The first wave's start to the last wave's end; null while one runs. */
function durationOf(waves: readonly InsightWave[]): number | null {
  const ends = waves.flatMap((wave) => (wave.ended === null ? [] : [Date.parse(wave.ended)]));
  if (ends.length < waves.length) return null;
  const firstBegan = Math.min(...waves.map((wave) => Date.parse(wave.began)));
  const lastEnded = Math.max(...ends);
  return lastEnded - firstBegan;
}
