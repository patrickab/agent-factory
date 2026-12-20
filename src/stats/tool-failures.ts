/**
 * Tool calls that ended in an error, recorded by every agent's pi (`recordToolFailures`: `pi/factory-agent.ts` for the
 * factory roles, `pi/index.ts` for the supervisor): one `tool-failure` item per call, `by` its role.
 * - Plan known and its store folder present: `<memoryStoreRoot()>/<store>/run/tool-failures.jsonl`
 * - Otherwise (the supervisor, a standalone task, a missing store): `<factoryHome()>/tool-failures.jsonl`
 * - A bash command that ran and exited non-zero is its result, not a failure, and is not recorded unless it is a probe
 *   (exit 1 printing nothing, `ls`/`cat` of a missing path); 126/127 (the shell could not run it), a timeout and a
 *   refused call are failures: the rules live in `agents/session-figures.ts`
 * - Probes are recorded like failures; readers tell them apart by `isProbe` on the stored error (trap: an error cut at
 *   `MAX_ERROR_CHARS` loses bash's exit status line, so such a long probe reads as a failure)
 * - The log's record and location live in `base/run-facts.ts`, whose own failed writes land in the factory home's log
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { appendToolFailure, toolFailureLog } from "../base/run-facts.ts";
import { memoryStoreRoot } from "../base/store.ts";
import { isCommandExitResult, isProbe } from "../agents/session-figures.ts";

export const MAX_ERROR_CHARS = 2000;

export type ToolFailure = { at: string; role: string; agent: string; tool: string; action: string | null; error: string };

const resultText = (result: unknown): string => {
  const content = (result as { content?: { type: string; text?: string }[] } | undefined)?.content ?? [];
  return content.filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n");
};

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
    const isUncountedExitResult = isCommandExitResult(event.toolName, error) && !isProbe(event.toolName, error);
    if (isUncountedExitResult) return;
    try {
      const attribution = await attribute(ctx);
      if (attribution === null) return;
      const { role, plan } = attribution;
      const store = plan !== null && existsSync(join(memoryStoreRoot(), plan)) ? plan : null;
      const action = typeof args?.action === "string" ? args.action : "";
      await appendToolFailure(store, { tool: event.toolName, action, error: error.slice(0, MAX_ERROR_CHARS), agent: ctx.sessionManager.getSessionId() }, role);
    } catch (error) {
      console.error("factory: recording a tool failure failed", error);
    }
  });
}

/** The failures of `store`'s log, or with null of the factory home's, oldest first. */
export async function readToolFailures(store: string | null): Promise<ToolFailure[]> {
  const log = toolFailureLog(store);
  if (!existsSync(log.file)) return [];
  const items = await log.query(() => true);
  return items.map((item) => ({ at: item.at, role: item.by, agent: item.agent, tool: item.tool, action: item.action === "" ? null : item.action, error: item.error }));
}
