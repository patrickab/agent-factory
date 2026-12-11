/**
 * One-time migration (contract agent-config): `bun scripts/migrate-agent-config.ts`, run once by the promotion;
 * the supervisor deletes it later.
 * - Writes `agentConfigPath()` with the extensions, tool lists and prompt fragments the factory hard-coded before
 * - Lists only the npm extensions installed under the agent dir and the fragments that exist in the home directory:
 *   a configured source that is missing fails the launch, while before it was silently absent
 * - An existing file stays as it is; a second run changes nothing
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { agentConfigPath, agentDir, type AgentConfig } from "../src/base/settings.ts";

const NPM_EXTENSIONS = ["pi-lens", "@jangmanj/pi-hashline", "pi-rtk-optimizer", "pi-agent-browser-native"];
const BUILTIN_EXTENSIONS = ["builtin:codemode", "builtin:tool-search"];
const FRAGMENTS_DIR = join(".agents", "prompts");

const PROMPT_FRAGMENTS: Record<string, string[]> = {
  coder: ["core", "agent-communication", "code-quality", "documentation"],
  reviewer: ["core", "agent-communication", "code-quality", "documentation"],
  "task-reviewer": ["core", "agent-communication", "code-quality", "documentation"],
  documenter: ["core", "agent-communication", "documentation"],
  scout: ["core", "agent-communication", "documentation"],
  orchestrator: ["core", "agent-communication", "code-quality"],
  architect: ["core", "agent-communication"],
};
const FAST_PROMPT_FRAGMENTS: Record<string, string[]> = {
  coder: ["core", "code-quality"],
  documenter: ["core", "documentation"],
};

/** The role's fragments that exist in the home directory, as `~/` paths. */
function existingFragments(names: string[]): string[] {
  return names.filter((name) => existsSync(join(homedir(), FRAGMENTS_DIR, `${name}.md`))).map((name) => `~/${FRAGMENTS_DIR}/${name}.md`);
}

function existingFragmentsPerRole(fragments: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(Object.entries(fragments).map(([role, names]) => [role, existingFragments(names)]));
}

function machineConfig(): AgentConfig {
  const installedNpm = NPM_EXTENSIONS.filter((name) => existsSync(join(agentDir(), "npm", "node_modules", name)));
  return {
    extensions: [...installedNpm.map((name) => `npm:${name}`), ...BUILTIN_EXTENSIONS],
    readingTools: ["symbol_search", "module_report", "read_symbol", "read_enclosing", "project_report"],
    hiddenTools: ["pi_lens_activate_tools", "agent_browser_web_search"],
    prompts: existingFragmentsPerRole(PROMPT_FRAGMENTS),
    fastPrompts: existingFragmentsPerRole(FAST_PROMPT_FRAGMENTS),
  };
}

const path = agentConfigPath();
if (existsSync(path)) {
  console.log(`${path} exists, left as it is`);
} else {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(machineConfig(), null, 2)}\n`); // JSON is YAML
  console.log(`wrote ${path}`);
}
