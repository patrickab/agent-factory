/**
 * One-time conversion of every memory store to live-only facts and map facts with a files line. Idempotent: a second
 * run changes nothing. Prints per store what it changed.
 * - Drops retired facts and the `retired`/`superseded_by` keys; deletes a memory file left without facts
 * - Adds `files: …` before the stamp of a map fact from its `file:line` cites that exist at the stamp commit
 * - Deletes Log `.state.json` caches and each repository store's `module-map` description Log
 * Run once at the deploy (`bun scripts/migrate-map-facts.ts`); the supervisor then deletes it in a commit (no wave
 * deletes it). The old shapes are read here only.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { writeAtomic } from "memory-store";
import { memoryStoreRoot } from "../src/store.ts";

type Fact = { id: string; text: string; created: string; updated: string; retired?: unknown; superseded_by?: unknown };
type Memory = { facts: Fact[] } & Record<string, unknown>;
type StoreCounts = { rewritten: number; converted: number; withoutFiles: number; deleted: number };

// The old repo-map FILE_REFERENCE, carried here only
const FILE_REFERENCE = /((?:[\w./-]+\.\w+|(?:[\w./-]*\/)?(?:Makefile|Dockerfile))):\d+/g;
const STAMP = /^\(explored at ([0-9a-f]+)\)$/;
const MAP_FILE = /(^|\/)map\/[^/]+\/[^/]+\.json$/;

const root = memoryStoreRoot();
const treeCache = new Map<string, Set<string> | null>();

function treeFiles(repository: string, commit: string): Set<string> | null {
  const key = `${repository}@${commit}`;
  if (!treeCache.has(key)) {
    const listing = spawnSync("git", ["ls-tree", "-r", "--name-only", commit], { cwd: repository, encoding: "utf8" });
    const isListed = existsSync(repository) && listing.status === 0;
    treeCache.set(key, isListed ? new Set(listing.stdout.split("\n").filter(Boolean)) : null);
  }
  return treeCache.get(key)!;
}

/** The fact's text with a files line before its stamp, or null when it has none to gain. */
function withFilesLine(text: string, repository: string): string | null {
  const lines = text.split("\n");
  const stamp = STAMP.exec(lines.at(-1) ?? "");
  if (!stamp || lines.some((row) => row.startsWith("files: "))) return null;
  const tree = treeFiles(repository, stamp[1]!);
  if (!tree) return null;
  const cited = [...text.matchAll(FILE_REFERENCE)].map((match) => match[1]!);
  const files = [...new Set(cited)].filter((file) => tree.has(file));
  if (files.length === 0) return null;
  return [...lines.slice(0, -1), `files: ${files.join(", ")}`, lines.at(-1)].join("\n");
}

async function convertMemory(file: string, repository: string, counts: StoreCounts): Promise<void> {
  const original = readFileSync(file, "utf8");
  const memory = JSON.parse(original) as Memory;
  const isMapFile = MAP_FILE.test(file);
  const facts = memory.facts
    .filter((fact) => !fact.retired)
    .map(({ retired: _retired, superseded_by: _supersededBy, ...fact }) => {
      const converted = isMapFile ? withFilesLine(fact.text, repository) : null;
      if (converted) counts.converted++;
      else if (isMapFile && STAMP.test(fact.text.split("\n").at(-1) ?? "") && !fact.text.includes("\nfiles: ")) counts.withoutFiles++;
      return converted ? { ...fact, text: converted } : fact;
    });
  if (facts.length === 0) {
    rmSync(file);
    counts.deleted++;
    return;
  }
  const migrated = `${JSON.stringify({ ...memory, facts }, null, 2)}\n`;
  if (JSON.stringify(JSON.parse(migrated)) === JSON.stringify(memory)) return;
  await writeAtomic(file, migrated);
  counts.rewritten++;
}

async function convertDir(dir: string, storeDir: string, repository: string, counts: StoreCounts): Promise<void> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await convertDir(path, storeDir, repository, counts);
    else if (entry.name.endsWith(".state.json")) {
      if (existsSync(path.replace(/\.state\.json$/, ".jsonl"))) {
        rmSync(path);
        counts.deleted++;
      }
    } else if (entry.name.endsWith(".json")) {
      const isMemory = Array.isArray((JSON.parse(readFileSync(path, "utf8")) as Partial<Memory>).facts);
      if (isMemory) await convertMemory(path, repository, counts);
    }
  }
}

for (const store of readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
  const storeDir = join(root, store.name);
  const counts: StoreCounts = { rewritten: 0, converted: 0, withoutFiles: 0, deleted: 0 };
  await convertDir(storeDir, storeDir, join(homedir(), "git", store.name), counts);
  for (const name of ["module-map.jsonl", "module-map.lock"]) {
    const path = join(storeDir, name);
    if (!existsSync(path)) continue;
    rmSync(path);
    counts.deleted++;
  }
  console.log(
    `${relative(root, storeDir)}: ${counts.rewritten} files rewritten, ${counts.converted} facts converted, ` +
      `${counts.withoutFiles} facts left without files, ${counts.deleted} files deleted`,
  );
}
