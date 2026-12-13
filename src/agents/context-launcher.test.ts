/** Every role's initial context (`context-launcher.ts`) from a temp root and a temp agent dir. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compose } from "./context-launcher.ts";
import { PROMPT_ARCHITECT, PROMPT_CODER, PROMPT_DOCUMENTER, PROMPT_ESCALATE_DISPROPORTIONATE, PROMPT_ORCHESTRATOR, PROMPT_REVIEWER, PROMPT_SCOUT, SCOUT_BRIEF_INSTRUCTION } from "./prompts.ts";
import { agentConfigPath } from "../base/settings.ts";

let root: string;
const savedAgentDir = process.env.PI_CODING_AGENT_DIR;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "context-launcher-"));
  process.env.PI_CODING_AGENT_DIR = join(root, "agent");
});
afterEach(() => {
  process.env.PI_CODING_AGENT_DIR = savedAgentDir;
  rmSync(root, { recursive: true, force: true });
});

/** Writes the machine's agent configuration: `prompts` and `fastPrompts` of role -> fragment file names under root. */
function configureFragments(prompts: Record<string, string[]>, fastPrompts: Record<string, string[]> = {}): void {
  const absolute = (fragments: Record<string, string[]>) =>
    Object.fromEntries(Object.entries(fragments).map(([role, names]) => [role, names.map((name) => join(root, name))]));
  mkdirSync(join(root, "agent", "factory"), { recursive: true });
  writeFileSync(agentConfigPath(), JSON.stringify({ prompts: absolute(prompts), fastPrompts: absolute(fastPrompts) }));
}

const fragmentRecords = (parts: { name: string; source: string; stable: boolean }[]) =>
  parts.filter((part) => part.source.startsWith(root)).map(({ name, source, stable }) => ({ name, source, stable }));

test("configured fragments lead the system prompt in order, per lane and per row; none without configuration", async () => {
  writeRoot({ "core.md": "CORE\n", "quality.md": "QUALITY", "review.md": "REVIEW" });
  expect(fragmentRecords((await compose("coder", { root })).parts)).toEqual([]);
  configureFragments({ coder: ["quality.md", "core.md"], reviewer: ["review.md"] }, { coder: ["core.md"] });
  const coder = await compose("coder", { root });
  expect(coder.system.startsWith("QUALITY\n\nCORE\n\n")).toBe(true);
  expect(fragmentRecords(coder.parts)).toEqual([
    { name: "quality.md", source: join(root, "quality.md"), stable: true },
    { name: "core.md", source: join(root, "core.md"), stable: true },
  ]);
  const fastCoder = await compose("coder", { root, lane: "fast" });
  expect(fragmentRecords(fastCoder.parts).map((part) => part.name)).toEqual(["core.md"]);
  const fit = await compose("reviewer-fit", { root });
  expect(fit.system.startsWith("REVIEW\n\n")).toBe(true);
  expect(fragmentRecords((await compose("scout", { root })).parts)).toEqual([]);
});

test("compose fails naming a missing fragment file or a fragment key that names no role", async () => {
  const cases: [Record<string, string[]>, Record<string, string[]>, string][] = [
    [{ coder: ["absent.md"] }, {}, "absent.md"],
    [{ nobody: [] }, {}, "prompts.nobody"],
    [{}, { reviewer: [] }, "fastPrompts.reviewer"],
  ];
  for (const [prompts, fastPrompts, named] of cases) {
    configureFragments(prompts, fastPrompts);
    await expect(compose("coder", { root })).rejects.toThrow(named);
  }
});

function writeRoot(files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}
test("compose's parts: stable ones join to system, volatile ones to first, named by export, file or input", async () => {
  writeRoot({ "AGENTS.md": "AGENTS-RULES" });
  const joined = (parts: { text: string }[]): string => parts.map((part) => part.text).join("\n\n");
  for (const role of ["orchestrator", "scout"] as const) {
    const context = await compose(role, { root, rolePrompt: "ROLE", mapViews: "", concern: "CONCERN", tasks: "", header: "HEADER" });
    expect(joined(context.parts.filter((part) => part.stable))).toBe(context.system);
    expect(joined(context.parts.filter((part) => !part.stable))).toBe(context.first);
    expect(context.parts.some((part) => part.name === "mapViews" || part.name === "tasks")).toBe(false);
    expect(context.parts.find((part) => part.name === "AGENTS.md")?.source).toBe(join(root, "AGENTS.md"));
    expect(context.parts.find((part) => part.name === (role === "scout" ? "concern" : "header"))?.source).toBe("input");
    for (const part of context.parts) expect(part.tokens).toBe(Math.ceil(part.chars / 4));
  }
  const orchestrator = await compose("orchestrator", { root, rolePrompt: "ROLE" });
  expect(orchestrator.parts.find((part) => part.text === PROMPT_ORCHESTRATOR)).toMatchObject({ name: "PROMPT_ORCHESTRATOR", source: "src/agents/prompts.ts" });
  const scout = await compose("scout", { root, concern: "CONCERN" });
  expect(scout.parts.at(-1)).toMatchObject({ name: "SCOUT_BRIEF_INSTRUCTION", text: SCOUT_BRIEF_INSTRUCTION });
});

test("the roles that write files get the rule against shell writes, a reader role does not", async () => {
  const writingFilesRule = "**Writing files**";
  for (const role of ["coder", "documenter"] as const) expect((await compose(role, { root })).system).toContain(writingFilesRule);
  expect((await compose("reviewer-fit", { root })).system).not.toContain(writingFilesRule);
});

test("the orchestrator, the architect and the coder get the escalation line, no other role does", () => {
  for (const prompt of [PROMPT_ORCHESTRATOR, PROMPT_ARCHITECT, PROMPT_CODER]) expect(prompt).toContain(PROMPT_ESCALATE_DISPROPORTIONATE);
  for (const prompt of [PROMPT_DOCUMENTER, PROMPT_REVIEWER, PROMPT_SCOUT]) expect(prompt).not.toContain(PROMPT_ESCALATE_DISPROPORTIONATE);
});

test("the coder and the documenter end their report with a handoff, the reviewer does not", () => {
  for (const prompt of [PROMPT_CODER, PROMPT_DOCUMENTER]) expect(prompt).toContain("**Handoff**");
  expect(PROMPT_REVIEWER).not.toContain("**Handoff**");
});
