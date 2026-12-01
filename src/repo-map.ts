/**
 * The repository's map: one memory-store `<basename(repo)>`, its facts under `map/<area>/<subject>`, shared by all
 * plans of the repository. The one module that calls memory-store on a map path or names a map's store.
 * - A file holds several facts, each ending with its stamp `(explored at <commit>)`; a fact is stale or current
 *   against HEAD of the reader's checkout, computed at every read, never stored
 * - Every write runs under one lock per map store; the first read or write moves the facts of the plans' maps in
 * - Imports only Bun, `node:` and plain plugin modules: a scout's Pi child loads it
 */
import { basename, join } from "node:path";
import { git, primaryCheckout } from "./git.ts";
import { withLock } from "./lock.ts";
import { runCommand } from "./run.ts";
import { writtenLog } from "./scouts.ts";
import { factoryHome, loadSettings, resolveSettings } from "./settings.ts";
import { apply, create, ls, read } from "./store.ts";

export type MapFact = { id: string; text: string; commit: string | null; cites: string[]; changed: string[]; stale: boolean };
export type MapFile = { path: string; description: string; updated: string; facts: MapFact[] };
/** The map's store, a checkout of its repository and that checkout's HEAD. */
export type MapView = { store: string; cwd: string; commit: string };

const MAP_DIR = "map";
const UNSORTED_AREA = "unsorted";
const SEGMENT = /^[A-Za-z0-9._-]+$/;
// A file has an extension, or is one of the usual extensionless names.
const FILE_REFERENCE = /((?:[\w./-]+\.\w+|(?:[\w./-]*\/)?(?:Makefile|Dockerfile))):\d+/g;
const COMMIT_STAMP = /^\(explored at ([0-9a-f]+)\)\s*$/;
const FACT_START = /^- \[([0-9a-z]+)\] (.*)$/;
const LISTED_MEMORY = /^- (\S+) — (.*) · (\d+) facts · updated (\S+)/;
export const RENDERED_MAP_NOTE =
  "Current facts only, each file's in the order they were written; files by their last change, oldest first. A stale fact is left out: map_read without paths lists every file with its stale marks, map_read with paths shows a file whole.";
const MAX_DIFF_LISTING_CHARS = 1_000_000;

type StoredFact = { id: string; text: string };

/** The map's store of the repository whose primary checkout is `repo`. */
export function mapStore(repo: string): string {
  return basename(repo);
}

/** `map/<area>/<subject>` of `path` (`map/` added when missing); null for anything else. */
function mapPathOrNull(path: string): string | null {
  const trimmed = path.trim().replace(/^\/+/, "");
  const full = trimmed.startsWith(`${MAP_DIR}/`) ? trimmed : `${MAP_DIR}/${trimmed}`;
  const segments = full.split("/");
  const isValid = segments.length === 3 && segments.every((segment) => SEGMENT.test(segment) && segment !== "." && segment !== "..");
  return isValid ? full : null;
}

/** `map/<area>/<subject>` of `path`; throws for anything else. */
export function mapPath(path: string): string {
  const full = mapPathOrNull(path);
  if (full === null) throw new Error(`map path ${JSON.stringify(path)} must be map/<area>/<subject>, each segment of A-Z a-z 0-9 . _ -`);
  return full;
}

/** The map of the repository `cwd` is a checkout of. */
export async function mapOf(cwd: string): Promise<MapView> {
  const { primary } = await primaryCheckout(runCommand, cwd);
  return { store: mapStore(primary), cwd, commit: await git(runCommand, cwd, ["rev-parse", "HEAD"]) };
}

function stampedText(text: string, commit: string): string {
  return `${text.trimEnd()}\n(explored at ${commit})`;
}

const mapLock = (store: string) => join(factoryHome(), "locks", `${encodeURIComponent(store)}.map`);

/** Runs `act` holding the map's lock; `withLock` is not re-entrant, so `act` never takes it again. */
const underMapLock = <T>(store: string, act: () => Promise<T>) => withLock(mapLock(store), `the map of ${store} is busy`, Infinity, act);

type ListedMemory = { description: string; updated: string };

/** The memories under `dir` of `store` and below it, with their descriptions and last change; none when `dir` does not exist. */
async function listMemories(store: string, dir: string): Promise<Map<string, ListedMemory>> {
  const listing = await ls(store, dir);
  const memories = new Map<string, ListedMemory>();
  if (listing === null) return memories;
  for (const line of listing.text.split("\n")) {
    const match = LISTED_MEMORY.exec(line);
    if (match !== null && Number(match[3]) > 0) memories.set(match[1], { description: match[2], updated: match[4] });
  }
  for (const subdir of listing.dirs) for (const [path, listed] of await listMemories(store, subdir)) memories.set(path, listed);
  return memories;
}

/** A section of `memory-store read` with ids as facts: each runs from its `- [<id>] ` line to its stamp line, an unstamped one to the section's end. */
function parseFacts(section: string): StoredFact[] {
  const facts: StoredFact[] = [];
  let open: { id: string; lines: string[] } | null = null;
  for (const line of section.split("\n")) {
    const start: RegExpExecArray | null = open === null ? FACT_START.exec(line) : null;
    if (start !== null) open = { id: start[1], lines: [start[2]] };
    else if (open !== null) open.lines.push(line);
    if (open !== null && COMMIT_STAMP.test(line)) {
      facts.push({ id: open.id, text: open.lines.join("\n") });
      open = null;
    }
  }
  if (open !== null) facts.push({ id: open.id, text: open.lines.join("\n").trimEnd() });
  return facts;
}

/** The active facts of each of `paths`, newest first; none for a path without a memory. */
async function readFacts(store: string, paths: readonly string[]): Promise<StoredFact[][]> {
  const sections = await read(store, paths, "/", true);
  return sections.map((section) => (section === null ? [] : parseFacts(section)));
}

/** Retires `facts` of `path` oldest first, so the ids of the newer ones stay as they were read. */
const retireOps = (path: string, facts: readonly StoredFact[]) => [...facts].reverse().map(({ id }) => ({ op: "retire", path, id }));

/** Adds `facts` to `path` oldest first with their stored texts; the first add sets `description` when given. */
const addOps = (path: string, facts: readonly StoredFact[], description: string | undefined) =>
  [...facts].reverse().map(({ text }, order) => ({ op: "add", path, text, ...(order === 0 && description !== undefined ? { description } : {}) }));

/** Creates the map on first use and moves the facts of the plans' maps into it (contract: first use). */
async function ensureMap(store: string): Promise<void> {
  if ((await ls(store, MAP_DIR)) !== null) return;
  await underMapLock(store, async () => {
    if ((await ls(store, MAP_DIR)) !== null) return;
    await create(store, [MAP_DIR]);
    const nested = (await ls(store))?.stores ?? [];
    const described = new Set<string>();
    for (const planStore of nested) await movePlanMap(planStore, store, described);
  });
}

/** Moves every fact of `planStore`'s map into the map `store`; `described`: the targets that got a description already. */
async function movePlanMap(planStore: string, store: string, described: Set<string>): Promise<void> {
  const memories = await listMemories(planStore, MAP_DIR);
  const paths = [...memories.keys()];
  const factsByPath = await readFacts(planStore, paths);
  for (const [index, path] of paths.entries()) {
    const facts = factsByPath[index];
    if (facts.length === 0) continue;
    const segments = path.split("/");
    const target = segments.length === 3 ? mapPath(path) : `${MAP_DIR}/${UNSORTED_AREA}/${segments.slice(1).join("-")}`;
    const description = described.has(target) ? undefined : memories.get(path)?.description;
    described.add(target);
    await apply(store, addOps(target, facts, description));
    await apply(planStore, retireOps(path, facts));
  }
}

/** The paths changed between `commit` and `tip` in `cwd`; null when git does not know the commit. */
export async function changedPaths(cwd: string, commit: string, tip: string): Promise<Set<string> | null> {
  const result = await runCommand(["git", "diff", "--name-only", `${commit}..${tip}`], { cwd, maxStdoutChars: MAX_DIFF_LISTING_CHARS });
  if (result.exitCode !== 0) return null;
  return new Set(result.stdout.split("\n").filter((line) => line !== ""));
}

/**
 * The map's files with their active facts, each marked against `tip` (a commit; default HEAD of `cwd`); `paths`: only
 * these, in their order, a missing one left out.
 */
export async function readMap(store: string, cwd: string, paths?: readonly string[], tip?: string): Promise<MapFile[]> {
  await ensureMap(store);
  const head = tip ?? (await git(runCommand, cwd, ["rev-parse", "HEAD"]));
  const memories = await listMemories(store, MAP_DIR);
  const wanted = paths === undefined ? [...memories.keys()] : paths.map(mapPath).filter((path) => memories.has(path));
  const factsByPath = await readFacts(store, wanted);
  const changedByCommit = new Map<string, Promise<Set<string> | null>>();
  const changedSince = (commit: string) => {
    if (!changedByCommit.has(commit)) changedByCommit.set(commit, changedPaths(cwd, commit, head));
    return changedByCommit.get(commit) as Promise<Set<string> | null>;
  };
  const markFact = async ({ id, text }: StoredFact): Promise<MapFact> => {
    const commit = COMMIT_STAMP.exec(text.split("\n").at(-1) ?? "")?.[1] ?? null;
    const cites = [...new Set(Array.from(text.matchAll(FILE_REFERENCE), (match) => match[1]))];
    if (commit === null) return { id, text, commit, cites, changed: [], stale: true };
    if (commit === head) return { id, text, commit, cites, changed: [], stale: false };
    const changedSinceCommit = await changedSince(commit);
    const changed = changedSinceCommit === null ? [] : cites.filter((file) => changedSinceCommit.has(file.replace(/^\.\//, "")));
    return { id, text, commit, cites, changed, stale: changedSinceCommit === null || changed.length > 0 };
  };
  const files = wanted.map(async (path, index) => ({ path, ...(memories.get(path) as ListedMemory), facts: await Promise.all(factsByPath[index].map(markFact)) }));
  return (await Promise.all(files)).filter((file) => file.facts.length > 0);
}

/** One line per file: path, description, fact count, and the stale mark when a fact of it is stale. */
export function mapListing(files: readonly MapFile[]): string {
  return files
    .map(({ path, description, facts }) => {
      const staleCount = facts.filter((fact) => fact.stale).length;
      const line = `- ${path} — ${description} · ${facts.length} facts`;
      return staleCount === 0 ? line : `${line} [stale: ${staleCount} of ${facts.length}]`;
    })
    .join("\n");
}

/** The current facts of every file, oldest first, files by their last change (contract map-render: render). */
export function renderMap(files: readonly MapFile[]): string {
  const byLastChange = [...files].sort((a, b) => (a.updated === b.updated ? (a.path < b.path ? -1 : 1) : a.updated < b.updated ? -1 : 1));
  const sections = byLastChange.flatMap(({ path, description, facts }) => {
    const currentOldestFirst = facts.filter((fact) => !fact.stale).reverse();
    if (currentOldestFirst.length === 0) return [];
    return [[`### ${path} — ${description}`, ...currentOldestFirst.map((fact) => `- [${fact.id}] ${fact.text}`)].join("\n")];
  });
  return [RENDERED_MAP_NOTE, sections.length === 0 ? "(no current facts)" : sections.join("\n\n")].join("\n\n");
}

/**
 * The map of the repository `cwd` is a checkout of: its files, and its rendering when within `maxMapChars`, else null.
 * `tip`: the commit facts are stale-marked against; default HEAD of `cwd`.
 */
export async function agentMap(cwd: string, tip?: string): Promise<{ files: MapFile[]; rendered: string | null }> {
  const { primary } = await primaryCheckout(runCommand, cwd);
  const files = await readMap(mapStore(primary), cwd, undefined, tip);
  const rendered = renderMap(files);
  const { maxMapChars } = resolveSettings([await loadSettings(primary)]);
  return { files, rendered: rendered.length <= maxMapChars ? rendered : null };
}

const OVER_LIMIT_LINE = "The map is over its size limit: read a file's facts with map_read.";

/**
 * The map as an agent's context, the body under the one heading the context declarations give it.
 * - Within `maxMapChars`: the rendered map (current facts only)
 * - Over it: the `named` files whole (a missing one named), then the listing of the others
 * `tip`: the commit facts are stale-marked against, default HEAD of `cwd`.
 */
export async function mapPart(cwd: string, named: readonly string[], tip?: string): Promise<string> {
  const { files, rendered } = await agentMap(cwd, tip);
  if (rendered !== null) return rendered;
  const namedPaths = new Set(named.map((path) => mapPathOrNull(path) ?? path));
  const otherFiles = files.filter((file) => !namedPaths.has(file.path));
  const namedPart = namedFilesWhole(files, named);
  return [OVER_LIMIT_LINE, ...(namedPart === "" ? [] : [namedPart]), mapListing(otherFiles) || "(empty)"].join("\n\n");
}

/** The `named` files of `files` whole (`mapFacts`), a path that is no map file named as missing; "" for none. */
function namedFilesWhole(files: readonly MapFile[], named: readonly string[]): string {
  const namedPaths = named.map((path) => mapPathOrNull(path) ?? path);
  const namedFiles = files.filter((file) => namedPaths.includes(file.path));
  const missing = named.filter((_, index) => !namedFiles.some((file) => file.path === namedPaths[index]));
  const missingHeadings = missing.map((path) => `### ${path} (missing from the map)`);
  return [mapFacts(namedFiles), ...missingHeadings].filter((part) => part !== "").join("\n\n");
}

/**
 * The map as a module map part reads it, from one readMap of `cwd`'s repository (stale-marked against `tip`, default HEAD).
 * - listing: every map file's listing line, "(empty)" without files
 * - named: the `named` files whole, a missing one named; "" when `named` is empty
 */
export async function workMap(cwd: string, named: readonly string[], tip?: string): Promise<{ listing: string; named: string }> {
  const { primary } = await primaryCheckout(runCommand, cwd);
  const files = await readMap(mapStore(primary), cwd, undefined, tip);
  return { listing: mapListing(files) || "(empty)", named: namedFilesWhole(files, named) };
}

function staleMark(fact: MapFact): string {
  if (fact.commit === null) return "[stale: no stamp] ";
  if (fact.changed.length === 0) return "[stale: its commit is unknown here] ";
  return `[stale: changed ${fact.changed.join(", ")}] `;
}

/** The files whole: a heading per file, then every fact with its id, a stale one marked with the changed files it cites. */
export function mapFacts(files: readonly MapFile[]): string {
  return files
    .map(({ path, description, facts }) => {
      const factLines = facts.map((fact) => `- [${fact.id}] ${fact.stale ? staleMark(fact) : ""}${fact.text}`);
      return [`### ${path} — ${description}`, ...factLines].join("\n");
    })
    .join("\n\n");
}

/** The files `paths` whole (`mapFacts`), read in `cwd`; a path that is no map path or holds no fact is named as missing. */
export async function mapFactsOf(store: string, cwd: string, paths: readonly string[]): Promise<string> {
  const validPath = mapPathOrNull;
  const validPaths = paths.map(validPath).filter((path): path is string => path !== null);
  const files = await readMap(store, cwd, validPaths);
  const found = new Set(files.map((file) => file.path));
  const missing = paths.filter((path) => !found.has(validPath(path) ?? ""));
  const missingHeadings = missing.map((path) => `### ${path} (missing from the map)`);
  return [mapFacts(files), ...missingHeadings].filter((part) => part !== "").join("\n\n");
}

export interface MapWrite {
  store: string;
  commit: string;
  path: string;
  text: string;
  description?: string;
  id?: string;
  /** The scout's directory: the write is appended to its `written.jsonl`. */
  scoutDir?: string;
}

/** Adds a fact to the file `path`, or replaces its fact `id`; the text is stamped with `commit`. */
export async function mapWrite(write: MapWrite): Promise<{ op: "add" | "update"; path: string }> {
  const path = mapPath(write.path);
  if (write.text.trim() === "") throw new Error("map_write: text must not be empty");
  const text = stampedText(write.text, write.commit);
  const description = write.description?.trim() || undefined;
  const op = write.id === undefined ? "add" : "update";
  await ensureMap(write.store);
  await underMapLock(write.store, async () => {
    if (write.id === undefined) return apply(write.store, [{ op: "add", path, text, ...(description === undefined ? {} : { description }) }]);
    const describe = description === undefined ? [] : [{ op: "describe", path, description }];
    return apply(write.store, [{ op: "update", path, id: write.id, text }, ...describe]);
  });
  if (write.scoutDir !== undefined) await writtenLog(write.scoutDir).add({ op, path }, "scout");
  return { op, path };
}

/** The facts of `path` under the lock; throws when it holds none. */
async function factsToChange(store: string, path: string): Promise<StoredFact[]> {
  const [facts] = await readFacts(store, [path]);
  if (facts.length === 0) throw new Error(`${path} holds no fact in the map of ${store}`);
  return facts;
}

/** Retires the fact `id` of `path`; without `id` every fact of it. */
export async function mapRetire(store: string, path: string, id?: string): Promise<{ path: string; retired: number }> {
  const memoryPath = mapPath(path);
  await ensureMap(store);
  return underMapLock(store, async () => {
    const facts = await factsToChange(store, memoryPath);
    const retired = id === undefined ? facts : [{ id, text: "" }];
    await apply(store, retireOps(memoryPath, retired));
    return { path: memoryPath, retired: retired.length };
  });
}

/** Moves every fact of `from` into `into`, texts and stamps unchanged; `from` is left without a fact. */
export async function mapMove(store: string, from: string, into: string): Promise<{ from: string; into: string; moved: number }> {
  const [source, target] = [mapPath(from), mapPath(into)];
  await ensureMap(store);
  return underMapLock(store, async () => {
    const facts = await factsToChange(store, source);
    const [targetFacts] = await readFacts(store, [target]);
    const description = targetFacts.length === 0 ? (await listMemories(store, source.split("/").slice(0, 2).join("/"))).get(source)?.description : undefined;
    await apply(store, addOps(target, facts, description));
    await apply(store, retireOps(source, facts));
    return { from: source, into: target, moved: facts.length };
  });
}
