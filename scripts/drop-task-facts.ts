/**
 * One-time removal of a task body's `facts` (map paths): `bun scripts/drop-task-facts.ts`, once at deploy, after
 * spec-27's scripts (`migrate-wave-specifications.ts`), since both rebuild waves through `rebuildWaveState`.
 * - Every wave log linked from `wavesDir()`: `facts` leaves each task of a `tasks` event and each `update` event;
 *   each rewritten wave's kept fold and index entry are rebuilt by the full replay (`rebuildWaveState`)
 * - Every task record (`<factoryHome>/tasks/<id>.json`): `facts` leaves its start payload
 * - Idempotent: a log or record without `facts` is not written; prints what it rewrote
 */
import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { listTasks, writeTask } from "../src/tasks.ts";
import { ifMissing, writeAtomic } from "../src/util.ts";
import { isWaveId, wavePath, wavesDir } from "../src/wave-poke.ts";
import { rebuildWaveState } from "../src/waves.ts";

type Json = Record<string, unknown>;

const START_COMMAND = "/factory start ";

function withoutFacts(data: Json): Json {
  const { facts: _facts, ...rest } = data;
  return rest;
}

/** `data` of a wave log line without `facts`, or null when it names none. */
function droppedFacts(data: Json): Json | null {
  if (data.kind === "update") return "facts" in data ? withoutFacts(data) : null;
  if (data.kind !== "tasks") return null;
  const tasks = data.tasks as Json[];
  if (!tasks.some((task) => "facts" in task)) return null;
  return { ...data, tasks: tasks.map(withoutFacts) };
}

/** Rewrites the wave log at `path`: whether any line changed; a dangling link has none. */
async function dropFromLog(path: string): Promise<boolean> {
  const content = await ifMissing(readFile(path, "utf8"), null);
  if (content === null) return false;
  let isChanged = false;
  const rewritten = content.split("\n").map((text) => {
    if (text.trim() === "") return text;
    const line = JSON.parse(text) as Json;
    const data = droppedFacts(line.data as Json);
    if (data === null) return text;
    isChanged = true;
    return JSON.stringify({ ...line, data });
  });
  if (isChanged) await writeAtomic(path, rewritten.join("\n"));
  return isChanged;
}

const ids = readdirSync(wavesDir()).filter(isWaveId);
let rewrittenWaves = 0;
for (const id of ids) {
  if (!(await dropFromLog(wavePath(id)))) continue;
  const fold = await rebuildWaveState(id);
  console.log(`wave ${id} ${fold.tag}: facts dropped`);
  rewrittenWaves += 1;
}
console.log(`${rewrittenWaves} of ${ids.length} waves rewritten`);

const records = await listTasks();
let rewrittenTasks = 0;
for (const record of records) {
  if (!record.start.startsWith(START_COMMAND)) continue;
  const payload = JSON.parse(record.start.slice(START_COMMAND.length)) as Json;
  if (!("facts" in payload)) continue;
  await writeTask({ ...record, start: `${START_COMMAND}${JSON.stringify(withoutFacts(payload))}` });
  console.log(`task ${record.id} ${record.title}: facts dropped`);
  rewrittenTasks += 1;
}
console.log(`${rewrittenTasks} of ${records.length} tasks rewritten`);
