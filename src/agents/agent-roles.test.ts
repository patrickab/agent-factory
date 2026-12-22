import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_ROLES, visibleTools } from "./agent-roles.ts";
import { restoreEnv } from "../task/core-test-kit.ts";

const READING_TOOLS = ["symbol_search", "module_report", "read_symbol", "read_enclosing", "project_report"];
const HIDDEN_TOOLS = ["pi_lens_activate_tools", "agent_browser_web_search"];
const TODAYS_TOOLS: Record<string, string[]> = {
  reviewer: ["read", "grep", "find", "ls", "bash", "factory", "read_diff", "scout", "feedback", "notify_supervisor", "submit_verdict"],
  scout: ["read", "grep", "find", "ls", "bash", "git", "map_read", "map_write"],
  orchestrator: ["read", "grep", "find", "ls", "bash", "factory", "scout", "feedback", "contract_write", "map_read", "ask_supervisor", "orchestration_done"],
  architect: ["read", "grep", "find", "ls", "bash", "map_read", "contract_write", "architect_done"],
  committer: ["read", "grep", "find", "ls"],
};
const EDITING_ROLES = ["coder", "documenter"];
const EDITING_FACTORY_TOOLS = ["factory", "feedback", "map_read", "map_write", "factory_ask_supervisor", "factory_note", "scout"];
const OTHER_ROLES_FACTORY_TOOLS = ["submit_verdict", "orchestration_done", "git", "read_diff", "contract_write"];
const PI_TOOLS = ["read", "grep", "find", "ls", "bash", "edit", "write", "hashline_edit", "codemode", "tool_search", "lens_diagnostics", "agent_browser", ...READING_TOOLS];
const NEVER_FOR_READERS = ["edit", "write", "hashline_edit", "codemode", "tool_search", "lens_diagnostics", ...HIDDEN_TOOLS, "agent_browser"];
const LOADED = [...new Set([...Object.values(TODAYS_TOOLS).flat(), ...EDITING_FACTORY_TOOLS, ...PI_TOOLS, ...HIDDEN_TOOLS, "user_tool"])];

let agentDir: string;
const savedEnv = { ...process.env };

beforeEach(async () => {
  agentDir = await mkdtemp(join(tmpdir(), "factory-agent-roles-"));
  process.env.PI_CODING_AGENT_DIR = agentDir;
});

afterEach(async () => {
  restoreEnv(savedEnv);
  await rm(agentDir, { recursive: true, force: true });
});

async function writeMachineConfig(config: Record<string, unknown>): Promise<void> {
  await mkdir(join(agentDir, "factory"), { recursive: true });
  await writeFile(join(agentDir, "factory", "agents.yaml"), Bun.YAML.stringify(config));
}

test.each([...AGENT_ROLES])("visibleTools(%s) with configured reading and hidden tools", async (role) => {
  await writeMachineConfig({ readingTools: READING_TOOLS, hiddenTools: HIDDEN_TOOLS });
  const visible = visibleTools(role, LOADED);
  if (EDITING_ROLES.includes(role)) {
    expect(new Set(visible)).toEqual(new Set([...EDITING_FACTORY_TOOLS, ...PI_TOOLS, "user_tool"]));
    expect(visible.filter((name) => OTHER_ROLES_FACTORY_TOOLS.includes(name))).toEqual([]);
    return;
  }
  expect(visible).toEqual(expect.arrayContaining([...TODAYS_TOOLS[role]!, ...READING_TOOLS]));
  expect(visible.filter((name) => NEVER_FOR_READERS.includes(name) || name === "user_tool")).toEqual([]);
  expect(visible).not.toContain("brainstorm");
});

test.each([...AGENT_ROLES].filter((role) => !EDITING_ROLES.includes(role)))("visibleTools(%s) without a machine file shows no extension tool", (role) => {
  const visible = visibleTools(role, LOADED);
  expect(new Set(visible)).toEqual(new Set(TODAYS_TOOLS[role]));
});

test.each([...AGENT_ROLES])("visibleTools(%s) shows pi-context-prune's tools to the orchestrator only", (role) => {
  const pruning = ["context_prune", "context_fold", "context_tree_query"];
  const visible = visibleTools(role, [...LOADED, ...pruning]);
  if (role === "orchestrator") expect(visible).toEqual(expect.arrayContaining(pruning));
  else expect(visible.filter((name) => pruning.includes(name))).toEqual([]);
});
