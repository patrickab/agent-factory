/**
 * One-time conversion of `decisions/*.jsonl` under the factory home from `{at, card}` lines to `Log` event lines.
 * A file already converted (numeric `seq` on its first line) is left as it is. Delete once it ran on every store.
 */
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { factoryHome } from "../src/settings.ts";
import { writeAtomic } from "../src/util.ts";

type OldDecision = { at: string; card: unknown; seq?: unknown };

function parseLine(line: string): OldDecision | undefined {
  try {
    return JSON.parse(line) as OldDecision;
  } catch {
    return undefined;
  }
}

const directory = join(factoryHome(), "decisions");
const names = await readdir(directory).catch(() => [] as string[]);
for (const name of names.filter((file) => file.endsWith(".jsonl"))) {
  const path = join(directory, name);
  const lines = (await readFile(path, "utf8")).split("\n").filter((line) => line.trim() !== "");
  if (typeof parseLine(lines[0] ?? "")?.seq === "number") continue;
  const by = `supervisor:${decodeURIComponent(name.slice(0, -".jsonl".length))}`;
  const entries = lines.map(parseLine).filter((entry) => entry !== undefined);
  const converted = entries.map((entry, index) => ({ seq: index + 1, at: entry.at, by, op: "event", data: { card: entry.card } }));
  await writeAtomic(path, converted.map((action) => `${JSON.stringify(action)}\n`).join(""));
  await rm(path.replace(/\.jsonl$/, ".state.json"), { force: true });
  console.log(`${path}: ${converted.length} decisions`);
}
