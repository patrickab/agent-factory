/**
 * The one role table: `ROLES` holds per agent role its launch contexts, its tools, its Pi extension and its plan
 * value; every role list of the factory derives from it, so a new role is one row plus its tools module.
 * - `compose` (`context-launcher.ts`) renders a row's context parts; `pi/factory-agent.ts` loads its extension
 * - A row's key order is `AGENT_ROLES`' order
 * - Imports only `node:`, `prompts.ts`, `settings.ts` (the agent dir) and types: the scout runner, the coder's pi and
 *   the pi-slot host load it
 * - Tool names are literals: the modules registering them import the launchers, which import this module
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ContextPart } from "./context-launcher.ts";
import type { ActionName } from "../core.ts";
import {
  CODER_REQUEST_LINE,
  PROMPT_AGENT_COMMUNICATION,
  PROMPT_ARCHITECT,
  PROMPT_CODE_QUALITY,
  PROMPT_CODER,
  PROMPT_CORE,
  PROMPT_DOCUMENTATION,
  PROMPT_DOCUMENTER,
  PROMPT_FAST_LANE,
  PROMPT_ORCHESTRATOR,
  PROMPT_READ_ONLY_SHELL,
  PROMPT_REVIEWER,
  PROMPT_SCOUT,
  PROMPT_TASKS,
  SCOUT_BRIEF_INSTRUCTION,
} from "./prompts.ts";
import { agentDir } from "../base/settings.ts";

/**
 * - `actions`: the `factory` tool's actions the role may call
 * - `factoryTools`: tools of factory extensions the role sees; holds "factory" exactly when it has actions
 * - `otherTools`: tools of pi and other extensions; "every-loaded" = every loaded non-factory, non-hidden tool
 */
export interface RoleTools {
  actions: readonly ActionName[];
  factoryTools: readonly string[];
  otherTools: readonly string[] | "every-loaded";
}

/**
 * - `fastSystem`: the system prompt of a fast-lane task, for the roles a task runs as
 * - `firstMessages`: the first message per context role: the role's own, plus a message kind where it differs
 * - `extension`: the factory extension module `pi/factory-agent.ts` runs for the role
 * - `planValue`: the agent value naming the role's plan store; without one, a coder kind's plan is its task's
 */
export interface RoleRow {
  system: readonly ContextPart[];
  fastSystem?: readonly ContextPart[];
  firstMessages: Readonly<Record<string, readonly ContextPart[]>>;
  tools: RoleTools;
  extension: string;
  planValue?: string;
}

const REPOSITORY_RULES: ContextPart = { file: ["AGENTS.md", "CLAUDE.md"], heading: "## The repository's rules ({file})" };
const MODULE_MAP: ContextPart = { input: "moduleMap", heading: "## The module map" };
const OVERVIEWS: ContextPart = { input: "overviews", heading: "## The overviews of your directories and their parents" };
const ROOT_PAGE: ContextPart = { input: "rootPage", heading: "## The map's root page" };
const GOAL_PAGES: ContextPart = { input: "pages", heading: "## The map pages of the directories named" };
const ROLE_PROMPT: ContextPart = { input: "rolePrompt" };

const TASK_FIRST: readonly ContextPart[] = [MODULE_MAP, OVERVIEWS, { input: "contracts" }, { input: "request", heading: "## Your task" }, CODER_REQUEST_LINE];
const REVIEWER_SYSTEM: readonly ContextPart[] = [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_DOCUMENTATION, PROMPT_REVIEWER, PROMPT_READ_ONLY_SHELL, ROLE_PROMPT, REPOSITORY_RULES];

export const LENS_READING_TOOLS = ["symbol_search", "module_report", "read_symbol", "read_enclosing", "project_report"] as const;
// `bash` is behind the read-only guard of these roles (`pi/read-only-bash.ts`)
const READING_AND_BASH_TOOLS = ["read", "grep", "find", "ls", "bash", ...LENS_READING_TOOLS];
// A user extension's tool stays visible to the roles that edit files
const EDITING_TOOLS: RoleTools = {
  actions: ["help", "tasks.list", "tasks.get", "tasks.diff", "waves.get"],
  factoryTools: ["factory", "feedback", "map_read", "map_write", "factory_ask_supervisor", "factory_note", "preview_claim", "preview_release"],
  otherTools: "every-loaded",
};
const TASK_REVIEWER_TOOLS: RoleTools = { actions: [], factoryTools: ["read_diff", "submit_verdict"], otherTools: READING_AND_BASH_TOOLS };
const SCOUT_TOOLS: RoleTools = { actions: [], factoryTools: ["git", "map_read", "map_write"], otherTools: READING_AND_BASH_TOOLS };
// Its actions act on its own wave only (`factory-tool.ts`)
const ORCHESTRATOR_TOOLS: RoleTools = {
  actions: ["waves.add", "tasks.update", "tasks.retry", "tasks.message"],
  factoryTools: ["factory", "scout", "feedback", "contract_write", "map_read", "map_write", "ask_supervisor", "orchestration_done"],
  otherTools: READING_AND_BASH_TOOLS,
};
const ARCHITECT_TOOLS: RoleTools = { actions: [], factoryTools: ["map_read", "contract_write", "architect_done"], otherTools: READING_AND_BASH_TOOLS };
const REVIEWER_TOOLS: RoleTools = {
  actions: [],
  factoryTools: ["read_diff", "scout", "feedback", "notify_supervisor", "submit_verdict", "preview_claim", "preview_release"],
  otherTools: [...READING_AND_BASH_TOOLS, "agent_browser"],
};

// `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi (a coder starting its task reviewer) the latter is no path.
const piModule = (file: string): string => join(import.meta.dirname, "..", "pi", file);
const CODER_EXTENSION = piModule("index.ts");
const REVIEWER_EXTENSION = piModule("reviewer-tool.ts");
const REVIEW_PLAN_VALUE = "FACTORY_REVIEW_PLAN";

export const ROLES = {
  // The repository's coder role prompt reaches coder and documenter as Pi's `factory_role` section (pi/index.ts), not from here.
  coder: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_DOCUMENTATION, PROMPT_CODER, REPOSITORY_RULES],
    fastSystem: [PROMPT_CORE, PROMPT_CODE_QUALITY, PROMPT_FAST_LANE, REPOSITORY_RULES],
    firstMessages: { coder: TASK_FIRST },
    tools: EDITING_TOOLS,
    extension: CODER_EXTENSION,
  },
  documenter: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_DOCUMENTATION, PROMPT_DOCUMENTER, REPOSITORY_RULES],
    fastSystem: [PROMPT_CORE, PROMPT_DOCUMENTATION, PROMPT_FAST_LANE, REPOSITORY_RULES],
    firstMessages: { documenter: TASK_FIRST },
    tools: EDITING_TOOLS,
    extension: CODER_EXTENSION,
  },
  reviewer: {
    system: REVIEWER_SYSTEM,
    firstMessages: {
      reviewer: [
        MODULE_MAP,
        OVERVIEWS,
        { input: "contracts" },
        { input: "request", heading: "## The task's request" },
        { input: "followUps", heading: "## The supervisor's messages to the task (part of the task: they win over the request where they differ)" },
        { input: "gates" },
        { input: "flaky" },
        { input: "instruction" },
      ],
      "reviewer-fit": [
        MODULE_MAP,
        OVERVIEWS,
        { input: "contracts" },
        { input: "goal", heading: "## The wave's goal" },
        { input: "request", heading: "## The wave's request" },
        { input: "tasks", heading: "## The wave's tasks" },
        { input: "gates" },
        { input: "flaky" },
        { input: "instruction" },
      ],
    },
    tools: REVIEWER_TOOLS,
    extension: REVIEWER_EXTENSION,
    planValue: REVIEW_PLAN_VALUE,
  },
  "task-reviewer": {
    system: REVIEWER_SYSTEM,
    firstMessages: { "task-reviewer": [MODULE_MAP, OVERVIEWS, { input: "instruction" }, { input: "gates" }] },
    tools: TASK_REVIEWER_TOOLS,
    extension: REVIEWER_EXTENSION,
    planValue: REVIEW_PLAN_VALUE,
  },
  scout: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_DOCUMENTATION, PROMPT_READ_ONLY_SHELL, REPOSITORY_RULES],
    firstMessages: {
      scout: [
        PROMPT_SCOUT,
        MODULE_MAP,
        OVERVIEWS,
        { input: "paths" },
        { input: "concern", heading: "## Concern" },
        { input: "questions", heading: "## Questions" },
        { input: "budget", heading: "## Report budget" },
        SCOUT_BRIEF_INSTRUCTION,
      ],
    },
    tools: SCOUT_TOOLS,
    extension: piModule("scout-map-write.ts"),
    planValue: "FACTORY_SCOUT_MAP_STORE",
  },
  orchestrator: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_CODE_QUALITY, PROMPT_ORCHESTRATOR, PROMPT_READ_ONLY_SHELL, PROMPT_TASKS, ROLE_PROMPT, REPOSITORY_RULES, ROOT_PAGE, MODULE_MAP],
    firstMessages: {
      orchestrator: [
        { input: "planDocument", heading: "## The plan" },
        { input: "earlierContracts", heading: "## The contracts of the waves you come after" },
        { input: "ownContracts", heading: "## Your contracts" },
        { input: "header" },
        { input: "goal", heading: "## Goal" },
        GOAL_PAGES,
        { input: "specifications" },
        { input: "why", heading: "## Why you get this turn" },
        { input: "goalBefore", heading: "## The goal before (your last finished turn was given it)" },
        { input: "tasks", heading: "## The wave's tasks" },
        { input: "running", heading: "## What runs now" },
        { input: "scouts", heading: "## The plan's scouts" },
        { input: "instruction" },
      ],
    },
    tools: ORCHESTRATOR_TOOLS,
    extension: REVIEWER_EXTENSION,
    planValue: "FACTORY_ORCHESTRATOR_PLAN",
  },
  architect: {
    system: [PROMPT_CORE, PROMPT_AGENT_COMMUNICATION, PROMPT_ARCHITECT, PROMPT_READ_ONLY_SHELL, ROLE_PROMPT, REPOSITORY_RULES],
    firstMessages: {
      architect: [
        ROOT_PAGE,
        MODULE_MAP,
        GOAL_PAGES,
        { input: "planDocument", heading: "## The plan" },
        { input: "planContracts", heading: "## The plan's contracts" },
        { input: "header" },
        { input: "instruction" },
      ],
    },
    tools: ARCHITECT_TOOLS,
    extension: REVIEWER_EXTENSION,
    planValue: "FACTORY_ARCHITECT_PLAN",
  },
} satisfies Record<string, RoleRow>;

export type AgentRole = keyof typeof ROLES;
export const AGENT_ROLES = Object.keys(ROLES) as AgentRole[];

/** One launch context: a role, or a role's message kind where its first message differs. */
export type ContextRole = { [Role in AgentRole]: keyof (typeof ROLES)[Role]["firstMessages"] & string }[AgentRole];

/** A role that sees tools: an agent role, or the user's own pi. */
export type ToolRole = AgentRole | "supervisor";

/**
 * The user's own pi: it loads the plugin directly, without the visibility filter.
 * The rest is reached by `help {about}` and the CLI; it holds every action the factory calls itself as "supervisor".
 * The `factory` tool leaves out the repair-marked ones (`offeredActions`); they stay callable.
 */
export const SUPERVISOR_TOOLS: RoleTools = {
  actions: [
    "tasks.list",
    "tasks.get",
    "tasks.diff",
    "tasks.start",
    "tasks.approve",
    "tasks.retry",
    "tasks.cancel",
    "tasks.message",
    "tasks.wait",
    "waves.start",
    "waves.add",
    "waves.get",
    "waves.list",
    "waves.retry",
    "waves.cancel",
    "waves.message",
    "brainstorm.open",
    "contracts.apply",
    "decisions.list",
    "help",
    "tasks.update",
    "waves.update",
    "plans.finish",
    "plans.get",
    "points.close",
    "plans.report",
    "scouts.start",
    "scouts.get",
  ],
  factoryTools: ["factory", "scout", "brainstorm"],
  otherTools: "every-loaded",
};

/** The tools and `factory` actions a role may use. */
export function roleTools(role: ToolRole): RoleTools {
  if (role === "supervisor") return SUPERVISOR_TOOLS;
  // A role from the environment (the CLI's) is unchecked
  if (!Object.hasOwn(ROLES, role)) throw new Error(`No tool role: ${String(role)}`);
  return ROLES[role].tools;
}

// `agent_browser_web_search` comes with `agent_browser`'s extension; no role searches the web through it
export const HIDDEN_FROM_EVERY_ROLE = ["pi_lens_activate_tools", "agent_browser_web_search"] as const;
export const AGENT_ROLE_ENV = "FACTORY_AGENT_ROLE";
export const VISIBILITY_TOOL = "factory_visibility";

/** The one cache retention of every agent's pi. */
export const CACHE_RETENTION: "short" | "long" = "short";

/** Every tool a factory extension registers. */
export const FACTORY_TOOLS: ReadonlySet<string> = new Set([
  ...AGENT_ROLES.flatMap((role) => ROLES[role].tools.factoryTools),
  ...SUPERVISOR_TOOLS.factoryTools,
  VISIBILITY_TOOL,
]);

/** In load order; the entry goes first so its `before_agent_start` runs before pi-hashline's edit-tool swap. */
export const FACTORY_EXTENSIONS: readonly string[] = [
  piModule("factory-agent.ts"),
  "npm:pi-lens",
  "npm:@jangmanj/pi-hashline",
  "npm:pi-rtk-optimizer",
  "npm:pi-agent-browser-native",
  "builtin:codemode",
  "builtin:tool-search",
];

/** The subset of `loaded` that the role's model sees. */
export function visibleTools(role: AgentRole, loaded: readonly string[]): string[] {
  const { factoryTools, otherTools } = ROLES[role].tools;
  const isOtherTool = (name: string) => !FACTORY_TOOLS.has(name) && !(HIDDEN_FROM_EVERY_ROLE as readonly string[]).includes(name);
  const visibleOthers = otherTools === "every-loaded" ? loaded.filter(isOtherTool) : otherTools.filter((name) => loaded.includes(name));
  return [...factoryTools.filter((name) => loaded.includes(name)), ...visibleOthers];
}

/** The pi argv part every factory pi gets: only the factory's extensions, no context files, skills, prompts or themes. */
export function extensionArgs(): string[] {
  const extensionFlags = FACTORY_EXTENSIONS.map(installedSource).flatMap((source) => ["-e", source]);
  return ["-ne", ...extensionFlags, "--no-context-files", "--no-skills", "--no-prompt-templates", "--no-themes"];
}

/** `npm:<name>` as `<agent dir>/npm/node_modules/<name>` when installed (pi would install it again at every start), else `source`. */
function installedSource(source: string): string {
  const installed = source.startsWith("npm:") ? join(agentDir(), "npm", "node_modules", source.slice("npm:".length)) : null;
  return installed !== null && existsSync(installed) ? installed : source;
}
