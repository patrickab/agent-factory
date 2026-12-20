/**
 * The tool server (`tool-server.ts`, `tool-server-runner.ts`) against harness-bridge's t3 test rig: a real t3 fork
 * server with fake harnesses, a factory home of the file's own, and harness-bridge's MCP test client.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SessionId } from "harness-bridge";
import { callMcpTool, initializeMcp, listMcpTools, type McpHttpEntry } from "../../node_modules/harness-bridge/test/support/mcpClient.ts";
import { startT3Server, type T3Server } from "../../node_modules/harness-bridge/test/support/t3Server.ts";
import { lockHeld } from "../base/lock.ts";
import { agentConfigPath } from "../base/settings.ts";
import { stopProcesses } from "../base/spawn.ts";
import { threadRecordPath, toolServerFor, toolServerPaths, type ThreadRecord } from "./tool-server.ts";

const RIG_START_TIMEOUT_MS = 120_000;

let t3: T3Server;
let root: string;
let workspace: string;
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;

async function writeThreadRecord(session: string, record: Omit<ThreadRecord, "systemPrompt" | "startedAt" | "workspace">): Promise<void> {
  await mkdir(join(threadRecordPath(session), ".."), { recursive: true });
  await writeFile(threadRecordPath(session), JSON.stringify({ ...record, systemPrompt: "", startedAt: 0, workspace }));
}

/** An MCP entry of a grant for `tools`, bound to `session`. */
async function boundEntry(role: string, tools: string[], session: string): Promise<McpHttpEntry> {
  const grant = { role, tools };
  const server = await toolServerFor(grant);
  const issued = server.issue(grant);
  await issued.bind(session as SessionId);
  const { url, headers } = issued.mcpServer as { url: string; headers: Record<string, string> };
  const entry = { url, headers };
  await initializeMcp(entry);
  return entry;
}

async function stopToolServer(): Promise<void> {
  const { lock } = toolServerPaths();
  const pid = Number((await readFile(lock, "utf8").catch(() => "")).split(" ")[0]);
  await stopProcesses(async () => ((await lockHeld(lock)) ? [pid] : []), "the tool server");
}

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "tool-server-test-")));
  workspace = join(root, "workspace");
  await mkdir(workspace);
  process.env.PI_CODING_AGENT_DIR = join(root, "agent");
  t3 = await startT3Server();
  await mkdir(join(root, "agent", "factory"), { recursive: true });
  await writeFile(agentConfigPath(), `engine:\n  url: ${t3.url}\n  token: ${t3.token}\n`);
}, RIG_START_TIMEOUT_MS);

afterAll(async () => {
  await stopToolServer();
  await t3?.stop();
  process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  await rm(root, { recursive: true, force: true });
});

const PRINT_VALUE_AND_CWD = { command: 'printf "%s %s" "$FACTORY_SCOUT_ID" "$PWD"' };

test("a bound grant lists its tools and runs them with the thread record's values, also after a restart", async () => {
  await writeThreadRecord("session-scout", { role: "scout", values: { FACTORY_SCOUT_ID: "scout-7" } });
  const entry = await boundEntry("scout", ["bash", "git"], "session-scout");

  const listed = await listMcpTools(entry);
  expect(listed.map((tool) => tool.name).sort()).toEqual(["bash", "git"]);
  expect(await callMcpTool(entry, "bash", PRINT_VALUE_AND_CWD)).toEqual({ text: `scout-7 ${workspace}`, isError: false });

  await stopToolServer();
  await toolServerFor({ role: "scout", tools: [] });
  expect(await callMcpTool(entry, "bash", PRINT_VALUE_AND_CWD)).toEqual({ text: `scout-7 ${workspace}`, isError: false });
});

test.each([
  ["a session without a thread record", "session-unrecorded", "bash"],
  ["a tool outside the record's role", "session-architect", "git"],
])("%s answers isError", async (_case, session, tool) => {
  await writeThreadRecord("session-architect", { role: "architect", values: {} });
  const entry = await boundEntry("architect", [tool], session);
  const input = tool === "git" ? { args: ["status"] } : PRINT_VALUE_AND_CWD;
  expect((await callMcpTool(entry, tool, input)).isError).toBe(true);
});
