/**
 * The machine-wide tool server: `bun tool-server-runner.ts`, started on demand by its client (`tool-server.ts`) with
 * `startRunner`, which hands it the pid lock; it stays up until SIGTERM.
 * - Serves the agent tool table (`pi/agent-tools.ts`) under the server name `factory` with harness-bridge's kit
 *   (`createToolServer`); a token sees only the tools its grant names
 * - Each tool call is one child of the checkout on disk (`agent-call.ts <tool> --session <session>`, the input as
 *   JSON on stdin, `{text, isError}` on stdout), killed when the call's signal aborts; so a changed tool runs
 *   without a restart, while the listed names and schemas are this process's
 * - Listens on the port kept in `port` (picked free on the first start), so a restart answers at the same url
 * - Needs the engine (`connectEngine`) to wake sessions: without one it exits, logging why
 * - Serves the control protocol of `tool-server.ts` on `server.sock`: issue, bind, revoke a grant or a session, wake
 */
import { readFile, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { SessionId } from "harness-bridge";
import { createToolServer, type Tool, type ToolContext, type ToolGrant, type ToolResult } from "harness-bridge/tools";
import { connectEngine } from "../base/engine.ts";
import { unlockFile } from "../base/lock.ts";
import { onPath } from "../base/spawn.ts";
import { errorText, writeAtomic } from "../base/util.ts";
import { AGENT_TOOLS, type AgentTool } from "../pi/agent-tools.ts";
import { TOOL_SERVER_NAME, toolServerPaths, type ControlAnswer, type ControlRequest } from "./tool-server.ts";

const AGENT_CALL_PATH = join(import.meta.dirname, "..", "agent-call.ts");
const STDERR_TAIL_CHARS = 500;

const paths = toolServerPaths();
const log = (line: string) => process.stderr.write(`${new Date().toISOString()} ${line}\n`);

/** One table tool as a kit tool: each call runs in a child of the checkout on disk. */
function kitTool(tool: AgentTool): Tool {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.parameters as Tool["inputSchema"],
    call: (input, context) => callInChild(tool.name, input, context),
  };
}

async function callInChild(tool: string, input: object, { session, signal }: ToolContext): Promise<ToolResult> {
  const bun = onPath("bun");
  if (bun === null) return { text: `${tool}: bun is not on PATH: the tool server runs its calls with it`, isError: true };
  const child = Bun.spawn([bun, AGENT_CALL_PATH, tool, "--session", session], { cwd: paths.dir, signal, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  child.stdin.write(JSON.stringify(input));
  await child.stdin.end();
  const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  try {
    return JSON.parse(stdout) as ToolResult;
  } catch {
    return { text: `${tool}: the agent call exited ${exitCode} without an answer: ${stderr.trim().slice(-STDERR_TAIL_CHARS)}`, isError: true };
  }
}

const engine = await connectEngine(log);
if (engine === null) {
  await unlockFile(paths.lock);
  process.exit(1);
}
const keptPort = await readFile(paths.port, "utf8").catch(() => null);
const server = await createToolServer({
  name: TOOL_SERVER_NAME,
  engine,
  tools: AGENT_TOOLS.map(kitTool),
  statePath: paths.state,
  ...(keptPort === null ? {} : { port: Number(keptPort) }),
});
if (keptPort === null) await writeAtomic(paths.port, new URL(server.url).port);

/** Grants issued and not yet bound or revoked, by their id in the control protocol. */
const grants = new Map<string, ToolGrant>();

async function answer(request: ControlRequest): Promise<ControlAnswer> {
  const done = { ok: true as const, url: server.url };
  if (request.op === "issue") {
    const grant = server.issue({ role: request.role, tools: request.tools });
    const id = crypto.randomUUID();
    grants.set(id, grant);
    return { ...done, grant: id, mcpServer: grant.mcpServer };
  }
  if (request.op === "bind" || request.op === "revokeGrant") {
    const grant = grants.get(request.grant);
    if (grant === undefined) return { ok: false, error: `no grant ${request.grant}: it was bound or revoked, or the tool server restarted` };
    grants.delete(request.grant);
    await (request.op === "bind" ? grant.bind(request.session as SessionId) : grant.revoke());
    return done;
  }
  if (request.op === "revoke") await server.revoke(request.session as SessionId);
  else await server.wake(request.session as SessionId, request.line);
  return done;
}

function serveControl(socket: Socket): void {
  socket.on("error", () => {});
  createInterface({ input: socket }).once("line", async (line) => {
    const reply = await answer(JSON.parse(line) as ControlRequest).catch((error: unknown): ControlAnswer => ({ ok: false, error: errorText(error) }));
    socket.end(`${JSON.stringify(reply)}\n`);
  });
}

await rm(paths.socket, { force: true });
const control = createServer(serveControl).listen(paths.socket);
log(`tool server ${TOOL_SERVER_NAME} at ${server.url}`);

let isStopping = false;
const stop = async (): Promise<void> => {
  if (isStopping) return;
  isStopping = true;
  control.close();
  await server.close();
  await engine.close();
  await unlockFile(paths.lock);
  process.exit(0);
};
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
