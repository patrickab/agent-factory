/**
 * The `factory` tool in Pi: every core action for an agent, one tool call per action. Its name, description, schema
 * and answer come from `factory-tool.ts`, which the MCP server shares.
 * - Sequential: one call at a time. Every failure is an `isError` result without details
 * - It offers the actions the caller's role declares (`toolRole`, `agentActions`)
 * - A call passes the session's id as `origin`: `tasks.start` and `waves.start` record it, notifications go there
 * - Every call runs in a child, `bun <checkout>/src/cli.ts <action> - --tool`: a session (and pi-host) keeps the modules
 *   it loaded, the child loads the checkout as it is on disk, so an updated factory needs no reload
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { agentError } from "../agent-view.ts";
import type { FactoryCard } from "../cards.ts";
import { actionView, agentActions, factoryToolDescription, FACTORY_TOOL_NAME, factoryToolError, factoryToolParameters } from "../factory-tool.ts";
import { TASK_SESSION_ENV } from "../runner.ts";
import type { ToolRole } from "../context-launcher.ts";
import { AGENT_ROLE_ENV } from "../role-settings.ts";
import { agentChildEnv, agentValue } from "./agent-values.ts";
import { onPath } from "../spawn.ts";
import type { ScoutTracker } from "./scout-tool.ts";
import { factoryToolRenderers, type CardSwitch } from "./cards-tui.ts";

/** A Pi tool's text result, and its error form. */
export const toolText = (text: string, details: unknown = undefined) => ({ content: [{ type: "text" as const, text }], details });
export const toolError = (text: string) => ({ ...toolText(text), isError: true });

const CLI_PATH = join(import.meta.dirname, "..", "cli.ts");
const STDERR_TAIL_CHARS = 500;

/** A failed child call; its message is already the agent's line. */
class ToolCallFailure extends Error {}

/** The agent's line for a failure of a factory tool call. */
export const toolFailureLine = (error: unknown) => (error instanceof ToolCallFailure ? error.message : factoryToolError(error));

const childFailure = (message: string) => new ToolCallFailure(agentError({ code: "failed", message }));

export type FactoryToolCall = { params: Record<string, unknown>; role: ToolRole; cwd: string; origin: string; signal?: AbortSignal };

/** Runs one factory tool call (`{action, ...}`) in the checkout's CLI; throws a `ToolCallFailure`. */
export async function callFactoryToolChild(call: FactoryToolCall): Promise<{ text: string; result: unknown; card: FactoryCard }> {
  const bun = onPath("bun");
  if (bun === null) throw childFailure("bun is not on PATH: the factory tool runs its calls with it");
  const { action, ...params } = call.params;
  const env: Record<string, string | undefined> = { ...agentChildEnv(), PI_SESSION_ID: call.origin, [AGENT_ROLE_ENV]: call.role };
  const child = Bun.spawn([bun, CLI_PATH, String(action), "-", "--tool"], { cwd: call.cwd, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const interrupt = () => child.kill("SIGINT");
  if (call.signal?.aborted) interrupt();
  call.signal?.addEventListener("abort", interrupt, { once: true });
  try {
    child.stdin.write(JSON.stringify(params));
    await child.stdin.end();
    const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    let answer: { text: string; result: unknown; card: FactoryCard } | { error: string };
    try {
      answer = JSON.parse(stdout);
    } catch {
      throw childFailure(`the factory CLI exited ${exitCode} without an answer: ${stderr.trim().slice(-STDERR_TAIL_CHARS)}`);
    }
    if (typeof answer !== "object" || answer === null) throw childFailure(`the factory CLI exited ${exitCode} with a non-object answer`);
    if ("error" in answer) throw new ToolCallFailure(answer.error);
    return answer;
  } finally {
    call.signal?.removeEventListener("abort", interrupt);
  }
}

/** Whether the tool runs in a factory task's session: Pi started by the runner, or a session branch holding a `factory-task` entry. */
export function isTaskSession(branch: Iterable<{ type: string }>): boolean {
  if (agentValue(TASK_SESSION_ENV) === "1") return true;
  for (const entry of branch) if (entry.type === "custom" && (entry as { customType?: unknown }).customType === "factory-task") return true;
  return false;
}

/** The caller's role: the assigned one in a factory pi, else coder in a session holding a task, else the supervisor. */
export function toolRole(branch: Iterable<{ type: string }>): ToolRole {
  const assignedRole = agentValue(AGENT_ROLE_ENV);
  if (assignedRole !== undefined) return assignedRole as ToolRole;
  return isTaskSession(branch) ? "coder" : "supervisor";
}

/** `view`: the session's card switch (`registerCardRenderers`), shared with the notices. */
export function registerFactoryTool(pi: ExtensionAPI, scouts?: ScoutTracker, view: CardSwitch = { agentText: false }): void {
  // An assigned role is known at registration (a factory pi registers again at each session start); a session that
  // gets its task later is checked per call.
  const offeredActions = agentActions(toolRole([]));
  pi.registerTool({
    name: FACTORY_TOOL_NAME,
    label: "Factory",
    description: factoryToolDescription(offeredActions),
    promptSnippet: "Look up the factory's tasks and waves, and act on them as far as your role allows (help lists the actions)",
    parameters: factoryToolParameters(offeredActions),
    executionMode: "sequential",
    ...factoryToolRenderers(view),
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      try {
        const { action, ...rest } = params as Record<string, unknown>;
        if (scouts !== undefined && action === "scouts.start" && !isTaskSession(ctx.sessionManager.getBranch())) {
          const { text, result } = await scouts.call(rest, signal, ctx);
          return toolText(text, { result, card: actionView("scouts.start", rest, result).card });
        }
        const { text, result, card } = await callFactoryToolChild({
          params: params as Record<string, unknown>,
          role: toolRole(ctx.sessionManager.getBranch()),
          cwd: ctx.cwd,
          // The declaring session of a wave (`waves.start`): Pi's public session id.
          origin: ctx.sessionManager.getSessionId(),
          signal,
        });
        return toolText(text, { result, card });
      } catch (error) {
        return toolError(toolFailureLine(error));
      }
    },
  });
}
