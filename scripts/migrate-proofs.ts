/**
 * One-time conversion of `proofs/*.jsonl` under the factory home from a declaration line and an optional end line to
 * `Log` lines: an `add` of the declaration and an `event` of the end. A file already converted (numeric `seq` on its
 * first line) is left as it is. Delete once it ran on every store.
 */
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { factoryHome } from "../src/settings.ts";
import { writeAtomic } from "../src/util.ts";

type OldDeclaration = { seq?: unknown; repo: string; branch: string; commit: string; origin: string | null; createdAt: string };
type OldEnd = { at: string } & Record<string, unknown>;

function parseLine(line: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(line) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

const directory = join(factoryHome(), "proofs");
const names = await readdir(directory).catch(() => [] as string[]);
for (const name of names.filter((file) => file.endsWith(".jsonl"))) {
  const path = join(directory, name);
  const lines = (await readFile(path, "utf8")).split("\n").filter((line) => line.trim() !== "");
  const [declaration, end] = lines.map(parseLine).filter((entry) => entry !== undefined) as [OldDeclaration?, OldEnd?];
  if (declaration === undefined || typeof declaration.seq === "number") continue;
  const { repo, branch, commit, origin } = declaration;
  const added = { seq: 1, at: declaration.createdAt, by: "factory", op: "add", id: "proof-1", data: { repo, branch, commit, origin: origin ?? "" } };
  const converted: object[] = [added];
  if (end !== undefined) {
    const { at, ...data } = end;
    converted.push({ seq: 2, at, by: "factory", op: "event", data });
  }
  await writeAtomic(path, converted.map((action) => `${JSON.stringify(action)}\n`).join(""));
  await rm(path.replace(/\.jsonl$/, ".state.json"), { force: true });
  console.log(`${path}: ${end === undefined ? "declaration" : `declaration and end ${String(end.state)}`}`);
}
