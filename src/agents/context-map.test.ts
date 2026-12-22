/** The map parts of launch contexts (`context-map.ts`) from real repos and their maps. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoStoreName, writeOverview } from "memory-store/repo-map";
import { agentMapView, goalMap, taskMap } from "./context-map.ts";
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

test("taskMap: the index of directories only and the description views of the task's directories, a new folder's file maps to its parent, none = the root", async () => {
  const repo = await mapRepo();

  const filesTask = await taskMap(repo, ["src/pi/b.ts", "src/a.ts"]);
  expect(filesTask.inputs.mapIndex).toContain("pi/");
  expect(filesTask.inputs.mapIndex).not.toContain("b.ts");
  expect(filesTask.inputs.mapViews).toContain("PI-OVERVIEW");
  expect(filesTask.inputs.mapViews).toContain("SRC-OVERVIEW");
  expect(filesTask.inputs.mapViews).not.toContain("ROOT-OVERVIEW");
  expect(filesTask.delivered).toEqual([
    { directory: "src/pi", overview: "current" },
    { directory: "src", overview: "stale" },
  ]);

  const newFolderTask = await taskMap(repo, ["src/fresh/x.ts", "lib/"]);
  expect(newFolderTask.delivered).toEqual([
    { directory: "src", overview: "stale" },
    { directory: "lib", overview: "none" },
  ]);

  const rootTask = await taskMap(repo, []);
  expect(rootTask.delivered).toEqual([{ directory: "", overview: "current" }]);
  expect(rootTask.inputs.mapViews).toContain("ROOT-OVERVIEW");
});

test("goalMap: the index with files and the full views of the directories the goal names, in order, each once", async () => {
  const repo = await mapRepo();
  const goal = `Change src/pi/b.ts and lib/, see ./src. and src/pi: not ${join(repo, "lib")}, /etc/passwd, and/or ~/src/x.`;

  const map = await goalMap(repo, goal);

  expect(map.inputs.mapIndex).toContain("b.ts");
  expect(map.inputs.mapIndex).toContain("c.ts");
  expect(map.delivered).toEqual([
    { directory: "src/pi", overview: "current" },
    { directory: "lib", overview: "none" },
    { directory: "src", overview: "stale" },
  ]);
  const views = map.inputs.mapViews ?? "";
  expect(views.indexOf("PI-OVERVIEW")).toBeLessThan(views.indexOf("SRC-OVERVIEW"));
  expect(views).toContain("a.ts");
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

  expect(map.inputs.mapIndex).toContain("map_read");
  expect(map.delivered).toEqual([]);
});

test("agentMapView: the parts each role's launch holds always, one on-demand part per directory as the launch renders it, and their totals", async () => {
  const repo = await mapRepo();
  const storeDirectory = join(process.env.MEMORY_STORE_ROOT as string, await repoStoreName(repo));
  writeFileSync(join(storeDirectory, "INSTRUCTIONS.md"), "OWNER-RULES\n");
  const directories = ["", "lib", "src", "src/pi"];
  const textOf = (view: Awaited<ReturnType<typeof agentMapView>>, kind: string, path: string) =>
    view.parts.find((part) => part.kind === kind && part.path === path)?.text;

  const orchestrator = await agentMapView(repo, "orchestrator");
  const goalLaunch = await goalMap(repo, "Change src/pi/");
  expect(orchestrator.parts.filter((part) => part.kind === "always").map((part) => part.text)).toEqual([goalLaunch.inputs.mapIndex!]);
  expect(orchestrator.parts.filter((part) => part.kind === "on-demand").map((part) => part.path)).toEqual(directories);
  expect(textOf(orchestrator, "on-demand", "src/pi")).toBe(goalLaunch.inputs.mapViews!);

  const coder = await agentMapView(repo, "coder");
  const taskLaunch = await taskMap(repo, ["src/pi/"]);
  const coderAlways = coder.parts.filter((part) => part.kind === "always").map((part) => part.text);
  expect(coderAlways).toEqual([taskLaunch.inputs.mapIndex!, taskLaunch.inputs.writerInstructions!]);
  expect(coder.parts.filter((part) => part.kind === "on-demand").map((part) => part.path)).toEqual(directories);
  expect(textOf(coder, "on-demand", "src/pi")).toBe(taskLaunch.inputs.mapViews!);

  for (const view of [orchestrator, coder]) {
    const tokensOf = (kind: string) => view.parts.filter((part) => part.kind === kind).reduce((sum, part) => sum + Math.ceil(part.text.length / 4), 0);
    expect([view.alwaysTokens, view.onDemandTokens, view.totalTokens]).toEqual([tokensOf("always"), tokensOf("on-demand"), tokensOf("always") + tokensOf("on-demand")]);
    expect(view.note).toBeUndefined();
  }
});

test("agentMapView of a directory without a map answers no parts and a note", async () => {
  const notARepo = join(root, "plain");
  mkdirSync(notARepo);

  const view = await agentMapView(notARepo, "coder");

  expect(view).toMatchObject({ parts: [], alwaysTokens: 0, onDemandTokens: 0, totalTokens: 0 });
  expect(view.note).toBeDefined();
});
