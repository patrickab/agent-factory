/**
 * The memory store: the one place that calls the `memory-store` library in-process.
 * - `apply` and `create` throw `failed` naming each failed op; `read` gives null for a path not found
 * - `facts` and `ls` say "not there" only for a missing store, path or (`ls`) undeclared directory; any other
 *   `MemoryStoreError` (a corrupt file) propagates
 * - Imports only Bun, `node:`, plain plugin modules and the `memory-store` package: the task runner and the scout's Pi child load it
 */
import { applyMemoryOps, createMemoryStore, defaultRoot, listMemories, MemoryStoreError, readMemories, readMemory, renderList, type MemoryOpResult } from "memory-store";
import { FactoryError } from "./util.ts";

const NOT_THERE_CODES: readonly string[] = ["not_found", "memory_store_missing"];
const NOT_LISTED_CODES: readonly string[] = [...NOT_THERE_CODES, "undeclared_directory"];

function isMemoryStoreErrorOf(error: unknown, codes: readonly string[]): boolean {
  return error instanceof MemoryStoreError && codes.includes(error.code);
}

/** Where memory-store keeps its stores: `MEMORY_STORE_ROOT`, else `~/.pi/memory_store`. */
export function memoryStoreRoot(): string {
  return defaultRoot();
}

async function mustSucceed<T>(command: string, store: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!(error instanceof MemoryStoreError)) throw error;
    throw new FactoryError("failed", `memory-store ${command} ${store} failed: ${error.code}: ${error.message}`);
  }
}

/** Applies `ops` to `store`; ops that succeed stay applied when others fail. */
export async function apply(store: string, ops: unknown[]): Promise<MemoryOpResult[]> {
  const results = await mustSucceed("apply", store, () => applyMemoryOps(store, ops));
  const failures = results.flatMap((result) => (result.ok ? [] : [`${String(result.op)} ${String(result.path)}: ${result.error}: ${result.message}`]));
  if (failures.length > 0) throw new FactoryError("failed", `memory-store apply ${store} failed: ${failures.join("; ")}`);
  return results;
}

/** Creates `store` when missing and declares `dirs` in it; idempotent. */
export async function create(store: string, dirs: readonly string[]): Promise<void> {
  await mustSucceed("create", store, () => createMemoryStore(store, [...dirs]));
}

/**
 * The texts of `paths`, in one read, each without its header; null for one that is not found. Each path's section
 * starts at its `## <path>` header, found in order after the one before. `withIds`: keep the `[<id>] ` of each fact.
 */
export async function read(store: string, paths: readonly string[], withIds = false): Promise<(string | null)[]> {
  if (paths.length === 0) return [];
  const lines = (await readMemories(store, paths, { ids: withIds })).split("\n");
  const isHeader = (line: string, path: string) => line === `## ${path}` || line.startsWith(`## ${path} — `);
  const starts: number[] = [];
  for (const path of paths) {
    const from = starts.length === 0 ? 0 : (starts.at(-1) as number) + 1;
    const at = lines.findIndex((line, index) => index >= from && isHeader(line, path));
    if (at < 0) throw new Error(`memory-store read ${store}: no section for ${path}`);
    starts.push(at);
  }
  return paths.map((path, index) => {
    if (lines[starts[index]].startsWith(`## ${path} — not_found`)) return null;
    return lines.slice(starts[index] + 1, starts[index + 1] ?? lines.length).join("\n").trim();
  });
}

/** The facts of the memory `path`, newest first; none when it does not exist. */
export async function facts(store: string, path: string): Promise<{ id: string; text: string }[]> {
  try {
    const memory = await readMemory(store, path);
    return memory.facts.map((fact) => ({ id: fact.id, text: fact.text }));
  } catch (error) {
    if (isMemoryStoreErrorOf(error, NOT_THERE_CODES)) return [];
    throw error;
  }
}

/**
 * The listing of `dir` (the store's root when omitted): the CLI's text, its subdirectories, its memories then
 * documents, the stores nested in it; null when it does not exist.
 */
export async function ls(store: string, dir?: string): Promise<{ text: string; dirs: string[]; facts: string[]; stores: string[] } | null> {
  try {
    const listing = await listMemories(store, dir ?? "");
    const names = [...listing.memories.map((memory) => memory.path), ...listing.documents.map((document) => document.path)];
    return { text: renderList(listing), dirs: listing.directories, facts: names, stores: listing.memoryStores };
  } catch (error) {
    if (isMemoryStoreErrorOf(error, NOT_LISTED_CODES)) return null;
    throw error;
  }
}
