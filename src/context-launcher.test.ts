/** Every role's initial context (`context-launcher.ts`) from a temp root. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compose, type ContextInputs } from "./context-launcher.ts";
import { Log, line, record, registerLog, schema } from "memory-store";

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
  writeRoot({ ".docs/module-map.md": "MODULE-MAP", "AGENTS.md": "AGENTS-RULES" });
  const inputs = { root, mapListing: "LISTING", mapFiles: "MAP-FILES", contracts: "CONTRACTS", request: "REQUEST" };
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
  expect(system).not.toContain("LISTING");
});

test("a task's context without map inputs, contracts or rules files: the request under its heading", async () => {
  const context = await compose("coder", { root, contracts: "", request: "REQUEST" });
  expect(context.first.startsWith("## Your task\n\nREQUEST")).toBe(true);
  expect(context.system).not.toContain("## The repository's rules");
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
