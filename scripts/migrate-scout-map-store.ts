/**
 * One-time migration to the scout's `map_store` field: `bun scripts/migrate-scout-map-store.ts`, once at deploy.
 * - Every `scout.jsonl` under `<factory home>/scouts/`: the `store` of its add ops becomes `map_store`
 * - Idempotent: an add op without `store` is kept as it is; a leftover `scout.state.json` is ignored by memory-store
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { factoryHome } from "../src/settings.ts";

/** Rewrites one scout log; true when it changed. */
function migrateScoutLog(logPath: string): boolean {
  let changedOps = 0;
  const lines = readFileSync(logPath, "utf8").split("\n");
  const migrated = lines.map((line) => {
    if (line === "") return line;
    const entry = JSON.parse(line);
    if (entry.op !== "add" || !("store" in entry.data)) return line;
    const { store, ...rest } = entry.data;
    entry.data = { ...rest, map_store: store };
    changedOps++;
    return JSON.stringify(entry);
  });
  if (changedOps === 0) return false;
  writeFileSync(logPath, migrated.join("\n"));
  console.log(`${logPath}: store -> map_store`);
  return true;
}

const scoutsDir = join(factoryHome(), "scouts");
const callerDirs = existsSync(scoutsDir) ? readdirSync(scoutsDir).map((name) => join(scoutsDir, name)) : [];
const scoutLogs = callerDirs.flatMap((callerDir) => readdirSync(callerDir).map((name) => join(callerDir, name, "scout.jsonl")));
const rewritten = scoutLogs.filter((logPath) => existsSync(logPath) && migrateScoutLog(logPath));
console.log(`${rewritten.length} scout logs rewritten`);
