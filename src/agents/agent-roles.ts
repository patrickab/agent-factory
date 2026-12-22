/**
 * The one role table: `ROLES` holds per agent role its launch contexts, its tools, its Pi extension and its plan
 * value; every role list of the factory derives from it, so a new role is one row plus its tools module.
 * - `compose` (`context-launcher.ts`) renders a row's context parts after the role's configured fragment files
 *   (`agentConfig().prompts`/`fastPrompts`); `pi/factory-agent.ts` loads its extension
 * - A row's key order is `AGENT_ROLES`' order
 * - A read-only role's system prompt starts with its role file's text (`roles/`, read by `prompts.ts`) and then the
 *   shell rules every read-only role file loads: a t3 thread gets exactly these from its role file, the rest of the
 *   system parts in its first turn's briefing (`role-child.ts`)
 * - Imports only `node:`, `prompts.ts`, `settings.ts` (the agent configuration) and types: the scout
 *   runner, the coder's pi and the pi-slot host load it
 * - Tool names are literals: the modules registering them import the launchers, which import this module
 * - Which extensions load and which of their tools readers see or nobody sees is configuration (`agentConfig`), not code
 */
import { join } from "node:path";
import type { ContextPart } from "./context-launcher.ts";
import {
  CODER_REQUEST_LINE,
  MAP_READ_LINE,
  PROMPT_ARCHITECT,
  PROMPT_CODER,
  PROMPT_COMMITTER,
  PROMPT_DOCUMENTER,
  PROMPT_FAST_LANE,
  PROMPT_ORCHESTRATOR,
  PROMPT_READ_ONLY_SHELL,
  PROMPT_REVIEWER,
  PROMPT_SCOUT,
  SCOUT_BRIEF_INSTRUCTION,
} from "./prompts.ts";
import { agentConfig, factoryExtensions } from "../base/settings.ts";

/**
 * - `actions`: the `factory` tool's actions the role may call; literals (`as const`, `satisfies`), which `actions/factory-tool.ts` checks are actions
 * - `factoryTools`: tools of factory extensions the role sees; holds "factory" exactly when it has actions
 * - `otherTools`: tools of pi and other extensions; "every-loaded" = every loaded non-factory, non-hidden tool; a list
 *   gets the configured reading tools beside it
 */
export interface RoleTools {
  actions: readonly string[];
  factoryTools: readonly string[];
  otherTools: readonly string[] | "every-loaded";
}

/**
 * - `fastSystem`: the system prompt of a fast-lane task, for the roles a task runs as
 * - `firstMessages`: the first message per context role: the role's own, plus a message kind where it differs
 * - `extension`: the factory extension module `pi/factory-agent.ts` runs for the role; absent: the role has no factory tool
 * - `planValue`: the agent value naming the role's plan store; without one, a coder kind's plan is its task's
 */
export interface RoleRow {
  system: readonly ContextPart[];
  fastSystem?: readonly ContextPart[];
  firstMessages: Readonly<Record<string, readonly ContextPart[]>>;
  tools: RoleTools;
  extension?: string;
  planValue?: string;
}

const REPOSITORY_RULES: ContextPart = { file: ["AGENTS.md", "CLAUDE.md"], heading: "## The repository's rules ({file})" };
const MAP_INDEX: ContextPart = { input: "mapIndex", heading: "## The map's index" };
const TASK_MAP_VIEWS: ContextPart = { input: "mapViews", heading: "## The map of your directories" };
const GOAL_MAP_VIEWS: ContextPart = { input: "mapViews", heading: "## The map of the directories named" };
const ROLE_PROMPT: ContextPart = { input: "rolePrompt" };
const WRITER_INSTRUCTIONS: ContextPart = { input: "writerInstructions", heading: "## The repository's instructions for file notes" };

const TASK_FIRST: readonly ContextPart[] = [MAP_INDEX, TASK_MAP_VIEWS, MAP_READ_LINE, WRITER_INSTRUCTIONS, { input: "contracts" }, { input: "request", heading: "## Your task" }, CODER_REQUEST_LINE];
const REVIEWER_SYSTEM: readonly ContextPart[] = [PROMPT_REVIEWER, PROMPT_READ_ONLY_SHELL, ROLE_PROMPT, REPOSITORY_RULES];

// `bash` is behind the read-only guard of these roles (`pi/read-only-bash.ts`)
const READING_AND_BASH_TOOLS = ["read", "grep", "find", "ls", "bash"];
// pi-context-prune's tools: only the long-lived orchestrator prunes its context; the other roles' sessions are short
const PRUNING_TOOLS = ["context_prune", "context_fold", "context_tree_query"];
// A user extension's tool stays visible to the roles that edit files. `scout` serves their t3 threads: a coder's Pi loads none
const EDITING_TOOLS = {
  actions: ["help", "tasks.list", "tasks.get", "tasks.diff", "waves.get"] as const,
  factoryTools: ["factory", "feedback", "map_read", "map_write", "factory_ask_supervisor", "factory_note", "scout"],
  otherTools: "every-loaded",
} satisfies RoleTools;
const SCOUT_TOOLS = { actions: [], factoryTools: ["git", "map_read", "map_write"], otherTools: READING_AND_BASH_TOOLS } satisfies RoleTools;
// Its actions act on its own wave only (`factory-tool.ts`)
const ORCHESTRATOR_TOOLS = {
  actions: ["waves.add", "tasks.update", "tasks.retry", "tasks.cancel", "tasks.message", "waves.table", "insights"] as const,
  factoryTools: ["factory", "scout", "feedback", "contract_write", "map_read", "ask_supervisor", "orchestration_done"],
  otherTools: [...READING_AND_BASH_TOOLS, ...PRUNING_TOOLS],
} satisfies RoleTools;
// The diff is in its prompt: it only reads, and has no shell
const COMMITTER_TOOLS = { actions: [], factoryTools: [], otherTools: ["read", "grep", "find", "ls"] } satisfies RoleTools;
const ARCHITECT_TOOLS = { actions: [], factoryTools: ["map_read", "contract_write", "architect_done"], otherTools: READING_AND_BASH_TOOLS } satisfies RoleTools;
const REVIEWER_TOOLS = {
  actions: ["waves.table", "insights"] as const,
  factoryTools: ["factory", "read_diff", "browser", "scout", "feedback", "notify_supervisor", "submit_verdict"],
  otherTools: READING_AND_BASH_TOOLS,
} satisfies RoleTools;

// `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is no path.
const piModule = (file: string): string => join(import.meta.dirname, "..", "pi", file);
const CODER_EXTENSION = piModule("index.ts");
const REVIEWER_EXTENSION = piModule("reviewer-tool.ts");
const REVIEW_PLAN_VALUE = "FACTORY_REVIEW_PLAN";

export const ROLES = {
  // The repository's coder role prompt reaches coder and documenter as Pi's `factory_role` section (pi/index.ts), not from here.
  coder: {
    system: [PROMPT_CODER, REPOSITORY_RULES],
    fastSystem: [PROMPT_FAST_LANE, REPOSITORY_RULES],
    firstMessages: { coder: TASK_FIRST },
    tools: EDITING_TOOLS,
    extension: CODER_EXTENSION,
  },
  documenter: {
    system: [PROMPT_DOCUMENTER, REPOSITORY_RULES],
    fastSystem: [PROMPT_FAST_LANE, REPOSITORY_RULES],
    firstMessages: { documenter: TASK_FIRST },
    tools: EDITING_TOOLS,
    extension: CODER_EXTENSION,
  },
  reviewer: {
    system: REVIEWER_SYSTEM,
    firstMessages: {
      reviewer: [
        MAP_INDEX,
        TASK_MAP_VIEWS,
        MAP_READ_LINE,
        { input: "contracts" },
        { input: "request", heading: "## The task's request" },
        { input: "followUps", heading: "## The supervisor's messages to the task (part of the task: they win over the request where they differ)" },
        { input: "gates" },
        { input: "flaky" },
        { input: "instruction" },
      ],
      "reviewer-fit": [
        MAP_INDEX,
        TASK_MAP_VIEWS,
        MAP_READ_LINE,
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
  scout: {
    system: [PROMPT_SCOUT, PROMPT_READ_ONLY_SHELL, REPOSITORY_RULES],
    firstMessages: {
      scout: [
        MAP_INDEX,
        TASK_MAP_VIEWS,
        MAP_READ_LINE,
        WRITER_INSTRUCTIONS,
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
    system: [PROMPT_ORCHESTRATOR, PROMPT_READ_ONLY_SHELL, ROLE_PROMPT, REPOSITORY_RULES, MAP_INDEX, MAP_READ_LINE],
    firstMessages: {
      orchestrator: [
        { input: "planDocument", heading: "## The plan" },
        { input: "earlierContracts", heading: "## The contracts of the waves you come after" },
        { input: "ownContracts", heading: "## Your contracts" },
        { input: "header" },
        { input: "goal", heading: "## Goal" },
        GOAL_MAP_VIEWS,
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
    system: [PROMPT_ARCHITECT, PROMPT_READ_ONLY_SHELL, ROLE_PROMPT, REPOSITORY_RULES],
    firstMessages: {
      architect: [
        MAP_INDEX,
        GOAL_MAP_VIEWS,
        MAP_READ_LINE,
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
  committer: {
    system: [PROMPT_COMMITTER],
    firstMessages: { committer: [{ input: "diff", heading: "## The change" }, { input: "instruction" }] },
    tools: COMMITTER_TOOLS,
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
export const SUPERVISOR_TOOLS = {
  actions: [
    "tasks.list",
    "tasks.get",
    "tasks.diff",
    "tasks.start",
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
    "waves.table",
    "insights",
    "brainstorm.open",
    "contracts.apply",
    "decisions.list",
    "decisions.record",
    "help",
    "map.agentView",
    "tasks.update",
    "waves.update",
    "plans.finish",
    "plans.get",
    "points.close",
    "plans.report",
    "scouts.start",
    "scouts.get",
    "release.status",
    "release.promote",
    "workspaces.open",
    "workspaces.get",
    "workspaces.list",
    "workspaces.sync",
    "workspaces.land",
    "workspaces.review",
    "workspaces.release",
  ] as const,
  factoryTools: ["factory", "scout", "brainstorm"],
  otherTools: "every-loaded",
} satisfies RoleTools;

/** The tools and `factory` actions a role may use. */
export function roleTools(role: ToolRole): RoleTools {
  if (role === "supervisor") return SUPERVISOR_TOOLS;
  // A role from the environment (the CLI's) is unchecked
  if (!Object.hasOwn(ROLES, role)) throw new Error(`No tool role: ${String(role)}`);
  return ROLES[role].tools;
}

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

/** The subset of `loaded` that the role's model sees; the configured hidden tools never. */
export function visibleTools(role: AgentRole, loaded: readonly string[]): string[] {
  const { factoryTools, otherTools } = ROLES[role].tools;
  const { readingTools, hiddenTools } = agentConfig();
  const isShown = (name: string) => loaded.includes(name) && !hiddenTools.includes(name);
  const everyLoaded = (name: string) => !FACTORY_TOOLS.has(name) && !PRUNING_TOOLS.includes(name) && isShown(name);
  const visibleOthers = otherTools === "every-loaded" ? loaded.filter(everyLoaded) : [...new Set([...otherTools, ...readingTools])].filter(isShown);
  return [...factoryTools.filter((name) => loaded.includes(name)), ...visibleOthers];
}

/** The pi argv part every factory pi gets: only the factory's extensions, no context files, skills, prompts or themes. */
export function extensionArgs(): string[] {
  const extensionFlags = factoryExtensions().flatMap((source) => ["-e", source]);
  return ["-ne", ...extensionFlags, "--no-context-files", "--no-skills", "--no-prompt-templates", "--no-themes"];
}
