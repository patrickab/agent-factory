/**
 * The map gaps of a change (contract map-turn-check): changed code files without a header comment, and overviews the
 * change made stale, read with repo-map's `readPage` at a commit (a snapshot of the coder's worktree).
 * - A path the page does not list (deleted, a test file, ignored) is never headerless
 * - A stale overview counts only for reasons on a path of the change or a directory holding one
 * - A directory with no overview or absent at the commit is no gap
 */
import { readPage, RepoMapError, type DirectoryPath, type Page, type StaleReason, type StoreOptions } from "repo-map";

/** Extensions of the files a header comment is asked for; markup, docs and data files never. */
const CODE_EXTENSIONS = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "sh", "go", "rs", "java", "kt", "c", "h", "cpp", "hpp", "cs", "swift", "rb", "php", "lua", "sql", "css", "scss"]);

export type StaleOverview = { directory: DirectoryPath; reasons: StaleReason[] };
export type MapGaps = { headerless: string[]; staleOverviews: StaleOverview[] };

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

/** The page of `directory`, null when it is no directory of the tree at the commit. */
export async function pageOrNull(repositoryDir: string, directory: DirectoryPath, options: StoreOptions & { commit: string }): Promise<Page | null> {
  try {
    return await readPage(repositoryDir, directory, options);
  } catch (error) {
    if (error instanceof RepoMapError && error.code === "no_such_directory") return null;
    throw error;
  }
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
  return { headerless: headerless.sort(), staleOverviews };
}
