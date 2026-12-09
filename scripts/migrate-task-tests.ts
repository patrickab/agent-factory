/**
 * One-time: rewrites task tests from `{acceptance?, unit?, integration?}` of `{file, interface, given, when, then}`
 * into a list of `{file, kind, proves}` (unit and integration become `lasting`).
 * Rewrites every `wave.jsonl` reachable from `wavesDir()` (`tasks` and `update` events) and every
 * `<memoryStoreRoot()>/<store>/run/plan-file.jsonl` (path owned by src/plan-file.ts, which does not export it).
 * Reads raw JSON lines; a `tests` value that is already a list stays as it is, so a second run changes nothing.
 * Run once at the deploy (`bun scripts/migrate-task-tests.ts`) once every pi-host and supervisor session runs the new code, then delete this script.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { memoryStoreRoot } from "../src/store.ts";
import { writeAtomic } from "../src/util.ts";
import { wavePath, wavesDir } from "../src/wave-poke.ts";

type OldTest = { file: string; interface: string; given: string; when: string; then: string };
type OldTests = { acceptance?: OldTest[]; unit?: OldTest[]; integration?: OldTest[] };
type Task = { tests?: OldTests | unknown[] };

const KIND_OF_OLD_GROUP = [
  ["acceptance", "acceptance"],
  ["unit", "lasting"],
  ["integration", "lasting"],
] as const;

function newTests(tests: OldTests | unknown[]): unknown[] {
  if (Array.isArray(tests)) return tests;
  return KIND_OF_OLD_GROUP.flatMap(([group, kind]) =>
    (tests[group] ?? []).map((test) => ({
      file: test.file,
      kind,
      proves: `through ${test.interface}: given ${test.given}, when ${test.when}, then ${test.then}`,
    })),
  );
}

const hasOldTests = (task: Task): boolean => task.tests !== undefined && !Array.isArray(task.tests);
const migrateTask = (task: Task): Task => (hasOldTests(task) ? { ...task, tests: newTests(task.tests!) } : task);

function migrateWaveLine(line: string): string {
  if (!line.trim()) return line;
  const event = JSON.parse(line);
  if (event.kind === "tasks" && event.tasks.some(hasOldTests)) return JSON.stringify({ ...event, tasks: event.tasks.map(migrateTask) });
  if (event.kind === "update" && hasOldTests(event)) return JSON.stringify(migrateTask(event));
  return line;
}

function migratePlanFileLine(line: string): string {
  if (!line.trim()) return line;
  const action = JSON.parse(line);
  if (typeof action.data?.goals !== "string") return line;
  const goals: { tasks?: Task[] }[] = JSON.parse(action.data.goals);
  if (!goals.some((goal) => goal.tasks?.some(hasOldTests))) return line;
  const migratedGoals = goals.map((goal) => (goal.tasks ? { ...goal, tasks: goal.tasks.map(migrateTask) } : goal));
  return JSON.stringify({ ...action, data: { ...action.data, goals: JSON.stringify(migratedGoals) } });
}

/** Rewrites one file line by line; true when it changed. */
async function rewrite(file: string, migrateLine: (line: string) => string): Promise<boolean> {
  const original = readFileSync(file, "utf8");
  const migrated = original.split("\n").map(migrateLine).join("\n");
  if (migrated === original) return false;
  await writeAtomic(file, migrated);
  console.log(`migrated ${file}`);
  return true;
}

const waveLogs = new Set<string>();
if (existsSync(wavesDir())) {
  for (const entry of readdirSync(wavesDir())) {
    const file = wavePath(entry);
    if (existsSync(file)) waveLogs.add(realpathSync(file));
  }
}
for (const file of waveLogs) await rewrite(file, migrateWaveLine);

const root = memoryStoreRoot();
if (existsSync(root)) {
  for (const relative of new Bun.Glob("*/run/plan-file.jsonl").scanSync({ cwd: root })) {
    const file = join(root, relative);
    if (await rewrite(file, migratePlanFileLine)) rmSync(file.replace(/\.jsonl$/, ".state.json"), { force: true });
  }
}
