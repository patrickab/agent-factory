/**
 * One-time: rewrites the `run/` documents of every plan store under `memoryStoreRoot()` into `Log` files of
 * `src/records.ts`. A file whose first line already has `op` is skipped, so a second run changes nothing.
 * One function per document, called from `migrateStore`. Delete this script once it ran on every store.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { memoryStoreRoot } from "../src/store.ts";

type LogLine = { seq: number; at: string; by: string; op: "add"; id: string; data: Record<string, unknown> };
type LogEntry = { at: string; by?: string; data: Record<string, unknown> };

/** The add lines of `record` for `entries`, seq and id numbers from 1 in order; an entry's own `by` wins over `by`. */
function addLines(record: string, by: string, entries: LogEntry[]): LogLine[] {
  return entries.map((entry, index) => ({ seq: index + 1, at: entry.at, by: entry.by ?? by, op: "add", id: `${record}-${index + 1}`, data: entry.data }));
}

/** The parsed lines of an old-format jsonl file, null when it is missing or already a log. */
async function oldLines(path: string): Promise<Record<string, unknown>[] | null> {
  if (!existsSync(path)) return null;
  const lines = (await readFile(path, "utf8")).split("\n").filter((line) => line.trim() !== "");
  const parsed = lines.map((line, index) => {
    try {
      return JSON.parse(line) as Record<string, unknown>;
    } catch {
      throw new Error(`${path}:${index + 1}: cannot parse ${line}`);
    }
  });
  return parsed.length === 0 || "op" in parsed[0] ? null : parsed;
}

async function writeLog(path: string, lines: LogLine[]): Promise<void> {
  await writeFile(path, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
  console.log(`converted ${relative(memoryStoreRoot(), path)} (${lines.length} lines)`);
}

/** run/plan-file.jsonl: each `{at, goals, pending?}` becomes a `plan_version` add. */
async function migratePlanFile(runDir: string): Promise<number> {
  const path = join(runDir, "plan-file.jsonl");
  const versions = await oldLines(path);
  if (versions === null) return 0;
  const entries = versions.map((version, index) => {
    const isValid = typeof version.at === "string" && Array.isArray(version.goals);
    if (!isValid) throw new Error(`${path}:${index + 1}: not a plan file version`);
    const state = version.pending === true ? "pending" : "applied";
    return { at: version.at as string, data: { goals: JSON.stringify(version.goals), state } };
  });
  await writeLog(path, addLines("plan_version", "supervisor", entries));
  return 1;
}

/** run/execution-plan.jsonl: each `{at, by, waves}` becomes an `execution_plan` add; an entry's `advised` becomes `orchestrated`. */
async function migrateExecutionPlan(runDir: string): Promise<number> {
  const path = join(runDir, "execution-plan.jsonl");
  const versions = await oldLines(path);
  if (versions === null) return 0;
  const entries = versions.map((version, index): LogEntry => {
    const isValid = typeof version.at === "string" && typeof version.by === "string" && Array.isArray(version.waves);
    if (!isValid) throw new Error(`${path}:${index + 1}: not an execution plan version`);
    const waves = (version.waves as Record<string, unknown>[]).map((wave) => {
      if (!("advised" in wave) || "orchestrated" in wave) return wave;
      const { advised, ...current } = wave;
      return { ...current, orchestrated: advised };
    });
    return { at: version.at as string, by: version.by as string, data: { waves: JSON.stringify(waves) } };
  });
  await writeLog(path, addLines("execution_plan", "", entries));
  return 1;
}

type MemoryFact = { text: string; created: string; retired?: unknown };

/** run/feedback.json (memory-store memory, one JSON `FeedbackEntry` per fact): each active fact becomes a `feedback` add, oldest first. */
async function migrateFeedback(runDir: string): Promise<number> {
  const memoryPath = join(runDir, "feedback.json");
  if (!existsSync(memoryPath)) return 0;
  const memory = JSON.parse(await readFile(memoryPath, "utf8")) as { facts: MemoryFact[] };
  const activeFacts = memory.facts.filter((fact) => !fact.retired).sort((a, b) => a.created.localeCompare(b.created));
  const entries = activeFacts.map((fact): LogEntry => {
    const entry = JSON.parse(fact.text) as Record<string, string | null>;
    if (typeof entry.kind !== "string" || typeof entry.what !== "string" || typeof entry.role !== "string") {
      throw new Error(`${memoryPath}: not a feedback entry: ${fact.text}`);
    }
    const orEmpty = (value: string | null | undefined) => value ?? "";
    const data = { kind: entry.kind, what: entry.what, cost: orEmpty(entry.cost), suggestion: orEmpty(entry.suggestion), task: orEmpty(entry.task), wave: orEmpty(entry.wave) };
    return { at: fact.created, by: entry.role, data };
  });
  await writeLog(join(runDir, "feedback.jsonl"), addLines("feedback", "", entries));
  await rm(memoryPath);
  return 1;
}

/** run/points.json (memory-store memory of `Point` and change `{id, change}` facts): each point becomes one `point` add with its folded state, dropped ones too. */
async function migratePoints(runDir: string): Promise<number> {
  const memoryPath = join(runDir, "points.json");
  if (!existsSync(memoryPath)) return 0;
  const memory = JSON.parse(await readFile(memoryPath, "utf8")) as { facts: MemoryFact[] };
  const activeFacts = memory.facts.filter((fact) => !fact.retired).sort((a, b) => a.created.localeCompare(b.created));
  const points = new Map<string, LogEntry>();
  for (const fact of activeFacts) {
    const entry = JSON.parse(fact.text) as Record<string, unknown>;
    if (typeof entry.id !== "string") throw new Error(`${memoryPath}: not a point entry: ${fact.text}`);
    const point = points.get(entry.id);
    if (entry.change === "closed" || entry.change === "dropped") {
      if (point !== undefined && point.data.state !== "dropped") point.data.state = entry.change;
      continue;
    }
    if (typeof entry.kind !== "string" || typeof entry.text !== "string") throw new Error(`${memoryPath}: not a point entry: ${fact.text}`);
    if (point !== undefined) continue;
    const data = {
      key: entry.id,
      kind: entry.kind,
      state: entry.state,
      text: entry.text,
      file: entry.file ?? "",
      line: entry.line ?? 0,
      waveId: entry.waveId,
      wave: entry.wave,
      task: entry.task ?? "",
      why: entry.why ?? "",
    };
    points.set(entry.id, { at: fact.created, data });
  }
  await writeLog(join(runDir, "points.jsonl"), addLines("point", "factory", [...points.values()]));
  await rm(memoryPath);
  return 1;
}

async function migrateStore(runDir: string): Promise<number> {
  return (await migratePlanFile(runDir)) + (await migrateExecutionPlan(runDir)) + (await migrateFeedback(runDir)) + (await migratePoints(runDir));
}

/** Every `run/` directory below the root (a store is any directory holding one). */
function runDirs(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (!statSync(path).isDirectory()) return [];
    return name === "run" ? [path] : runDirs(path);
  });
}

let converted = 0;
for (const runDir of runDirs(memoryStoreRoot())) converted += await migrateStore(runDir);
console.log(`${converted} files converted`);
