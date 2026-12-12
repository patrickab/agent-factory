/**
 * The map parts of a launch context, from the `repo-map` package: `taskMap` (a task's directories and their parents'
 * overviews) or `goalMap` (the root page, a bounded module map and the pages a goal names), with the overviews they
 * delivered for the map-use log (`deliveredUses`, `map-use.ts`); `taskMap` also yields the repository owner's writer
 * instructions for file notes, `goalMap` a count of file states under each named page (`stateCountsLine`).
 * - A map, instructions or count that cannot be read never fails a launch: its part names the error instead
 * - `pageOrNull` is the one read of a page that may be absent; `task/map-gaps.ts` reads it here
 */
import { statSync } from "node:fs";
import { join, posix } from "node:path";
import {
  headCommit,
  noteStates,
  readModuleMap,
  readPage,
  readWriterInstructions,
  renderPage,
  repoStoreName,
  RepoMapError,
  type DirectoryPath,
  type FileState,
  type Page,
  type StoreOptions,
} from "repo-map";
import type { AgentRole } from "./agent-roles.ts";
import type { ContextInput } from "./context-launcher.ts";
import { overviewState, type MapUse, type OverviewState } from "./map-use.ts";
import { errorText } from "../base/util.ts";

export type DeliveredOverview = { directory: string; overview: OverviewState };
/** The map parts of a launch context and the overviews they hold. */
export type MapContext = { inputs: Partial<Record<ContextInput, string>>; delivered: DeliveredOverview[] };

/** The most lines of the module map `goalMap` gives; a longer one is cut by depth. */
const MAP_TREE_LINE_BUDGET = 300;
const ROOT_DIRECTORY: DirectoryPath = "";
const MODULE_MAP_INDENT = "  ";

/** The `delivered` lines of a launch context's map, for `recordMapUse`. */
export function deliveredUses(delivered: readonly DeliveredOverview[], role: AgentRole, session: string): MapUse[] {
  return delivered.map((overview) => ({ kind: "delivered", role, session, ...overview }));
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

type PageReadOptions = StoreOptions & { commit: string };

/** The store of `dir` and the commit its pages are read at: `commit`, else HEAD. */
async function pageReadOptions(dir: string, commit: string | undefined): Promise<PageReadOptions> {
  return { store: await repoStoreName(dir), commit: commit ?? (await headCommit(dir)) };
}

/** Reads `dir`'s pages at one commit, each directory once; null for a directory that is none of the tree. */
function pageReader(dir: string, options: PageReadOptions): (directory: DirectoryPath) => Promise<Page | null> {
  const pages = new Map<DirectoryPath, Promise<Page | null>>();
  return (directory) => {
    if (!pages.has(directory)) pages.set(directory, pageOrNull(dir, directory, options));
    return pages.get(directory) as Promise<Page | null>;
  };
}

const parentOf = (path: string): DirectoryPath => (path.includes("/") ? posix.dirname(path) : ROOT_DIRECTORY);

const deliveredOf = (page: Page): DeliveredOverview => ({ directory: page.directory, overview: overviewState(page.overview) });

/** The map parts of a launch whose map cannot be read: the error, and where the agent reads the map. */
function unreadableMap(error: unknown): MapContext {
  return { inputs: { moduleMap: `The map could not be read (${errorText(error)}): read it with map_read.` }, delivered: [] };
}

/** One line counting `page`'s own files that are unexplored, stale or in state check, out of all, at `options.commit`. */
export async function stateCountsLine(repositoryDir: string, page: Page, options: PageReadOptions): Promise<string> {
  const entries = await noteStates(repositoryDir, page.files.map((file) => file.path), options);
  const count = (state: FileState) => entries.filter((entry) => entry.status.state === state).length;
  return `File notes of ${page.directory || "the root"}: ${count("unexplored")} unexplored, ${count("stale")} stale, ${count("check")} check, of ${entries.length} files`;
}

/** `stateCountsLine`, or the error that kept it from counting. */
export async function stateCountsOrError(repositoryDir: string, page: Page, options: PageReadOptions): Promise<string> {
  try {
    return await stateCountsLine(repositoryDir, page, options);
  } catch (error) {
    return `The file notes of ${page.directory || "the root"} could not be counted (${errorText(error)}).`;
  }
}

/** The repository owner's writer instructions for file notes; absent without any, the error when unreadable. */
async function writerInstructionsInput(dir: string): Promise<string | undefined> {
  try {
    return (await readWriterInstructions(dir)) ?? undefined;
  } catch (error) {
    return `They could not be read (${errorText(error)}).`;
  }
}

/** `directory` and every ancestor up to the root. */
function withAncestors(directory: DirectoryPath): DirectoryPath[] {
  const directories = [directory];
  for (let current = directory; current !== ROOT_DIRECTORY; current = parentOf(current)) directories.push(parentOf(current));
  return directories;
}

/**
 * The map of a task's `paths` (repository-relative files or directories; none = the root): the module map of their
 * directories, then the overviews of those directories and every ancestor, root first; and the writer instructions.
 * - A path's directory: itself when it ends in `/` or is a directory, else its dirname; then its nearest ancestor that
 *   is a directory of the tree, so a folder the task creates counts as its existing parent
 */
export async function taskMap(dir: string, paths: readonly string[], commit?: string): Promise<MapContext> {
  const writerInstructions = await writerInstructionsInput(dir);
  const map = await taskDirectoriesMap(dir, paths, commit);
  return { ...map, inputs: { ...map.inputs, writerInstructions } };
}

async function taskDirectoriesMap(dir: string, paths: readonly string[], commit: string | undefined): Promise<MapContext> {
  try {
    const page = pageReader(dir, await pageReadOptions(dir, commit));
    const nearestTreeDirectory = async (path: string): Promise<DirectoryPath> => {
      const trimmed = path.replace(/^\.\//, "").replace(/\/+$/, "");
      const isDirectory = path.endsWith("/") || statSync(join(dir, trimmed), { throwIfNoEntry: false })?.isDirectory() === true;
      let directory = isDirectory ? trimmed : parentOf(trimmed);
      while ((await page(directory)) === null) directory = parentOf(directory);
      return directory;
    };
    const taskDirectories = paths.length === 0 ? [ROOT_DIRECTORY] : [...new Set(await Promise.all(paths.map(nearestTreeDirectory)))];
    const overviewDirectories = [...new Set(taskDirectories.flatMap(withAncestors))].sort();
    const overviewPages = (await Promise.all(overviewDirectories.map(page))) as Page[];
    const overviews = overviewPages.map((overviewPage) => renderPage({ ...overviewPage, files: [], children: [] }));
    const moduleMap = await readModuleMap(dir, { directories: taskDirectories });
    return { inputs: { moduleMap, overviews: overviews.join("\n") }, delivered: overviewPages.map(deliveredOf) };
  } catch (error) {
    return unreadableMap(error);
  }
}

/** The depth of a module map line: its folders above. */
const lineDepth = (line: string): number => (line.length - line.trimStart().length) / MODULE_MAP_INDENT.length;

/** The module map within `MAP_TREE_LINE_BUDGET` lines: whole when it fits, else to the deepest level whose lines fit. */
function boundedModuleMap(moduleMap: string): string {
  const lines = moduleMap.split("\n").filter((line) => line !== "");
  if (lines.length <= MAP_TREE_LINE_BUDGET) return moduleMap;
  const linesDownTo = (depth: number) => lines.filter((line) => lineDepth(line) <= depth);
  let depth = 0;
  while (linesDownTo(depth + 1).length <= MAP_TREE_LINE_BUDGET) depth++;
  return linesDownTo(depth).map((line) => `${line}\n`).join("");
}

/** The path-like tokens of `goal` (a run of path characters holding a `/`), cleaned of a leading `./` and trailing punctuation. */
function goalPathTokens(goal: string): string[] {
  const tokens = goal.match(/[A-Za-z0-9._/-]+/g) ?? [];
  return tokens.filter((token) => token.includes("/")).map((token) => token.replace(/^\.\//, "").replace(/[/.,:]+$/, ""));
}

/**
 * The map of a goal: the root's page, the module map within `MAP_TREE_LINE_BUDGET` lines and the page of each
 * directory the goal names (a path token that is one, else its dirname when that is one), in order of first mention,
 * each followed by its `stateCountsLine`.
 */
export async function goalMap(dir: string, goal: string, commit?: string): Promise<MapContext> {
  try {
    const options = await pageReadOptions(dir, commit);
    const page = pageReader(dir, options);
    const rootPage = (await page(ROOT_DIRECTORY)) as Page;
    const namedPages: Page[] = [];
    for (const token of goalPathTokens(goal)) {
      const named = (await page(token)) ?? (await page(parentOf(token)));
      const isNew = named !== null && named.directory !== ROOT_DIRECTORY && !namedPages.includes(named);
      if (isNew) namedPages.push(named);
    }
    const moduleMap = boundedModuleMap(await readModuleMap(dir));
    const countLines = await Promise.all(namedPages.map((named) => stateCountsOrError(dir, named, options)));
    const pages = namedPages.map((named, index) => `${renderPage(named)}\n${countLines[index]}\n`).join("\n");
    return { inputs: { rootPage: renderPage(rootPage), moduleMap, pages }, delivered: [rootPage, ...namedPages].map(deliveredOf) };
  } catch (error) {
    return unreadableMap(error);
  }
}
