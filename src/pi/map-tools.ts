/**
 * The map tools of every agent over the `repo-map` package: `map_read` and `map_write`.
 * - `map_read`: the whole module map, a directory's page (at the context's commit, ending with its counts of file states,
 *   `stateCountsLine`) or one file's note with its content hash; a failed count names its error and never fails the read
 * - A supervisor session gets `map_read` only (`registerSupervisorMapRead`): its cwd's checkout at HEAD, nothing logged
 * - `map_write`: an overview, a file note, a batch of notes or a confirm of notes; notes are checked against the working tree of `cwd`
 * - A batch writes each note on its own, as a single note call would: a refused entry never blocks the others
 * - The store, the commit and the author come from the caller's context, never from the model; the rules are the package's
 *   (`NOTE_READER_GUIDANCE`, `NOTE_WRITER_GUIDANCE` embedded unchanged)
 * - Every overview read and every write leaves its line in the plan's map-use log (`map-use.ts`), also a refused write
 * - A scout's accepted writes (`scoutDir` in the context) are appended to its written log
 * - With `writes` in the context `map_write` refuses every other directory's overview; notes are not limited by it
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { arr, obj, opt, str, type Schema, type Static } from "@earendil-works/pi-schema";
import {
  confirmNotes,
  NOTE_READER_GUIDANCE,
  NOTE_WRITER_GUIDANCE,
  readModuleMap,
  readNote,
  readPage,
  renderNote,
  renderPage,
  headCommit,
  repoStoreName,
  writeNote,
  writeOverview,
  type Author,
  type FileEntry,
  type Overview,
  type WriteResult,
} from "repo-map";
import { stateCountsOrError } from "../agents/context-map.ts";
import { overviewState, recordMapUse, type MapUse, type NoteOutcome } from "../agents/map-use.ts";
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

type MapToolResult = ReturnType<typeof toolText>;
type MapToolDefinition<Params> = { label: string; description: string; promptSnippet: string; parameters: Schema<Params> };
type MapTool<Params, Context> = MapToolDefinition<Params> & { run: (params: Params, context: Context) => Promise<MapToolResult> };
type MapContextOf<Context = MapToolContext> = (ctx: ExtensionContext) => Promise<Context>;
/** Registers one map tool under `name`; `context` is asked at every call. */
type MapToolRegistration<Context = MapToolContext> = (pi: ExtensionAPI, name: MapToolName, context: MapContextOf<Context>) => void;

/** `tool`'s registration: its schema's type reaches `run`. */
function mapTool<Params, Context>({ run, ...definition }: MapTool<Params, Context>): MapToolRegistration<Context> {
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
const FILE_HINT = 'repository-relative, e.g. "src/pi/tool.ts"';
const lines = (description: string) => arr(str(), { description: `${description}, one line each` });
/** The most notes one `map_write` batch takes. */
const MAX_BATCH_NOTES = 150;

const READ_PARAMS = obj({
  directory: opt(str({ description: `A directory (${DIRECTORY_HINT}): its page` })),
  file: opt(str({ description: `A file (${FILE_HINT}): its note and content hash` })),
});
const NOTE_REQUIRED_FIELDS = {
  file: str({ description: `Note: the file (${FILE_HINT})` }),
  contentHash: str({ description: "Note: the content hash map_read gave for the file" }),
  summary: str({ description: "Note: one line" }),
  description: str({ description: "Note: what the file does and why it exists" }),
  consumes: lines("Note: what the file takes"),
  provides: lines("Note: what the file offers"),
};
const NOTE_OPTIONAL_FIELDS = {
  invariants: opt(lines("Note: what must hold")),
  state: opt(lines("Note: the state it keeps")),
  facts: opt(lines("Note: free facts")),
};
const NOTE_PARAMS = obj({ ...NOTE_REQUIRED_FIELDS, ...NOTE_OPTIONAL_FIELDS });
const WRITE_PARAMS = obj({
  directory: opt(str({ description: `Overview: the directory (${DIRECTORY_HINT})` })),
  base: opt(str({ description: "Overview: the version you read; omit when it had none" })),
  text: opt(str({ description: "Overview: the new text; omit to confirm the current one" })),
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
type OverviewParams = { directory: string; base?: string; text?: string };
type NoteParams = Static<typeof NOTE_PARAMS>;

/** The fields each mode of `map_write` requires and allows; a call names exactly one mode's. */
const WRITE_MODES = {
  overview: { required: ["directory"], optional: ["base", "text"] },
  note: { required: ["file", "contentHash", "summary", "description", "consumes", "provides"], optional: ["invariants", "state", "facts"] },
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

/** `map_read` at `location`; a directory page read is logged for `reader`, nothing for null. */
async function readMap(params: Static<typeof READ_PARAMS>, location: MapLocation, reader: MapAgent | null): Promise<MapToolResult> {
  const { store, cwd } = location;
  if (params.directory !== undefined && params.file !== undefined) return toolError("map_read: give `directory` or `file`, not both");
  if (params.file !== undefined) return toolText(renderNote(await readNote(cwd, params.file, { store })));
  if (params.directory !== undefined) return readDirectoryPage(params.directory, location, reader);
  return toolText(await readModuleMap(cwd, { store }));
}

async function readDirectoryPage(directoryParam: string, location: MapLocation, reader: MapAgent | null): Promise<MapToolResult> {
  const { store, cwd, commit } = location;
  const directory = directoryPath(directoryParam);
  const page = await readPage(cwd, directory, { store, commit });
  if (reader !== null) {
    const { role, session, plan } = reader;
    await recordMapUse(plan, [{ kind: "read", role, session, directory, overview: overviewState(page.overview) }]);
  }
  return toolText(`${renderPage(page)}\n\n${await stateCountsOrError(cwd, page, { store, commit })}`);
}

async function writeMap(params: WriteParams, context: MapToolContext): Promise<MapToolResult> {
  const mode = writeModeOf(params);
  if (mode === "overview") return writeDirectoryOverview(params as OverviewParams, context);
  if (mode === "note") return writeFileNote(params as NoteParams, context);
  if (mode === "notes") return writeFileNotes(params.notes!, context);
  if (mode === "confirm") return confirmFileNotes(params.confirm!, context);
  return toolError("map_write: give exactly one mode's fields: overview {directory, base?, text?}, note {file, contentHash, summary, description, consumes, provides, invariants?, state?, facts?}, {notes} or {confirm}. Nothing was written");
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

const MAP_READ: MapToolDefinition<Static<typeof READ_PARAMS>> = {
  label: "Map read",
  description: `Read the repository's map: without params the whole module map; \`directory\` its page (overview, files, child directories); \`file\` its note with the content hash a note write passes back.\n\n${NOTE_READER_GUIDANCE}`,
  promptSnippet: "Read the repository's map: the module map, a directory's page or a file's note",
  parameters: READ_PARAMS,
};

const TOOLS: Record<MapToolName, MapToolRegistration> = {
  map_read: mapTool({ ...MAP_READ, run: (params, context: MapToolContext) => readMap(params, context, context) }),
  map_write: mapTool({
    label: "Map write",
    description: `Write the repository's map, in exactly one mode; a refused call writes nothing.
- Overview {directory, base?, text?}: what the directory is for, how its files and child directories connect, what holds across them; markdown, at most 4,000 characters
  - \`base\`: the overview's version you read (map_read or your context shows it); omit when the page had no overview
  - Without \`text\`: confirms the current text as still true
  - Refused when the overview changed since \`base\`: the answer holds the newer one
  - A caller limited to its own directories (a scout's \`writes\`) is refused any other
- Note {file, contentHash, summary, description, consumes, provides, invariants?, state?, facts?}: one file's note
- Notes {notes}: up to ${MAX_BATCH_NOTES} notes, each with a note's fields, written one by one (a refused one blocks no other); prefer it to write more than one note
- Confirm {confirm}: the files whose notes still hold for their content now

${NOTE_WRITER_GUIDANCE}`,
    promptSnippet: "Write or confirm a directory's overview or a file's note in the repository's map",
    parameters: WRITE_PARAMS,
    run: writeMap,
  }),
};

/** Registers the map tools `names`; `context` is asked at every call. */
export function registerMapTools(pi: ExtensionAPI, names: readonly MapToolName[], context: MapContextOf): void {
  for (const name of names) TOOLS[name](pi, name, context);
}

const SUPERVISOR_MAP_READ = mapTool({ ...MAP_READ, run: (params, location: MapLocation) => readMap(params, location, null) });

/** A supervisor session's read-only `map_read`: the repository its cwd is a checkout of, at HEAD; no plan, so nothing is logged. */
export function registerSupervisorMapRead(pi: ExtensionAPI): void {
  SUPERVISOR_MAP_READ(pi, "map_read", async (ctx) => mapLocation(ctx.cwd, await headCommit(ctx.cwd)));
}
