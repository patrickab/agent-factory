/**
 * One-time removal of the plan file (contract plan-specifications): `bun scripts/remove-plan-files.ts`, once at deploy.
 * - Deletes `run/plan-file.jsonl`, its lock `run/plan-file.lock` and its kept fold `run/plan-file.state.json` in every
 *   store `<store root>/<store>` and `<store root>/<repo dir>/<store>`: a plan's specifications live on its brainstorm record
 * - Prints one line per deleted file and the count; idempotent: a second run deletes nothing
 */
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { memoryStoreRoot } from "../src/store.ts";

const PLAN_FILE_NAMES = ["plan-file.jsonl", "plan-file.lock", "plan-file.state.json"];

const subdirs = (dir: string) => readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(dir, entry.name));

const root = memoryStoreRoot();
const storeDirs = subdirs(root).flatMap((dir) => [dir, ...subdirs(dir)]);
const planFiles = storeDirs.flatMap((store) => PLAN_FILE_NAMES.map((name) => join(store, "run", name))).filter(existsSync);
for (const path of planFiles) {
  rmSync(path, { recursive: true });
  console.log(`deleted ${path}`);
}
console.log(`${planFiles.length} files deleted`);
