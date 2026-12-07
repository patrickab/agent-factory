/**
 * What every factory agent's pi gets: the tools its model sees, the extensions it loads and its cache retention.
 *
 * - One home for each role's pi settings: launchers and the pi-slot host ask here, never list their own
 * - Tool names are literals: the modules registering them import the launchers, which import this module
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { agentDir } from "./settings.ts";

export const AGENT_ROLES = ["coder", "documenter", "fast-coder", "fast-documenter", "reviewer", "task-reviewer", "scout", "orchestrator", "planner", "architect"] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

/** `factoryTools`: tools of factory extensions the role sees; `otherTools`: tools of pi and other extensions it sees. */
export interface RoleSettings {
  factoryTools: readonly string[];
  otherTools: readonly string[] | "every-loaded";
  cacheRetention: "short" | "long";
}

export const LENS_READING_TOOLS = ["symbol_search", "module_report", "read_symbol", "read_enclosing", "project_report"] as const;
export const HIDDEN_FROM_EVERY_ROLE = ["pi_lens_activate_tools"] as const;
export const AGENT_ROLE_ENV = "FACTORY_AGENT_ROLE";
export const VISIBILITY_TOOL = "factory_visibility";

const READING_TOOLS = ["read", "grep", "find", "ls", ...LENS_READING_TOOLS];
const READING_AND_BASH_TOOLS = [...READING_TOOLS, "bash"];
// A user extension's tool stays visible to the roles that edit files
const editing: RoleSettings = {
  factoryTools: ["factory", "feedback", "map_read", "map_write", "factory_ask_supervisor", "factory_note"],
  otherTools: "every-loaded",
  cacheRetention: "short",
};

export const ROLE_SETTINGS: Readonly<Record<AgentRole, RoleSettings>> = {
  coder: editing,
  documenter: editing,
  "fast-coder": editing,
  "fast-documenter": editing,
  reviewer: {
    factoryTools: ["read_diff", "scout", "feedback", "notify_supervisor", "start_fix", "submit_verdict"],
    otherTools: READING_AND_BASH_TOOLS,
    cacheRetention: "short",
  },
  "task-reviewer": { factoryTools: ["read_diff", "submit_verdict"], otherTools: READING_AND_BASH_TOOLS, cacheRetention: "short" },
  scout: { factoryTools: ["git", "map_read", "map_write", "map_retire", "module_map_write"], otherTools: READING_TOOLS, cacheRetention: "short" },
  orchestrator: {
    factoryTools: [
      "scout", "feedback", "contract_write", "map_read", "map_write", "map_retire", "module_map_write",
      "add_task", "change_task", "retry_task", "message_task", "order_wave", "ask_supervisor", "orchestration_done",
    ],
    otherTools: READING_AND_BASH_TOOLS,
    cacheRetention: "long",
  },
  // brainstorm is loaded only when the repository has a brainstorm store
  planner: { factoryTools: ["scout", "map_read", "map_move", "map_retire", "plan_done", "brainstorm"], otherTools: READING_TOOLS, cacheRetention: "short" },
  architect: { factoryTools: ["map_read", "contract_write", "architect_done"], otherTools: READING_TOOLS, cacheRetention: "short" },
};

/** Every tool a factory extension registers. */
export const FACTORY_TOOLS: ReadonlySet<string> = new Set([...Object.values(ROLE_SETTINGS).flatMap((settings) => settings.factoryTools), VISIBILITY_TOOL]);

/** In load order; the entry goes first so its `before_agent_start` runs before pi-hashline's edit-tool swap. */
// `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi (a coder starting its task reviewer) the latter is no path.
export const FACTORY_EXTENSIONS: readonly string[] = [
  join(import.meta.dirname, "pi", "factory-agent.ts"),
  "npm:pi-lens",
  "npm:@jangmanj/pi-hashline",
  "npm:pi-rtk-optimizer",
  "builtin:codemode",
  "builtin:tool-search",
];

/** The subset of `loaded` that the role's model sees. */
export function visibleTools(role: AgentRole, loaded: readonly string[]): string[] {
  const { factoryTools, otherTools } = ROLE_SETTINGS[role];
  const isOtherTool = (name: string) => !FACTORY_TOOLS.has(name) && !(HIDDEN_FROM_EVERY_ROLE as readonly string[]).includes(name);
  const visibleOthers = otherTools === "every-loaded" ? loaded.filter(isOtherTool) : otherTools.filter((name) => loaded.includes(name));
  return [...factoryTools.filter((name) => loaded.includes(name)), ...visibleOthers];
}

/** The pi argv part every factory pi gets: only the factory's extensions, no context files, skills, prompts or themes. */
export function extensionArgs(): string[] {
  const extensionFlags = FACTORY_EXTENSIONS.map(installedSource).flatMap((source) => ["-e", source]);
  return ["-ne", ...extensionFlags, "--no-context-files", "--no-skills", "--no-prompt-templates", "--no-themes"];
}

/** What every launcher puts into its pi's environment, over inherited values. */
export function agentEnv(role: AgentRole): Record<string, string> {
  return { [AGENT_ROLE_ENV]: role, PI_CACHE_RETENTION: ROLE_SETTINGS[role].cacheRetention };
}

/** `npm:<name>` as `<agent dir>/npm/node_modules/<name>` when installed (pi would install it again at every start), else `source`. */
function installedSource(source: string): string {
  const installed = source.startsWith("npm:") ? join(agentDir(), "npm", "node_modules", source.slice("npm:".length)) : null;
  return installed !== null && existsSync(installed) ? installed : source;
}
