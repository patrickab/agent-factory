#!/usr/bin/env bun
/**
 * One-time script: rewrites every scout directory from `scout.json` + `events.jsonl` + old `written.jsonl` lines into
 * the logs `scout.jsonl`, `usage.jsonl` and `written.jsonl`. Refuses while any scout's runner holds its lock; a
 * converted directory (no `scout.json`) is skipped. Delete this script once it ran on every store.
 */
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { lockHeld } from "../src/lock.ts";
import { FINAL_SCOUT_STATES, scoutDirs, scoutLockPath, scoutLog, usageLog, writtenLog, type ScoutDeclaration, type ScoutState } from "../src/scouts.ts";
import { readJsonl, type Usage } from "../src/util.ts";

const BY = "migration";

type OldEvent = { at: string; kind: "state"; state: ScoutState; error?: string } | { at: string; kind: "usage"; usage: Usage };
type OldWrite = { at: string; op: "add" | "update"; path: string };

/** The old fold: the first final state wins, else the last. */
function foldStates(events: OldEvent[]) {
  const fold = { state: "queued" as ScoutState, error: null as string | null, running_since: null as string | null, ended_at: null as string | null };
  for (const event of events) {
    if (event.kind !== "state") continue;
    fold.state = event.state;
    fold.error = event.error ?? null;
    if (event.state === "running" && fold.running_since === null) fold.running_since = event.at;
    if (FINAL_SCOUT_STATES.includes(event.state)) {
      fold.ended_at = event.at;
      break;
    }
  }
  return fold;
}

async function convert(dir: string): Promise<void> {
  const declaration = JSON.parse(await readFile(join(dir, "scout.json"), "utf8")) as ScoutDeclaration;
  const events = await readJsonl<OldEvent>(join(dir, "events.jsonl"));
  // Partial output of an earlier failed run is discarded; the old written lines survive in written.old.jsonl until the end.
  const oldWrites = join(dir, "written.old.jsonl");
  if (!(await Bun.file(oldWrites).exists())) await rename(join(dir, "written.jsonl"), oldWrites).catch(() => writeFile(oldWrites, ""));
  const writes = await readJsonl<OldWrite>(oldWrites);
  await rm(join(dir, "written.jsonl"), { force: true });
  await rm(join(dir, "scout.jsonl"), { force: true });
  await rm(join(dir, "usage.jsonl"), { force: true });

  const { caller, createdAt, questions, id: _id, ...rest } = declaration;
  const oneLineQuestions = questions.map((question) => question.replace(/\s*\n\s*/g, " "));
  await scoutLog(dir).add({ ...rest, caller_kind: caller.kind, caller_id: caller.id, created_at: createdAt, questions: oneLineQuestions, ...foldStates(events) }, BY);

  const lastUsage = events.filter((event) => event.kind === "usage").at(-1);
  if (lastUsage !== undefined) {
    const { input, output, cacheRead, cacheWrite, cost } = lastUsage.usage;
    await usageLog(dir).add({ input, output, cache_read: cacheRead, cache_write: cacheWrite, cost }, BY);
  }

  const written = writtenLog(dir);
  for (const write of writes) await written.add({ op: write.op, path: write.path }, BY);

  await rm(oldWrites);
  await rm(join(dir, "scout.json"));
  await rm(join(dir, "events.jsonl"), { force: true });
}

const dirs = await scoutDirs();
for (const dir of dirs) {
  if (await lockHeld(scoutLockPath(dir))) {
    console.error(`scout ${dir} is running: stop it before migrating`);
    process.exit(1);
  }
}
let converted = 0;
for (const dir of dirs) {
  if (!(await Bun.file(join(dir, "scout.json")).exists())) continue;
  await convert(dir);
  converted++;
}
console.log(`converted ${converted} of ${dirs.length} scout directories`);
