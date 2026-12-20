/**
 * The client of the machine-wide tool server (`tool-server-runner.ts`): two MCP servers under the name `factory`, on
 * harness-bridge's tool server kit: the agents' one serves the agent tool table (`pi/agent-tools.ts`) to every t3
 * thread the factory launches, the supervisor's one serves the supervisor's table to bound supervisor threads; a grant
 * of role `supervisor` is issued by the latter, every other one by the former.
 * - `toolServerFor` starts the process when none listens (as pi-slot hosts are started: `startRunner` hands it the pid
 *   lock) and answers a `ToolServer` for one `runRole` call; the kit's `issue` is synchronous, so the grant is obtained
 *   from the process before
 * - Every other operation (bind, revoke, wake) reaches the process over its control socket: one connection per
 *   request, one JSON line each way; the grant steps of the CLI (`grants.*`) are such requests too
 * - State under `<factoryHome>/tool-server/`; each server's loopback port is kept (`port`, `supervisor-port`), picked
 *   free on the first start and reused by every restart, so a thread's MCP url stays valid; bound tokens survive
 *   restarts (`state.json`, `supervisor-state.json`); an issued, unbound grant lives in the process only
 * - Thread records `<factoryHome>/threads/<engine session id>.json`: written by the launcher before each run, read by
 *   `agent-call.ts`, dropped by `revokeThread`
 * - Supervisor bindings `<factoryHome>/supervisors/<engine session id>.json`: written by the process when it binds a
 *   supervisor grant, dropped with the session's tokens on `revoke`; a session never has both a record and a binding
 */
import { once } from "node:events";
import { readFile, rm } from "node:fs/promises";
import { createConnection } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { McpServer, SessionId } from "harness-bridge";
import type { ToolGrant, ToolServer } from "harness-bridge/tools";
import { lockFile, lockHeld, startRunner } from "../base/lock.ts";
import { factoryHome } from "../base/settings.ts";
import { FactoryError, type FactoryErrorCode } from "../base/util.ts";

export const TOOL_SERVER_NAME = "factory";

const START_TIMEOUT_MS = 30_000;
const POLL_MS = 50;
const LOG_TAIL_LINES = 20;
// `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is not this directory.
const RUNNER_PATH = join(import.meta.dirname, "tool-server-runner.ts");

export type Grant = { role: string; tools: readonly string[] };

export type ControlRequest =
  | ({ op: "issue" } & Grant)
  | { op: "bind"; grant: string; session: string }
  | { op: "revokeGrant"; grant: string }
  | { op: "revoke"; session: string }
  | { op: "wake"; session: string; line: string };

/** `grant` and `mcpServer` answer `issue` only; a refusal's `code` is `failed` unless given. */
export type ControlAnswer = { ok: true; url: string; grant?: string; mcpServer?: McpServer } | { ok: false; error: string; code?: FactoryErrorCode };

/** A thread bound as the factory's supervisor; `seen`: per brainstorm log, the last seq its digest told it. */
export type SupervisorBinding = { session: string; workspace: string; boundAt: number; seen?: Record<string, number> };

/** The assignment file shape of a pi-slot host plus the thread's workspace as given (a symlink is not resolved). */
export type ThreadRecord = { role: string; systemPrompt: string; values: Record<string, string>; startedAt: number; workspace: string };

/** The tool server's files: control socket, kit state, kept port, pid lock and log. */
export function toolServerPaths() {
  const dir = join(factoryHome(), "tool-server");
  return {
    dir,
    socket: join(dir, "server.sock"),
    state: join(dir, "state.json"),
    port: join(dir, "port"),
    supervisorState: join(dir, "supervisor-state.json"),
    supervisorPort: join(dir, "supervisor-port"),
    lock: join(dir, "server.lock"),
    log: join(dir, "server.log"),
  };
}

export function threadRecordPath(session: string): string {
  return join(factoryHome(), "threads", `${session}.json`);
}

export function supervisorBindingsDir(): string {
  return join(factoryHome(), "supervisors");
}

export function supervisorBindingPath(session: string): string {
  return join(supervisorBindingsDir(), `${session}.json`);
}

/** The JSON file at `path`; null when it is missing. */
async function readJsonFile<Value>(path: string): Promise<Value | null> {
  const text = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  return text === null ? null : (JSON.parse(text) as Value);
}

/** The thread record of the engine session; null when it has none. */
export function readThreadRecord(session: string): Promise<ThreadRecord | null> {
  return readJsonFile(threadRecordPath(session));
}

/** The supervisor binding of the engine session; null when it has none. */
export function readSupervisorBinding(session: string): Promise<SupervisorBinding | null> {
  return readJsonFile(supervisorBindingPath(session));
}

/** A `ToolServer` whose one `issue` answers `grant`, obtained from the running process (started when needed). */
export async function toolServerFor(grant: Grant): Promise<ToolServer> {
  const issued = await control({ op: "issue", ...grant });
  let isIssued = false;
  return {
    name: TOOL_SERVER_NAME,
    url: issued.url,
    issue(requested): ToolGrant {
      const isSameGrant = requested.role === grant.role && requested.tools.join("\n") === grant.tools.join("\n");
      if (!isSameGrant || isIssued) throw new FactoryError("invalid", `the tool server grant was obtained for ${grant.role} [${grant.tools.join(", ")}] and is issued once`);
      isIssued = true;
      return {
        mcpServer: issued.mcpServer!,
        bind: (session) => bindGrant(issued.grant!, session),
        revoke: () => revokeGrant(issued.grant!),
      };
    },
    revoke: revokeSession,
    wake: async (session, line) => void (await control({ op: "wake", session, line })),
    // Status lines and notices come from the tools inside the process; this handle only issues grants to `runRole`.
    status: () => {
      throw new FactoryError("invalid", "the tool server's client sets no status line: its tools do");
    },
    notice: () => {
      throw new FactoryError("invalid", "the tool server's client raises no notice: its tools do");
    },
    // The process is machine-wide and stays up.
    close: async () => {},
  };
}

/** Drops the session's tokens and its thread record. */
export async function revokeThread(session: SessionId): Promise<void> {
  await revokeSession(session);
  await rm(threadRecordPath(session), { force: true });
}

/** A new, unbound grant: its id for `bindGrant` and the thread's MCP entry; `invalid` for a tool its server lacks. */
export async function issueGrant(grant: Grant): Promise<{ grant: string; mcpServer: McpServer }> {
  const issued = await control({ op: "issue", ...grant });
  return { grant: issued.grant!, mcpServer: issued.mcpServer! };
}

/** Binds the issued grant to the engine session, once; a supervisor grant also writes the session's binding. */
export async function bindGrant(grant: string, session: string): Promise<void> {
  await control({ op: "bind", grant, session });
}

/** Drops an issued, unbound grant; one that is bound or gone is no error (`revokeSession` drops a bound one). */
export async function revokeGrant(grant: string): Promise<void> {
  await control({ op: "revokeGrant", grant });
}

/** Drops every token bound to the session, on both servers, and its supervisor binding. */
export async function revokeSession(session: string): Promise<void> {
  await control({ op: "revoke", session });
}

/** Sends one request to the running process, starting it when none listens; a refused request throws `failed`. */
async function control(request: ControlRequest): Promise<Extract<ControlAnswer, { ok: true }>> {
  await ensureToolServer();
  const socket = createConnection(toolServerPaths().socket);
  try {
    await once(socket, "connect");
    socket.write(`${JSON.stringify(request)}\n`);
    const [line] = (await once(createInterface({ input: socket }), "line")) as [string];
    const answer = JSON.parse(line) as ControlAnswer;
    if (!answer.ok) throw new FactoryError(answer.code ?? "failed", `the tool server refused ${request.op}: ${answer.error}`);
    return answer;
  } finally {
    socket.destroy();
  }
}

async function isListening(socketPath: string): Promise<boolean> {
  const socket = createConnection(socketPath);
  try {
    await once(socket, "connect");
    return true;
  } catch {
    return false;
  } finally {
    socket.destroy();
  }
}

async function ensureToolServer(): Promise<void> {
  const paths = toolServerPaths();
  if (await isListening(paths.socket)) return;
  // A caller that finds the lock held waits for the process its holder starts.
  const isStartedHere = await lockFile(paths.lock, "the tool server is starting").then(
    () => true,
    async (error: unknown) => {
      if (await lockHeld(paths.lock)) return false;
      throw error;
    },
  );
  if (isStartedHere) await startRunner({ lock: paths.lock, argv: [RUNNER_PATH], env: process.env, log: paths.log, cwd: paths.dir });
  await serverReady();
}

/** Waits until the process listens; `failed` with the end of its log when it exits first or does not start in time. */
async function serverReady(): Promise<void> {
  const paths = toolServerPaths();
  const deadline = Date.now() + START_TIMEOUT_MS;
  for (;;) {
    if (await isListening(paths.socket)) return;
    const hasExited = !(await lockHeld(paths.lock));
    const why = hasExited ? "exited" : Date.now() > deadline ? `did not start within ${START_TIMEOUT_MS} ms` : null;
    if (why !== null) {
      const log = await readFile(paths.log, "utf8").catch(() => "");
      const tail = log.trimEnd().split("\n").slice(-LOG_TAIL_LINES).join("\n");
      throw new FactoryError("failed", `the tool server ${why}; its log ends:\n${tail}`);
    }
    await Bun.sleep(POLL_MS);
  }
}
