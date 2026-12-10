/**
 * Tool calls that ended in an error, recorded by every agent's pi (`recordToolFailures`: `pi/factory-agent.ts` for the
 * factory roles, `pi/index.ts` for the supervisor): one `tool-failure` item per call, `by` its role.
 * - Plan known and its store folder present: `<memoryStoreRoot()>/<store>/run/tool-failures.jsonl`
 * - Otherwise (the supervisor, a standalone task, a missing store): `<factoryHome()>/tool-failures.jsonl`
 * - A bash command that ran and exited non-zero (grep without a match) is its result, not a failure; 126/127 (the shell
 *   could not run it), a timeout and a refused call are. Pi's bash appends the exit status as a line of its text
 */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { line, Log, record, text } from "memory-store";
import { factoryHome } from "../base/settings.ts";
import { memoryStoreRoot } from "../base/store.ts";

export const MAX_ERROR_CHARS = 2000;
const LOG_FILE = "tool-failures.jsonl";
const SHELL_COULD_NOT_RUN_EXIT_CODES = [126, 127];
const COMMAND_EXIT_STATUS = /^Command exited with code (\d+)$/m;

export type ToolFailure = { at: string; role: string; agent: string; tool: string; action: string | null; error: string };

const toolFailureRecord = record("tool-failure", {
  describe: "A tool call of an agent that ended in an error",
  fields: { tool: line({ required: true }), action: line(), error: text({ required: true }), agent: line() },
});

const failureLog = (store: string | null) =>
  new Log(toolFailureRecord, store === null ? join(factoryHome(), LOG_FILE) : join(memoryStoreRoot(), store, "run", LOG_FILE), {});

const resultText = (result: unknown): string => {
  const content = (result as { content?: { type: string; text?: string }[] } | undefined)?.content ?? [];
  return content.filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n");
};

function isCommandExitResult(toolName: string, text: string): boolean {
  if (toolName !== "bash") return false;
  const exitStatus = COMMAND_EXIT_STATUS.exec(text);
  return exitStatus !== null && !SHELL_COULD_NOT_RUN_EXIT_CODES.includes(Number(exitStatus[1]));
}

/** Records every failed tool call of `pi`, attributed to the role and plan `attribute` names at its end (null: nothing is recorded). */
export function recordToolFailures(
  pi: ExtensionAPI,
  attribute: (ctx: ExtensionContext) => Promise<{ role: string; plan: string | null } | null>,
): void {
  const argsByCall = new Map<string, unknown>();
  pi.on("tool_execution_start", (event) => {
    argsByCall.set(event.toolCallId, event.args);
  });
  pi.on("tool_execution_end", async (event, ctx) => {
    const args = argsByCall.get(event.toolCallId) as { action?: unknown } | undefined;
    argsByCall.delete(event.toolCallId);
    if (!event.isError) return;
    const error = resultText(event.result);
    if (isCommandExitResult(event.toolName, error)) return;
    try {
      const attribution = await attribute(ctx);
      if (attribution === null) return;
      const { role, plan } = attribution;
      const store = plan !== null && existsSync(join(memoryStoreRoot(), plan)) ? plan : null;
      const log = failureLog(store);
      await mkdir(dirname(log.file), { recursive: true });
      const action = typeof args?.action === "string" ? args.action : "";
      await log.add({ tool: event.toolName, action, error: error.slice(0, MAX_ERROR_CHARS), agent: ctx.sessionManager.getSessionId() }, role);
    } catch (error) {
      console.error("factory: recording a tool failure failed", error);
    }
  });
}

/** The failures of `store`'s log, or with null of the factory home's, oldest first. */
export async function readToolFailures(store: string | null): Promise<ToolFailure[]> {
  const log = failureLog(store);
  if (!existsSync(log.file)) return [];
  const items = await log.query(() => true);
  return items.map((item) => ({ at: item.at, role: item.by, agent: item.agent, tool: item.tool, action: item.action === "" ? null : item.action, error: item.error }));
}
