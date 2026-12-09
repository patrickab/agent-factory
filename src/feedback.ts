/**
 * Feedback the agents give about the factory's work (`pi/feedback-tool.ts`): one brainstorm `feedback` record per entry,
 * `from` the plan record of the task's (for the wave reviewer's fit pass the wave's) plan store. Records are only added.
 * - No plan or no such plan store: nothing is stored, the entry stays in the task's session
 * Provides `FEEDBACK_KINDS` (read by the brainstorm's record at load) and `storePlanRecord`.
 */
import { FactoryError } from "./util.ts";
import type { Brainstorm } from "./brainstorm.ts";
import type { Item } from "memory-store";

export const FEEDBACK_KINDS = ["runtime", "context", "request", "contract", "tools", "environment", "communication"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export interface FeedbackEntry {
  kind: FeedbackKind;
  what: string;
  cost: string | null;
  suggestion: string | null;
  /** Null: the wave's own (its reviewer's fit pass). */
  task: string | null;
  wave: string | null;
  role: string;
}

const orNull = (value: string) => (value === "" ? null : value);

/** The plan record of the plan store `plan` and its brainstorm; null when the store is no plan. */
export async function storePlanRecord(plan: string): Promise<{ brainstorm: Brainstorm; record: Item } | null> {
  // feature-plans reaches the brainstorm, whose feedback record reads FEEDBACK_KINDS at load: a static import is a cycle
  const { planRecordOf } = await import("./feature-plans.ts");
  const { readPlanState } = await import("./plan-state.ts");
  const planState = await readPlanState(plan);
  if (planState === null) return null;
  try {
    return await planRecordOf(planState);
  } catch (error) {
    if (error instanceof FactoryError && error.code === "not_found") return null;
    throw error;
  }
}

/** Adds the entry to the brainstorm of `plan`'s plan record: true when it landed, false when there is no plan to keep it. */
export async function storeFeedback(plan: string | null, entry: FeedbackEntry): Promise<boolean> {
  const brainstormPlan = plan === null ? null : await storePlanRecord(plan);
  if (brainstormPlan === null) return false;
  const { role, ...fields } = entry;
  const values = { ...fields, cost: fields.cost ?? "", suggestion: fields.suggestion ?? "", task: fields.task ?? "", wave: fields.wave ?? "", from: [brainstormPlan.record.id] };
  await brainstormPlan.brainstorm.logs.feedback.add(values, role);
  return true;
}

/** The entries of the wave `wave` of the plan store `plan`, oldest first; none without a plan. */
export async function waveFeedback(plan: string | null, wave: string): Promise<FeedbackEntry[]> {
  const brainstormPlan = plan === null ? null : await storePlanRecord(plan);
  if (brainstormPlan === null) return [];
  const planRecord = brainstormPlan.record.id;
  const items = await brainstormPlan.brainstorm.logs.feedback.query((item) => item.wave === wave && item.from.includes(planRecord));
  return items.map((item) => ({
    kind: item.kind,
    what: item.what,
    cost: orNull(item.cost),
    suggestion: orNull(item.suggestion),
    task: orNull(item.task),
    wave: orNull(item.wave),
    role: item.by,
  }));
}
