/**
 * What every factory agent's pi gets: the extensions it loads, its cache retention and the tools its model sees.
 *
 * - Each role's tool lists are declared with its context (`roleTools` in `context-launcher.ts`); this module filters by them
 * - Tool names are literals: the modules registering them import the launchers, which import this module
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { roleTools, SUPERVISOR_TOOLS } from "./context-launcher.ts";
import { agentDir } from "./settings.ts";

export const AGENT_ROLES = ["coder", "documenter", "fast-coder", "fast-documenter", "reviewer", "task-reviewer", "scout", "orchestrator", "planner", "architect"] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

export interface RoleSettings {
  cacheRetention: "short" | "long";
}

export const HIDDEN_FROM_EVERY_ROLE = ["pi_lens_activate_tools"] as const;
export const AGENT_ROLE_ENV = "FACTORY_AGENT_ROLE";
export const VISIBILITY_TOOL = "factory_visibility";

export const ROLE_SETTINGS: Readonly<Record<AgentRole, RoleSettings>> = {
  coder: { cacheRetention: "short" },
  documenter: { cacheRetention: "short" },
  "fast-coder": { cacheRetention: "short" },
  "fast-documenter": { cacheRetention: "short" },
  reviewer: { cacheRetention: "short" },
  "task-reviewer": { cacheRetention: "short" },
  scout: { cacheRetention: "short" },
  orchestrator: { cacheRetention: "long" },
  planner: { cacheRetention: "short" },
  architect: { cacheRetention: "short" },
};

/** Every tool a factory extension registers. */
export const FACTORY_TOOLS: ReadonlySet<string> = new Set([
  ...AGENT_ROLES.flatMap((role) => roleTools(role).factoryTools),
  ...SUPERVISOR_TOOLS.factoryTools,
  VISIBILITY_TOOL,
]);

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
  const { factoryTools, otherTools } = roleTools(role);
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
