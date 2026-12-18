/**
 * Agent factory's Pi extension: chooses the session's kind and runs the hooks of that kind only.
 * - Task (`task-session.ts`): a factory pi, a session whose branch holds a task, or one `/factory start` gave a task
 * - Supervisor (`supervisor-session.ts`): every other session; it ends for good once `/factory start` gives it a task
 * - Each Pi event is registered once here and runs the current kind's handler; `/factory` goes by its verb
 * - What serves both kinds stays here: the card renderers and the `factory` tool with the scout tracker
 * - A supervisor session hides the `factory` tool and its own `map_read` until the user asks for the factory with
 *   `/skill:factory` (or `/skill:brainstorm`, whose approved plans land in the factory); from then on they stay
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerCardRenderers } from "./cards-tui.ts";
import { isFactoryPi } from "./agent-values.ts";
import { registerSupervisorMapRead } from "./map-tools.ts";
import { createSupervisorSession, SUPERVISOR_VERBS } from "./supervisor-session.ts";
import { createTaskSession } from "./task-session.ts";
import { isTaskSession, registerFactoryTool } from "./tool.ts";

type SessionKind = "task" | "supervisor";

export default function (pi: ExtensionAPI) {
  let kind: SessionKind = isFactoryPi() ? "task" : "supervisor";
  let factorySkillSeen = false;
  const task = createTaskSession(pi, () => {
    if (kind === "task") return;
    kind = "task";
    supervisor.end();
    // The session now works its task: the factory tool joins the model's set.
    registerFactoryTool(pi, task.scouts, cards);
  });
  const cards = registerCardRenderers(pi);
  // A factory pi or a runner's Pi serves a task from the start; every other session hides the tool until asked.
  registerFactoryTool(pi, task.scouts, cards, isFactoryPi() || isTaskSession([]) ? "direct" : "hidden");
  const supervisor = createSupervisorSession(pi, task.scouts);
  task.registerTools();

  pi.registerCommand("factory", {
    description: "Agent factory: init (draft factory.yaml) | models [add|remove|set ...] | waves (open all rows of the waves widget, close all, back to the default) | show <task id> (its brief, final message and messages) | show orchestrator [wave id] (what it wrote and answered) | show reviewer <wave id> (its reviews and findings) | show architect <plan store> (its turns, decisions and contracts per wave) | task: start <json> | retry | cancel",
    handler: async (args, ctx) => {
      const [verb = ""] = args.trim().split(/\s+/, 1);
      if (SUPERVISOR_VERBS.includes(verb)) return supervisor.command(verb, args.trim().slice(verb.length).trim(), ctx);
      await task.command(args, ctx);
    },
  });

  pi.on("session_start", async (_event, ctx) => {
    // A runner's Pi is a task's own session from the start.
    kind = isFactoryPi() || isTaskSession(ctx.sessionManager.getBranch()) ? "task" : "supervisor";
    // A factory pi serves the next agent (the tool's schema follows the assigned role); a session holding a task
    // works it through the tool, so a hidden registration turns visible.
    if (kind === "task") registerFactoryTool(pi, task.scouts, cards);
    // Pi may switch sessions in process: the other kind's notifier and widget go, the task follows the new branch.
    if (kind === "task") supervisor.end();
    else await supervisor.sessionStart(ctx);
    await task.sessionStart(ctx);
  });
  pi.on("session_shutdown", () => {
    if (kind === "task") task.shutdown();
    else supervisor.shutdown();
  });
  pi.on("turn_end", async (event, ctx) => {
    if (kind === "task") return task.turnEnd(event, ctx);
    await supervisor.turnEnd(ctx);
  });
  pi.on("tool_call", (event, ctx) => (kind === "task" ? task.toolCall(event, ctx) : undefined));
  pi.on("before_agent_start", (event, ctx) => (kind === "task" ? task.beforeAgentStart(event, ctx) : supervisor.beforeAgentStart(event, ctx)));
  pi.on("session_tree", (_event, ctx) => (kind === "task" ? task.sessionTree(ctx) : undefined));
  pi.on("input", (event, ctx) => {
    if (kind === "task") return task.input(event, ctx);
    // `/skill:factory` (or `/skill:brainstorm`, whose approved plans land in the factory) is the user asking for
    // the factory: the tool and the supervisor's `map_read` join the model's set for the rest of the session.
    if (factorySkillSeen || !/^\/skill:(factory|brainstorm)(\s|$)/.test(String(event.text ?? "").trim())) return;
    factorySkillSeen = true;
    registerFactoryTool(pi, task.scouts, cards);
    registerSupervisorMapRead(pi);
  });
  pi.on("agent_start", (_event, ctx) => (kind === "task" ? task.agentStart(ctx) : undefined));
  pi.on("agent_before_settle", (event, ctx) => (kind === "task" ? task.beforeSettle(event, ctx) : undefined));
  pi.on("agent_settled", (event, ctx) => (kind === "task" ? task.settled(event, ctx) : undefined));
}
