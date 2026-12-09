/**
 * One-time migration to the names of contract factory-names: `bun scripts/migrate-plan-names.ts`, once at deploy.
 * - `<store root>/<repo dir>/<plan>/run/plan.jsonl`: the `declared` event's `name`, `brainstorm` become `planName`, `brainstormRepo`
 * - its `plan-state.json`: `store`, `name`, `brainstorm` become `plan`, `planName`, `brainstormRepo`
 * - `<store root>/<repo dir>/brainstorm/run/specification.jsonl`: an add's or edit's `repository` becomes `repo`
 * - Idempotent: a file without an old key is not written; nothing is deleted
 */
import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { memoryStoreRoot } from "../src/store.ts";
import { writeAtomic } from "../src/util.ts";

type Json = Record<string, unknown>;

const DECLARED_RENAMES = { name: "planName", brainstorm: "brainstormRepo" };
const STATE_RENAMES = { store: "plan", ...DECLARED_RENAMES };
const SPECIFICATION_RENAMES = { repository: "repo" };

/** `object` with the keys of `renames` renamed in place of the old ones, order kept. */
function renameKeys(object: Json, renames: Record<string, string>): Json {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [renames[key] ?? key, value]));
}

const hasOldKey = (object: Json, renames: Record<string, string>) => Object.keys(renames).some((key) => key in object);

/** Rewrites the JSON lines of `path` whose `data` `needsRename` names: whether any changed. */
async function migrateLog(path: string, needsRename: (line: Json) => boolean, renames: Record<string, string>): Promise<boolean> {
  const lines = (await readFile(path, "utf8")).split("\n");
  let isChanged = false;
  const migrated = lines.map((text) => {
    if (text.trim() === "") return text;
    const line = JSON.parse(text) as Json;
    if (!needsRename(line)) return text;
    isChanged = true;
    return JSON.stringify({ ...line, data: renameKeys(line.data as Json, renames) });
  });
  if (isChanged) await writeAtomic(path, migrated.join("\n"));
  return isChanged;
}

async function migrateState(path: string): Promise<boolean> {
  const state = JSON.parse(await readFile(path, "utf8")) as Json;
  if (!hasOldKey(state, STATE_RENAMES)) return false;
  await writeAtomic(path, `${JSON.stringify(renameKeys(state, STATE_RENAMES), null, 2)}\n`);
  return true;
}

const isOldDeclared = (line: Json) => line.op === "event" && (line.data as Json).kind === "declared" && hasOldKey(line.data as Json, DECLARED_RENAMES);
const isOldSpecification = (line: Json) => (line.op === "add" || line.op === "edit") && hasOldKey(line.data as Json, SPECIFICATION_RENAMES);

const root = memoryStoreRoot();
const subdirs = (dir: string) => readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(dir, entry.name));
const runFiles = subdirs(root).flatMap((repoDir) => subdirs(repoDir).map((storeDir) => join(storeDir, "run")));
const planLogs = runFiles.map((run) => join(run, "plan.jsonl")).filter((path) => existsSync(join(path, "..", "plan-state.json")));
const planStates = runFiles.map((run) => join(run, "plan-state.json")).filter(existsSync);
const specificationLogs = subdirs(root).map((repoDir) => join(repoDir, "brainstorm", "run", "specification.jsonl")).filter(existsSync);

let rewritten = 0;
const report = (path: string, isChanged: boolean) => {
  if (!isChanged) return;
  console.log(`${path}: rewritten`);
  rewritten++;
};
for (const path of planLogs) report(path, await migrateLog(path, isOldDeclared, DECLARED_RENAMES));
for (const path of planStates) report(path, await migrateState(path));
for (const path of specificationLogs) report(path, await migrateLog(path, isOldSpecification, SPECIFICATION_RENAMES));
const total = planLogs.length + planStates.length + specificationLogs.length;
console.log(`${rewritten} of ${total} files rewritten`);
