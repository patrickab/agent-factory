/**
 * The `factory` tool in Pi: every core action for an agent, one tool call per action. Its name, description, schema
 * and answer come from the CLI child (`--tool-spec`, built by `factory-tool.ts`).
 * - Sequential: one call at a time. Every failure is an `isError` result without details
 * - It offers the actions the caller's role declares (`toolRole`; the child lists them)
 * - A call passes the session's id as `origin`: `tasks.start` and `waves.start` record it, notifications go there
 * - Every call runs in a child, `bun <checkout>/src/cli.ts <action> - --tool`: a session (and pi-host) keeps the modules
 *   it loaded, the child loads the checkout as it is on disk, so an updated factory needs no reload
 * - `factoryCall`: the plugin's own action calls through the same spawn (`--call`: no role check, no view), so no
 *   module under `src/pi/` runs an action in process
 */
import type { ExtensionAPI, ToolExposure } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { agentError, factoryToolError } from "../views/agent-view.ts";
import type { FactoryCard } from "../base/card.ts";
import { TASK_SESSION_ENV } from "../task/session-inbox.ts";
import type { ToolRole } from "../agents/agent-roles.ts";
import { AGENT_ROLE_ENV } from "../agents/agent-roles.ts";
import type { ActionName, ActionResult } from "../core.ts";
import { FactoryError, type FactoryErrorCode, type FactoryErrorDetail } from "../base/util.ts";
import { agentChildEnv, agentValue } from "./agent-values.ts";
import { onPath } from "../base/spawn.ts";
import type { ScoutTracker } from "./scout-tool.ts";
import { factoryToolRenderers, type CardSwitch } from "./cards-tui.ts";

/** A Pi tool's text result, and its error form. */
export const toolText = (text: string, details: unknown = undefined) => ({ content: [{ type: "text" as const, text }], details });
export const toolError = (text: string) => ({ ...toolText(text), isError: true });

export const FACTORY_TOOL_NAME = "factory";

const CLI_PATH = join(import.meta.dirname, "..", "cli.ts");
const STDERR_TAIL_CHARS = 500;

/** A failed child call; its message is already the agent's line. */
class ToolCallFailure extends Error {}

/** The agent's line for a failure of a factory tool call. */
export const toolFailureLine = (error: unknown) => (error instanceof ToolCallFailure ? error.message : factoryToolError(error));

const childFailure = (message: string) => new ToolCallFailure(agentError({ code: "failed", message }));

export type FactoryToolCall = { params: Record<string, unknown>; role: ToolRole; cwd: string; origin: string; signal?: AbortSignal };

type CliChild = { cwd: string; env: Record<string, string | undefined>; signal?: AbortSignal };

/**
 * Runs `bun <checkout>/src/cli.ts <action> - <mode>` with `params` on stdin and answers the JSON object it prints;
 * `failure` builds the error of a child that could not run or printed none. An abort sends SIGINT.
 */
async function runCliChild(action: string, mode: "--tool" | "--call" | "--view", params: Record<string, unknown>, child: CliChild, failure: (message: string) => Error): Promise<object> {
  const bun = onPath("bun");
  if (bun === null) throw failure("bun is not on PATH: the factory tool runs its calls with it");
  const cliProcess = Bun.spawn([bun, CLI_PATH, action, "-", mode], { cwd: child.cwd, env: child.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const interrupt = () => cliProcess.kill("SIGINT");
  if (child.signal?.aborted) interrupt();
  child.signal?.addEventListener("abort", interrupt, { once: true });
  try {
    cliProcess.stdin.write(JSON.stringify(params));
    await cliProcess.stdin.end();
    const [stdout, stderr, exitCode] = await Promise.all([new Response(cliProcess.stdout).text(), new Response(cliProcess.stderr).text(), cliProcess.exited]);
    let answer: unknown;
    try {
      answer = JSON.parse(stdout);
    } catch {
      throw failure(`the factory CLI exited ${exitCode} without an answer: ${stderr.trim().slice(-STDERR_TAIL_CHARS)}`);
    }
    if (typeof answer !== "object" || answer === null) throw failure(`the factory CLI exited ${exitCode} with a non-object answer`);
    return answer;
  } finally {
    child.signal?.removeEventListener("abort", interrupt);
  }
}

/** Runs one factory tool call (`{action, ...}`) in the checkout's CLI; throws a `ToolCallFailure`. */
export async function callFactoryToolChild(call: FactoryToolCall): Promise<{ text: string; result: unknown; card: FactoryCard }> {
  const { action, ...params } = call.params;
  const env = { ...agentChildEnv(), PI_SESSION_ID: call.origin, [AGENT_ROLE_ENV]: call.role };
  const answer = (await runCliChild(String(action), "--tool", params, { cwd: call.cwd, env, signal: call.signal }, childFailure)) as { text: string; result: unknown; card: FactoryCard } | { error: string };
  if ("error" in answer) throw new ToolCallFailure(answer.error);
  return answer;
}

/** The card and the agent's text of `action`'s `result`, rendered by the checkout's CLI (`--view`); throws a `ToolCallFailure`. */
export async function factoryView(action: string, params: unknown, result: unknown, cwd: string): Promise<{ card: FactoryCard; text: string }> {
  const answer = (await runCliChild(action, "--view", { params, result }, { cwd, env: agentChildEnv() }, childFailure)) as { card: FactoryCard; text: string } | { error: string };
  if ("error" in answer) throw new ToolCallFailure(answer.error);
  return answer;
}

/** Runs the checkout's CLI with `args` once and answers the JSON it prints: the registration-time reads of the actions' specs. */
export function cliJsonSync<Answer extends object>(args: string[], env: Record<string, string | undefined>): Answer {
  const bun = onPath("bun");
  if (bun === null) throw new FactoryError("failed", "bun is not on PATH: the factory tool reads its actions with it");
  const { stdout, stderr, exitCode } = Bun.spawnSync([bun, CLI_PATH, ...args], { env });
  if (exitCode !== 0) throw new FactoryError("failed", `the factory CLI exited ${exitCode}: ${stderr.toString().trim().slice(-STDERR_TAIL_CHARS)}`);
  return JSON.parse(stdout.toString());
}

type CallAnswer = { result: unknown } | { error: { code: FactoryErrorCode; message: string; detail?: FactoryErrorDetail } };

/** Runs one core action in the checkout's CLI (`--call`); throws the core's `FactoryError`. */
export async function factoryCall<N extends ActionName>(action: N, params: Record<string, unknown>, options: { cwd: string; origin?: string; signal?: AbortSignal }): Promise<ActionResult<N>> {
  // Without an origin the child must not inherit this session's id as one.
  const env = { ...agentChildEnv(), PI_SESSION_ID: options.origin };
  const failure = (message: string) => new FactoryError("failed", message);
  const answer = (await runCliChild(action, "--call", params, { cwd: options.cwd, env, signal: options.signal }, failure)) as CallAnswer;
  if ("error" in answer) throw new FactoryError(answer.error.code, answer.error.message, answer.error.detail);
  return answer.result as ActionResult<N>;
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

/** `view`: the session's card switch (`registerCardRenderers`), shared with the notices.
 * `exposure`: a supervisor session passes `hidden` until the user asks for the factory; re-register to change. */
export function registerFactoryTool(
  pi: ExtensionAPI,
  scouts?: ScoutTracker,
  view: CardSwitch = { agentText: false },
  exposure: ToolExposure = "direct",
): void {
  // An assigned role is known at registration (a factory pi registers again at each session start); a session that
  // gets its task later is checked per call.
  const role = toolRole([]);
  const { description, parameters } = cliJsonSync<{ description: string; parameters: object }>(["--tool-spec"], { ...agentChildEnv(), [AGENT_ROLE_ENV]: role });
  pi.registerTool({
    name: FACTORY_TOOL_NAME,
    label: "Factory",
    description,
    promptSnippet: "Look up the factory's tasks and waves, and act on them as far as your role allows (help lists the actions)",
    parameters,
    exposure,
    executionMode: "sequential",
    ...factoryToolRenderers(view),
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      try {
        const { action, ...rest } = params as Record<string, unknown>;
        if (scouts !== undefined && action === "scouts.start" && !isTaskSession(ctx.sessionManager.getBranch())) {
          const { text, result } = await scouts.call(rest, signal, ctx);
          return toolText(text, { result, card: (await factoryView("scouts.start", rest, result, ctx.cwd)).card });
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
