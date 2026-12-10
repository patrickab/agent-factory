/** Every role's initial context (`context-launcher.ts`) from a temp root. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoStoreName, writeOverview } from "repo-map";
import { compose, contextPart, goalMap, readAgentContexts, recordContext, taskMap } from "./context-launcher.ts";
import { PROMPT_ORCHESTRATOR, SCOUT_BRIEF_INSTRUCTION } from "./prompts.ts";
import { git, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";

useCoreFixture();

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "context-launcher-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function writeRoot(files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

test("the map parts: the first message of tasks and reviewers, the end of the orchestrator's system prompt", async () => {
  writeRoot({ ".docs/module-map.md": "DOCS-FILE", "AGENTS.md": "AGENTS-RULES" });
  const inputs = { root, moduleMap: "MODULE-MAP", overviews: "OVERVIEWS", rootPage: "ROOT-PAGE", contracts: "CONTRACTS", request: "REQUEST" };
  const inOrder = (text: string, parts: string[]): void => {
    const positions = parts.map((part) => text.indexOf(part));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  };
  for (const lane of ["standard", "fast"] as const) {
    const { first } = await compose("coder", { ...inputs, lane });
    inOrder(first, ["## The module map\n\nMODULE-MAP", "OVERVIEWS", "CONTRACTS", "## Your task\n\nREQUEST"]);
  }
  const orchestrator = await compose("orchestrator", inputs);
  inOrder(orchestrator.system, ["AGENTS-RULES", "ROOT-PAGE", "## The module map\n\nMODULE-MAP"]);
  expect(orchestrator.system.endsWith("MODULE-MAP")).toBe(true);
  for (const role of ["reviewer", "reviewer-fit", "task-reviewer"] as const) {
    const { system, first } = await compose(role, inputs);
    expect(system).not.toContain("MODULE-MAP");
    inOrder(first, ["MODULE-MAP", "OVERVIEWS"]);
  }
  for (const role of ["coder", "orchestrator", "reviewer", "task-reviewer"] as const) {
    const { system: roleSystem, first } = await compose(role, inputs);
    expect(roleSystem + first).not.toContain("DOCS-FILE");
  }
});

test("a task's context without map inputs, contracts or rules files: the request under its heading", async () => {
  const context = await compose("coder", { root, contracts: "", request: "REQUEST" });
  expect(context.first.startsWith("## Your task\n\nREQUEST")).toBe(true);
  expect(context.system).not.toContain("## The repository's rules");
});

test("compose's parts: stable ones join to system, volatile ones to first, named by export, file or input", async () => {
  writeRoot({ "AGENTS.md": "AGENTS-RULES" });
  const joined = (parts: { text: string }[]): string => parts.map((part) => part.text).join("\n\n");
  for (const role of ["orchestrator", "scout"] as const) {
    const context = await compose(role, { root, rolePrompt: "ROLE", moduleMap: "", concern: "CONCERN", tasks: "", header: "HEADER" });
    expect(joined(context.parts.filter((part) => part.stable))).toBe(context.system);
    expect(joined(context.parts.filter((part) => !part.stable))).toBe(context.first);
    expect(context.parts.some((part) => part.name === "moduleMap" || part.name === "tasks")).toBe(false);
    expect(context.parts.find((part) => part.name === "AGENTS.md")?.source).toBe(join(root, "AGENTS.md"));
    expect(context.parts.find((part) => part.name === (role === "scout" ? "concern" : "header"))?.source).toBe("input");
    for (const part of context.parts) expect(part.tokens).toBe(Math.ceil(part.chars / 4));
  }
  const orchestrator = await compose("orchestrator", { root, rolePrompt: "ROLE" });
  expect(orchestrator.parts.find((part) => part.text === PROMPT_ORCHESTRATOR)).toMatchObject({ name: "PROMPT_ORCHESTRATOR", source: "src/agents/prompts.ts" });
  const scout = await compose("scout", { root, concern: "CONCERN" });
  expect(scout.parts.at(-1)).toMatchObject({ name: "SCOUT_BRIEF_INSTRUCTION", text: SCOUT_BRIEF_INSTRUCTION });
});

test("readAgentContexts folds launches, their parts and first answers; a missing file answers none", async () => {
  const session = { dir: root, id: "session-1" };
  const part = (name: string) => contextPart(name, "input", false, name);
  await recordContext(session, { type: "parts", parts: [part("stray")] });
  await recordContext(session, { type: "launch", at: "2024-01-01T00:00:00Z", role: "orchestrator", parts: [part("a")] });
  await recordContext(session, { type: "parts", parts: [part("b")] });
  await recordContext(session, { type: "first_answer", cacheShare: 0.5 });
  await recordContext(session, { type: "first_answer", cacheShare: 0.9 });
  await recordContext(session, { type: "launch", at: "2024-01-02T00:00:00Z", role: "orchestrator", parts: [] });
  const contexts = await readAgentContexts(session);
  expect(contexts.map((context) => [context.parts.map((p) => p.name), context.cacheShare])).toEqual([[["a", "b"], 0.5], [[], null]]);
  expect(await readAgentContexts({ dir: root, id: "none" })).toEqual([]);
});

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

test("a map that cannot be read names the error and delivers nothing", async () => {
  const notARepo = join(root, "plain");
  mkdirSync(notARepo);

  const map = await taskMap(notARepo, ["a.ts"]);

  expect(map.inputs.moduleMap).toContain("map_read");
  expect(map.delivered).toEqual([]);
});
