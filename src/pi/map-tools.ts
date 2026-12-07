/**
 * The map tools of every agent over the `repo-map` package: `map_read`, `map_write`, `map_retire`, `map_move` and
 * `module_map_write` (the module map's one-line descriptions).
 * - The store and the commit come from the caller's context, never from the model; the write rules are the package's
 * - A scout's writes (`scoutDir` in the context) are appended to its written log
 * - With `writes` in the context the writing tools refuse every other path; nothing is written
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { DESCRIPTION_PROMPT, headCommit, mapFactsOf, mapListing, mapMove, mapPath, mapRetire, mapWrite, readMap, removeDescriptions, repoStoreName, writeDescriptions } from "repo-map";
import { writtenLog } from "../scouts.ts";
import { toolError, toolText } from "./tool.ts";

export const MAP_TOOLS = ["map_read", "map_write", "map_retire", "map_move", "module_map_write"] as const;
export type MapToolName = (typeof MAP_TOOLS)[number];
/**
 * The map's store, a checkout of its repository and that checkout's HEAD; `by`: the writing role; `writes`: the only
 * paths the tools may write (a scout's); `scoutDir`: where its writes are recorded.
 */
export type MapToolContext = { store: string; cwd: string; commit: string; by: string; writes?: readonly string[]; scoutDir?: string };

/** The map context of the repository `cwd` is a checkout of, written by the role `by`. */
export async function mapToolContext(cwd: string, by: string): Promise<MapToolContext> {
  return { store: await repoStoreName(cwd), cwd, commit: await headCommit(cwd), by };
}

type MapToolResult = ReturnType<typeof toolText>;
type MapTool = {
  label: string;
  description: string;
  promptSnippet: string;
  parameters: { type: "object"; required: string[]; properties: Record<string, unknown> };
  /** The paths the call writes, checked against the context's `writes`. */
  writes: (params: Record<string, string>) => string[];
  run: (params: Record<string, unknown>, context: MapToolContext) => Promise<MapToolResult>;
};

const PATH_HINT = "map/<area>/<subject>, e.g. map/scouts/joining";

const TOOLS: Record<MapToolName, MapTool> = {
  map_read: {
    label: "Map read",
    description:
      "Read the repository's map. Without paths: the listing of its files (path, description, fact count, stale mark). With paths: those files whole, every fact with its id and, when stale, the changed files it cites.",
    promptSnippet: "Read the repository's map: its listing, or files with their facts and ids",
    parameters: { type: "object", required: [], properties: { paths: { type: "array", items: { type: "string" }, description: `Files to read whole (${PATH_HINT}); omit for the listing` } } },
    writes: () => [],
    async run(params, { store, cwd }) {
      const paths = params.paths as string[] | undefined;
      if (paths === undefined || paths.length === 0) return toolText(mapListing(await readMap(store, cwd)) || "(the map has no files yet)");
      return toolText(await mapFactsOf(store, cwd, paths));
    },
  },
  map_write: {
    label: "Map write",
    description:
      "Write a fact to the repository's map: what holds in the code, each claim with file:line.\n- Without `id`: adds a fact to the file; a new file needs `description`\n- With `id`: replaces that fact\n- The commit you explored at is stamped for you\n- A caller limited to its own paths (a scout's `writes`) is refused any other path; nothing is written",
    promptSnippet: "Add a fact to a map file, or replace one by its id",
    parameters: {
      type: "object",
      required: ["path", "text"],
      properties: {
        path: { type: "string", description: `The file on the subject (${PATH_HINT}): the existing one, else a new one` },
        text: { type: "string", description: "The fact: what holds, each claim with file:line" },
        description: { type: "string", description: "One line: what the file covers; required for a new file, replaces the file's" },
        id: { type: "string", description: "The id of the fact to replace (map_read shows it); omit to add" },
      },
    },
    writes: (params) => [params.path],
    async run(params, { store, commit, by, scoutDir }) {
      const { path, text, description, id } = params as { path: string; text: string; description?: string; id?: string };
      const written = await mapWrite({ store, commit, path, text, description, id });
      if (scoutDir !== undefined) await writtenLog(scoutDir).add({ op: written.op, path: written.path }, by);
      return toolText(`${written.op === "add" ? "added a fact to" : "replaced the fact in"} ${written.path}`, written);
    },
  },
  map_retire: {
    label: "Map retire",
    description: "Retire a fact of a map file that no longer holds, by its id; without `id` every fact of the file. A caller limited to its own paths is refused any other.",
    promptSnippet: "Retire a map fact that no longer holds",
    parameters: {
      type: "object",
      required: ["path"],
      properties: { path: { type: "string", description: `The file (${PATH_HINT})` }, id: { type: "string", description: "The fact's id; omit to retire the whole file" } },
    },
    writes: (params) => [params.path],
    async run(params, { store }) {
      const retired = await mapRetire(store, params.path as string, params.id as string | undefined);
      return toolText(`retired ${retired.retired} facts of ${retired.path}`, retired);
    },
  },
  map_move: {
    label: "Map move",
    description: "Move every fact of one map file into another, texts and stamps unchanged: to merge two files on one subject or to sort a file out of map/unsorted. A caller limited to its own paths needs both files among them.",
    promptSnippet: "Move a map file's facts into another file",
    parameters: {
      type: "object",
      required: ["from", "into"],
      properties: { from: { type: "string", description: `The file to empty (${PATH_HINT})` }, into: { type: "string", description: `The file that gets its facts (${PATH_HINT})` } },
    },
    writes: (params) => [params.from, params.into],
    async run(params, { store }) {
      const moved = await mapMove(store, params.from as string, params.into as string);
      return toolText(`moved ${moved.moved} facts from ${moved.from} into ${moved.into}`, moved);
    },
  },
  module_map_write: {
    label: "Module map write",
    description: `Write or remove one-line descriptions of the module map's paths (files, folders ending in \`/\`, relative to the repository root).\n\n${DESCRIPTION_PROMPT}`,
    promptSnippet: "Describe module map paths in one line each, or remove their descriptions",
    parameters: {
      type: "object",
      required: [],
      properties: {
        lines: {
          type: "array",
          description: "The descriptions to write",
          items: {
            type: "object",
            required: ["path", "line"],
            properties: { path: { type: "string", description: "The path as the module map shows it" }, line: { type: "string", description: "One line" } },
          },
        },
        remove: { type: "array", items: { type: "string" }, description: "Paths whose descriptions to remove; give `lines`, `remove` or both" },
      },
    },
    writes: () => [],
    async run(params, { cwd, by }) {
      const lines = (params.lines as { path: string; line: string }[] | undefined) ?? [];
      const remove = (params.remove as string[] | undefined) ?? [];
      if (lines.length === 0 && remove.length === 0) throw new Error("give `lines` or `remove`; nothing was written");
      if (lines.length > 0) await writeDescriptions(cwd, lines, by);
      if (remove.length > 0) await removeDescriptions(cwd, remove, by);
      return toolText(`wrote ${lines.length} lines, removed ${remove.length} paths`);
    },
  },
};

/** The paths of `paths` outside the context's `writes`; none when it has no `writes`. */
function forbiddenPaths(paths: readonly string[], writes: readonly string[] | undefined): string[] {
  if (writes === undefined) return [];
  return paths.filter((path) => !writes.includes(mapPath(path)));
}

/** Registers the map tools `names`; `context` is asked at every call. */
export function registerMapTools(pi: ExtensionAPI, names: readonly MapToolName[], context: (ctx: ExtensionContext) => Promise<MapToolContext>): void {
  for (const name of names) {
    const { writes, run, ...definition } = TOOLS[name];
    pi.registerTool({
      name,
      ...definition,
      async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
        try {
          const toolContext = await context(ctx);
          const outside = forbiddenPaths(writes(params as Record<string, string>), toolContext.writes);
          if (outside.length > 0) return toolError(`${name}: you may write only ${toolContext.writes?.join(", ")}; not ${outside.join(", ")}. Nothing was written`);
          return await run(params as Record<string, unknown>, toolContext);
        } catch (error) {
          return toolError(`${name}: ${error instanceof Error ? error.message : String(error)}. Read the file again (map_read) before the next write`);
        }
      },
    });
  }
}
