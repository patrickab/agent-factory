/**
 * The extension every factory pi loads first: its role (`FACTORY_AGENT_ROLE`) decides what the model sees.
 *
 * - Activates the role's visible tools, hides every other declaration (`factory_visibility`'s `prepareLoadout`,
 *   re-run on every change of the active set, so a later extension's additions stay hidden) and refuses their calls
 * - Then loads the role's own factory extension with the same `pi`
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { AGENT_ROLES, AGENT_ROLE_ENV, type AgentRole, VISIBILITY_TOOL, visibleTools } from "../role-settings.ts";

const ROLE_EXTENSION: Record<AgentRole, string> = {
  coder: "./index.ts",
  documenter: "./index.ts",
  "fast-coder": "./index.ts",
  "fast-documenter": "./index.ts",
  scout: "./scout-map-write.ts",
  reviewer: "./reviewer-tool.ts",
  "task-reviewer": "./reviewer-tool.ts",
  orchestrator: "./reviewer-tool.ts",
  planner: "./reviewer-tool.ts",
  architect: "./reviewer-tool.ts",
};

function agentRole(): AgentRole {
  const role = process.env[AGENT_ROLE_ENV];
  if (!(AGENT_ROLES as readonly string[]).includes(role ?? "")) throw new Error(`${AGENT_ROLE_ENV} must name one of ${AGENT_ROLES.join(", ")}, got ${role ?? "nothing"}`);
  return role as AgentRole;
}

export default async function (pi: ExtensionAPI) {
  const role = agentRole();
  const visible = () => {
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
      const shown = visible();
      return { hiddenDeclarations: loadout.declared.map((tool) => tool.name).filter((name) => !shown.includes(name)) };
    },
    async execute() {
      return { content: [{ type: "text", text: `${VISIBILITY_TOOL} is not callable` }], details: {}, isError: true };
    },
  });
  pi.on("before_agent_start", () => {
    pi.setActiveTools([...visible(), VISIBILITY_TOOL]);
  });
  pi.on("tool_call", (event) => {
    if (visible().includes(event.toolName)) return;
    return { block: true, reason: `${event.toolName} is not a tool of the factory role ${role}` };
  });

  const roleExtension = (await import(ROLE_EXTENSION[role])) as { default: (pi: ExtensionAPI) => unknown };
  await roleExtension.default(pi);
}
