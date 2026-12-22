/**
 * The map tools of every agent over the `repo-map` package: `map_read` and `map_write`.
 * - `map_read`: without a path the repository index (`files: true` adds each directory's files); a list of `directories`
 *   or of `files` answers their views at the context's commit (default detail: full for one path, description for several);
 *   an unknown path is answered as unknown in its entry and fails nothing else
 * - A supervisor session gets `map_read` only (`registerSupervisorMapRead`): its cwd's checkout at HEAD, nothing logged;
 *   it registers hidden until the user asks for the factory, then direct (task sessions always register theirs direct)
 * - `map_write`: a structured overview (or its confirm), a file note, a batch of notes or a confirm of notes; notes are
 *   checked against the working tree of `cwd`
 * - A batch writes each note on its own, as a single note call would: a refused entry never blocks the others
 * - The store, the commit and the author come from the caller's context, never from the model; the rules are the package's
 *   (`NOTE_READER_GUIDANCE`, `NOTE_WRITER_GUIDANCE`, `OVERVIEW_WRITER_GUIDANCE` embedded unchanged)
 * - Map-use log (`map-use.ts`): one `read` line per found directory of a directories read (index and file reads log
 *   nothing) and a line per write, also a refused one
 * - A scout's accepted writes (`scoutDir` in the context) are appended to its written log
 * - With `writes` in the context `map_write` refuses every other directory's overview; notes are not limited by it
 * - `MAP_TOOL_SPECS`: the same tools without Pi, which the agent tool table (`agent-tools.ts`) serves to a scout
 */
import type { ExtensionAPI, ExtensionContext, ToolExposure } from "@earendil-works/pi-coding-agent";
import { arr, bool, obj, oneOf, opt, str, union, type Schema, type Static } from "@earendil-works/pi-schema";
import {
  confirmNotes,
  NOTE_READER_GUIDANCE,
  NOTE_WRITER_GUIDANCE,
  OVERVIEW_WRITER_GUIDANCE,
  readMapViews,
  readRepositoryIndex,
  renderMapViews,
  renderPage,
  renderRepositoryIndex,
  headCommit,
  repoStoreName,
  writeNote,
  writeOverview,
  type Author,
  type FileEntry,
  type MapDetail,
  type MapViewRequest,
  type Overview,
  type WriteResult,
} from "memory-store/repo-map";
import { directoryOverviewState, recordMapUse, type MapUse, type NoteOutcome } from "../agents/map-use.ts";
import type { AgentRole } from "../agents/agent-roles.ts";
import { directoryPath, writtenLog } from "../agents/scouts.ts";
import { toolError, toolText } from "./tool.ts";

export const MAP_TOOLS = ["map_read", "map_write"] as const;
export type MapToolName = (typeof MAP_TOOLS)[number];

/** Who calls the map tools: its role, the author its writes name, its plan (null: none) and pi session. */
export type MapAgent = { role: AgentRole; author: Author; plan: string | null; session: string };

/** The map's store, a checkout of its repository and the commit pages are read at and writes checked against. */
type MapLocation = { store: string; cwd: string; commit: string };

/** `writes`: the only directories `map_write` may write (a scout's); `scoutDir`: where its writes are recorded. */
export type MapToolContext = MapAgent & MapLocation & { writes?: readonly string[]; scoutDir?: string };

async function mapLocation(cwd: string, commit: string): Promise<MapLocation> {
  return { store: await repoStoreName(cwd), cwd, commit };
}

/** The map context of the repository `cwd` is a checkout of, at `commit`. */
export async function mapToolContext(cwd: string, commit: string, agent: MapAgent): Promise<MapToolContext> {
  return { ...(await mapLocation(cwd, commit)), ...agent };
}

const directoryName = (directory: string) => (directory === "" ? "the root" : directory);

/** `overview` as `renderPage` shows it, without files and child directories. */
function renderOverview(directory: string, commit: string, overview: Overview): string {
  return renderPage({ directory, commit, overview, files: [], children: [] });
}

type MapToolResult = ReturnType<typeof toolText> & { isError?: boolean };
type MapToolDefinition<Params> = { label: string; description: string; promptSnippet: string; parameters: Schema<Params> };
export type MapTool<Params, Context> = MapToolDefinition<Params> & { run: (params: Params, context: Context) => Promise<MapToolResult> };
type MapContextOf<Context = MapToolContext> = (ctx: ExtensionContext) => Promise<Context>;
/** Registers one map tool under `name`; `context` is asked at every call; `exposure` defaults to direct. */
type MapToolRegistration<Context = MapToolContext> = (
  pi: ExtensionAPI,
  name: MapToolName,
  context: MapContextOf<Context>,
  exposure?: ToolExposure,
) => void;

/** `tool`'s registration: its schema's type reaches `run`. */
function mapTool<Params, Context>({ run, ...definition }: MapTool<Params, Context>): MapToolRegistration<Context> {
  return (pi, name, context, exposure) =>
    pi.registerTool({
      name,
      exposure: exposure ?? "direct",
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
const FILE_HINT = 'repository-relative, e.g. "src/pi/tool.ts"';
const lines = (description: string) => arr(str(), { description: `${description}, one line each` });
/** The most notes one `map_write` batch takes. */
const MAX_BATCH_NOTES = 150;

const MAP_DETAILS = ["summary", "description", "full"] as const satisfies readonly MapDetail[];
const READ_PARAMS = obj({
  directories: opt(arr(str(), { description: `Directories (${DIRECTORY_HINT}): their views`, minItems: 1 })),
  files: opt(
    union([arr(str(), { minItems: 1 }), bool()], {
      description: `A list of files (${FILE_HINT}): their views, a file's full view holds the content hash a note write passes back; \`true\` without \`directories\`: the index with each directory's files`,
    }),
  ),
  detail: opt(oneOf(MAP_DETAILS, { description: "Views: summary, description or full; default full for one path, description for several" })),
});
type ReadParams = Static<typeof READ_PARAMS>;
const NOTE_REQUIRED_FIELDS = {
  file: str({ description: `Note: the file (${FILE_HINT})` }),
  contentHash: str({ description: "Note: the content hash map_read gave for the file" }),
  summary: str({ description: "Note and overview: one line" }),
  description: str({ description: "Note: what the file does and why it exists; overview: what the directory is for and how its parts connect" }),
  consumes: lines("Note: what the file takes"),
  provides: lines("Note: what the file offers"),
};
const NOTE_OPTIONAL_FIELDS = {
  invariants: opt(lines("Note: what must hold")),
  state: opt(lines("Note: the state it keeps")),
  facts: opt(lines("Note: free facts")),
  entry: opt(str({ description: "Note: one line, what a reader enters the system through here; omit when nothing" })),
};
const NOTE_PARAMS = obj({ ...NOTE_REQUIRED_FIELDS, ...NOTE_OPTIONAL_FIELDS });
const WRITE_PARAMS = obj({
  directory: opt(str({ description: `Overview: the directory (${DIRECTORY_HINT})` })),
  base: opt(str({ description: "Overview: the version you read; omit when it had none" })),
  boundaries: opt(lines("Overview: what the directory must not depend on and who may depend on it")),
  file: opt(NOTE_REQUIRED_FIELDS.file),
  contentHash: opt(NOTE_REQUIRED_FIELDS.contentHash),
  summary: opt(NOTE_REQUIRED_FIELDS.summary),
  description: opt(NOTE_REQUIRED_FIELDS.description),
  consumes: opt(NOTE_REQUIRED_FIELDS.consumes),
  provides: opt(NOTE_REQUIRED_FIELDS.provides),
  ...NOTE_OPTIONAL_FIELDS,
  notes: opt(
    arr(NOTE_PARAMS, { description: `Notes: 1 to ${MAX_BATCH_NOTES} notes, each with a single note's fields`, minItems: 1, maxItems: MAX_BATCH_NOTES }),
  ),
  confirm: opt(lines("Confirm: the files whose notes still hold")),
});
type WriteParams = Static<typeof WRITE_PARAMS>;
type WriteField = keyof WriteParams;
type OverviewParams = { directory: string } & Pick<WriteParams, "base" | "summary" | "description" | "boundaries">;
type NoteParams = Static<typeof NOTE_PARAMS>;

/** The fields each mode of `map_write` requires and allows; a call names exactly one mode's. */
const WRITE_MODES = {
  overview: { required: ["directory", "summary"], optional: ["base", "description", "boundaries"] },
  overviewConfirm: { required: ["directory"], optional: ["base"] },
  note: { required: ["file", "contentHash", "summary", "description", "consumes", "provides"], optional: ["invariants", "state", "facts", "entry"] },
  notes: { required: ["notes"], optional: [] },
  confirm: { required: ["confirm"], optional: [] },
} satisfies Record<string, { required: WriteField[]; optional: WriteField[] }>;
type WriteMode = keyof typeof WRITE_MODES;

function writeModeOf(params: WriteParams): WriteMode | undefined {
  const given = (Object.keys(params) as WriteField[]).filter((field) => params[field] !== undefined);
  const isModeOf = ({ required, optional }: { required: WriteField[]; optional: WriteField[] }) =>
    required.every((field) => given.includes(field)) && given.every((field) => required.includes(field) || optional.includes(field));
  return (Object.keys(WRITE_MODES) as WriteMode[]).find((mode) => isModeOf(WRITE_MODES[mode]));
}

/** `map_read` at `location`; a directories read is logged for `reader`, nothing for null. */
async function readMap(params: ReadParams, location: MapLocation, reader: MapAgent | null): Promise<MapToolResult> {
  const { store, cwd, commit } = location;
  const { directories, files, detail } = params;
  const fileList = Array.isArray(files) ? files : undefined;
  if (directories !== undefined && files !== undefined) return toolError("map_read: give `directories` or `files`, not both");
  if (directories === undefined && fileList === undefined) {
    if (detail !== undefined) return toolError("map_read: `detail` needs `directories` or `files`");
    return toolText(renderRepositoryIndex(await readRepositoryIndex(cwd, { store, commit, files: files === true })));
  }
  const paths = directories?.map(directoryPath) ?? fileList!;
  const viewDetail = detail ?? (paths.length === 1 ? "full" : "description");
  const request: MapViewRequest = directories !== undefined ? { directories: paths, detail: viewDetail } : { files: paths, detail: viewDetail };
  const entries = await readMapViews(cwd, request, { store, commit });
  if (reader !== null) {
    const { role, session, plan } = reader;
    const reads = entries.flatMap((entry) =>
      entry.kind === "directory" ? [{ kind: "read" as const, role, session, directory: entry.path, overview: directoryOverviewState(entry.state) }] : [],
    );
    await recordMapUse(plan, reads);
  }
  return toolText(renderMapViews(entries));
}

async function writeMap(params: WriteParams, context: MapToolContext): Promise<MapToolResult> {
  const mode = writeModeOf(params);
  if (mode === "overview" || mode === "overviewConfirm") return writeDirectoryOverview(params as OverviewParams, context);
  if (mode === "note") return writeFileNote(params as NoteParams, context);
  if (mode === "notes") return writeFileNotes(params.notes!, context);
  if (mode === "confirm") return confirmFileNotes(params.confirm!, context);
  return toolError("map_write: give exactly one mode's fields: overview {directory, base?, summary, description?, boundaries?}, its confirm {directory, base?}, note {file, contentHash, summary, description, consumes, provides, invariants?, state?, facts?, entry?}, {notes} or {confirm}. Nothing was written");
}

async function writeDirectoryOverview(params: OverviewParams, context: MapToolContext): Promise<MapToolResult> {
  const { store, cwd, commit, role, session, plan, author, writes, scoutDir } = context;
  const directory = directoryPath(params.directory);
  const recordWrite = (outcome: Extract<MapUse, { kind: "write" }>["outcome"]) =>
    recordMapUse(plan, [{ kind: "write", role, session, author: author.id, directory, outcome }]);
  if (writes !== undefined && !writes.includes(directory)) {
    await recordWrite("refused");
    const allowed = writes.length === 0 ? "no directory" : writes.map(directoryName).join(", ");
    return toolError(`map_write: you may write only ${allowed}; not ${directoryName(directory)}. Nothing was written`);
  }
  const { summary, description, boundaries } = params;
  const parts = summary === undefined ? undefined : { summary, description, boundaries };
  let written: WriteResult;
  try {
    written = await writeOverview({ store, repositoryDir: cwd, directory, base: params.base ?? null, author, parts, commit });
  } catch (error) {
    await recordWrite("refused");
    throw error;
  }
  if (!written.ok) {
    await recordWrite("refused");
    return toolError(`map_write: the overview of ${directoryName(directory)} changed since version ${params.base ?? "(none)"}; nothing was written. The newer overview:\n\n${renderOverview(directory, commit, written.current)}`);
  }
  const isReplace = parts !== undefined;
  await recordWrite(isReplace ? "replace" : "confirm");
  if (scoutDir !== undefined) await writtenLog(scoutDir).add({ path: directory }, author.id);
  return toolText(`${directoryName(directory)}: ${isReplace ? "replaced" : "confirmed"}, version ${written.overview.version}`, { directory, version: written.overview.version });
}

/** Records one `note` line per path in the plan's map-use log. */
async function recordNoteUses(context: MapToolContext, paths: readonly string[], outcome: NoteOutcome): Promise<void> {
  const { role, session, plan, author } = context;
  await recordMapUse(plan, paths.map((path) => ({ kind: "note" as const, role, session, author: author.id, path, outcome })));
}

/** Records `entries` as accepted: logged with `outcome` and, for a scout, added to its written log. */
async function recordNotesWritten(context: MapToolContext, entries: readonly FileEntry[], outcome: NoteOutcome): Promise<void> {
  const paths = entries.map((entry) => entry.path);
  await recordNoteUses(context, paths, outcome);
  if (context.scoutDir === undefined) return;
  const log = writtenLog(context.scoutDir);
  for (const path of paths) await log.add({ path }, context.author.id);
}

/** Writes one note and records it, written or refused; a refusal is thrown. */
async function writeRecordedNote({ file, ...note }: NoteParams, context: MapToolContext): Promise<FileEntry> {
  const { store, cwd, author } = context;
  let entry: FileEntry;
  try {
    entry = await writeNote({ store, repositoryDir: cwd, path: file, author, ...note });
  } catch (error) {
    await recordNoteUses(context, [file], "refused");
    throw error;
  }
  await recordNotesWritten(context, [entry], "write");
  return entry;
}

async function writeFileNote(note: NoteParams, context: MapToolContext): Promise<MapToolResult> {
  const entry = await writeRecordedNote(note, context);
  return toolText(`${entry.path}: note written, version ${entry.note!.version}`, { path: entry.path, version: entry.note!.version });
}

/** Why the batch `notes` is refused as a whole, or null when its entries may be written. */
function batchRefusal(notes: readonly NoteParams[]): string | null {
  if (notes.length === 0) return "`notes` is empty";
  if (notes.length > MAX_BATCH_NOTES) return `\`notes\` holds ${notes.length} entries, at most ${MAX_BATCH_NOTES} are allowed`;
  const files = notes.map((note) => note.file);
  const repeated = files.filter((file, index) => files.indexOf(file) !== index);
  if (repeated.length > 0) return `\`notes\` names ${[...new Set(repeated)].join(", ")} more than once`;
  return null;
}

async function writeFileNotes(notes: NoteParams[], context: MapToolContext): Promise<MapToolResult> {
  const refusal = batchRefusal(notes);
  if (refusal !== null) return toolError(`map_write: ${refusal}. Nothing was written`);
  const written: { path: string; version: string }[] = [];
  const refused: { path: string; reason: string }[] = [];
  const answerLines: string[] = [];
  for (const note of notes) {
    try {
      const entry = await writeRecordedNote(note, context);
      written.push({ path: entry.path, version: entry.note!.version });
      answerLines.push(`${entry.path}: written, version ${entry.note!.version}`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      refused.push({ path: note.file, reason });
      answerLines.push(`${note.file}: refused: ${reason}`);
    }
  }
  return toolText([`written ${written.length}, refused ${refused.length}`, ...answerLines].join("\n"), { written, refused });
}

async function confirmFileNotes(paths: string[], context: MapToolContext): Promise<MapToolResult> {
  const { store, cwd, author } = context;
  let entries: FileEntry[];
  try {
    entries = await confirmNotes({ store, repositoryDir: cwd, paths, author });
  } catch (error) {
    await recordNoteUses(context, paths, "refused");
    throw error;
  }
  await recordNotesWritten(context, entries, "confirm");
  return toolText(`confirmed: ${entries.map((entry) => entry.path).join(", ")}`, { paths: entries.map((entry) => entry.path) });
}

const MAP_READ: MapToolDefinition<ReadParams> = {
  label: "Map read",
  description: `Read the repository's map.
- Without params: the repository index, every directory with its summary; \`files: true\` adds each directory's files
- \`directories\` or \`files\` (a list, never both): their views at \`detail\` summary, description or full; default full for one path, description for several
  - A directory's full view: its overview with version and stale reasons, its own files with their states, direct subdirectories, entry points and imports
  - A file's full view: its note with the content hash a note write passes back
  - An unknown path is answered as unknown in its entry

${NOTE_READER_GUIDANCE}`,
  promptSnippet: "Read the repository's map: the index, or the views of directories or files",
  parameters: READ_PARAMS,
};

/** The map tools on a full context, Pi-free: the agent tool table (`agent-tools.ts`) serves them too. */
export const MAP_TOOL_SPECS = {
  map_read: { ...MAP_READ, run: (params, context) => readMap(params, context, context) } satisfies MapTool<ReadParams, MapToolContext>,
  map_write: {
    label: "Map write",
    description: `Write the repository's map, in exactly one mode; a refused call writes nothing.
- Overview {directory, base?, summary, description?, boundaries?}: the directory's overview, written whole
  - \`base\`: the overview's version you read (map_read or your context shows it); omit when the directory had no overview
  - {directory, base?} alone: confirms the current overview as still true
  - Refused when the overview changed since \`base\`: the answer holds the newer one
  - A caller limited to its own directories (a scout's \`writes\`) is refused any other
- Note {file, contentHash, summary, description, consumes, provides, invariants?, state?, facts?, entry?}: one file's note
- Notes {notes}: up to ${MAX_BATCH_NOTES} notes, each with a note's fields, written one by one (a refused one blocks no other); prefer it to write more than one note
- Confirm {confirm}: the files whose notes still hold for their content now

${OVERVIEW_WRITER_GUIDANCE}

${NOTE_WRITER_GUIDANCE}`,
    promptSnippet: "Write or confirm a directory's overview or a file's note in the repository's map",
    parameters: WRITE_PARAMS,
    run: writeMap,
  } satisfies MapTool<WriteParams, MapToolContext>,
};

const TOOLS: Record<MapToolName, MapToolRegistration> = {
  map_read: mapTool(MAP_TOOL_SPECS.map_read),
  map_write: mapTool(MAP_TOOL_SPECS.map_write),
};

/** Registers the map tools `names`; `context` is asked at every call. */
export function registerMapTools(pi: ExtensionAPI, names: readonly MapToolName[], context: MapContextOf): void {
  for (const name of names) TOOLS[name](pi, name, context);
}

const SUPERVISOR_MAP_READ = mapTool({ ...MAP_READ, run: (params, location: MapLocation) => readMap(params, location, null) });

/** A supervisor session's read-only `map_read`: the repository its cwd is a checkout of, at HEAD; no plan, so nothing is logged. */
export function registerSupervisorMapRead(pi: ExtensionAPI, exposure: ToolExposure = "direct"): void {
  SUPERVISOR_MAP_READ(pi, "map_read", async (ctx) => mapLocation(ctx.cwd, await headCommit(ctx.cwd)), exposure);
}
