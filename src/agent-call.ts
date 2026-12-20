#!/usr/bin/env bun
/**
 * `bun agent-call.ts <tool> --session <engine session id>`: runs one tool of the agent tool table
 * (`pi/agent-tools.ts`) for a t3 thread, as the tool server's child (`agents/tool-server-runner.ts`).
 * - Input: the tool's params as JSON on stdin; output: one `{text, isError}` object on stdout, exit 0 (2: bad usage)
 * - The thread record (`agents/tool-server.ts`) becomes the agent values' assignment file (`ASSIGNMENT_ENV`), so
 *   `agentValue()` reads what a Pi agent reads; its workspace is the cwd
 * - A session without a record, or a tool outside the record's role's tool list, answers `isError`
 * - Its own entry, not `cli.ts`: the table loads Pi's runtime, which would slow every other CLI call
 */
import { readThreadRecord, threadRecordPath } from "./agents/tool-server.ts";
import { errorText } from "./base/util.ts";
import { AGENT_TOOLS, isToolOfRole, type AgentToolResult } from "./pi/agent-tools.ts";
import { ASSIGNMENT_ENV } from "./pi/agent-values.ts";

async function runAgentTool(name: string, session: string): Promise<AgentToolResult> {
  const record = await readThreadRecord(session);
  if (record === null) return { text: `${name}: no factory thread record for session ${session}`, isError: true };
  const tool = AGENT_TOOLS.find((candidate) => candidate.name === name);
  if (tool === undefined || !isToolOfRole(record.role, name)) return { text: `${name}: not a tool of the role ${record.role}`, isError: true };
  const input = JSON.parse(await Bun.stdin.text()) as Record<string, unknown>;
  process.env[ASSIGNMENT_ENV] = threadRecordPath(session);
  process.chdir(record.workspace);
  // The tool server kills this child when its call is aborted; the abort ends the tool's own children.
  const abort = new AbortController();
  process.once("SIGTERM", () => abort.abort());
  return tool.execute(input, { cwd: record.workspace, sessionId: session, signal: abort.signal });
}

async function main([tool, sessionFlag, session]: string[]): Promise<number> {
  if (tool === undefined || sessionFlag !== "--session" || session === undefined) {
    process.stderr.write("usage: agent-call.ts <tool> --session <engine session id>\n");
    return 2;
  }
  const result = await runAgentTool(tool, session).catch((error: unknown): AgentToolResult => ({ text: `${tool}: ${errorText(error)}`, isError: true }));
  process.stdout.write(`${JSON.stringify(result)}\n`);
  return 0;
}

process.exitCode = await main(process.argv.slice(2));
