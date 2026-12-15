/**
 * The caller side of a pi-slot's host: `startAgent` runs one agent in the slot's warm pi (`pi-slot-host-runner.ts`).
 * - Consumes: a lease of the pool (`slot.dir`, `slot.hostLock`, `release`); the host's socket protocol below
 * - Provides: `startAgent`, `AgentRun`, `codeStamp` (over `factoryExtensions()` of `base/settings.ts`, so a configured
 *   extension that is not installed or does not exist fails the launch, naming it) and the host's file layout
 * - One socket connection is one assignment, JSON lines both ways; a connection that closes without `close` is a close,
 *   so a dead holder frees the host at once
 * - `recordLaunch`: the run facts (contract run-facts) of one launch, for both launch points (`task/runner.ts`,
 *   `agents/role-child.ts`): its `launch` fact, written before `startAgent` so the session's later facts find its wave,
 *   its slot_wait and agent spans (a wave's agents only) and the provider events of its Pi event stream
 */
import { once } from "node:events";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { createConnection, type Socket } from "node:net";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { lockFile, lockHeld, startRunner } from "../base/lock.ts";
import { factoryExtensions } from "../base/settings.ts";
import { onPath, stopProcesses } from "../base/spawn.ts";
import type { AgentLaunch, AgentType } from "../answers.ts";
import type { ProviderEventKind } from "../answers.ts";
import { recordRunFact, type PromptPartInput } from "../base/run-facts.ts";
import { FactoryError, type FactoryErrorCode } from "../base/util.ts";

export interface Assignment {
  /** The agent's role (`AgentRole` of `agents/agent-roles.ts`), handed to its pi as `AGENT_ROLE_ENV`. */
  role: string;
  agent: AgentLaunch;
  systemPrompt: string;
  session: { dir: string; id: string };
  values: Record<string, string>;
  /** The first user message. */
  message: string;
}

/** One object of pi's rpc stdout, unchanged. */
export type PiEvent = Record<string, unknown>;

export interface RunEnd {
  kind: "settled" | "failed" | "cancelled" | "lost";
  error: string | null;
}

export interface HostLease {
  slot: { dir: string; hostLock: string };
  release(): Promise<void>;
}

export interface AgentRun {
  /** The assignment's events in order, from its start; ends when the assignment closes or the host is gone. One reader. */
  events(): AsyncIterable<PiEvent>;
  message(text: string): void;
  reply(response: PiEvent): void;
  idle(): Promise<RunEnd>;
  abort(): void;
  close(): Promise<void>;
}

/** What the caller sends the host. */
export type CallerLine =
  | { type: "assign"; assignment: Assignment }
  | { type: "message"; text: string }
  | { type: "reply"; response: PiEvent }
  | { type: "abort" }
  | { type: "close" };

/** What the host sends the caller; `handled` counts the assignment and the messages the host took so far. */
export type HostLine =
  | { type: "accepted" }
  | { type: "error"; code: FactoryErrorCode; message: string }
  | { type: "event"; event: PiEvent }
  | { type: "end"; end: RunEnd; handled: number }
  | { type: "closed" };

/** The contents of `host.json`, written once the host listens. */
export interface HostFile {
  pid: number;
  stamp: string;
}

/** sun_path holds 108 bytes, its terminating NUL included. */
const UNIX_SOCKET_PATH_LIMIT = 108;
/** A CPU-bound pi start takes ~7.5 s with the user's extensions; under load several times that. */
const HOST_START_TIMEOUT_MS = 60_000;
const HOST_POLL_MS = 50;
const LOG_TAIL_LINES = 20;
// `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is not this directory.
const RUNNER_PATH = join(import.meta.dirname, "pi-slot-host-runner.ts");

/** The files of a slot's host, all in its own folder `dirname(hostLock)`. */
export function hostPaths(hostLock: string) {
  const dir = dirname(hostLock);
  return {
    dir,
    socket: join(dir, "host.sock"),
    hostFile: join(dir, "host.json"),
    assignment: join(dir, "assignment.json"),
    log: join(dir, "host.log"),
    sessions: join(dir, "sessions"),
  };
}

/** The factory code this process runs (a realpath: Bun and Pi resolve the `current` link when they load it). */
const FACTORY_ROOT = join(import.meta.dirname, "..", "..");

/**
 * The commit of the factory code this process runs: a release's folder name, else the checkout's HEAD; null when git
 * cannot tell. A release is a `git archive` tree under `releases/<commit>`, so git knows no HEAD there.
 */
function factoryRelease(): string | null {
  if (basename(dirname(FACTORY_ROOT)) === "releases") return basename(FACTORY_ROOT);
  const head = Bun.spawnSync(["git", "-C", FACTORY_ROOT, "rev-parse", "HEAD"]).stdout.toString().trim();
  return head === "" ? null : head;
}

/** The code a host runs: `pi` on PATH, the factory's release and every factory extension source. */
export function codeStamp(): string {
  const pi = onPath("pi");
  if (pi === null) throw new FactoryError("failed", "pi is not on PATH");
  const piPath = realpathSync(pi);
  return [`pi ${piPath} ${statSync(piPath).mtimeMs}`, `factory ${factoryRelease() ?? ""}`, ...factoryExtensions().map(extensionStamp)].join("\n");
}

/** A `builtin:` source by its name, an installed package by its version, any other path by its mtime. */
function extensionStamp(source: string): string {
  if (source.startsWith("builtin:")) return source;
  const manifest = join(source, "package.json");
  if (!existsSync(manifest)) return `${source} ${statSync(source).mtimeMs}`;
  return `${source} ${(JSON.parse(readFileSync(manifest, "utf8")) as { version: string }).version}`;
}

/** Runs `assignment` in the slot's warm pi, starting or replacing its host first when needed. */
export async function startAgent(lease: HostLease, assignment: Assignment): Promise<AgentRun> {
  const paths = hostPaths(lease.slot.hostLock);
  if (Buffer.byteLength(paths.socket) >= UNIX_SOCKET_PATH_LIMIT) {
    throw new FactoryError("invalid", `the pi-slot host's socket path is longer than the unix limit of ${UNIX_SOCKET_PATH_LIMIT} bytes: ${paths.socket}`);
  }
  await ensureHost(lease.slot);
  const socket = createConnection(paths.socket);
  try {
    await once(socket, "connect");
  } catch (error) {
    throw new FactoryError("failed", `cannot reach the pi-slot host at ${paths.socket}: ${(error as Error).message}`);
  }
  const run = new SocketRun(socket, lease);
  run.send({ type: "assign", assignment });
  await run.accepted;
  return run;
}

/** A host of the installed code runs and listens: the one that runs, else a new one. */
async function ensureHost(slot: HostLease["slot"]): Promise<void> {
  const stamp = codeStamp();
  if (await lockHeld(slot.hostLock)) {
    // A host that exits meanwhile (one stopping after its last run) counts as none running
    const running = await hostReady(slot, { isExitExpected: true });
    if (running?.stamp === stamp) return;
    if (running !== null) await stopHost(slot.hostLock);
  }
  const paths = hostPaths(slot.hostLock);
  await lockFile(slot.hostLock, `the pi-slot host of ${slot.dir} is starting`);
  await rm(paths.hostFile, { force: true });
  await startRunner({ lock: slot.hostLock, argv: [RUNNER_PATH, slot.dir, slot.hostLock], env: process.env, log: paths.log, cwd: slot.dir });
  await hostReady(slot, { isExitExpected: false });
}

/** Waits for the running host's `host.json`; null when it exits first and `isExitExpected`, else `failed` with the end of its log (also on timeout). */
async function hostReady(slot: HostLease["slot"], { isExitExpected }: { isExitExpected: boolean }): Promise<HostFile | null> {
  const paths = hostPaths(slot.hostLock);
  const deadline = Date.now() + HOST_START_TIMEOUT_MS;
  for (;;) {
    const text = await readFile(paths.hostFile, "utf8").catch(() => null);
    if (text !== null) return JSON.parse(text) as HostFile;
    const hasExited = !(await lockHeld(slot.hostLock));
    if (hasExited && isExitExpected) return null;
    const why = hasExited ? "exited" : Date.now() > deadline ? `did not start within ${HOST_START_TIMEOUT_MS} ms` : null;
    if (why !== null) {
      const log = await readFile(paths.log, "utf8").catch(() => "");
      const tail = log.trimEnd().split("\n").slice(-LOG_TAIL_LINES).join("\n");
      throw new FactoryError("failed", `the pi-slot host of ${slot.dir} ${why}; its log ends:\n${tail}`);
    }
    await Bun.sleep(HOST_POLL_MS);
  }
}

/** SIGTERM to the host, SIGKILL after 10 s, until its lock is released. */
async function stopHost(hostLock: string): Promise<void> {
  const pid = Number((await readFile(hostLock, "utf8").catch(() => "")).split(" ")[0]);
  await stopProcesses(async () => ((await lockHeld(hostLock)) ? [pid] : []), "the pi-slot host");
}

class SocketRun implements AgentRun {
  readonly accepted: Promise<void>;
  private acceptance!: { resolve: () => void; reject: (error: Error) => void };
  private readonly pending: PiEvent[] = [];
  private wakeReader: (() => void) | null = null;
  private isConnected = true;
  /** The assignment and every message, as the host's `handled` counts them. */
  private sentCount = 1;
  private lastEnd: RunEnd | null = null;
  private idleWaiters: ((end: RunEnd) => void)[] = [];
  private readonly closed: Promise<void>;
  private markClosed!: () => void;

  constructor(
    private readonly socket: Socket,
    private readonly lease: HostLease,
  ) {
    this.accepted = new Promise((resolve, reject) => (this.acceptance = { resolve, reject }));
    this.closed = new Promise((resolve) => (this.markClosed = resolve));
    createInterface({ input: socket }).on("line", (text) => this.receive(JSON.parse(text) as HostLine));
    socket.on("error", () => {}); // `close` follows and ends the run
    socket.on("close", () => this.lose());
  }

  send(line: CallerLine): void {
    if (!this.isConnected) throw new FactoryError("failed", "the pi-slot host is gone");
    this.socket.write(`${JSON.stringify(line)}\n`);
  }

  private receive(line: HostLine): void {
    if (line.type === "accepted") this.acceptance.resolve();
    else if (line.type === "error") this.acceptance.reject(new FactoryError(line.code, line.message));
    else if (line.type === "event") this.push(line.event);
    else if (line.type === "end" && line.handled === this.sentCount) this.settle(line.end);
    else if (line.type === "closed") this.markClosed();
  }

  private push(event: PiEvent): void {
    this.pending.push(event);
    this.wakeReader?.();
  }

  private settle(end: RunEnd): void {
    this.lastEnd = end;
    for (const waiter of this.idleWaiters.splice(0)) waiter(end);
  }

  private lose(): void {
    this.isConnected = false;
    this.acceptance.reject(new FactoryError("failed", "the pi-slot host closed the connection"));
    if (this.idleWaiters.length > 0) this.settle({ kind: "lost", error: "the pi-slot host is gone" });
    this.wakeReader?.();
    this.markClosed();
  }

  async *events(): AsyncIterable<PiEvent> {
    for (;;) {
      const event = this.pending.shift();
      if (event !== undefined) yield event;
      else if (!this.isConnected) return;
      else await new Promise<void>((wake) => (this.wakeReader = wake));
    }
  }

  message(text: string): void {
    this.send({ type: "message", text });
    this.sentCount += 1;
    this.lastEnd = null;
  }

  reply(response: PiEvent): void {
    this.send({ type: "reply", response });
  }

  idle(): Promise<RunEnd> {
    if (this.lastEnd !== null) return Promise.resolve(this.lastEnd);
    if (!this.isConnected) return Promise.resolve({ kind: "lost", error: "the pi-slot host is gone" });
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  abort(): void {
    this.send({ type: "abort" });
  }

  async close(): Promise<void> {
    if (this.isConnected) {
      this.send({ type: "close" });
      await this.closed;
      this.socket.end();
    }
    await this.lease.release();
  }
}

/** Whom a launch works for, as its run facts name it; `agent` is its `<type>:<id>` handle. */
export interface LaunchSubject {
  agent: string;
  role: AgentType;
  wave: string | null;
  plan: string | null;
}

/** When a launch asked for its pi-slot and when it got it, ISO. */
export interface SlotWait {
  askedAt: string;
  gotAt: string;
}

/** A recorded launch: give it every event of the agent, then its exit. */
export interface LaunchRecord {
  observe(event: PiEvent): void;
  exited(): Promise<void>;
}

/** A model response that takes longer than this, request to its end, is a `slow_response`. */
const SLOW_RESPONSE_LIMIT_MS = 180_000;
export const RATE_LIMIT_PATTERN = /\b429\b|rate[ _-]?limit|too many requests/i;
const OVERLOAD_PATTERN = /\b529\b|\b503\b|overloaded/i;
/** Stop reasons of a response that ended as asked; "aborted" is the factory's own cancel, no provider trouble. */
const NORMAL_STOP_REASONS = new Set(["stop", "toolUse", "aborted"]);

type ProviderTrouble = { kind: ProviderEventKind; message: string; latencyMs: number | null };

function errorKind(errorMessage: string): ProviderEventKind {
  if (RATE_LIMIT_PATTERN.test(errorMessage)) return "rate_limit";
  if (OVERLOAD_PATTERN.test(errorMessage)) return "overload";
  return "provider_error";
}

/** The provider trouble one Pi event shows: a retry, or an abnormal stop as `stop_reason` plus, for an error, its kind. */
function providerTrouble(event: PiEvent): ProviderTrouble[] {
  if (event.type === "auto_retry_start") return [{ kind: "retry", message: String(event.errorMessage ?? ""), latencyMs: null }];
  if (event.type !== "message_end") return [];
  const message = event.message as { role?: string; stopReason?: string; errorMessage?: unknown } | undefined;
  const stopReason = message?.role === "assistant" ? message.stopReason : undefined;
  if (stopReason === undefined || NORMAL_STOP_REASONS.has(stopReason)) return [];
  const errorMessage = typeof message?.errorMessage === "string" ? message.errorMessage : "";
  const stop: ProviderTrouble = { kind: "stop_reason", message: errorMessage === "" ? stopReason : `${stopReason}: ${errorMessage}`, latencyMs: null };
  if (stopReason !== "error") return [stop];
  return [stop, { kind: errorKind(errorMessage), message: errorMessage, latencyMs: null }];
}

export const isAssistantEnd = (event: PiEvent): boolean => event.type === "message_end" && (event.message as { role?: string } | undefined)?.role === "assistant";

/**
 * Records the `launch` fact of `assignment` (awaited: call it before `startAgent`) and the slot wait before it; the
 * answer records the provider events of the agent's events and, at its exit, its agent span. Never throws.
 */
export async function recordLaunch(subject: LaunchSubject, assignment: Assignment, parts: PromptPartInput[], slotWait: SlotWait | null): Promise<LaunchRecord> {
  const launchedAt = new Date().toISOString();
  const { agent, wave } = subject;
  const fullModel = assignment.agent.model;
  const slash = fullModel.indexOf("/");
  const provider = slash < 0 ? null : fullModel.slice(0, slash);
  const model = fullModel.slice(slash + 1);
  const { tier, thinking } = assignment.agent;
  await recordRunFact({ fact: "launch", at: launchedAt, ...subject, session: assignment.session.id, model, provider, tier, thinking, release: factoryRelease(), parts });
  const writes: Promise<void>[] = [];
  const recordSpan = (kind: "slot_wait" | "agent", startedAt: string, endedAt: string) => {
    if (wave !== null) writes.push(recordRunFact({ fact: "span", wave, kind, agent, startedAt, endedAt }));
  };
  if (slotWait !== null) recordSpan("slot_wait", slotWait.askedAt, slotWait.gotAt);
  let requestStartedAt: number | null = null;
  const observe = (event: PiEvent) => {
    const now = Date.now();
    if (event.type === "turn_start") requestStartedAt = now;
    // The retry's request starts after its delay.
    if (event.type === "auto_retry_start") requestStartedAt = now + Number(event.delayMs ?? 0);
    const troubles = providerTrouble(event);
    if (isAssistantEnd(event) && requestStartedAt !== null) {
      const latencyMs = now - requestStartedAt;
      requestStartedAt = null;
      if (latencyMs > SLOW_RESPONSE_LIMIT_MS) troubles.push({ kind: "slow_response", message: `a response took ${latencyMs} ms`, latencyMs });
    }
    const at = new Date(now).toISOString();
    for (const trouble of troubles) writes.push(recordRunFact({ fact: "provider_event", at, ...subject, model, provider, ...trouble }));
  };
  const exited = async () => {
    recordSpan("agent", launchedAt, new Date().toISOString());
    await Promise.all(writes);
  };
  return { observe, exited };
}
