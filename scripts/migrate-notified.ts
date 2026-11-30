/**
 * One-time conversion of `notified.jsonl` under the factory home from `{key, at}` lines to `Log` add lines of `sending`.
 * A file already converted (numeric `seq` on its first line) is left as it is. Delete once it ran on every store.
 */
import { readFile, rm } from "node:fs/promises";
import { notifiedPath } from "../src/notified.ts";
import { writeAtomic } from "../src/util.ts";

type OldSending = { key: string; at: string; seq?: unknown };

function parseLine(line: string): OldSending | undefined {
  try {
    return JSON.parse(line) as OldSending;
  } catch {
    return undefined;
  }
}

const path = notifiedPath();
const lines = (await readFile(path, "utf8").catch(() => "")).split("\n").filter((line) => line.trim() !== "");
if (lines.length > 0 && typeof parseLine(lines[0])?.seq !== "number") {
  const entries = lines.map(parseLine).filter((entry) => entry !== undefined);
  const converted = entries.map((entry, index) => ({ seq: index + 1, at: entry.at, by: "factory", op: "add", id: `sending-${index + 1}`, data: { key: entry.key } }));
  await writeAtomic(path, converted.map((action) => `${JSON.stringify(action)}\n`).join(""));
  await rm(path.replace(/\.jsonl$/, ".state.json"), { force: true });
  console.log(`${path}: ${converted.length} sendings`);
}
