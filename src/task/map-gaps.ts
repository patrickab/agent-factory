/**
 * The map gaps of a change (contract map-turn-check): changed code files without a header comment, and overviews the
 * change made stale, read with repo-map's `readPage` at a commit (a snapshot of the coder's worktree).
 * - A path the page does not list (deleted, a test file, ignored) is never headerless
 * - A stale overview counts only for reasons on a path of the change or a directory holding one
 * - A directory with no overview or absent at the commit is no gap
 * - Stale notes (`staleNotes`, contract map-notes): the one rule a task's merge is refused by, also asked at the merge
 *   (`merge.ts`); only files of the module tree that have content count, repo-map's `noteStates` decides each state
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { confirmNotes, noteStates, type Author, type DirectoryPath, type StaleReason, type StoreOptions } from "memory-store/repo-map";
import { pageOrNull } from "../agents/context-map.ts";

/** Extensions of the files a header comment is asked for; markup, docs and data files never. */
const CODE_EXTENSIONS = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "sh", "go", "rs", "java", "kt", "c", "h", "cpp", "hpp", "cs", "swift", "rb", "php", "lua", "sql", "css", "scss"]);

export type StaleOverview = { directory: DirectoryPath; reasons: StaleReason[] };
export type MapGaps = { headerless: string[]; staleOverviews: StaleOverview[]; staleNotes: string[] };
export const NO_MAP_GAPS: MapGaps = { headerless: [], staleOverviews: [], staleNotes: [] };

const isCodeFile = (path: string): boolean => CODE_EXTENSIONS.has(path.split(".").at(-1) ?? "");

const parentOf = (path: string): DirectoryPath => path.split("/").slice(0, -1).join("/");

/** Whether `path` lies inside `directory` (a DirectoryPath, "" the root). */
const isInside = (path: string, directory: DirectoryPath): boolean => directory === "" || path.startsWith(`${directory}/`);

/** The directories holding `paths` and every ancestor of them, the root included. */
function directoriesAbove(paths: string[]): DirectoryPath[] {
  const directories = new Set<DirectoryPath>([""]);
  for (const path of paths) {
    for (let directory = parentOf(path); directory !== ""; directory = parentOf(directory)) directories.add(directory);
  }
  return [...directories].sort();
}

/**
 * The paths among `paths` whose note is stale, sorted; `options.commit` absent: the working tree.
 * Paths that are no file of the module tree (test files, excluded, deleted) are left out by `noteStates`.
 */
export async function staleNotes(repositoryDir: string, paths: readonly string[], options: StoreOptions & { commit?: string }): Promise<string[]> {
  const entries = await noteStates(repositoryDir, paths, options);
  // repo-map marks a noted file without content stale; at a commit a noted file always has content, on the working
  // tree a tracked file removed from disk has none.
  const hasContent = (path: string) => options.commit !== undefined || existsSync(join(repositoryDir, path));
  return entries.filter((entry) => entry.status.state === "stale" && hasContent(entry.path)).map((entry) => entry.path);
}

/** Store under its new path the note each of `paths` carries from a moved file, checked against the working tree; the confirmed paths. */
export async function confirmCarriedNotes(repositoryDir: string, paths: readonly string[], options: StoreOptions & { author: Author }): Promise<string[]> {
  const { author, ...storeOptions } = options;
  const entries = await noteStates(repositoryDir, paths, storeOptions);
  const carried = entries.filter((entry) => entry.carriedFrom !== undefined).map((entry) => entry.path);
  if (carried.length === 0) return [];
  const confirmed = await confirmNotes({ repositoryDir, paths: carried, author, ...storeOptions });
  return confirmed.map((entry) => entry.path);
}

/** The gaps the change of `paths` leaves in the map of `repositoryDir` at `options.commit`. */
export async function mapGaps(repositoryDir: string, paths: string[], options: StoreOptions & { commit: string }): Promise<MapGaps> {
  const directories = directoriesAbove(paths);
  const pages = (await Promise.all(directories.map((directory) => pageOrNull(repositoryDir, directory, options)))).filter((page) => page !== null);
  const isChangeReason = (reason: StaleReason) => paths.some((path) => path === reason.path || isInside(path, reason.path));

  const changed = new Set(paths);
  const headerless = pages.flatMap((page) => page.files.filter((file) => changed.has(file.path) && isCodeFile(file.path) && file.header === null).map((file) => file.path));
  const staleOverviews = pages.flatMap((page) => {
    const reasons = page.overview?.stale.filter(isChangeReason) ?? [];
    return reasons.length === 0 ? [] : [{ directory: page.directory, reasons }];
  });
  return { headerless: headerless.sort(), staleOverviews, staleNotes: await staleNotes(repositoryDir, paths, options) };
}
