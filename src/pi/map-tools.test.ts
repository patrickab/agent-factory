/** The map tools (`map-tools.ts`) registered on a stand-in Pi, against a real git repo and memory-store under the case's root. */
import { beforeEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { headCommit, readNote, readPage } from "repo-map";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { caseDir, git, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";
import { snapshotCommit } from "../base/git.ts";
import { readMapUse } from "../agents/map-use.ts";
import { runCommand } from "../base/run.ts";
import { writtenLog } from "../agents/scouts.ts";
import { mapToolContext, registerMapTools, type MapAgent, type MapToolContext } from "./map-tools.ts";

useCoreFixture();

const PLAN = "repo/plan";
const storeRoot = () => join(caseDir, "stores");
const CODER: MapAgent = { role: "coder", author: { role: "coder", id: "task-1" }, plan: PLAN, session: "session-1" };

type Result = { isError?: boolean; content: { text: string }[]; details?: { version?: string } };
type Tool = { execute: (id: string, params: unknown) => Promise<Result> };

/** `map_read` and `map_write` over `context`. */
function mapTools(context: MapToolContext): { read: (params: unknown) => Promise<Result>; write: (params: unknown) => Promise<Result> } {
  const registered = new Map<string, Tool>();
  const pi = { registerTool: (tool: Tool & { name: string }) => registered.set(tool.name, tool) };
  registerMapTools(pi as unknown as ExtensionAPI, ["map_read", "map_write"], async () => context);
  return { read: (params) => registered.get("map_read")!.execute("call", params), write: (params) => registered.get("map_write")!.execute("call", params) };
}

/** A repository with `src/a.ts`; the plan's store folder exists, so map-use lines are recorded. */
function repoWithSource(): string {
  const repo = makeRepo();
  mkdirSync(join(repo, "src"));
  writeFileSync(join(repo, "src/a.ts"), "/** A-HEADER */\nexport const a = 1;\n");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "src");
  mkdirSync(join(storeRoot(), PLAN), { recursive: true });
  return repo;
}

beforeEach(() => {
  process.env.MEMORY_STORE_ROOT = storeRoot();
});

const SRC_OVERVIEW = { summary: "SRC-SUMMARY", description: "SRC-DESCRIPTION" };

test("map_read answers the index, with files on request", async () => {
  const repo = repoWithSource();
  const tools = mapTools(await mapToolContext(repo, await headCommit(repo), CODER));
  await tools.write({ directory: "src", ...SRC_OVERVIEW });

  const index = (await tools.read({})).content[0].text;
  expect(index).toContain("SRC-SUMMARY");
  expect(index).not.toContain("a.ts");
  expect((await tools.read({ files: true })).content[0].text).toContain("a.ts");
  expect((await readMapUse(PLAN)).filter((use) => use.kind === "read")).toEqual([]);
});

test("a structured overview is written, read in full with its version, confirmed, and refused on an old base", async () => {
  const repo = repoWithSource();
  const tools = mapTools(await mapToolContext(repo, await headCommit(repo), CODER));

  const first = await tools.write({
    directory: "src/",
    ...SRC_OVERVIEW,
    boundaries: ["SRC-BOUNDARY"],
    whereToChange: [{ change: "SRC-CHANGE", paths: ["src/a.ts"] }],
  });
  expect(first.isError).toBeUndefined();
  const firstVersion = first.details!.version!;
  const view = (await tools.read({ directories: ["src"] })).content[0].text;
  for (const part of [firstVersion, "SRC-DESCRIPTION", "SRC-BOUNDARY", "SRC-CHANGE", "A-HEADER"]) expect(view).toContain(part);

  const confirmed = await tools.write({ directory: "src", base: firstVersion });
  expect(confirmed.isError).toBeUndefined();
  const refused = await tools.write({ directory: "src", base: firstVersion, summary: "LATE", description: "LATE" });
  expect(refused.isError).toBe(true);
  expect(refused.content[0].text).toContain(confirmed.details!.version!);
  const overview = (await readPage(repo, "src", { store: "repo" })).overview;
  expect(overview).toMatchObject({ version: confirmed.details!.version, parts: { summary: "SRC-SUMMARY", boundaries: ["SRC-BOUNDARY"] } });

  const writes = (await readMapUse(PLAN)).flatMap((use) => (use.kind === "write" ? [use.outcome] : []));
  expect(writes).toEqual(["replace", "confirm", "refused"]);
});

test("a directories list logs one read per found directory and answers an unknown one as unknown; several default to description", async () => {
  const repo = repoWithSource();
  const tools = mapTools(await mapToolContext(repo, await headCommit(repo), CODER));
  const written = await tools.write({ directory: "src", ...SRC_OVERVIEW });

  const views = (await tools.read({ directories: ["src", "missing", ""] })).content[0].text;
  expect(views).toContain("SRC-DESCRIPTION");
  expect(views).toContain("unknown");
  expect(views).not.toContain(written.details!.version!);

  const reads = (await readMapUse(PLAN)).flatMap((use) => (use.kind === "read" ? [[use.directory, use.overview]] : []));
  expect(reads).toEqual([
    ["src", "current"],
    ["", "none"],
  ]);
});

test("a coder's overview of its uncommitted change is current once the same content is committed", async () => {
  const repo = repoWithSource();
  writeFileSync(join(repo, "src/b.ts"), "/** B-HEADER */\nexport const b = 2;\n");
  const snapshot = await snapshotCommit(runCommand, repo, "snapshot");
  const tools = mapTools(await mapToolContext(repo, snapshot, CODER));

  expect((await tools.write({ directory: "src", ...SRC_OVERVIEW })).isError).toBeUndefined();
  const staleAtHead = (await readPage(repo, "src", { store: "repo" })).overview!;
  expect(staleAtHead.stale).toEqual([{ kind: "file_removed", path: "src/b.ts" }]);

  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "b");
  expect((await readPage(repo, "src", { store: "repo" })).overview!.stale).toEqual([]);
});

test("a scout's write outside its writes is refused and writes nothing; an accepted one lands in its written log", async () => {
  const repo = repoWithSource();
  const scoutDir = join(caseDir, "scout");
  mkdirSync(scoutDir);
  const scout: MapAgent = { role: "scout", author: { role: "scout", id: "scout-1" }, plan: PLAN, session: "" };
  const tools = mapTools({ ...(await mapToolContext(repo, await headCommit(repo), scout)), writes: ["src"], scoutDir });

  const outside = await tools.write({ directory: "", summary: "ROOT", description: "ROOT" });
  expect(outside.isError).toBe(true);
  expect((await readPage(repo, "", { store: "repo" })).overview).toBeNull();
  expect((await tools.write({ directory: "./src", ...SRC_OVERVIEW })).isError).toBeUndefined();

  expect((await writtenLog(scoutDir).state()).map((item) => item.path)).toEqual(["src"]);
  expect((await readMapUse(PLAN)).map((use) => use.kind === "write" && [use.role, use.author, use.directory, use.outcome])).toEqual([
    ["scout", "scout-1", "", "refused"],
    ["scout", "scout-1", "src", "replace"],
  ]);
});

const NOTE = { summary: "Exports a", description: "Holds the constant a.", consumes: [], provides: ["a"] };

/** The content hash `map_read` shows for `file`. */
async function contentHashRead(tools: ReturnType<typeof mapTools>, file: string): Promise<string> {
  const note = (await tools.read({ files: [file] })).content[0].text;
  return note.match(/Content hash: `([^`]+)`/)![1]!;
}

const noteUses = async () => (await readMapUse(PLAN)).flatMap((use) => (use.kind === "note" ? [[use.author, use.path, use.outcome]] : []));

test("a note written with the hash map_read gave is stored under the context's author; another hash is refused and writes nothing", async () => {
  const repo = repoWithSource();
  writeFileSync(join(repo, "src/b.ts"), "/** B-HEADER */\nexport const b = 2;\n");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "b");
  const tools = mapTools(await mapToolContext(repo, await headCommit(repo), CODER));

  const refused = await tools.write({ file: "src/b.ts", contentHash: "0".repeat(64), ...NOTE });
  expect(refused.isError).toBe(true);
  expect((await readNote(repo, "src/b.ts", { store: "repo" })).note).toBeNull();

  const written = await tools.write({ file: "src/a.ts", contentHash: await contentHashRead(tools, "src/a.ts"), ...NOTE });
  expect(written.isError).toBeUndefined();
  expect((await readNote(repo, "src/a.ts", { store: "repo" })).note).toMatchObject({ summary: NOTE.summary, author: CODER.author });

  expect(await noteUses()).toEqual([
    ["task-1", "src/b.ts", "refused"],
    ["task-1", "src/a.ts", "write"],
  ]);
});

test("a confirm of several paths logs one line per path", async () => {
  const repo = repoWithSource();
  writeFileSync(join(repo, "src/b.ts"), "/** B-HEADER */\nexport const b = 2;\n");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "b");
  const tools = mapTools(await mapToolContext(repo, await headCommit(repo), CODER));
  for (const file of ["src/a.ts", "src/b.ts"]) await tools.write({ file, contentHash: await contentHashRead(tools, file), ...NOTE });

  expect((await tools.write({ confirm: ["src/a.ts", "src/b.ts"] })).isError).toBeUndefined();
  expect((await noteUses()).slice(2)).toEqual([
    ["task-1", "src/a.ts", "confirm"],
    ["task-1", "src/b.ts", "confirm"],
  ]);
});

test("a scout with empty writes may write a note but not an overview", async () => {
  const repo = repoWithSource();
  const scoutDir = join(caseDir, "scout");
  mkdirSync(scoutDir);
  const scout: MapAgent = { role: "scout", author: { role: "scout", id: "scout-1" }, plan: PLAN, session: "" };
  const tools = mapTools({ ...(await mapToolContext(repo, await headCommit(repo), scout)), writes: [], scoutDir });

  expect((await tools.write({ directory: "src", ...SRC_OVERVIEW })).isError).toBe(true);
  expect((await tools.write({ file: "src/a.ts", contentHash: await contentHashRead(tools, "src/a.ts"), ...NOTE })).isError).toBeUndefined();

  expect((await readNote(repo, "src/a.ts", { store: "repo" })).note).toMatchObject({ author: scout.author });
  expect((await writtenLog(scoutDir).state()).map((item) => item.path)).toEqual(["src/a.ts"]);
});

test("a files list answers an unknown file as unknown beside the found ones; a note's entry line is stored and shown", async () => {
  const repo = repoWithSource();
  const tools = mapTools(await mapToolContext(repo, await headCommit(repo), CODER));
  const written = await tools.write({ file: "src/a.ts", contentHash: await contentHashRead(tools, "src/a.ts"), ...NOTE, entry: "A-ENTRY" });
  expect(written.isError).toBeUndefined();
  expect((await readNote(repo, "src/a.ts", { store: "repo" })).note).toMatchObject({ entry: "A-ENTRY" });

  const views = (await tools.read({ files: ["src/a.ts", "src/missing.ts"] })).content[0].text;
  expect(views).toContain("A-ENTRY");
  expect(views).toContain("unknown");
  expect(views).not.toContain("Content hash");
});

/** A repository with `src/a.ts` and `src/f0.ts` … `src/f{count - 1}.ts`, committed. */
function repoWithFiles(count: number): string {
  const repo = repoWithSource();
  for (let index = 0; index < count; index++) writeFileSync(join(repo, `src/f${index}.ts`), `/** F${index} */\nexport const f${index} = ${index};\n`);
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "files");
  return repo;
}

type BatchDetails = { written: { path: string }[]; refused: { path: string; reason: string }[] };

test("a batch writes each note on its own: a wrong hash refuses only its entry", async () => {
  const repo = repoWithFiles(2);
  const tools = mapTools(await mapToolContext(repo, await headCommit(repo), CODER));
  const notes = [
    { file: "src/f0.ts", contentHash: await contentHashRead(tools, "src/f0.ts"), ...NOTE },
    { file: "src/f1.ts", contentHash: "0".repeat(64), ...NOTE },
    { file: "src/a.ts", contentHash: await contentHashRead(tools, "src/a.ts"), ...NOTE },
  ];

  const answer = await tools.write({ notes });
  expect(answer.isError).toBeUndefined();
  const details = answer.details as unknown as BatchDetails;
  expect(details.written.map((entry) => entry.path)).toEqual(["src/f0.ts", "src/a.ts"]);
  expect(details.refused.map((entry) => entry.path)).toEqual(["src/f1.ts"]);
  expect(details.refused[0]!.reason).not.toBe("");
  expect((await readNote(repo, "src/f1.ts", { store: "repo" })).note).toBeNull();
  expect((await readNote(repo, "src/a.ts", { store: "repo" })).note).toMatchObject({ summary: NOTE.summary, author: CODER.author });
  expect(await noteUses()).toEqual([
    ["task-1", "src/f0.ts", "write"],
    ["task-1", "src/f1.ts", "refused"],
    ["task-1", "src/a.ts", "write"],
  ]);
});

test("a scout's batch adds each written path to its written log", async () => {
  const repo = repoWithFiles(1);
  const scoutDir = join(caseDir, "scout");
  mkdirSync(scoutDir);
  const scout: MapAgent = { role: "scout", author: { role: "scout", id: "scout-1" }, plan: PLAN, session: "" };
  const tools = mapTools({ ...(await mapToolContext(repo, await headCommit(repo), scout)), writes: [], scoutDir });
  const notes = await Promise.all(["src/a.ts", "src/f0.ts"].map(async (file) => ({ file, contentHash: await contentHashRead(tools, file), ...NOTE })));

  expect((await tools.write({ notes })).isError).toBeUndefined();
  expect((await writtenLog(scoutDir).state()).map((item) => item.path)).toEqual(["src/a.ts", "src/f0.ts"]);
});

test("a batch that is empty, too long, names a file twice or mixes modes is refused and writes nothing", async () => {
  const repo = repoWithSource();
  const tools = mapTools(await mapToolContext(repo, await headCommit(repo), CODER));
  const note = { file: "src/a.ts", contentHash: await contentHashRead(tools, "src/a.ts"), ...NOTE };
  const refusedCalls = [
    { notes: [] },
    { notes: Array.from({ length: 151 }, (_, index) => ({ ...note, file: `src/x${index}.ts` })) },
    { notes: [note, note] },
    { notes: [note], confirm: ["src/a.ts"] },
  ];

  for (const params of refusedCalls) expect((await tools.write(params)).isError).toBe(true);
  expect((await readNote(repo, "src/a.ts", { store: "repo" })).note).toBeNull();
  expect(await noteUses()).toEqual([]);
});
