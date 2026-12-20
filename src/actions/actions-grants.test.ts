/**
 * The grant operations of contract thread-supervisor as gigachad's pi-host calls them: `src/cli.ts grants.* --call`
 * children, against harness-bridge's t3 test rig (a real t3 fork server with the fake Pi), a factory home of the
 * file's own and harness-bridge's MCP test client.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Engine, HarnessId, ModelId } from "harness-bridge";
import { connectT3 } from "harness-bridge/t3";
import { FAKE_PI_MODEL, writeFakePiLauncher } from "../../node_modules/harness-bridge/test/support/fakePi.ts";
import { callMcpTool, initializeMcp, listMcpTools, type McpHttpEntry } from "../../node_modules/harness-bridge/test/support/mcpClient.ts";
import { startT3Server, type T3Server } from "../../node_modules/harness-bridge/test/support/t3Server.ts";
import { supervisorBindingPath, toolServerPaths } from "../agents/tool-server.ts";
import { AGENT_ROLE_ENV } from "../agents/agent-roles.ts";
import { lockHeld } from "../base/lock.ts";
import { agentConfigPath } from "../base/settings.ts";
import { stopProcesses } from "../base/spawn.ts";

const RIG_START_TIMEOUT_MS = 120_000;
const CALL_TIMEOUT_MS = 60_000;
const CLI_PATH = join(import.meta.dirname, "..", "cli.ts");
const SUPERVISOR_GRANT = { role: "supervisor", tools: ["factory", "brainstorm"] };
const EMPTY_AGENT = { systemPrompt: "", tools: [], mcpServers: [], skills: [], contextFiles: [] };

let t3: T3Server;
let engine: Engine;
let root: string;
let workspace: string;
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;

type CliAnswer = { result?: Record<string, unknown>; error?: { code: string; message: string } };

/** `src/cli.ts <action> '<params>' --call` as a child: its exit code and its one JSON line. */
async function cliCall(action: string, params: object, env: Record<string, string> = {}): Promise<{ exitCode: number; answer: CliAnswer }> {
  const child = Bun.spawn(["bun", CLI_PATH, action, JSON.stringify(params), "--call"], { cwd: workspace, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return { exitCode, answer: JSON.parse(stdout) as CliAnswer };
}

async function newSession(): Promise<string> {
  const { id } = await engine.createSession({ agent: EMPTY_AGENT, harness: "pi-bare" as HarnessId, model: `${FAKE_PI_MODEL.provider}/${FAKE_PI_MODEL.id}` as ModelId, workspace });
  return id;
}

/** The `factory` tool's text for `help` as the terminal Pi supervisor's tool gets it from the CLI. */
async function supervisorHelpText(): Promise<string> {
  const child = Bun.spawn(["bun", CLI_PATH, "help", "-", "--tool"], { cwd: workspace, env: { ...process.env, [AGENT_ROLE_ENV]: "supervisor" }, stdin: "pipe", stdout: "pipe" });
  child.stdin.write("{}");
  await child.stdin.end();
  return ((await new Response(child.stdout).json()) as { text: string }).text;
}

async function stopToolServer(): Promise<void> {
  const { lock } = toolServerPaths();
  const pid = Number((await readFile(lock, "utf8").catch(() => "")).split(" ")[0]);
  await stopProcesses(async () => ((await lockHeld(lock)) ? [pid] : []), "the tool server");
}

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "actions-grants-test-")));
  workspace = join(root, "workspace");
  await mkdir(workspace);
  await mkdir(join(root, "fake-pi"));
  process.env.PI_CODING_AGENT_DIR = join(root, "agent");
  const binaryPath = await writeFakePiLauncher(join(root, "fake-pi"));
  t3 = await startT3Server({ providerConfig: { "pi-bare": { binaryPath } } });
  engine = await connectT3(t3);
  await mkdir(join(root, "agent", "factory"), { recursive: true });
  await writeFile(agentConfigPath(), `engine:\n  url: ${t3.url}\n  token: ${t3.token}\n`);
}, RIG_START_TIMEOUT_MS);

afterAll(async () => {
  await stopToolServer();
  await engine?.close();
  await t3?.stop();
  process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  await rm(root, { recursive: true, force: true });
});

test(
  "a supervisor grant serves factory and brainstorm as the Pi supervisor's until its session is revoked",
  async () => {
    const issued = await cliCall("grants.issue", SUPERVISOR_GRANT);
    expect(issued.exitCode).toBe(0);
    const { grant, mcpServer } = issued.answer.result as { grant: string; mcpServer: { url: string; headers: Record<string, string> } };
    expect(new URL(mcpServer.url).hostname).toBe("127.0.0.1");
    expect(new URL(mcpServer.url).protocol).toBe("http:");
    expect(mcpServer.headers.Authorization).toStartWith("Bearer ");

    const session = await newSession();
    expect((await cliCall("grants.bind", { grant, session })).exitCode).toBe(0);
    const entry: McpHttpEntry = { url: mcpServer.url, headers: mcpServer.headers };
    await initializeMcp(entry);
    expect((await listMcpTools(entry)).map((tool) => tool.name).sort()).toEqual(["brainstorm", "factory"]);
    expect(await callMcpTool(entry, "factory", { action: "help" })).toEqual({ text: await supervisorHelpText(), isError: false });
    expect((await callMcpTool(entry, "brainstorm", { record: "idea", op: "list" })).isError).toBe(true);
    expect(existsSync(supervisorBindingPath(session))).toBe(true);

    expect((await cliCall("grants.revoke", { session })).exitCode).toBe(0);
    const afterRevoke = await fetch(mcpServer.url, { method: "POST", headers: { ...mcpServer.headers, "Content-Type": "application/json" }, body: "{}" });
    expect(afterRevoke.status).toBe(401);
    expect(existsSync(supervisorBindingPath(session))).toBe(false);
  },
  CALL_TIMEOUT_MS,
);

test(
  "a grant naming a tool outside the supervisor's is invalid",
  async () => {
    const { exitCode, answer } = await cliCall("grants.issue", { role: "supervisor", tools: ["factory", "read_diff"] });
    expect(exitCode).toBe(2);
    expect(answer.error?.code).toBe("invalid");
  },
  CALL_TIMEOUT_MS,
);
