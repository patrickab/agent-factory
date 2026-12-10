/**
 * The extension every factory pi loads first. One pi serves any role: the role (`FACTORY_AGENT_ROLE`) and the other
 * agent values are read at each call (`agent-values.ts`), so a slot's host can switch its pi to the next assignment.
 *
 * - Activates the role's visible tools, hides every other declaration (`factory_visibility`'s `prepareLoadout`,
 *   re-run on every change of the active set, so a later extension's additions stay hidden) and refuses their calls
 * - Puts a host assignment's system prompt where `--append-system-prompt` puts it (pi's `addendum` section)
 * - Loads the factory extension of every role with the same `pi` (`registerVariants`): each tool name once, each
 *   module's handlers only for its roles
 * - Records every failed tool call of any role in the plan's failure log (`tool-failures.ts`)
 * - Registers the preview tools once for every role (`preview-tools.ts`); the role filter decides who sees them
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { AGENT_ROLES, AGENT_ROLE_ENV, type AgentRole, VISIBILITY_TOOL, visibleTools } from "../role-settings.ts";
import { ARCHITECT_PLAN_ENV } from "../architect.ts";
import { ORCHESTRATOR_PLAN_ENV } from "../orchestrator.ts";
import { SCOUT_MAP_STORE_ENV } from "../scouts.ts";
import { sessionTask } from "../tasks.ts";
import { recordToolFailures } from "../tool-failures.ts";
import { agentValue, assignmentSystemPrompt, REVIEW_PLAN_ENV } from "./agent-values.ts";
import { registerPreviewTools } from "./preview-tools.ts";
import { toolError } from "./tool.ts";

const ROLE_EXTENSION: Record<AgentRole, string> = {
  coder: "./index.ts",
  documenter: "./index.ts",
  scout: "./scout-map-write.ts",
  reviewer: "./reviewer-tool.ts",
  "task-reviewer": "./reviewer-tool.ts",
  orchestrator: "./reviewer-tool.ts",
  architect: "./reviewer-tool.ts",
};
/** The agent value naming the plan of each role that has one; the coder kinds' plan is their task's. */
const PLAN_ENV: Partial<Record<AgentRole, string>> = {
  orchestrator: ORCHESTRATOR_PLAN_ENV,
  architect: ARCHITECT_PLAN_ENV,
  reviewer: REVIEW_PLAN_ENV,
  "task-reviewer": REVIEW_PLAN_ENV,
  scout: SCOUT_MAP_STORE_ENV,
};
const EXTENSIONS = [...new Set(Object.values(ROLE_EXTENSION))];

/** The current agent's role; undefined while a host's pi has no assignment. */
function assignedRole(): AgentRole | undefined {
  const role = agentValue(AGENT_ROLE_ENV);
  if (role === undefined) return undefined;
  if (!(AGENT_ROLES as readonly string[]).includes(role)) throw new Error(`${AGENT_ROLE_ENV} must name one of ${AGENT_ROLES.join(", ")}, got ${role}`);
  return role as AgentRole;
}

function currentRole(): AgentRole {
  const role = assignedRole();
  if (role === undefined) throw new Error(`${AGENT_ROLE_ENV} is not set: this pi runs no agent`);
  return role;
}

type ToolDefinition = Parameters<ExtensionAPI["registerTool"]>[0];
type Handler = (...args: unknown[]) => unknown;

/**
 * Loads each variant's registrations into `pi` so that every tool name is registered once.
 * - A call of a tool runs the variant `current()` names; a variant without that tool refuses the call
 * - A variant's event handlers run only while it is current
 * - A tool a variant registers after loading (at `session_start`) reaches `pi` as it is
 */
export function registerVariants<Variant extends string>(
  pi: ExtensionAPI,
  variants: readonly Variant[],
  current: () => Variant | undefined,
  load: (variant: Variant, variantPi: ExtensionAPI) => void,
): void {
  const toolsByName = new Map<string, Map<Variant, ToolDefinition>>();
  let isLoading = true;
  const variantApi = (variant: Variant): ExtensionAPI =>
    new Proxy(pi, {
      get(target, key) {
        if (key === "registerTool") {
          return (tool: ToolDefinition) => {
            if (!isLoading) return target.registerTool(tool);
            const byVariant = toolsByName.get(tool.name) ?? new Map<Variant, ToolDefinition>();
            toolsByName.set(tool.name, byVariant.set(variant, tool));
          };
        }
        if (key === "on") {
          return (event: string, handler: Handler) => (target.on as (event: string, handler: Handler) => void)(event, (...args) => (current() === variant ? handler(...args) : undefined));
        }
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  for (const variant of variants) load(variant, variantApi(variant));
  isLoading = false;
  for (const [name, byVariant] of toolsByName) {
    const [first] = byVariant.values();
    pi.registerTool({
      ...first,
      execute(...args: Parameters<ToolDefinition["execute"]>) {
        const variant = current();
        const tool = variant === undefined ? undefined : byVariant.get(variant);
        if (tool === undefined) return Promise.resolve(toolError(`${name} is not a tool of this agent`)) as never;
        return tool.execute(...args);
      },
    } as ToolDefinition);
  }
}

export default async function (pi: ExtensionAPI) {
  const visible = (role: AgentRole) => {
    const loaded = pi.getAllTools().map((tool) => tool.name).filter((name) => name !== VISIBILITY_TOOL);
    return visibleTools(role, loaded);
  };

  pi.registerTool({
    name: VISIBILITY_TOOL,
    label: "Factory visibility",
    description: "Not callable: hides the tools this factory role does not use.",
    parameters: { type: "object", properties: {} },
    exposure: "model-only",
    prepareLoadout(loadout) {
      // Without an assignment no agent runs: nothing is shown.
      const role = assignedRole();
      const shown = role === undefined ? [] : visible(role);
      return { hiddenDeclarations: loadout.declared.map((tool) => tool.name).filter((name) => !shown.includes(name)) };
    },
    async execute() {
      return { content: [{ type: "text", text: `${VISIBILITY_TOOL} is not callable` }], details: {}, isError: true };
    },
  });
  pi.on("before_agent_start", (event) => {
    pi.setActiveTools([...visible(currentRole()), VISIBILITY_TOOL]);
    const systemPrompt = assignmentSystemPrompt();
    if (systemPrompt !== undefined) event.systemPromptOptions.appendSystemPrompt = systemPrompt;
  });
  pi.on("tool_call", (event) => {
    const role = currentRole();
    if (!visible(role).includes(event.toolName)) {
      return { block: true, reason: `${event.toolName} is not a tool of the factory role ${role}` };
    }
    // A range is the only read exemption of pi-rtk-optimizer's compaction; offset 1 is the file start.
    const isUnrangedRead = event.toolName === "read" && event.input.offset === undefined && event.input.limit === undefined;
    if (isUnrangedRead) event.input.offset = 1;
  });

  registerPreviewTools(pi, assignedRole);

  recordToolFailures(pi, async (ctx) => {
    const role = assignedRole();
    if (role === undefined) return null;
    const planEnv = PLAN_ENV[role];
    const plan = planEnv === undefined ? (await sessionTask(ctx.sessionManager.getSessionId()))?.plan : agentValue(planEnv);
    return { role, plan: plan || null };
  });

  const extensions = new Map<string, (pi: ExtensionAPI) => unknown>();
  for (const path of EXTENSIONS) extensions.set(path, ((await import(path)) as { default: (pi: ExtensionAPI) => unknown }).default);
  registerVariants(
    pi,
    EXTENSIONS,
    () => {
      const role = assignedRole();
      return role === undefined ? undefined : ROLE_EXTENSION[role];
    },
    (path, extensionPi) => extensions.get(path)!(extensionPi),
  );
}
