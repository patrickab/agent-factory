/** The map tools (`map-tools.ts`) registered on a stand-in Pi, against a real git repo and memory-store under the case's root. */
import { beforeEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { headCommit, readPage } from "repo-map";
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

test("map_read answers the page with the overview's version; a write on an old base is refused with the newer one", async () => {
  const repo = repoWithSource();
  const tools = mapTools(await mapToolContext(repo, await headCommit(repo), CODER));

  const first = await tools.write({ directory: "src/", text: "FIRST" });
  expect(first.isError).toBeUndefined();
  const firstVersion = first.details!.version!;
  const page = (await tools.read({ directory: "src" })).content[0].text;
  expect(page).toContain(firstVersion);
  expect(page).toContain("FIRST");
  expect(page).toContain("A-HEADER");

  const second = await tools.write({ directory: "src", base: firstVersion, text: "SECOND" });
  const refused = await tools.write({ directory: "src", base: firstVersion, text: "THIRD" });
  expect(refused.isError).toBe(true);
  expect(refused.content[0].text).toContain("SECOND");
  expect(refused.content[0].text).toContain(second.details!.version!);
  const overview = (await readPage(repo, "src", { store: "repo" })).overview;
  expect(overview).toMatchObject({ text: "SECOND", version: second.details!.version });

  const uses = (await readMapUse(PLAN)).map(({ at: _at, ...use }) => use);
  expect(uses).toEqual([
    { kind: "write", role: "coder", session: "session-1", author: "task-1", directory: "src", outcome: "replace" },
    { kind: "read", role: "coder", session: "session-1", directory: "src", overview: "current" },
    { kind: "write", role: "coder", session: "session-1", author: "task-1", directory: "src", outcome: "replace" },
    { kind: "write", role: "coder", session: "session-1", author: "task-1", directory: "src", outcome: "refused" },
  ]);
});

test("a coder's overview of its uncommitted change is current once the same content is committed", async () => {
  const repo = repoWithSource();
  writeFileSync(join(repo, "src/b.ts"), "/** B-HEADER */\nexport const b = 2;\n");
  const snapshot = await snapshotCommit(runCommand, repo, "snapshot");
  const tools = mapTools(await mapToolContext(repo, snapshot, CODER));

  expect((await tools.write({ directory: "src", text: "A AND B" })).isError).toBeUndefined();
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

  const outside = await tools.write({ directory: "", text: "ROOT" });
  expect(outside.isError).toBe(true);
  expect((await readPage(repo, "", { store: "repo" })).overview).toBeNull();
  expect((await tools.write({ directory: "./src", text: "SRC" })).isError).toBeUndefined();

  expect((await writtenLog(scoutDir).state()).map((item) => item.path)).toEqual(["src"]);
  expect((await readMapUse(PLAN)).map((use) => use.kind === "write" && [use.role, use.author, use.directory, use.outcome])).toEqual([
    ["scout", "scout-1", "", "refused"],
    ["scout", "scout-1", "src", "replace"],
  ]);
});
