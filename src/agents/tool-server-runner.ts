/**
 * The machine-wide tool server: `bun tool-server-runner.ts`, started on demand by its client (`tool-server.ts`) with
 * `startRunner`, which hands it the pid lock; it stays up until SIGTERM.
 * - Two kit servers (`createToolServer`), both under the server name `factory`: the agents' one serves the agent tool
 *   table (`AGENT_TOOLS`), the supervisor's one its own table (`SUPERVISOR_AGENT_TOOLS`); a kit server lists one schema
 *   per name, and the supervisor's `factory` schema would otherwise reach every thread. A token sees only its grant's tools
 * - Each tool call is one child of the checkout on disk (`agent-call.ts <tool> --session <session>`, the input as
 *   JSON on stdin, `{text, isError}` on stdout), killed when the call's signal aborts; so a changed tool runs
 *   without a restart, while the listed names and schemas are this process's
 * - Each server listens on its kept port (`port`, `supervisor-port`, picked free on the first start), so a restart
 *   answers at the same url
 * - Needs the engine (`connectEngine`) to wake sessions and to read a bound supervisor's workspace: without one it
 *   exits, logging why
 * - Serves the control protocol of `tool-server.ts` on `server.sock`: issue (the server picked by the grant's role),
 *   bind (a supervisor grant also writes the session's supervisor binding), revoke a grant, revoke a session (on both
 *   servers, dropping its binding), wake (the agents' server's threads)
 * - Once both servers listen it starts the notice delivery to bound supervisor threads (`startThreadSupervisors`),
 *   waking through the supervisor server; delivery errors go to the log; it stops before the servers close
 */
import { readFile, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { EngineError, type SessionId } from "harness-bridge";
import { createToolServer, type Tool, type ToolContext, type ToolGrant, type ToolResult } from "harness-bridge/tools";
import { connectEngine } from "../base/engine.ts";
import { unlockFile } from "../base/lock.ts";
import { onPath } from "../base/spawn.ts";
import { errorText, writeAtomic } from "../base/util.ts";
import { AGENT_TOOLS, SUPERVISOR_AGENT_TOOLS, type AgentTool } from "../pi/agent-tools.ts";
import { startThreadSupervisors } from "../pi/thread-supervisors.ts";
import { supervisorBindingPath, TOOL_SERVER_NAME, toolServerPaths, type ControlAnswer, type ControlRequest, type SupervisorBinding } from "./tool-server.ts";

const AGENT_CALL_PATH = join(import.meta.dirname, "..", "agent-call.ts");
const STDERR_TAIL_CHARS = 500;
const SUPERVISOR_ROLE = "supervisor";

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

/** A kit server of `tools` on the port kept in `portPath`, its bound tokens in `statePath`. */
const startKitServer = async (tools: readonly AgentTool[], statePath: string, portPath: string) => {
  const keptPort = await readFile(portPath, "utf8").catch(() => null);
  const server = await createToolServer({
    name: TOOL_SERVER_NAME,
    engine,
    tools: tools.map(kitTool),
    statePath,
    ...(keptPort === null ? {} : { port: Number(keptPort) }),
  });
  if (keptPort === null) await writeAtomic(portPath, new URL(server.url).port);
  return server;
};

const agentsServer = await startKitServer(AGENT_TOOLS, paths.state, paths.port);
const supervisorServer = await startKitServer(SUPERVISOR_AGENT_TOOLS, paths.supervisorState, paths.supervisorPort);
const serverOf = (role: string) => (role === SUPERVISOR_ROLE ? supervisorServer : agentsServer);

/** Grants issued and not yet bound or revoked, by their id in the control protocol. */
const grants = new Map<string, { role: string; grant: ToolGrant }>();

const bindSupervisor = async (grant: ToolGrant, session: SessionId): Promise<void> => {
  const { workspace } = await engine.getSession(session);
  await grant.bind(session);
  const binding: SupervisorBinding = { session, workspace, boundAt: Date.now() };
  await writeAtomic(supervisorBindingPath(session), JSON.stringify(binding));
};

async function answer(request: ControlRequest): Promise<ControlAnswer> {
  const done = { ok: true as const, url: agentsServer.url };
  if (request.op === "issue") {
    const server = serverOf(request.role);
    const grant = server.issue({ role: request.role, tools: request.tools });
    const id = crypto.randomUUID();
    grants.set(id, { role: request.role, grant });
    return { ok: true, url: server.url, grant: id, mcpServer: grant.mcpServer };
  }
  if (request.op === "bind") {
    const issued = grants.get(request.grant);
    if (issued === undefined) return { ok: false, error: `no grant ${request.grant}: it was bound or revoked, or the tool server restarted` };
    grants.delete(request.grant);
    const session = request.session as SessionId;
    await (issued.role === SUPERVISOR_ROLE ? bindSupervisor(issued.grant, session) : issued.grant.bind(session));
    return done;
  }
  if (request.op === "revokeGrant") {
    await grants.get(request.grant)?.grant.revoke();
    grants.delete(request.grant);
    return done;
  }
  if (request.op === "revoke") {
    const session = request.session as SessionId;
    await Promise.all([agentsServer.revoke(session), supervisorServer.revoke(session)]);
    await rm(supervisorBindingPath(session), { force: true });
    return done;
  }
  await agentsServer.wake(request.session as SessionId, request.line);
  return done;
}

function refusal(error: unknown): ControlAnswer {
  const isInvalidInput = error instanceof EngineError && error.code === "invalid_input";
  return { ok: false, error: errorText(error), ...(isInvalidInput ? { code: "invalid" as const } : {}) };
}

function serveControl(socket: Socket): void {
  socket.on("error", () => {});
  createInterface({ input: socket }).once("line", async (line) => {
    const reply = await answer(JSON.parse(line) as ControlRequest).catch(refusal);
    socket.end(`${JSON.stringify(reply)}\n`);
  });
}

await rm(paths.socket, { force: true });
const control = createServer(serveControl).listen(paths.socket);
log(`tool server ${TOOL_SERVER_NAME} at ${agentsServer.url}, the supervisor's at ${supervisorServer.url}`);

const threadSupervisors = startThreadSupervisors({
  wake: (session, line) => supervisorServer.wake(session as SessionId, line),
  onError: (error) => log(`thread supervisor delivery: ${errorText(error)}`),
});

let isStopping = false;
const stop = async (): Promise<void> => {
  if (isStopping) return;
  isStopping = true;
  control.close();
  threadSupervisors.stop();
  await Promise.all([agentsServer.close(), supervisorServer.close()]);
  await engine.close();
  await unlockFile(paths.lock);
  process.exit(0);
};
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
