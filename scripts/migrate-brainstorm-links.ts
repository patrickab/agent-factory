/**
 * One-time: folds the brainstorm link fields `idea`, `closes_questions` and `ideas` into `from`.
 * Rewrites `<store>/brainstorm/run/{question,decision,specification}.jsonl` under the memory store root and drops their `.state.json` caches.
 * Reads raw JSON lines: the record definitions of src/brainstorm.ts no longer hold the old fields.
 * Run once at the deploy (`bun scripts/migrate-brainstorm-links.ts`) once every pi-host and supervisor session runs the new code, then delete this script.
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { memoryStoreRoot } from "../src/store.ts";
import { writeAtomic } from "../src/util.ts";

const LINKED_RECORDS = ["question", "decision", "specification"];
const LINK_FIELDS = ["from", "idea", "closes_questions", "ideas"] as const;
const OLD_FIELDS = LINK_FIELDS.slice(1);

type Links = Record<(typeof LINK_FIELDS)[number], string[]>;

/** Rewrites one record log; replays it to know each item's current links. */
function withLinksInFrom(original: string): string {
  const linksById = new Map<string, Links>();
  const migrateLine = (line: string): string => {
    if (!line.trim()) return line;
    const action = JSON.parse(line);
    if (!action.data) return line;
    const links = linksById.get(action.id) ?? { from: [], idea: [], closes_questions: [], ideas: [] };
    for (const field of LINK_FIELDS) if (field in action.data) links[field] = action.data[field];
    linksById.set(action.id, links);
    if (!OLD_FIELDS.some((field) => field in action.data)) return line;
    const data = { ...action.data };
    for (const field of OLD_FIELDS) delete data[field];
    data.from = [...new Set(LINK_FIELDS.flatMap((field) => links[field]))];
    return JSON.stringify({ ...action, data });
  };
  return original.split("\n").map(migrateLine).join("\n");
}

const root = memoryStoreRoot();
for (const runDirectory of new Bun.Glob("*/brainstorm/run").scanSync({ cwd: root, onlyFiles: false })) {
  for (const recordName of LINKED_RECORDS) {
    const file = join(root, runDirectory, `${recordName}.jsonl`);
    if (!existsSync(file)) continue;
    const original = readFileSync(file, "utf8");
    const migrated = withLinksInFrom(original);
    if (migrated === original) continue;
    await writeAtomic(file, migrated);
    rmSync(join(root, runDirectory, `${recordName}.state.json`), { force: true });
    console.log(`migrated ${file}`);
  }
}
