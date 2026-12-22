/**
 * The map parts of a launch context, from the `repo-map` package's index and views, with the directories whose views
 * they deliver for the map-use log (`deliveredUses`, `map-use.ts`; the index counts as no delivery):
 * - `goalMap` (orchestrator, architect): the index with files, and the `full` views of the directories a goal names
 * - `taskMap` (coder, documenter, reviewer, scout): the index of directories only, the `description` views of the task's
 *   directories, and the repository owner's writer instructions for file notes
 * - A map or instructions that cannot be read never fail a launch: the part names the error and points to `map_read`
 * - `pageOrNull` is the one read of a page that may be absent; `task/map-gaps.ts` reads it here
 * - `agentMapView` (`map.agentView`): every part a role's launch may hold, rendered as above, with token estimates
 */
import { statSync } from "node:fs";
import { join, posix } from "node:path";
import {
  headCommit,
  readMapViews,
  readPage,
  readRepositoryIndex,
  readWriterInstructions,
  renderMapViews,
  renderRepositoryIndex,
  repoStoreName,
  RepoMapError,
  type DirectoryMapView,
  type DirectoryPath,
  type MapDetail,
  type Page,
  type RepositoryIndex,
  type StoreOptions,
} from "memory-store/repo-map";
import type { MapAgentView, MapPartKind, MapViewPart, MapViewRole } from "../answers.ts";
import { CHARS_PER_TOKEN } from "./agent-contexts.ts";
import type { AgentRole } from "./agent-roles.ts";
import type { ContextInput } from "./context-launcher.ts";
import { directoryOverviewState, type MapUse, type OverviewState } from "./map-use.ts";
import { errorText } from "../base/util.ts";

export type DeliveredOverview = { directory: string; overview: OverviewState };
/** The map parts of a launch context and the overviews they hold. */
export type MapContext = { inputs: Partial<Record<ContextInput, string>>; delivered: DeliveredOverview[] };

const ROOT_DIRECTORY: DirectoryPath = "";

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

type MapReadOptions = StoreOptions & { commit: string };

/** The store of `dir` and the commit its map is read at: `commit`, else HEAD. */
async function mapReadOptions(dir: string, commit: string | undefined): Promise<MapReadOptions> {
  return { store: await repoStoreName(dir), commit: commit ?? (await headCommit(dir)) };
}

const parentOf = (path: string): DirectoryPath => (path.includes("/") ? posix.dirname(path) : ROOT_DIRECTORY);

const indexDirectories = (index: RepositoryIndex): Set<DirectoryPath> => new Set(index.directories.map((directory) => directory.path));

/** The index rendered, and the views of `directories` at `detail` with the overviews they deliver. */
async function mapContext(dir: string, index: RepositoryIndex, directories: DirectoryPath[], detail: MapDetail, options: MapReadOptions): Promise<MapContext> {
  const mapIndex = renderRepositoryIndex(index);
  if (directories.length === 0) return { inputs: { mapIndex }, delivered: [] };
  const views = (await readMapViews(dir, { directories, detail }, options)) as DirectoryMapView[];
  const delivered = views.map((view) => ({ directory: view.path, overview: directoryOverviewState(view.state) }));
  return { inputs: { mapIndex, mapViews: renderMapViews(views) }, delivered };
}

/** The map parts of a launch whose map cannot be read: the error, and where the agent reads the map. */
function unreadableMap(error: unknown): MapContext {
  return { inputs: { mapIndex: `The map could not be read (${errorText(error)}): read it with map_read.` }, delivered: [] };
}

/** The repository owner's writer instructions for file notes; absent without any, the error when unreadable. */
async function writerInstructionsInput(dir: string): Promise<string | undefined> {
  try {
    return (await readWriterInstructions(dir)) ?? undefined;
  } catch (error) {
    return `They could not be read (${errorText(error)}).`;
  }
}

/**
 * The map of a task's `paths` (repository-relative files or directories; none = the root): the index of directories
 * and the `description` views of the task's directories; and the writer instructions.
 * - A path's directory: itself when it ends in `/` or is a directory, else its dirname; then its nearest ancestor that
 *   is a directory of the map, so a folder the task creates counts as its existing parent
 */
export async function taskMap(dir: string, paths: readonly string[], commit?: string): Promise<MapContext> {
  const writerInstructions = await writerInstructionsInput(dir);
  const map = await taskDirectoriesMap(dir, paths, commit);
  return { ...map, inputs: { ...map.inputs, writerInstructions } };
}

async function taskDirectoriesMap(dir: string, paths: readonly string[], commit: string | undefined): Promise<MapContext> {
  try {
    const options = await mapReadOptions(dir, commit);
    const index = await readRepositoryIndex(dir, options);
    const mapDirectories = indexDirectories(index);
    const nearestMapDirectory = (path: string): DirectoryPath => {
      const trimmed = path.replace(/^\.\//, "").replace(/\/+$/, "");
      const isDirectory = path.endsWith("/") || statSync(join(dir, trimmed), { throwIfNoEntry: false })?.isDirectory() === true;
      let directory = isDirectory ? trimmed : parentOf(trimmed);
      while (directory !== ROOT_DIRECTORY && !mapDirectories.has(directory)) directory = parentOf(directory);
      return directory;
    };
    const taskDirectories = paths.length === 0 ? [ROOT_DIRECTORY] : [...new Set(paths.map(nearestMapDirectory))];
    return await mapContext(dir, index, taskDirectories, "description", options);
  } catch (error) {
    return unreadableMap(error);
  }
}

function mapViewPart(name: string, path: DirectoryPath, kind: MapPartKind, text: string): MapViewPart {
  return { name, path, kind, chars: text.length, tokens: Math.ceil(text.length / CHARS_PER_TOKEN), text };
}

const tokensOf = (parts: readonly MapViewPart[]): number => parts.reduce((sum, part) => sum + part.tokens, 0);

/**
 * What a launch of `role` sees of the map at HEAD: the parts every launch holds (`always`: goalMap's index with files,
 * or taskMap's index of directories and writer instructions) and one part per directory a goal or task may name
 * (`on-demand`: its view at the role's detail), each rendered exactly as `goalMap` and `taskMap` render it.
 * - A map that cannot be read answers no parts and a `note` naming the error
 */
export async function agentMapView(dir: string, role: MapViewRole): Promise<MapAgentView> {
  const isGoalRole = role === "orchestrator";
  let index: RepositoryIndex;
  let views: DirectoryMapView[];
  try {
    const options = await mapReadOptions(dir, undefined);
    index = await readRepositoryIndex(dir, { ...options, files: isGoalRole });
    const directories = index.directories.map((directory) => directory.path);
    views = (await readMapViews(dir, { directories, detail: isGoalRole ? "full" : "description" }, options)) as DirectoryMapView[];
  } catch (error) {
    const note = `No map: it could not be read (${errorText(error)}).`;
    return { repo: dir, role, parts: [], alwaysTokens: 0, onDemandTokens: 0, totalTokens: 0, note };
  }
  const alwaysParts = [mapViewPart(isGoalRole ? "module map" : "map index", ROOT_DIRECTORY, "always", renderRepositoryIndex(index))];
  const writerInstructions = isGoalRole ? undefined : await writerInstructionsInput(dir);
  if (writerInstructions !== undefined) alwaysParts.push(mapViewPart("writer instructions", ROOT_DIRECTORY, "always", writerInstructions));
  const onDemandParts = views.map((view) => mapViewPart(view.path === ROOT_DIRECTORY ? "(repository root)" : `${view.path}/`, view.path, "on-demand", renderMapViews([view])));
  const alwaysTokens = tokensOf(alwaysParts);
  const onDemandTokens = tokensOf(onDemandParts);
  return { repo: dir, role, parts: [...alwaysParts, ...onDemandParts], alwaysTokens, onDemandTokens, totalTokens: alwaysTokens + onDemandTokens };
}

/** The path-like tokens of `goal` (a run of path characters holding a `/`), cleaned of a leading `./` and trailing punctuation. */
function goalPathTokens(goal: string): string[] {
  const tokens = goal.match(/[A-Za-z0-9._/-]+/g) ?? [];
  return tokens.filter((token) => token.includes("/")).map((token) => token.replace(/^\.\//, "").replace(/[/.,:]+$/, ""));
}

/**
 * The map of a goal: the index with files and the `full` views of the directories the goal names (a path token that
 * is a directory of the map, else its dirname when that is one), in order of first mention, each once.
 */
export async function goalMap(dir: string, goal: string, commit?: string): Promise<MapContext> {
  try {
    const options = await mapReadOptions(dir, commit);
    const index = await readRepositoryIndex(dir, { ...options, files: true });
    const mapDirectories = indexDirectories(index);
    const namedDirectory = (token: string): DirectoryPath | undefined => {
      if (mapDirectories.has(token)) return token;
      const parent = token.includes("/") ? posix.dirname(token) : undefined;
      return parent !== undefined && mapDirectories.has(parent) ? parent : undefined;
    };
    const namedDirectories = goalPathTokens(goal).flatMap((token) => namedDirectory(token) ?? []);
    return await mapContext(dir, index, [...new Set(namedDirectories)], "full", options);
  } catch (error) {
    return unreadableMap(error);
  }
}
