/** The map parts of launch contexts (`context-map.ts`) from real repos and their maps. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readNote, repoStoreName, writeNote, writeOverview } from "repo-map";
import { goalMap, taskMap } from "./context-map.ts";
import { git, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";

useCoreFixture();

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "context-map-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const AUTHOR = { role: "coder", id: "task-1" };

function commitFiles(repo: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(repo, path, ".."), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "files");
}

/**
 * `src/a.ts`, `src/pi/b.ts` and `lib/c.ts` with headers; overviews of the root, `src` and `src/pi`, none of `lib`;
 * `src/extra.ts` committed after them makes the overview of `src` stale.
 */
async function mapRepo(): Promise<string> {
  const repo = makeRepo();
  commitFiles(repo, { "src/a.ts": "/** A-HEADER */\n", "src/pi/b.ts": "/** B-HEADER */\n", "lib/c.ts": "/** C-HEADER */\n" });
  const store = await repoStoreName(repo);
  for (const [directory, text] of [["src/pi", "PI-OVERVIEW"], ["src", "SRC-OVERVIEW"], ["", "ROOT-OVERVIEW"]] as const) {
    await writeOverview({ store, repositoryDir: repo, directory, base: null, author: AUTHOR, text });
  }
  commitFiles(repo, { "src/extra.ts": "/** EXTRA-HEADER */\n" });
  return repo;
}

test("taskMap: the narrow module map, the overviews of the task's directories and their ancestors root first, a new folder's file maps to its parent", async () => {
  const repo = await mapRepo();

  const filesTask = await taskMap(repo, ["src/pi/b.ts"]);
  const moduleMap = filesTask.inputs.moduleMap ?? "";
  expect(moduleMap).toContain("b.ts — B-HEADER");
  expect(moduleMap).not.toContain("c.ts");
  expect(moduleMap).not.toContain("a.ts");
  const overviews = filesTask.inputs.overviews ?? "";
  const order = ["ROOT-OVERVIEW", "SRC-OVERVIEW", "PI-OVERVIEW"].map((text) => overviews.indexOf(text));
  expect(order.every((index) => index >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(overviews).not.toContain("B-HEADER");
  expect(filesTask.delivered).toEqual([
    { directory: "", overview: "current" },
    { directory: "src", overview: "stale" },
    { directory: "src/pi", overview: "current" },
  ]);

  const newFolderTask = await taskMap(repo, ["src/fresh/x.ts", "lib/"]);
  expect(newFolderTask.delivered).toEqual([
    { directory: "", overview: "current" },
    { directory: "lib", overview: "none" },
    { directory: "src", overview: "stale" },
  ]);
  expect(newFolderTask.inputs.moduleMap).toContain("c.ts — C-HEADER");

  const rootTask = await taskMap(repo, []);
  expect(rootTask.delivered).toEqual([{ directory: "", overview: "current" }]);
  expect(rootTask.inputs.moduleMap).toContain("- src/");
  expect(rootTask.inputs.moduleMap).not.toContain("a.ts");
});

test("goalMap: the root page, the whole module map and the pages of the directories the goal names in order, each once", async () => {
  const repo = await mapRepo();
  const goal = `Change src/pi/b.ts and lib/, see ./src. and src/pi: not ${join(repo, "lib")}, /etc/passwd or ~/src/x.`;

  const map = await goalMap(repo, goal);

  expect(map.inputs.rootPage).toContain("ROOT-OVERVIEW");
  expect(map.inputs.moduleMap).toContain("b.ts — B-HEADER");
  expect(map.inputs.moduleMap).toContain("c.ts — C-HEADER");
  expect(map.delivered).toEqual([
    { directory: "", overview: "current" },
    { directory: "src/pi", overview: "current" },
    { directory: "lib", overview: "none" },
    { directory: "src", overview: "stale" },
  ]);
  const pages = map.inputs.pages ?? "";
  expect(pages.indexOf("# src/pi/")).toBeLessThan(pages.indexOf("# lib/"));
  expect(pages).toContain("SRC-OVERVIEW");
});

test("goalMap: a module map over the line budget is cut to the deepest level that fits", async () => {
  const repo = makeRepo();
  const manyFiles = Object.fromEntries(Array.from({ length: 310 }, (_, index) => [`deep/many/file-${index}.ts`, "x\n"]));
  commitFiles(repo, manyFiles);

  const { moduleMap } = (await goalMap(repo, "")).inputs;

  expect(moduleMap).toContain("- deep/");
  expect(moduleMap).toContain("  - many/");
  expect(moduleMap).not.toContain("file-0.ts");
});

/** Writes `path`'s note against its working-tree content. */
async function noteOf(repo: string, path: string): Promise<void> {
  const { contentHash } = await readNote(repo, path);
  if (contentHash === null) throw new Error(`${path} has no content`);
  await writeNote({ repositoryDir: repo, path, contentHash, author: AUTHOR, summary: `Note of ${path}`, description: "", consumes: [], provides: [] });
}

test("goalMap: a named page's count line counts its unexplored, stale and check files", async () => {
  const repo = makeRepo();
  commitFiles(repo, {
    "lib/dep.ts": "/** DEP */\nexport const dep = 1;\n",
    "notes/stale.ts": "export const stale = 1;\n",
    "notes/check.ts": 'import { dep } from "../lib/dep.ts";\nexport const check = dep;\n',
    "notes/bare.ts": "export const bare = 1;\n",
    "notes/current.ts": "/** CURRENT */\nexport const current = 1;\n",
  });
  await noteOf(repo, "notes/stale.ts");
  await noteOf(repo, "notes/check.ts");
  commitFiles(repo, { "notes/stale.ts": "export const stale = 2;\n", "lib/dep.ts": "/** DEP */\nexport const dep = 2;\n" });

  const pages = (await goalMap(repo, "Change notes/stale.ts")).inputs.pages ?? "";

  for (const count of ["1 unexplored", "1 stale", "1 check", "of 4"]) expect(pages).toContain(count);
});

test("taskMap gives the writer instructions exactly when the store holds INSTRUCTIONS.md", async () => {
  const repo = await mapRepo();
  expect((await taskMap(repo, [])).inputs.writerInstructions).toBeUndefined();

  const storeDirectory = join(process.env.MEMORY_STORE_ROOT as string, await repoStoreName(repo));
  writeFileSync(join(storeDirectory, "INSTRUCTIONS.md"), "OWNER-RULES\n");

  expect((await taskMap(repo, [])).inputs.writerInstructions).toBe("OWNER-RULES");
});

test("a map that cannot be read names the error and delivers nothing", async () => {
  const notARepo = join(root, "plain");
  mkdirSync(notARepo);

  const map = await taskMap(notARepo, ["a.ts"]);

  expect(map.inputs.moduleMap).toContain("map_read");
  expect(map.delivered).toEqual([]);
});
