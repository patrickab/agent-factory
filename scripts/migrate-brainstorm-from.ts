/**
 * One-time: gives every brainstorm `add` action stored before the `from` field `from: []`.
 * Rewrites every `<store>/brainstorm/run/<record>.jsonl` under the memory store root and drops its `<record>.state.json` cache.
 * Run once at the deploy (`bun scripts/migrate-brainstorm-from.ts`), then delete this script.
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { BRAINSTORM_RECORDS } from "../src/brainstorm.ts";
import { memoryStoreRoot } from "../src/store.ts";
import { writeAtomic } from "../src/util.ts";

function withFrom(line: string): string {
  if (!line.trim()) return line;
  const action = JSON.parse(line);
  const lacksFrom = action.op === "add" && action.data && !("from" in action.data);
  if (!lacksFrom) return line;
  return JSON.stringify({ ...action, data: { ...action.data, from: [] } });
}

const root = memoryStoreRoot();
for (const runDirectory of new Bun.Glob("*/brainstorm/run").scanSync({ cwd: root, onlyFiles: false })) {
  for (const recordName of BRAINSTORM_RECORDS) {
    const file = join(root, runDirectory, `${recordName}.jsonl`);
    if (!existsSync(file)) continue;
    const original = readFileSync(file, "utf8");
    const migrated = original.split("\n").map(withFrom).join("\n");
    if (migrated === original) continue;
    await writeAtomic(file, migrated);
    rmSync(join(root, runDirectory, `${recordName}.state.json`), { force: true });
    console.log(`migrated ${file}`);
  }
}
