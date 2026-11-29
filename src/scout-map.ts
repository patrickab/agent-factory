/**
 * A scout's writes to the map: `map_write {path, description, text}` (`pi/scout-map-write.ts`) runs `mapWrite`.
 * - The store and the commit come from the scout's environment, never from the model
 * - Every text ends with `explored at <commit>`; every write is appended to the scout's `written.jsonl`
 * - A fact cites its files as `file:line`; it is stale when one of them changed between its commit and the tip.
 *   Computed when the listing is shown (`markStaleFacts`), never stored: writing the fact again stamps it again
 * - Imports only Bun, `node:` and plain plugin modules: the scout's Pi child loads it through its extension
 */
import { appendFile } from "node:fs/promises";
import { join } from "node:path";
import { withLock } from "./lock.ts";
import { runCommand } from "./run.ts";
import { factoryHome } from "./settings.ts";
import { apply, create, facts, read } from "./store.ts";

export const SCOUT_DIR_ENV = "FACTORY_SCOUT_DIR";
export const SCOUT_STORE_ENV = "FACTORY_SCOUT_STORE";
export const SCOUT_COMMIT_ENV = "FACTORY_SCOUT_COMMIT";

const SEGMENT = /^[A-Za-z0-9._-]+$/;

/** The memory path of `path` under `map/` (`map/` added when missing); throws for anything else. */
export function mapPath(path: string): string {
  const trimmed = path.trim().replace(/^\/+/, "");
  const full = trimmed.startsWith("map/") ? trimmed : `map/${trimmed}`;
  const segments = full.split("/");
  if (segments.length < 2 || segments.some((segment) => !SEGMENT.test(segment) || segment === "." || segment === "..")) {
    throw new Error(`map_write: path ${JSON.stringify(path)} must be segments of A-Z a-z 0-9 . _ - under map/`);
  }
  return full;
}

/** The text as it is stored: the scout's, then the commit it explored at. */
export function stampedText(text: string, commit: string): string {
  return `${text.trimEnd()}\n(explored at ${commit})`;
}

// A file has an extension, or is one of the usual extensionless names.
const FILE_REFERENCE = /((?:[\w./-]+\.\w+|(?:[\w./-]*\/)?(?:Makefile|Dockerfile))):\d+/g;
const MAX_DIFF_LISTING_CHARS = 1_000_000;
const COMMIT_STAMP = /\(explored at ([0-9a-f]+)\)\s*$/;
/** The map path a `memory-store ls` line lists, undefined for another line. */
export const listedPath = (line: string): string | undefined => /^- (map\/\S+)/.exec(line)?.[1];

/** The commit a fact was explored at and the files its `file:line` references cite; null for a text without a stamp. */
export function factSources(text: string): { commit: string; files: string[] } | null {
  const commit = COMMIT_STAMP.exec(text)?.[1];
  if (commit === undefined) return null;
  return { commit, files: [...new Set(Array.from(text.matchAll(FILE_REFERENCE), (match) => match[1]))] };
}

/** A fact is stale when a file it cites is among the paths changed since its commit; null: the commit is unknown here. */
export function isFactStale(files: readonly string[], commit: string, tip: string, changedPaths: ReadonlySet<string> | null): boolean {
  if (commit === tip) return false;
  if (changedPaths === null) return true;
  return files.some((file) => changedPaths.has(file.replace(/^\.\//, "")));
}

/** The paths changed between `commit` and `tip` in `cwd`; null when git does not know the commit (rebased away). */
export async function changedPaths(cwd: string, commit: string, tip: string): Promise<Set<string> | null> {
  const result = await runCommand(["git", "diff", "--name-only", `${commit}..${tip}`], { cwd, maxStdoutChars: MAX_DIFF_LISTING_CHARS });
  if (result.exitCode !== 0) return null;
  return new Set(result.stdout.split("\n").filter((line) => line !== ""));
}

/** The `memory-store ls` text of `map/` with every stale fact's line marked `[stale]`; `withCitedFiles`: each fact's cited files on a line below it. */
export async function markStaleFacts(listing: string, store: string, cwd: string, tip: string, withCitedFiles = false): Promise<string> {
  const lines = listing.split("\n");
  const paths = lines.flatMap((line) => listedPath(line) ?? []);
  const texts = await read(store, paths, cwd);
  const changedByCommit = new Map<string, Set<string> | null>();
  const stalePaths = new Set<string>();
  const citedFiles = new Map<string, string[]>();
  for (const [index, text] of texts.entries()) {
    const sources = text === null ? null : factSources(text);
    if (sources === null) continue;
    citedFiles.set(paths[index], sources.files);
    if (!changedByCommit.has(sources.commit)) changedByCommit.set(sources.commit, await changedPaths(cwd, sources.commit, tip));
    if (isFactStale(sources.files, sources.commit, tip, changedByCommit.get(sources.commit) ?? null)) stalePaths.add(paths[index]);
  }
  return lines
    .map((line) => {
      const path = listedPath(line) ?? "";
      const marked = stalePaths.has(path) ? `${line} [stale]` : line;
      const files = citedFiles.get(path) ?? [];
      return withCitedFiles && files.length > 0 ? `${marked}\n    cites: ${files.join(", ")}` : marked;
    })
    .join("\n");
}

export interface MapWrite {
  store: string;
  commit: string;
  path: string;
  description: string;
  text: string;
  /** The scout's directory: the write is appended to its `written.jsonl`. */
  scoutDir?: string;
}

/** Adds the fact, or updates the path's newest one; resolves with what it did. */
export async function mapWrite(write: MapWrite): Promise<{ op: "add" | "update"; path: string }> {
  const path = mapPath(write.path);
  const description = write.description.trim();
  if (description === "") throw new Error("map_write: description must not be empty");
  if (write.text.trim() === "") throw new Error("map_write: text must not be empty");
  const text = stampedText(write.text, write.commit);
  // Idempotent: declares `map` in a store that lacks it, keeps the store's other directories.
  await create(write.store, ["map"]);
  // Under the store's map lock: two scouts that both find no fact would each add one.
  const mapLock = join(factoryHome(), "locks", `${encodeURIComponent(write.store)}.map`);
  const op = await withLock(mapLock, `the map of ${write.store} is busy`, Infinity, async (): Promise<"add" | "update"> => {
    const newest = (await facts(write.store, path))[0]?.id;
    const ops = newest === undefined ? [{ op: "add", path, description, text }] : [{ op: "update", path, id: newest, text }, { op: "describe", path, description }];
    await apply(write.store, ops);
    return newest === undefined ? "add" : "update";
  });
  if (write.scoutDir !== undefined) await appendFile(join(write.scoutDir, "written.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), op, path })}\n`);
  return { op, path };
}
