#!/usr/bin/env bun
/**
 * `bun agent-call.ts <tool> --session <engine session id>`: runs one tool for a t3 thread, as the tool server's child
 * (`agents/tool-server-runner.ts`).
 * - Input: the tool's params as JSON on stdin; output: one `{text, isError}` object on stdout, exit 0 (2: bad usage)
 * - The session's caller, in this order: its thread record (`agents/tool-server.ts`), whose tool comes from the agent
 *   tool table; else its supervisor binding, whose tool comes from the supervisor's table (`pi/agent-tools.ts`)
 * - A thread record becomes the agent values' assignment file (`ASSIGNMENT_ENV`), so `agentValue()` reads what a Pi
 *   agent reads; the record's or binding's workspace is the cwd
 * - A session with neither, or a tool outside the caller's role's tool list, answers `isError`
 * - Its own entry, not `cli.ts`: the table loads Pi's runtime, which would slow every other CLI call
 */
import { readSupervisorBinding, readThreadRecord, threadRecordPath } from "./agents/tool-server.ts";
import { errorText } from "./base/util.ts";
import { AGENT_TOOLS, isToolOfRole, SUPERVISOR_AGENT_TOOLS, type AgentTool, type AgentToolResult } from "./pi/agent-tools.ts";
import { ASSIGNMENT_ENV } from "./pi/agent-values.ts";

/** Who calls for a session: its role, its tool table, its workspace and, for a thread record, its assignment file. */
type Caller = { role: string; tools: readonly AgentTool[]; workspace: string; assignment?: string };

async function callerOf(session: string): Promise<Caller | null> {
  const record = await readThreadRecord(session);
  if (record !== null) return { role: record.role, tools: AGENT_TOOLS, workspace: record.workspace, assignment: threadRecordPath(session) };
  const binding = await readSupervisorBinding(session);
  if (binding !== null) return { role: "supervisor", tools: SUPERVISOR_AGENT_TOOLS, workspace: binding.workspace };
  return null;
}

async function runAgentTool(name: string, session: string): Promise<AgentToolResult> {
  const caller = await callerOf(session);
  if (caller === null) return { text: `${name}: no factory thread record or supervisor binding for session ${session}`, isError: true };
  const tool = caller.tools.find((candidate) => candidate.name === name);
  if (tool === undefined || !isToolOfRole(caller.role, name)) return { text: `${name}: not a tool of the role ${caller.role}`, isError: true };
  const input = JSON.parse(await Bun.stdin.text()) as Record<string, unknown>;
  if (caller.assignment !== undefined) process.env[ASSIGNMENT_ENV] = caller.assignment;
  process.chdir(caller.workspace);
  // The tool server kills this child when its call is aborted; the abort ends the tool's own children.
  const abort = new AbortController();
  process.once("SIGTERM", () => abort.abort());
  return tool.execute(input, { cwd: caller.workspace, sessionId: session, signal: abort.signal });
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
