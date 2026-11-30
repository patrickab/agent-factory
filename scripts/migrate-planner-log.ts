/**
 * One-time conversion of `planners/<store>/log.jsonl` under the factory home from `{at, ...event}` lines to `Log`
 * event lines. A file already converted (numeric `seq` on its first line) is left as it is. Delete once it ran on every store.
 */
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { factoryHome } from "../src/settings.ts";
import { writeAtomic } from "../src/util.ts";

type OldEvent = { at: string; seq?: unknown } & Record<string, unknown>;

function parseLine(line: string): OldEvent | undefined {
  try {
    return JSON.parse(line) as OldEvent;
  } catch {
    return undefined;
  }
}

const root = join(factoryHome(), "planners");
const stores = await readdir(root).catch(() => [] as string[]);
for (const store of stores) {
  const path = join(root, store, "log.jsonl");
  const text = await readFile(path, "utf8").catch(() => undefined);
  if (text === undefined) continue;
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  if (typeof parseLine(lines[0] ?? "")?.seq === "number") continue;
  const entries = lines.map(parseLine).filter((entry) => entry !== undefined);
  const converted = entries.map(({ at, ...data }, index) => ({ seq: index + 1, at, by: "factory", op: "event", data }));
  await writeAtomic(path, converted.map((action) => `${JSON.stringify(action)}\n`).join(""));
  await rm(path.replace(/\.jsonl$/, ".state.json"), { force: true });
  console.log(`${path}: ${converted.length} planner events`);
}
