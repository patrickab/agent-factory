#!/usr/bin/env bun
/**
 * One-time script: rewrites every chain store's `run/point.jsonl` into `run/question.jsonl` (ids `point-N` ->
 * `question-N`, state `closed` -> `answered`) and the decisions' `closes_points` into `closes_questions`. Refuses
 * while the point or decision log's lock is held; a store without `point.jsonl` is skipped. Removes the stale caches,
 * which the Log rebuilds from its lines. Delete this script once it ran on every store.
 */
import { existsSync } from "node:fs";
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { lockHeld } from "../src/lock.ts";
import { memoryStoreRoot } from "../src/store.ts";
import { writeAtomic } from "../src/util.ts";

type Line = { id?: string; data?: Record<string, unknown> } & Record<string, unknown>;

const questionId = (id: string): string => id.replace(/^point-/, "question-");

function convertPointLine(line: Line): Line {
  const converted = { ...line, id: questionId(line.id as string) };
  if (line.data?.state === "closed") converted.data = { ...line.data, state: "answered" };
  return converted;
}

function convertDecisionLine(text: string): string {
  const line = JSON.parse(text) as Line;
  if (!line.data || !("closes_points" in line.data)) return text;
  const { closes_points, ...rest } = line.data;
  return JSON.stringify({ ...line, data: { ...rest, closes_questions: (closes_points as string[]).map(questionId) } });
}

const linesOf = async (path: string): Promise<string[]> => (await readFile(path, "utf8")).split("\n").filter((text) => text !== "");
const asJsonl = (lines: string[]): string => lines.map((text) => `${text}\n`).join("");

async function questionLog(run: string): Promise<string> {
  const pointLines = await linesOf(join(run, "point.jsonl"));
  return asJsonl(pointLines.map((text) => JSON.stringify(convertPointLine(JSON.parse(text) as Line))));
}

async function convert(run: string): Promise<void> {
  await writeAtomic(join(run, "question.jsonl"), await questionLog(run));
  const decisionFile = join(run, "decision.jsonl");
  if (existsSync(decisionFile)) await writeAtomic(decisionFile, asJsonl((await linesOf(decisionFile)).map(convertDecisionLine)));
  for (const stale of ["point.jsonl", "point.state.json", "point.lock", "decision.state.json"]) await rm(join(run, stale), { force: true });
}

const root = memoryStoreRoot();
const repoDirs = existsSync(root) ? await readdir(root) : [];
const runs = repoDirs.map((repoDir) => join(root, repoDir, "chain", "run")).filter((run) => existsSync(join(run, "point.jsonl")));
for (const run of runs) {
  for (const lock of ["point.lock", "decision.lock"]) {
    if (await lockHeld(join(run, lock))) throw new Error(`${join(run, lock)} is held: stop the sessions of this chain before migrating`);
  }
  const questionFile = join(run, "question.jsonl");
  // A question log equal to the conversion is an interrupted earlier run of this script.
  const isOwnOutput = async (): Promise<boolean> => (await readFile(questionFile, "utf8")) === (await questionLog(run));
  if (existsSync(questionFile) && !(await isOwnOutput())) throw new Error(`${run} holds both point.jsonl and question.jsonl: resolve by hand`);
}
for (const run of runs) {
  await convert(run);
  console.log(`converted ${run}`);
}
