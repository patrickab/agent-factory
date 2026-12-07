/**
 * Seeds and reads memory stores for tests in memory-store's on-disk format, synchronously, under a test's own root.
 * - `writeStore` overwrites the given memories and documents and declares directories; every other file stays
 * - Seeded fact ids are `f<k>` counted from the newest (`f0`); facts added through the library get random ids
 * - A test sets `MEMORY_STORE_ROOT` to the same folder it passes as `root`
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

export type StoreSeed = { memories: Record<string, string[]>; docs: Record<string, string>; dirs?: string[]; descriptions?: Record<string, string>; updated?: Record<string, string> };

const MARKER = ".memory_store";
const SEEDED_TIME = "2000-01-01T00:00:00Z";

type StoredFact = { id: string; text: string; created: string | null; updated: string | null; retired: string | null; superseded_by: string | null };

function declaredDirs(folder: string): string[] {
  const marker = join(folder, MARKER);
  return existsSync(marker) ? (JSON.parse(readFileSync(marker, "utf8")).directories as string[]) : [];
}

function writeFile(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

export function writeStore(root: string, store: string, data: StoreSeed): void {
  const folder = join(root, store);
  const paths = [...Object.keys(data.memories), ...Object.keys(data.docs)];
  const firstSegments = paths.filter((path) => path.includes("/")).map((path) => path.split("/")[0]);
  const dirs = [...new Set([...declaredDirs(folder), ...(data.dirs ?? []), ...firstSegments])];
  writeFile(join(folder, MARKER), JSON.stringify({ directories: dirs }) + "\n");
  for (const [path, texts] of Object.entries(data.memories)) {
    const time = data.updated?.[path] ?? SEEDED_TIME;
    const facts: StoredFact[] = texts.map((text, index) => ({ id: `f${texts.length - 1 - index}`, text, created: time, updated: time, retired: null, superseded_by: null }));
    writeFile(join(folder, `${path}.json`), JSON.stringify({ description: data.descriptions?.[path] ?? "", facts }, null, 2) + "\n");
  }
  for (const [path, text] of Object.entries(data.docs)) writeFile(join(folder, path), text);
}

function storeFiles(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (name.startsWith(".")) return [];
    if (!statSync(path).isDirectory()) return [path];
    return existsSync(join(path, MARKER)) ? [] : storeFiles(path);
  });
}

export function readStore(root: string, store: string): StoreSeed {
  const folder = join(root, store);
  if (!existsSync(join(folder, MARKER))) return { memories: {}, docs: {} };
  const seed: Required<StoreSeed> = { memories: {}, docs: {}, dirs: declaredDirs(folder), descriptions: {}, updated: {} };
  for (const file of storeFiles(folder)) {
    const path = relative(folder, file).split(sep).join("/");
    if (path.endsWith(".md")) seed.docs[path] = readFileSync(file, "utf8");
    if (!path.endsWith(".json")) continue;
    const memoryPath = path.slice(0, -".json".length);
    const memory = JSON.parse(readFileSync(file, "utf8")) as { description?: string; facts?: StoredFact[] };
    // A run/ file of the factory may be JSON too; only a memory has facts.
    if (!Array.isArray(memory.facts)) continue;
    const active = memory.facts.filter((fact) => !fact.retired);
    if (active.length === 0) continue;
    seed.memories[memoryPath] = active.map((fact) => fact.text);
    seed.descriptions[memoryPath] = memory.description ?? "";
    seed.updated[memoryPath] = active.map((fact) => fact.updated ?? "").sort().at(-1) as string;
  }
  return seed;
}
