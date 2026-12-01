/** Every role's initial context (`context-launcher.ts`) from a temp root. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compose, type ContextInputs } from "./context-launcher.ts";
import { Log, line, record, registerLog, schema } from "./records.ts";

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

test("a task's context: module map or map, inputs without heading when empty, the rules file found, the request last", async () => {
  const cases: { role: "coder" | "fast-coder"; files: Record<string, string>; inputs: Partial<ContextInputs>; first: { has: string[]; lacks: string[] }; rules: string | null }[] = [
    {
      role: "fast-coder",
      files: { ".docs/module-map.md": "MODULE-MAP", "AGENTS.md": "AGENTS-RULES", "CLAUDE.md": "CLAUDE-RULES" },
      inputs: { map: "MAP", contracts: "CONTRACTS", request: "REQUEST" },
      first: { has: ["## The module map\n\nMODULE-MAP"], lacks: ["\n\nMAP\n\n", "## The repository's map"] },
      rules: "## The repository's rules (AGENTS.md)\n\nAGENTS-RULES",
    },
    {
      role: "fast-coder",
      files: { "CLAUDE.md": "CLAUDE-RULES" },
      inputs: { map: "MAP", contracts: "CONTRACTS", request: "REQUEST" },
      first: { has: ["## The repository's map\n\nMAP\n\nCONTRACTS\n\n## Your task\n\nREQUEST"], lacks: ["## The module map"] },
      rules: "## The repository's rules (CLAUDE.md)\n\nCLAUDE-RULES",
    },
    {
      role: "coder",
      files: {},
      inputs: { map: undefined, contracts: "", request: "REQUEST" },
      first: { has: ["## Your task\n\nREQUEST"], lacks: ["## The repository's map", "## The module map"] },
      rules: null,
    },
  ];
  for (const { role, files, inputs, first, rules } of cases) {
    rmSync(root, { recursive: true, force: true });
    mkdirSync(root);
    writeRoot(files);
    const context = await compose(role, { root, ...inputs });
    expect(context.first.startsWith("## ")).toBe(true);
    for (const text of first.has) expect(context.first).toContain(text);
    for (const text of first.lacks) expect(context.first).not.toContain(text);
    if (rules === null) expect(context.system).not.toContain("## The repository's rules");
    else expect(context.system).toContain(rules);
  }
});

const contextRecord = record("context-test", { describe: "A note.", fields: { title: line({ describe: "short name" }) } });
let contextLogFile = "";
registerLog(contextRecord, () => new Log(contextRecord, contextLogFile, { user: schema({ fields: [contextRecord.fields.title] }) }));

test("with a repo the role prompt's placeholders are filled and watched, the map's text stays literal", async () => {
  contextLogFile = join(root, "context.jsonl");
  await new Log(contextRecord, contextLogFile, { user: schema({ fields: [contextRecord.fields.title] }) }).add({ title: "note" }, "user");
  const context = await compose("reviewer", { root, repo: root, rolePrompt: "ROLE {{context-test.user.diff}} END", map: "MAP {{context-test.user}}" });
  expect(context.system).toContain("ROLE  END");
  expect(context.system).not.toContain("{{context-test.user.diff}}");
  expect(context.system).toContain("## The repository's map\n\nMAP {{context-test.user}}");
  expect(context.watch.diffs).toEqual([{ log: "context-test", schema: "user" }]);
});
