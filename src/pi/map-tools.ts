/**
 * The map tools of every agent over the `repo-map` package's directory pages: `map_read` and `map_write`.
 * - The store, the commit and the author come from the caller's context, never from the model; the write rules are the package's
 * - Every call leaves its line in the plan's map-use log (`map-use.ts`), also a refused write
 * - A scout's accepted writes (`scoutDir` in the context) are appended to its written log
 * - With `writes` in the context `map_write` refuses every other directory; nothing is written
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { obj, opt, str, type Schema, type Static } from "@earendil-works/pi-schema";
import { readPage, renderPage, repoStoreName, writeOverview, type Author, type Overview, type WriteResult } from "repo-map";
import { overviewState, recordMapUse, type MapUse } from "../agents/map-use.ts";
import type { AgentRole } from "../agents/agent-roles.ts";
import { directoryPath, writtenLog } from "../agents/scouts.ts";
import { toolError, toolText } from "./tool.ts";

export const MAP_TOOLS = ["map_read", "map_write"] as const;
export type MapToolName = (typeof MAP_TOOLS)[number];

/** Who calls the map tools: its role, the author its writes name, its plan (null: none) and pi session. */
export type MapAgent = { role: AgentRole; author: Author; plan: string | null; session: string };

/**
 * The map's store, a checkout of its repository and the commit pages are read at and writes checked against;
 * `writes`: the only directories `map_write` may write (a scout's); `scoutDir`: where its writes are recorded.
 */
export type MapToolContext = MapAgent & { store: string; cwd: string; commit: string; writes?: readonly string[]; scoutDir?: string };

/** The map context of the repository `cwd` is a checkout of, at `commit`. */
export async function mapToolContext(cwd: string, commit: string, agent: MapAgent): Promise<MapToolContext> {
  return { store: await repoStoreName(cwd), cwd, commit, ...agent };
}

const directoryName = (directory: string) => (directory === "" ? "the root" : directory);

/** `overview` as `renderPage` shows it, without files and child directories. */
function renderOverview(directory: string, commit: string, overview: Overview): string {
  return renderPage({ directory, commit, overview, files: [], children: [] });
}

type MapToolResult = ReturnType<typeof toolText>;
type MapTool<Params> = {
  label: string;
  description: string;
  promptSnippet: string;
  parameters: Schema<Params>;
  run: (params: Params, context: MapToolContext) => Promise<MapToolResult>;
};
type MapContextOf = (ctx: ExtensionContext) => Promise<MapToolContext>;
/** Registers one map tool under `name`; `context` is asked at every call. */
type MapToolRegistration = (pi: ExtensionAPI, name: MapToolName, context: MapContextOf) => void;

/** `tool`'s registration: its schema's type reaches `run`. */
function mapTool<Params>({ run, ...definition }: MapTool<Params>): MapToolRegistration {
  return (pi, name, context) =>
    pi.registerTool({
      name,
      ...definition,
      async execute(_toolCallId, params: Params, _signal, _onUpdate, ctx) {
        try {
          return await run(params, await context(ctx));
        } catch (error) {
          return toolError(`${name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      },
    });
}

const DIRECTORY_HINT = 'repository-relative, e.g. "src/pi"; "" is the root';

const READ_PARAMS = obj({ directory: opt(str({ description: `The directory (${DIRECTORY_HINT}); default the root` })) });
const WRITE_PARAMS = obj({
  directory: str({ description: `The directory (${DIRECTORY_HINT})` }),
  base: opt(str({ description: "The overview version you read; omit when it had none" })),
  text: opt(str({ description: "The new overview; omit to confirm the current one" })),
});

async function readDirectoryPage(params: Static<typeof READ_PARAMS>, context: MapToolContext): Promise<MapToolResult> {
  const { store, cwd, commit, role, session, plan } = context;
  const directory = directoryPath(params.directory ?? "");
  const page = await readPage(cwd, directory, { store, commit });
  await recordMapUse(plan, [{ kind: "read", role, session, directory, overview: overviewState(page.overview) }]);
  return toolText(renderPage(page));
}

async function writeDirectoryOverview(params: Static<typeof WRITE_PARAMS>, context: MapToolContext): Promise<MapToolResult> {
  const { store, cwd, commit, role, session, plan, author, writes, scoutDir } = context;
  const directory = directoryPath(params.directory);
  const recordWrite = (outcome: Extract<MapUse, { kind: "write" }>["outcome"]) =>
    recordMapUse(plan, [{ kind: "write", role, session, author: author.id, directory, outcome }]);
  if (writes !== undefined && !writes.includes(directory)) {
    await recordWrite("refused");
    const allowed = writes.length === 0 ? "no directory" : writes.map(directoryName).join(", ");
    return toolError(`map_write: you may write only ${allowed}; not ${directoryName(directory)}. Nothing was written`);
  }
  let written: WriteResult;
  try {
    written = await writeOverview({ store, repositoryDir: cwd, directory, base: params.base ?? null, author, text: params.text, commit });
  } catch (error) {
    await recordWrite("refused");
    throw error;
  }
  if (!written.ok) {
    await recordWrite("refused");
    return toolError(`map_write: the overview of ${directoryName(directory)} changed since version ${params.base ?? "(none)"}; nothing was written. The newer overview:\n\n${renderOverview(directory, commit, written.current)}`);
  }
  const isReplace = params.text !== undefined;
  await recordWrite(isReplace ? "replace" : "confirm");
  if (scoutDir !== undefined) await writtenLog(scoutDir).add({ path: directory }, author.id);
  return toolText(`${directoryName(directory)}: ${isReplace ? "replaced" : "confirmed"}, version ${written.overview.version}`, { directory, version: written.overview.version });
}

const TOOLS: Record<MapToolName, MapToolRegistration> = {
  map_read: mapTool({
    label: "Map read",
    description:
      "Read a directory's page of the repository's map: its overview (version, author, stale reasons, text), its files with their header comments and its child directories with their overview's first line.",
    promptSnippet: "Read a directory's page of the repository's map",
    parameters: READ_PARAMS,
    run: readDirectoryPage,
  }),
  map_write: mapTool({
    label: "Map write",
    description:
      "Write a directory's overview in the repository's map: what the directory is for, how its files and child directories connect, what holds across them; markdown, at most 4,000 characters.\n- `base`: the overview's version you read (map_read or your context shows it); omit when the page had no overview\n- Without `text`: confirms the current text as still true\n- Refused when the overview changed since `base`: the answer holds the newer one; nothing is written\n- A caller limited to its own directories (a scout's `writes`) is refused any other; nothing is written",
    promptSnippet: "Write or confirm a directory's overview in the repository's map",
    parameters: WRITE_PARAMS,
    run: writeDirectoryOverview,
  }),
};

/** Registers the map tools `names`; `context` is asked at every call. */
export function registerMapTools(pi: ExtensionAPI, names: readonly MapToolName[], context: MapContextOf): void {
  for (const name of names) TOOLS[name](pi, name, context);
}
