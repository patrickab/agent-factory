/**
 * The plan file: the goals a plan serves, one `plan_version` item per version in the log
 * `<memoryStoreRoot()>/<store>/run/plan-file.jsonl` (items only added, so an item's `at` is its version's),
 * oldest first. A version marked `pending` is buffered: the plan file is the last version without the mark,
 * the pending one is the last line when marked and different. What an edit changed is the difference of two
 * versions. This module is the only reader and writer; the goals are stored as `plans.write` received them.
 */
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isContractName } from "./contracts.ts";
import { choice, Log, record, text } from "memory-store";
import type { Tier } from "./settings.ts";
import type { ContractRef, TaskTest, TestKind, TextBody, TaskRole } from "./task-shape.ts";
import { memoryStoreRoot } from "./store.ts";
import { FactoryError, isRecord } from "./util.ts";
import { validateTaskSpecs } from "./wave-tasks.ts";

/** A task the supervisor wrote itself: placed into a wave as it is, never rewritten. The fields of a `waves.start` task without `replaces`. */
export type WrittenTask = { key: string; title: string; after?: string[]; model?: Tier; role?: TaskRole; files?: string[] } & (
  | TextBody
  | { change: string; contracts?: ContractRef[]; facts?: string[]; tests: Partial<Record<TestKind, TaskTest[]>> }
);
/** One goal: what the user asked for, as bullets. `today`: what exists today and why the goal matters. `from`: ids of the brainstorm records it comes from. */
export type Goal = { id: string; title: string; today?: string[]; requirements: string[]; constraints?: string[]; from?: string[]; tasks?: WrittenTask[] };
/** One version of the plan file: `at` when it was written (ISO), `goals` in the supervisor's order. */
export type PlanFile = { at: string; goals: Goal[]; pending?: true };
/** What an edit changed in one goal, the whole goal before and after. `old` null: the goal was added. `new` null: it was removed. */
export type PlanChange = { goal: string; old: Goal | null; new: Goal | null };

const planVersion = record("plan_version", {
  describe: "One version of the plan file's goals",
  fields: { goals: text({ required: true }), state: choice(["applied", "pending"] as const) },
});

const planFileLog = (store: string) => new Log(planVersion, join(memoryStoreRoot(), store, "run", "plan-file.jsonl"), {});

/** The versions of `store` read once: the applied version, the pending one (when its goals differ) and the changes between them. */
async function readVersions(store: string) {
  const items = await planFileLog(store).state();
  const versions = items.map((item): PlanFile => ({ at: item.at, goals: JSON.parse(item.goals) as Goal[], ...(item.state === "pending" ? { pending: true as const } : {}) }));
  const applied = versions.findLast((version) => version.pending !== true) ?? null;
  const last = versions.at(-1) ?? null;
  const isPending = last !== null && last.pending === true && !Bun.deepEquals(last.goals, applied?.goals ?? []);
  const pending = isPending ? last : null;
  const changes = pending === null ? [] : goalChanges(applied?.goals ?? [], pending.goals);
  return { versions, applied, last, pending, changes };
}

/** Adds `goals` as a new version and returns it, stamped with the item's `at`. */
async function appendVersion(store: string, goals: Goal[], isPending: boolean): Promise<PlanFile> {
  const log = planFileLog(store);
  await mkdir(dirname(log.file), { recursive: true });
  const item = await log.add({ goals: JSON.stringify(goals), state: isPending ? "pending" : "applied" }, "supervisor");
  return isPending ? { at: item.at, goals, pending: true } : { at: item.at, goals };
}

/** The plan file of `store` (its applied version), null when none was applied. */
export async function readPlanFile(store: string): Promise<PlanFile | null> {
  return (await readVersions(store)).applied;
}

/**
 * Checks `goals` and appends them as a new version, unless they equal the version they are compared with.
 * - applied (`isPending` false): refused while changes are pending; `changes` against the applied version before
 * - pending: compared with the last version; `changes` are all pending changes after the write
 */
export async function writePlanFile(store: string, goals: unknown, isPending = false): Promise<{ file: PlanFile; changed: boolean; changes: PlanChange[] }> {
  const checked = checkGoals(goals);
  const { applied, last, changes: pending } = await readVersions(store);
  if (isPending) {
    if (last !== null && Bun.deepEquals(last.goals, checked)) return { file: last, changed: false, changes: pending };
    const file = await appendVersion(store, checked, true);
    return { file, changed: true, changes: goalChanges(applied?.goals ?? [], checked) };
  }
  if (pending.length > 0) {
    const ids = pending.map((change) => change.goal).join(", ");
    throw new FactoryError("refused", `plans.write: changes to the goals ${ids} are pending; write with pending: true, or plans.flush first`);
  }
  if (applied !== null && Bun.deepEquals(applied.goals, checked)) return { file: applied, changed: false, changes: [] };
  const file = await appendVersion(store, checked, false);
  return { file, changed: true, changes: goalChanges(applied?.goals ?? [], checked) };
}

/** The pending changes against the applied version; [] when nothing is pending. */
export async function pendingChanges(store: string): Promise<PlanChange[]> {
  return (await readVersions(store)).changes;
}

/** Applies the pending version as one new applied version. Starts nothing: its callers advance the plan. */
export async function flushPlanFile(store: string): Promise<{ file: PlanFile | null; changed: boolean; changes: PlanChange[] }> {
  const { applied, pending, changes } = await readVersions(store);
  if (pending === null) return { file: applied, changed: false, changes: [] };
  const file = await appendVersion(store, pending.goals, false);
  return { file, changed: true, changes };
}

/** The changes between the version written at `since` (none: an empty plan file) and the applied one. */
export async function planFileChanges(store: string, since: string): Promise<PlanChange[]> {
  const { versions, applied } = await readVersions(store);
  const before = versions.find((version) => version.at === since)?.goals ?? [];
  return goalChanges(before, applied?.goals ?? []);
}

/** Per change its heading, then the goal before and after as markdown; "" for no change. */
export function changesMarkdown(changes: PlanChange[]): string {
  return changes
    .flatMap((change) => {
      const how = change.old === null ? "added" : change.new === null ? "removed" : "changed";
      const before = change.old === null ? [] : ["Before:", "", goalMarkdown(change.old), ""];
      const after = change.new === null ? [] : ["After:", "", goalMarkdown(change.new), ""];
      return [`### Goal ${change.goal}: ${how}`, "", ...before, ...after];
    })
    .join("\n");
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
  return [`## ${goal.id}: ${goal.title}`, "", ...(goal.from?.length ? [`From: ${goal.from.join(", ")}`, ""] : []), ...section("Today", goal.today), ...section("Requirements", goal.requirements), ...section("Constraints", goal.constraints)].join("\n");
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
