/**
 * One-time migration to a wave's `specifications` and its goal stored once: `bun scripts/migrate-wave-specifications.ts`, once at deploy.
 * - Every wave log linked from `wavesDir()`: the declaration's and `update` events' `goals` become `specifications`;
 *   their `request` is dropped where it equals their `goal`
 * - Each rewritten wave's `fold.json` and index entry are rebuilt by the full replay (`rebuildWaveState`)
 * - Idempotent: a log without an old field is not written
 */
import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { ifMissing, writeAtomic } from "../src/util.ts";
import { isWaveId, wavePath, wavesDir } from "../src/wave-poke.ts";
import { rebuildWaveState } from "../src/waves.ts";

type Json = Record<string, unknown>;

const isWaveEntry = (line: Json, data: Json) => line.seq === 1 || data.kind === "update";
const hasRequestCopy = (data: Json) => data.request !== undefined && data.request === data.goal;

/** `data` with `goals` renamed in place and a `request` that copies its `goal` dropped. */
function migrateData(data: Json): Json {
  const entries = Object.entries(data).filter(([key]) => !(key === "request" && hasRequestCopy(data)));
  return Object.fromEntries(entries.map(([key, value]) => [key === "goals" ? "specifications" : key, value]));
}

/** Rewrites the wave log at `path`: whether any line changed; a dangling link has none. */
async function migrateLog(path: string): Promise<boolean> {
  const content = await ifMissing(readFile(path, "utf8"), null);
  if (content === null) return false;
  const lines = content.split("\n");
  let isChanged = false;
  const migrated = lines.map((text) => {
    if (text.trim() === "") return text;
    const line = JSON.parse(text) as Json;
    const data = line.data as Json;
    const needsMigration = isWaveEntry(line, data) && ("goals" in data || hasRequestCopy(data));
    if (!needsMigration) return text;
    isChanged = true;
    return JSON.stringify({ ...line, data: migrateData(data) });
  });
  if (isChanged) await writeAtomic(path, migrated.join("\n"));
  return isChanged;
}

const ids = readdirSync(wavesDir()).filter(isWaveId);
let rewritten = 0;
for (const id of ids) {
  if (!(await migrateLog(wavePath(id)))) continue;
  const fold = await rebuildWaveState(id);
  console.log(`${id} ${fold.tag}: specifications and goal rewritten`);
  rewritten += 1;
}
console.log(`${rewritten} of ${ids.length} waves rewritten`);
