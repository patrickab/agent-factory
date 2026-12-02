/**
 * The host of a pi-slot: `bun pi-slot-host-runner.ts <slot dir> <host lock>`, started by `startAgent` with `startRunner`.
 * - Keeps one `pi --mode rpc` running in the slot's folder and runs one assignment at a time in it, without a restart
 * - Serves the caller protocol of `pi-slot-host.ts` on `host.sock`; a second connection gets `busy`
 * - Ends on SIGTERM, after `HOST_IDLE_MS` without a connection, or when its pi exits: pi first, then the lock
 */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { unlockFile } from "./lock.ts";
import { AGENT_VALUE_NAMES, ASSIGNMENT_ENV } from "./pi/agent-values.ts";
import { codeStamp, hostPaths, type Assignment, type CallerLine, type HostLine, type PiEvent, type RunEnd } from "./pi-slot-host.ts";
import { AGENT_ROLE_ENV, extensionArgs, ROLE_SETTINGS } from "./role-settings.ts";
import { FactoryError, writeAtomic } from "./util.ts";

const HOST_IDLE_MS = 30 * 60_000;
const PI_STOP_GRACE_MS = 3_000;
const PI_SETTLE_MS = Number(process.env.FACTORY_PI_SETTLE_MS ?? 30_000);

const [slotDir, hostLock] = process.argv.slice(2);
const paths = hostPaths(hostLock);

interface Connection {
  socket: Socket;
  send(line: HostLine): void;
}

/** The current assignment's work: `isBusy` from a prompt sent until pi answered it and no agent run is active. */
const run = { isBusy: false, isRunning: false, isAborted: false, failure: null as string | null, handled: 0 };
const promptIds = new Set<string>();
const requests = new Map<string, (response: PiEvent) => void>();
let idleWaiters: (() => void)[] = [];
let nextId = 0;
let connection: Connection | null = null;
let idleTimer: Timer | null = null;
let isStopping = false;

const pi = Bun.spawn(["pi", "--mode", "rpc", "--session-dir", paths.sessions, ...extensionArgs()], {
  cwd: slotDir,
  env: piEnv(),
  stdin: "pipe",
  stdout: "pipe",
  stderr: "inherit",
});

/** The host's environment less the agent values, which reach the extensions through the assignment file. */
function piEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const name of AGENT_VALUE_NAMES) delete env[name];
  // Every role has the same retention, so the warm pi can carry it.
  return { ...env, [ASSIGNMENT_ENV]: paths.assignment, PI_CACHE_RETENTION: ROLE_SETTINGS.coder.cacheRetention };
}

function writeToPi(command: PiEvent): void {
  pi.stdin.write(`${JSON.stringify(command)}\n`);
  pi.stdin.flush();
}

/** A command of the host's own; its response is not forwarded. Throws `failed` with pi's error when refused. */
async function request(command: PiEvent): Promise<PiEvent> {
  const id = `host-${++nextId}`;
  const response = await new Promise<PiEvent>((resolve) => {
    requests.set(id, resolve);
    writeToPi({ ...command, id });
  });
  if (response.success !== true) throw new FactoryError("failed", `pi refused ${String(command.type)}: ${String(response.error)}`);
  return response;
}

function sendPrompt(text: string): void {
  const id = `prompt-${++nextId}`;
  promptIds.add(id);
  // A command's run may start after pi answered the command, so the run can be active while the host is not busy.
  const isFollowUp = run.isBusy || run.isRunning;
  run.isBusy = true;
  writeToPi(isFollowUp ? { id, type: "prompt", message: text, streamingBehavior: "followUp" } : { id, type: "prompt", message: text });
}

async function readPi(): Promise<void> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of pi.stdout) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const text of lines) if (text.trim() !== "") handlePi(JSON.parse(text) as PiEvent);
  }
}

function handlePi(record: PiEvent): void {
  const id = typeof record.id === "string" ? record.id : "";
  const answer = record.type === "response" ? requests.get(id) : undefined;
  if (answer !== undefined) {
    requests.delete(id);
    answer(record);
    return;
  }
  if (record.type === "response" && promptIds.delete(id)) {
    const data = record.data as { disposition?: string } | undefined;
    if (record.success !== true) run.failure = String(record.error ?? "pi refused the prompt");
    else if (data?.disposition === "started") run.isRunning = true;
  }
  if (record.type === "agent_start") run.isRunning = true;
  if (record.type === "agent_settled") {
    run.isRunning = false;
    if (record.aborted === true) run.isAborted = true;
  }
  connection?.send({ type: "event", event: record });
  settleIfIdle();
}

function settleIfIdle(): void {
  if (!run.isBusy || promptIds.size > 0 || run.isRunning) return;
  const end: RunEnd = run.failure !== null ? { kind: "failed", error: run.failure } : { kind: run.isAborted ? "cancelled" : "settled", error: null };
  Object.assign(run, { isBusy: false, isAborted: false, failure: null });
  connection?.send({ type: "end", end, handled: run.handled });
  for (const waiter of idleWaiters.splice(0)) waiter();
}

async function abortRun(): Promise<void> {
  if (!run.isBusy) return;
  run.isAborted = true;
  await request({ type: "abort" });
}

/** The session file of `session`, written with only its header when missing; `refused` when it belongs to another folder. */
async function sessionFile(session: Assignment["session"]): Promise<string> {
  await mkdir(session.dir, { recursive: true });
  const name = (await readdir(session.dir)).find((file) => file.endsWith(`_${session.id}.jsonl`));
  if (name !== undefined) {
    const path = join(session.dir, name);
    const header = JSON.parse((await readFile(path, "utf8")).split("\n")[0]) as { cwd: string };
    if (header.cwd !== slotDir) throw new FactoryError("refused", `session ${path} belongs to ${header.cwd}, not to the slot ${slotDir}`);
    return path;
  }
  const timestamp = new Date().toISOString();
  const path = join(session.dir, `${timestamp.replace(/[:.]/g, "-")}_${session.id}.jsonl`);
  await writeFile(path, `${JSON.stringify({ type: "session", version: 3, id: session.id, timestamp, cwd: slotDir })}\n`);
  return path;
}

async function applyAssignment(assignment: Assignment): Promise<void> {
  const values = { ...assignment.values, [AGENT_ROLE_ENV]: assignment.role };
  const file = { role: assignment.role, systemPrompt: assignment.systemPrompt, values, startedAt: Date.now() };
  await writeAtomic(paths.assignment, JSON.stringify(file));
  const switched = await request({ type: "switch_session", sessionPath: await sessionFile(assignment.session) });
  if ((switched.data as { cancelled?: boolean } | undefined)?.cancelled === true) throw new FactoryError("failed", "pi cancelled the switch to the assignment's session");
  const slash = assignment.agent.model.indexOf("/");
  if (slash < 0) throw new FactoryError("failed", `model ${assignment.agent.model} is not <provider>/<id>`);
  await request({ type: "set_model", provider: assignment.agent.model.slice(0, slash), modelId: assignment.agent.model.slice(slash + 1) });
  if (assignment.agent.thinking !== null) await request({ type: "set_thinking_level", level: assignment.agent.thinking });
}

async function handleCaller(own: Connection, line: CallerLine): Promise<void> {
  if (line.type === "assign") {
    await applyAssignment(line.assignment);
    own.send({ type: "accepted" });
    run.handled = 1;
    sendPrompt(line.assignment.message);
  } else if (line.type === "message") {
    run.handled += 1;
    sendPrompt(line.text);
  } else if (line.type === "reply") writeToPi(line.response);
  else if (line.type === "abort") await abortRun();
  else {
    await closeAssignment(own);
    own.send({ type: "closed" });
    own.socket.end();
  }
}

/** Ends the assignment of `own` (aborting its work) and turns the host idle; a later call for it does nothing. */
async function closeAssignment(own: Connection): Promise<void> {
  if (connection !== own) return;
  await abortRun();
  if (run.isBusy) {
    const hasSettled = await Promise.race([
      new Promise<true>((resolve) => idleWaiters.push(() => resolve(true))),
      Bun.sleep(PI_SETTLE_MS).then(() => false),
    ]);
    // A pi that ignores the abort is killed; the slot then starts a fresh one.
    if (!hasSettled) return stop(`pi did not settle ${PI_SETTLE_MS} ms after the abort`);
  }
  await rm(paths.assignment, { force: true });
  connection = null;
  armIdleTimer();
}

function armIdleTimer(): void {
  idleTimer = setTimeout(() => void stop("idle for 30 minutes"), HOST_IDLE_MS);
}

const server = createServer((socket) => {
  const own: Connection = { socket, send: (line) => socket.destroyed || socket.write(`${JSON.stringify(line)}\n`) };
  socket.on("error", () => {}); // `close` follows
  if (connection !== null) {
    own.send({ type: "error", code: "busy", message: `the pi-slot host of ${slotDir} runs another assignment` });
    socket.end();
    return;
  }
  connection = own;
  if (idleTimer !== null) clearTimeout(idleTimer);
  // One step at a time: the assignment is applied before its messages, the close comes last.
  let steps = Promise.resolve();
  const enqueue = (step: () => Promise<void>) => {
    steps = steps.then(step).catch(async (error: Error) => {
      // Freed before the caller hears of it, so its next connection is not busy.
      await closeAssignment(own);
      own.send({ type: "error", code: error instanceof FactoryError ? error.code : "failed", message: error.message });
      socket.end();
    });
  };
  createInterface({ input: socket }).on("line", (text) => enqueue(() => handleCaller(own, JSON.parse(text) as CallerLine)));
  socket.on("close", () => enqueue(() => closeAssignment(own)));
});

/** pi first (SIGTERM, SIGKILL after a grace), then the socket, the host's files and the lock. */
async function stop(reason: string): Promise<void> {
  if (isStopping) return;
  isStopping = true;
  console.log(`pi-slot host ${process.pid} ends: ${reason}`);
  server.close();
  pi.kill("SIGTERM");
  const hasExited = await Promise.race([pi.exited.then(() => true), Bun.sleep(PI_STOP_GRACE_MS).then(() => false)]);
  if (!hasExited) pi.kill("SIGKILL");
  for (const path of [paths.socket, paths.hostFile, paths.assignment]) await rm(path, { force: true });
  await unlockFile(hostLock);
  process.exit(0);
}

process.on("SIGTERM", () => void stop("SIGTERM"));
void pi.exited.then((code) => {
  connection?.send({ type: "end", end: { kind: "lost", error: `pi exited with code ${code}` }, handled: run.handled });
  connection?.socket.end();
  return stop(`pi exited with code ${code}`);
});
void readPi();

await request({ type: "get_state" });
await rm(paths.socket, { force: true });
await new Promise<void>((resolve) => server.listen(paths.socket, resolve));
await writeAtomic(paths.hostFile, JSON.stringify({ pid: process.pid, stamp: codeStamp() }));
armIdleTimer();
console.log(`pi-slot host ${process.pid} listens on ${paths.socket}`);
