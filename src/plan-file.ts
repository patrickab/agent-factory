/**
 * The plan file: the goals a plan serves, one JSON line per version in `<memoryStoreRoot()>/<store>/run/plan-file.jsonl`,
 * oldest first; the last line is the plan file. Versions are only appended, so what an edit changed is the difference
 * of two versions. This module is the only reader and writer; the goals are stored as `plans.write` received them.
 */
import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isContractName } from "./contracts.ts";
import type { Tier } from "./settings.ts";
import type { ContractRef, TaskTest, TestKind, TextBody } from "./task-shape.ts";
import { memoryStoreRoot } from "./store.ts";
import { FactoryError, isRecord, readJsonl } from "./util.ts";
import { validateTaskSpecs } from "./waves.ts";

/** A task the supervisor wrote itself: placed into a wave as it is, never rewritten. The fields of a `waves.start` task without `replaces`. */
export type WrittenTask = { key: string; title: string; after?: string[]; model?: Tier; files?: string[] } & (
  | TextBody
  | { change: string; contracts?: ContractRef[]; facts?: string[]; tests: Partial<Record<TestKind, TaskTest[]>> }
);
/** One goal: what the user asked for, as bullets. `today`: what exists today and why the goal matters. */
export type Goal = { id: string; title: string; today?: string[]; requirements: string[]; constraints?: string[]; tasks?: WrittenTask[] };
/** One version of the plan file: `at` when it was written (ISO), `goals` in the supervisor's order. */
export type PlanFile = { at: string; goals: Goal[] };
/** What an edit changed in one goal, the whole goal before and after. `old` null: the goal was added. `new` null: it was removed. */
export type PlanChange = { goal: string; old: Goal | null; new: Goal | null };

const planFilePath = (store: string) => join(memoryStoreRoot(), store, "run", "plan-file.jsonl");

/** The plan file of `store` (its last version), null when none was written. */
export async function readPlanFile(store: string): Promise<PlanFile | null> {
  return (await readJsonl<PlanFile>(planFilePath(store))).at(-1) ?? null;
}

/** Checks `goals` and appends them as a new version, unless they equal the last one. `changes`: against the version before. */
export async function writePlanFile(store: string, goals: unknown): Promise<{ file: PlanFile; changed: boolean; changes: PlanChange[] }> {
  const checked = checkGoals(goals);
  const last = await readPlanFile(store);
  if (last !== null && Bun.deepEquals(last.goals, checked)) return { file: last, changed: false, changes: [] };
  const file = { at: new Date().toISOString(), goals: checked };
  const path = planFilePath(store);
  await mkdir(dirname(path), { recursive: true });
  await appendFile(path, `${JSON.stringify(file)}\n`);
  return { file, changed: true, changes: goalChanges(last?.goals ?? [], checked) };
}

/** The changes between the version written at `since` (none: an empty plan file) and the last one. */
export async function planFileChanges(store: string, since: string): Promise<PlanChange[]> {
  const versions = await readJsonl<PlanFile>(planFilePath(store));
  const before = versions.find((version) => version.at === since)?.goals ?? [];
  return goalChanges(before, versions.at(-1)?.goals ?? []);
}

/** Throws unless every id of `ids` is a goal of `store`'s plan file; `action` starts the error's text. */
export async function requireGoals(action: string, store: string, ids: readonly string[]): Promise<void> {
  const file = await readPlanFile(store);
  if (file === null) throw new FactoryError("refused", `${action}: plan ${store} has no plan file, write it with plans.write first`);
  const known = file.goals.map((goal) => goal.id);
  const unknown = ids.filter((id) => !known.includes(id));
  if (unknown.length > 0) throw new FactoryError("invalid", `${action}: no goal ${unknown.join(", ")} in the plan file (its goals: ${known.join(", ")})`);
}

/** What was asked of one goal as markdown: its heading, then Today, Requirements and Constraints as bullets, each only with entries. */
export function goalMarkdown(goal: Goal): string {
  const section = (heading: string, entries: string[] | undefined) => (entries === undefined || entries.length === 0 ? [] : [`### ${heading}`, ...entries.map((entry) => `- ${entry}`), ""]);
  return [`## ${goal.id}: ${goal.title}`, "", ...section("Today", goal.today), ...section("Requirements", goal.requirements), ...section("Constraints", goal.constraints)].join("\n");
}

/** Added and changed goals in the new order, then the removed ones. */
function goalChanges(before: Goal[], after: Goal[]): PlanChange[] {
  const oldById = new Map(before.map((goal) => [goal.id, goal]));
  const newIds = new Set(after.map((goal) => goal.id));
  const addedOrChanged = after.flatMap((goal) => {
    const old = oldById.get(goal.id) ?? null;
    return old !== null && Bun.deepEquals(old, goal) ? [] : [{ goal: goal.id, old, new: goal }];
  });
  const removed = before.filter((goal) => !newIds.has(goal.id)).map((goal) => ({ goal: goal.id, old: goal, new: null }));
  return [...addedOrChanged, ...removed];
}

/** The rules the action's schema cannot express: required fields, unique ids, the written tasks as one wave's. */
function checkGoals(goals: unknown): Goal[] {
  const invalid = (message: string) => new FactoryError("invalid", `plans.write: ${message}`);
  if (!Array.isArray(goals) || goals.length === 0) throw invalid("goals must be a non-empty array");
  const ids = new Set<string>();
  for (const [index, goal] of goals.entries()) {
    if (!isRecord(goal)) throw invalid(`goals[${index}] must be an object`);
    const { id, title, requirements } = goal;
    if (typeof id !== "string" || !isContractName(id)) throw invalid(`goals[${index}].id must be a string of A-Z a-z 0-9 . _ -`);
    if (ids.has(id)) throw invalid(`goal id ${id} is not unique`);
    ids.add(id);
    if (typeof title !== "string" || title.trim() === "") throw invalid(`goals[${index}].title must be a non-empty string`);
    if (!Array.isArray(requirements) || requirements.length === 0) throw invalid(`goals[${index}].requirements must name at least one requirement`);
  }
  const writtenTasks = goals.flatMap((goal) => (goal.tasks as unknown[] | undefined) ?? []);
  if (writtenTasks.length > 0) validateTaskSpecs(writtenTasks);
  return goals as Goal[];
}
