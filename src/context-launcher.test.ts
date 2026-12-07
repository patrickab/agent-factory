/** Every role's initial context (`context-launcher.ts`) from a temp root. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { writeDescriptions } from "repo-map";
import { compose, contextPart, mapPart, moduleMapInputs, readAgentContexts, recordContext } from "./context-launcher.ts";
import { PROMPT_ORCHESTRATOR, SCOUT_BRIEF_INSTRUCTION } from "./prompts.ts";
import { caseDir, git, makeRepo, useCoreFixture } from "./core-test-kit.ts";
import { saveSettings } from "./settings.ts";
import { writeStore } from "./store-test-kit.ts";
import { Log, line, record, registerLog, schema } from "memory-store";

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

test("the module map part: tasks' first message, the end of orchestrator and wave reviewer system prompts, none for the task reviewer", async () => {
  writeRoot({ ".docs/module-map.md": "DOCS-FILE", "AGENTS.md": "AGENTS-RULES" });
  const inputs = { root, moduleMap: "MODULE-MAP", mapListing: "LISTING", mapFiles: "MAP-FILES", contracts: "CONTRACTS", request: "REQUEST" };
  const inOrder = (text: string, parts: string[]): void => {
    const positions = parts.map((part) => text.indexOf(part));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  };
  for (const role of ["coder", "fast-coder"] as const) {
    const { first } = await compose(role, inputs);
    inOrder(first, ["## The module map\n\nMODULE-MAP", "LISTING", "## The map files of your work\n\nMAP-FILES", "CONTRACTS", "## Your task\n\nREQUEST"]);
  }
  for (const role of ["orchestrator", "reviewer"] as const) {
    const { system } = await compose(role, inputs);
    inOrder(system, ["AGENTS-RULES", "## The module map\n\nMODULE-MAP", "LISTING", "MAP-FILES"]);
    expect(system.endsWith("MAP-FILES")).toBe(true);
  }
  const { system } = await compose("task-reviewer", inputs);
  expect(system).not.toContain("MODULE-MAP");
  for (const role of ["coder", "fast-coder", "orchestrator", "reviewer", "task-reviewer"] as const) {
    const { system: roleSystem, first } = await compose(role, inputs);
    expect(roleSystem + first).not.toContain("DOCS-FILE");
  }
  expect(system).not.toContain("LISTING");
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
    const context = await compose(role, { root, rolePrompt: "ROLE", moduleMap: "", mapListing: "LISTING", concern: "CONCERN", tasks: "", header: "HEADER" });
    expect(joined(context.parts.filter((part) => part.stable))).toBe(context.system);
    expect(joined(context.parts.filter((part) => !part.stable))).toBe(context.first);
    expect(context.parts.some((part) => part.name === "moduleMap" || part.name === "tasks")).toBe(false);
    expect(context.parts.find((part) => part.name === "AGENTS.md")?.source).toBe(join(root, "AGENTS.md"));
    expect(context.parts.find((part) => part.name === "mapListing")?.source).toBe("input");
    for (const part of context.parts) expect(part.tokens).toBe(Math.ceil(part.chars / 4));
  }
  const orchestrator = await compose("orchestrator", { root, rolePrompt: "ROLE" });
  expect(orchestrator.parts.find((part) => part.text === PROMPT_ORCHESTRATOR)).toMatchObject({ name: "PROMPT_ORCHESTRATOR", source: "src/prompts.ts" });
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

const contextRecord = record("context-test", { describe: "A note.", fields: { title: line({ describe: "short name" }) } });
let contextLogFile = "";
registerLog(contextRecord, () => new Log(contextRecord, contextLogFile, { user: schema({ fields: [contextRecord.fields.title] }) }));

test("with a repo the role prompt's placeholders are filled and watched, the map's text stays literal", async () => {
  contextLogFile = join(root, "context.jsonl");
  await new Log(contextRecord, contextLogFile, { user: schema({ fields: [contextRecord.fields.title] }) }).add({ title: "note" }, "user");
  const context = await compose("reviewer", { root, repo: root, rolePrompt: "ROLE {{context-test.user.diff}} END", mapListing: "MAP {{context-test.user}}" });
  expect(context.system).toContain("ROLE  END");
  expect(context.system).not.toContain("{{context-test.user.diff}}");
  expect(context.system).toContain("MAP {{context-test.user}}");
  expect(context.watch.diffs).toEqual([{ log: "context-test", schema: "user" }]);
});

const storeRoot = () => join(caseDir, "stores");
const stamped = (text: string, commit: string) => `${text}\n(explored at ${commit})`;

/** A repository with tracked `a.ts` and `b.ts`, its store under the case's root. */
function mapRepo(): string {
  process.env.MEMORY_STORE_ROOT = storeRoot();
  const repo = makeRepo();
  writeFileSync(join(repo, "a.ts"), "a\n");
  writeFileSync(join(repo, "b.ts"), "b\n");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "files");
  return repo;
}

test("moduleMapInputs: the module map, the listing by last change and the named files whole", async () => {
  const repo = mapRepo();
  const head = git(repo, "rev-parse", "HEAD");
  writeStore(storeRoot(), basename(repo), {
    memories: { "map/x/old": [stamped("OLD-FACT a.ts:1", head)], "map/x/new": [stamped("NEW-FACT b.ts:1", head)] },
    docs: {},
    dirs: ["map"],
    descriptions: { "map/x/old": "old", "map/x/new": "new" },
    updated: { "map/x/old": "2001-01-01T00:00:00Z", "map/x/new": "2000-01-01T00:00:00Z" },
  });
  await writeDescriptions(repo, [{ path: "a.ts", line: "A-DESCRIPTION" }], "test");

  const inputs = await moduleMapInputs(repo, { named: ["map/x/old", "map/x/missing"] });

  expect(inputs.moduleMap).toContain("A-DESCRIPTION");
  expect(inputs.moduleMap).toContain("b.ts — ?");
  expect(inputs.mapListing.indexOf("map/x/new")).toBeLessThan(inputs.mapListing.indexOf("map/x/old"));
  expect(inputs.mapFiles).toContain("OLD-FACT");
  expect(inputs.mapFiles).not.toContain("NEW-FACT");
  expect(inputs.mapFiles).toContain("### map/x/missing (missing from the map)");
  expect(inputs.staleArea).toBe("");
});

test("mapPart: the rendered map within maxMapChars; over it the named files whole, a missing one named, the others listed", async () => {
  const repo = mapRepo();
  const first = git(repo, "rev-parse", "HEAD");
  writeFileSync(join(repo, "a.ts"), "changed\n");
  git(repo, "commit", "--quiet", "-am", "change a");
  const head = git(repo, "rev-parse", "HEAD");
  writeStore(storeRoot(), basename(repo), {
    memories: { "map/area/one": [stamped("STALE-ONE a.ts:1", first), stamped("CURRENT-ONE b.ts:1", head)], "map/area/two": [stamped("FACT-TWO b.ts:1", head)] },
    docs: {},
    dirs: ["map"],
    descriptions: { "map/area/one": "one", "map/area/two": "two" },
  });
  const named = ["map/area/one", "map/area/missing"];

  const within = await mapPart(repo, named);
  expect(within).toContain("CURRENT-ONE");
  expect(within).toContain("FACT-TWO");
  expect(within).not.toContain("STALE-ONE");

  await saveSettings(repo, { maxMapChars: 1 });
  const over = await mapPart(repo, named);
  expect(over).toContain("CURRENT-ONE");
  expect(over).toContain("STALE-ONE");
  expect(over).toContain("### map/area/missing (missing from the map)");
  expect(over).toContain("- map/area/two — two · 1 facts");
  expect(over).not.toContain("FACT-TWO");
});

test("moduleMapInputs with an area: the stale module-map entries its facts cite and its stale facts, nothing outside it", async () => {
  process.env.MEMORY_STORE_ROOT = storeRoot();
  const repo = makeRepo();
  mkdirSync(join(repo, "src"));
  writeFileSync(join(repo, "src/a.ts"), "a\n");
  writeFileSync(join(repo, "src/b.ts"), "b\n");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "files");
  const first = git(repo, "rev-parse", "HEAD");
  writeFileSync(join(repo, "src/a.ts"), "changed\n");
  git(repo, "commit", "--quiet", "-am", "change a");
  const head = git(repo, "rev-parse", "HEAD");
  writeStore(storeRoot(), basename(repo), {
    memories: { "map/x/y": [stamped("A-FACT src/a.ts:1", first)], "map/z/w": [stamped("B-FACT src/b.ts:1", head)] },
    docs: {},
    dirs: ["map"],
    descriptions: { "map/x/y": "y", "map/z/w": "w" },
  });

  const { staleArea } = await moduleMapInputs(repo, { named: [], area: ["map/x/y"] });

  expect(staleArea).toContain("- src/a.ts: missing");
  expect(staleArea).toContain("- src/: missing");
  expect(staleArea).toMatch(/- map\/x\/y \[\w+\]: /);
  expect(staleArea).not.toContain("src/b.ts");
  expect(staleArea).not.toContain("map/z/w");
  expect((await moduleMapInputs(repo, { named: [] })).staleArea).toBe("");
});

test("the stale area part: after the map files in the orchestrator's system, after the listing in the scout's first, absent for coder and reviewer", async () => {
  const inputs = { root, mapListing: "LISTING", mapFiles: "MAP-FILES", staleArea: "STALE-AREA" };
  const orchestrator = await compose("orchestrator", inputs);
  expect(orchestrator.system.indexOf("STALE-AREA")).toBeGreaterThan(orchestrator.system.indexOf("MAP-FILES"));
  const scout = await compose("scout", inputs);
  expect(scout.first.indexOf("STALE-AREA")).toBeGreaterThan(scout.first.indexOf("LISTING"));
  for (const role of ["coder", "reviewer"] as const) {
    const { system, first } = await compose(role, inputs);
    expect(system + first).not.toContain("STALE-AREA");
  }
});
