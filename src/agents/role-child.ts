/**
 * The run of every read-only role child (reviewer, orchestrator, architect, scout): an agent that reads its folder,
 * never changes it. A run is its events, how it ended and, on a t3 thread, its typed handoff.
 * - With a t3 engine (`connectEngine`) a run is a thread of the role's file (`roles/<role>.role.md`, `runRole`), else
 *   an assignment of the slot's warm pi (`pi-slot-host.ts`); both run in a pi-slot (`withRoleSlot`) at a detached
 *   checkout, and a folder it changed is put back and the run reports what it changed (`edited`); the request's
 *   `dependencies` are the slot folder's `.deps` links
 * - A run that ends on the provider's rate limit runs again after a wait (`runRoleChild`)
 * - Every run appends its agent record (`agent-runs.ts`) before it starts, a rerun included
 * - Its system prompt is a file in its session dir, written when its session starts: a resumed session keeps it
 * - A session's cwd is its folder (`session-move.ts`), pointed at the slot it runs in: a resume in another slot keeps
 *   its prompt cache
 * - Every run records its run facts (`recordLaunch`): its `facts` when given (the scout runner), else wave from a wave
 *   caller and plan from the role's plan value; the
 *   slot wait goes with the first run in a lease only (`slotWaits`, keyed by the leased slot object)
 * A thread run:
 * - Workspace: the session's folder when it points at the slot, else the slot folder; never the resolved path
 * - First run of a session: `runRole` with the briefing (`threadBriefing`: the system parts not in the role file) and
 *   the prompt; `<dir>/thread.json` maps the factory session id to the engine's. A later run (a rate-limit rerun, the
 *   orchestrator's next turns) sends its prompt to that thread; a deleted thread starts a new one
 * - The turn's output schema: `RoleLaunch.outputSchema`, else the role file's handoff
 * - Its thread record (`tool-server.ts`) is written before each run: in the grant's bind on a new thread
 * - Events reach `onEvent` when the turn ended, mapped from the transcript to Pi's shapes and appended to a Pi-shaped
 *   session file (views and cost readers read it); a cancel interrupts the turn at once
 * - Scout, reviewer and architect threads are revoked after their last run (`ONE_RUN_ROLES`): a reviewer's context
 *   never holds an earlier review's diff
 */
import { access, appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { EngineError, loadRole, runRole, type Engine, type Json, type JsonSchema, type ModelId, type Role, type SessionId, type TranscriptItem, type TurnId, type TurnResult, type TurnUsage } from "harness-bridge";
import type { ToolGrant, ToolServer } from "harness-bridge/tools";
import { connectEngine } from "../base/engine.ts";
import { ROLES_DIR } from "./prompts.ts";
import { revokeThread, threadRecordPath, TOOL_SERVER_NAME, toolServerFor, type ThreadRecord } from "./tool-server.ts";
import { git, nulList, snapshotTree } from "../base/git.ts";
import { compose, threadBriefing, type ContextInput } from "./context-launcher.ts";
import { contextPart, recordContext, type ContextPartRecord } from "./agent-contexts.ts";
import { isAssistantEnd, RATE_LIMIT_PATTERN, recordLaunch, startAgent, type AgentRun, type Assignment, type LaunchRecord, type PiEvent, type RunEnd, type SlotWait } from "../pool/pi-slot-host.ts";
import { acquireSlot, type PiSlot, type SaveDeadHolderWork, type SlotOwner } from "../pool/pi-slots.ts";
import type { SlotCheckout, SlotDependencies } from "../pool/pi-slots-folder.ts";
import { AGENT_ROLE_ENV, ROLES, type AgentRole, type RoleRow } from "./agent-roles.ts";
import { factParts } from "./context-launcher.ts";
import { recordAgentLaunch, sessionFile, type AgentCaller } from "./agent-runs.ts";
import { runCommand } from "../base/run.ts";
import { lastSlotDir, moveSession, sessionFolder } from "../base/session-move.ts";
import type { AgentLaunch } from "../answers.ts";
import { cacheHitRate, FactoryError, ifMissing, jsonLines, piUsage, writeAtomic } from "../base/util.ts";

/** Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all. */
export const RATE_LIMIT_RETRIES = 5;
const FIRST_RATE_LIMIT_WAIT_MS = 60_000;
const CANCEL_POLL_MS = 1000;

/** The wait for each leased slot, taken by the first run in it: `withRoleSlot`'s callers hand the slot on, not the wait. */
const slotWaits = new WeakMap<PiSlot, SlotWait>();

/** The role child's system prompt in its session dir: written when its session starts, the assignment's `systemPrompt`. */
const SYSTEM_PROMPT_FILE = "system-prompt.md";

type ReadOnlyRole = "reviewer" | "orchestrator" | "architect" | "scout";

/** Roles whose thread serves one run: revoked when it ends. The others keep theirs for their wave. */
const ONE_RUN_ROLES: ReadonlySet<ReadOnlyRole> = new Set(["scout", "reviewer", "architect"]);

/** Per session dir: factory session id -> engine session id of its thread. */
const THREADS_FILE = "thread.json";

/** How a thread's harness names a tool of the factory's tool server; events carry the bare name, as on Pi. */
const SERVER_TOOL_PREFIX = `mcp__${TOOL_SERVER_NAME}__`;

/** A read-only role child (`pi/reviewer-tool.ts`) in a pi-slot it may read, not change. */
export interface RoleLaunch {
  /** Its slot, at a detached checkout; compared before and after the run. The pi's cwd is the session's folder pointed at it. */
  slot: PiSlot;
  /** The session directory; holds the system prompt file. */
  dir: string;
  /** Continue (or create) this session. */
  sessionId: string;
  /** The role whose tools and settings the child gets. */
  agentRole: AgentRole;
  /** Its agent record's handle and caller (contract agent-records). */
  handle: string;
  caller: AgentCaller;
  /** Its tier, model and thinking level. */
  agent: AgentLaunch;
  /** The repository's own prompt for the role, after the factory's. */
  rolePrompt: string | undefined;
  /** The map part of the system prompt (`goalMap`'s index), used when its file is written; absent: no map. */
  systemMap?: Partial<Record<ContextInput, string>>;
  prompt: string;
  /** The volatile parts composed for this run: of the prompt itself or of the brief it points to; absent: a plain prompt. */
  promptParts?: readonly ContextPartRecord[];
  /** The agent values its tools read. */
  values?: Record<string, string>;
  /** The wave and plan its run facts carry; absent: a wave caller's wave and the plan its role's plan value names. */
  facts?: { wave: string | null; plan: string | null };
  /** The wave's or the task's log. */
  log: (text: string) => void;
  /** Aborts the run, or ends a rate-limit wait early. */
  cancelled: () => boolean;
  onEvent?: (event: PiEvent) => void | Promise<void>;
  /** A thread turn's output schema; absent: the role file's handoff. A Pi run has none. */
  outputSchema?: JsonSchema;
}

/** The provider's rate-limit error that ended the child's run, null when its run did not end on one. */
export function rateLimitError(events: readonly PiEvent[]): string | null {
  type MessageEnd = { type?: string; message?: { role?: string; stopReason?: string; errorMessage?: unknown } };
  let last: MessageEnd["message"] = undefined;
  for (const event of events as MessageEnd[]) if (event.type === "message_end" && event.message?.role === "assistant") last = event.message;
  if (last?.stopReason !== "error" || typeof last.errorMessage !== "string") return null;
  return RATE_LIMIT_PATTERN.test(last.errorMessage) ? last.errorMessage : null;
}

/** Sleeps `ms`, ending within a second once `cancelled()`; answers whether it slept to the end. */
async function waitUnlessCancelled(ms: number, cancelled: () => boolean): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cancelled()) return false;
    await Bun.sleep(Math.min(CANCEL_POLL_MS, end - Date.now()));
  }
  return !cancelled();
}

/**
 * A run's events, how it ended, and what it changed in its slot (put back: paths, or that HEAD moved; empty: nothing).
 * `isSystemPromptWritten`: the run (or a rate-limited run before it) wrote the system prompt file, so the child got it.
 * `handoff`: a thread turn's output, valid against its schema; null on Pi and for a turn that ended without one.
 */
export interface RoleRun {
  events: PiEvent[];
  end: RunEnd;
  durationMs: number;
  edited: string[];
  isSystemPromptWritten: boolean;
  handoff: Json | null;
}

type RunOutcome = { events: PiEvent[]; end: RunEnd; handoff: Json | null };

export interface RoleSlotRequest {
  repo: string;
  checkout: SlotCheckout;
  /** The `.deps` links of the slot's folder; absent: none. */
  dependencies?: SlotDependencies;
  owner: SlotOwner;
  /** An agent its waiting parent started: never queues for the cap. */
  child: boolean;
  /** The session the launch continues: its last slot is preferred, its folder pointed at the slot before `run`. */
  session?: { dir: string; id: string };
  cancelled: () => boolean;
  saveDeadHolderWork: SaveDeadHolderWork;
}

/**
 * Runs `run` in a pi-slot leased for it, released whatever `run` does; null when cancelled while queued.
 * `run` gets the folder its prompts name and read: the request's session folder, else the slot's.
 */
export async function withRoleSlot<T>(request: RoleSlotRequest, run: (slot: PiSlot, folder: string) => Promise<T>): Promise<T | null> {
  const { session } = request;
  const prefer = session === undefined ? undefined : ((await lastSlotDir(session)) ?? undefined);
  const askedAt = new Date().toISOString();
  const lease = await acquireSlot({ repo: request.repo, checkout: request.checkout, dependencies: request.dependencies, owner: request.owner, prefer, child: request.child, stop: request.cancelled, saveDeadHolderWork: request.saveDeadHolderWork });
  if (lease === null) return null;
  slotWaits.set(lease.slot, { askedAt, gotAt: new Date().toISOString() });
  try {
    if (session === undefined) return await run(lease.slot, lease.slot.dir);
    await moveSession(session, await sessionFile(session), lease.slot.dir);
    return await run(lease.slot, sessionFolder(session));
  } finally {
    await lease.release();
  }
}

/**
 * A read-only role child in its pi-slot's host. No time limit: only a cancel (an abort) ends it early.
 * - A run that ends on a rate limit runs again in the same session and slot after a growing wait; after
 *   `RATE_LIMIT_RETRIES` the last run is answered as it is
 * - Null: cancelled between runs
 */
export async function runRoleChild(role: ReadOnlyRole, input: RoleLaunch): Promise<RoleRun | null> {
  const engine = await connectEngine(input.log);
  try {
    return await runWithRetries(role, input, engine);
  } finally {
    if (engine !== null && ONE_RUN_ROLES.has(role)) await forgetThread(input);
  }
}

async function runWithRetries(role: ReadOnlyRole, input: RoleLaunch, engine: Engine | null): Promise<RoleRun | null> {
  let isSystemPromptWritten = false;
  for (let retry = 0; ; retry++) {
    const run = await runRoleChildOnce(role, input, engine);
    isSystemPromptWritten ||= run.isSystemPromptWritten;
    const error = rateLimitError(run.events);
    if (error === null || retry === RATE_LIMIT_RETRIES) return { ...run, isSystemPromptWritten };
    const waitMs = (Number(process.env.FACTORY_RATE_LIMIT_WAIT_MS) || FIRST_RATE_LIMIT_WAIT_MS) * 2 ** retry;
    input.log(`the ${role} hit a rate limit (${error}): retry ${retry + 1} of ${RATE_LIMIT_RETRIES} in ${Math.round(waitMs / 1000)}s`);
    if (!(await waitUnlessCancelled(waitMs, input.cancelled))) return null;
  }
}

/** A composed message and its volatile parts, to record with the launch. */
export type ComposedPrompt = { text: string; parts: ContextPartRecord[] };

export const composedPrompt = (context: { first: string; parts: ContextPartRecord[] }): ComposedPrompt => ({ text: context.first, parts: context.parts.filter((part) => !part.stable) });

async function runRoleChildOnce(role: ReadOnlyRole, input: RoleLaunch, engine: Engine | null): Promise<RoleRun> {
  const folder = input.slot.dir;
  await mkdir(input.dir, { recursive: true });
  // A branch checked out here could be moved by a merge during the run and read as the child's edit.
  const headName = await git(runCommand, folder, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (headName !== "HEAD") throw new FactoryError("failed", `the ${role}'s pi-slot ${folder} has branch ${headName} checked out; a role child runs at a detached checkout`);
  const systemPromptFile = join(input.dir, SYSTEM_PROMPT_FILE);
  const existingSession = await sessionFile({ dir: input.dir, id: input.sessionId });
  const isFileMissing = await access(systemPromptFile).then(() => false, () => true);
  const isFileDue = existingSession === null || isFileMissing;
  const context = await compose(role, { root: folder, rolePrompt: input.rolePrompt, ...(isFileDue ? input.systemMap : undefined) });
  if (isFileDue) await writeFile(systemPromptFile, context.system);
  const systemPrompt = await readFile(systemPromptFile, "utf8");
  const session = { dir: input.dir, id: input.sessionId };
  const at = new Date().toISOString();
  const parts = launchParts(input, isFileDue, context.parts, systemPromptFile, systemPrompt);
  await recordContext(session, { type: "launch", at, role: input.agentRole, parts });
  await recordAgentLaunch({ handle: input.handle, role: input.agentRole, caller: input.caller, session, at });
  // The folder as it starts. `runCommand`: what a cancel does not stop, so a changed folder is always put back.
  const head = () => git(runCommand, folder, ["rev-parse", "HEAD"]);
  const start = { head: await head(), tree: await snapshotTree(runCommand, folder) };
  const assignment = { role: input.agentRole, agent: input.agent, systemPrompt, session: { dir: input.dir, id: input.sessionId }, values: input.values ?? {}, message: input.prompt };
  const launch = await recordRoleLaunch(input, assignment, parts);
  const startedAt = Date.now();
  const sink = eventSink(input, launch, async (usage) => recordContext(session, { type: "first_answer", cacheShare: cacheHitRate(piUsage(usage)) }));
  const { events, end, handoff } = engine === null ? { ...(await runInHost(input, assignment, sink)), handoff: null } : await runThread(engine, role, input, assignment, threadBriefing(context.parts), sink);
  const durationMs = Date.now() - startedAt;
  await launch.exited();
  const finish = { head: await head(), tree: await snapshotTree(runCommand, folder) };
  const edited = nulList(await git(runCommand, folder, ["diff", "--name-only", "-z", start.tree, finish.tree]));
  if (finish.head !== start.head) edited.push(`HEAD moved to ${finish.head.slice(0, 12)}`);
  if (edited.length > 0) {
    // The folder is detached: none of these moves a branch.
    for (const args of [["checkout", "--quiet", "--force", "--detach", start.head], ["clean", "-fdq"], ["read-tree", "--reset", "-u", "HEAD", start.tree], ["reset", "--quiet"]]) await git(runCommand, folder, args);
    input.log(`the ${role} changed its worktree (${edited.join(", ")}): put back, its run is void`);
  }
  return { events, end, durationMs, edited, isSystemPromptWritten: isFileDue, handoff };
}

/** A run's recorded parts: the system prompt as sent (broken down when composed in this run), then its volatile parts. */
function launchParts(input: RoleLaunch, isFileDue: boolean, composed: readonly ContextPartRecord[], systemPromptFile: string, systemPrompt: string): ContextPartRecord[] {
  const stable = isFileDue ? composed.filter((part) => part.stable) : [contextPart(SYSTEM_PROMPT_FILE, systemPromptFile, true, systemPrompt)];
  const promptParts = input.promptParts ?? [];
  const isPromptComposed = input.prompt === promptParts.map((part) => part.text).join("\n\n");
  const message = isPromptComposed ? [] : [contextPart("message", "message", false, input.prompt)];
  return [...stable, ...promptParts, ...message];
}

/** The run facts of a role child's run: its `facts`, else a wave caller's wave and the plan its role's plan value names. */
function recordRoleLaunch(input: RoleLaunch, assignment: Assignment, parts: readonly ContextPartRecord[]): Promise<LaunchRecord> {
  const { planValue } = ROLES[input.agentRole] as RoleRow;
  const { wave, plan } = input.facts ?? {
    wave: input.caller.kind === "wave" ? input.caller.id : null,
    plan: planValue === undefined ? null : (input.values?.[planValue] ?? null),
  };
  const slotWait = slotWaits.get(input.slot) ?? null;
  slotWaits.delete(input.slot);
  return recordLaunch({ agent: input.handle, role: input.agentRole, wave, plan }, assignment, factParts(parts), slotWait);
}

type EventSink = { events: PiEvent[]; deliver: (event: PiEvent) => Promise<void> };

/** Collects a run's events: each is recorded with its launch and passed to `onEvent`; `onFirstAnswer` gets the usage of the first assistant message. */
function eventSink(input: RoleLaunch, launch: LaunchRecord, onFirstAnswer: (usage: unknown) => Promise<void>): EventSink {
  const events: PiEvent[] = [];
  let isAnswered = false;
  const deliver = async (event: PiEvent) => {
    events.push(event);
    launch.observe(event);
    if (!isAnswered && isAssistantEnd(event)) {
      isAnswered = true;
      await onFirstAnswer((event.message as { usage?: unknown }).usage);
    }
    await input.onEvent?.(event);
  };
  return { events, deliver };
}

/** One assignment in the slot's host: every event, and how it ended; a refused start ends `failed`. */
async function runInHost(input: RoleLaunch, assignment: Assignment, { events, deliver }: EventSink): Promise<{ events: PiEvent[]; end: RunEnd }> {
  let run: AgentRun;
  try {
    run = await startAgent({ slot: input.slot, release: async () => {} }, assignment);
  } catch (error) {
    if (!(error instanceof FactoryError)) throw error;
    return { events, end: { kind: "failed", error: error.message } };
  }
  const collected = (async () => {
    for await (const event of run.events()) await deliver(event);
  })();
  let isIdle = false;
  const abortOnCancel = async (): Promise<RunEnd> => {
    while (!isIdle && !input.cancelled()) await Bun.sleep(CANCEL_POLL_MS);
    if (!isIdle) run.abort();
    return run.idle();
  };
  const end = await Promise.race([run.idle(), abortOnCancel()]).finally(() => (isIdle = true));
  await run.close();
  await collected;
  return { events, end };
}

/** A thread turn that was started: its thread and, once it ended, the turn and its result. */
type StartedTurn = { thread: SessionId; ended: Promise<{ turn: TurnId; result: TurnResult }> };

/**
 * One turn of the session's thread: resumed when `thread.json` names a live one, else started from the role's file.
 * A start the engine or the tool server refuses ends `failed`.
 */
async function runThread(engine: Engine, role: ReadOnlyRole, input: RoleLaunch, assignment: Assignment, briefing: string, { events, deliver }: EventSink): Promise<RunOutcome> {
  const roleFile = await loadRole(join(ROLES_DIR, `${role}.role.md`));
  const outputSchema = input.outputSchema ?? roleFile.handoffSchema;
  const workspace = await threadWorkspace(input);
  const record: ThreadRecord = { role: input.agentRole, systemPrompt: assignment.systemPrompt, values: { ...assignment.values, [AGENT_ROLE_ENV]: input.agentRole }, startedAt: Date.now(), workspace };
  let started: StartedTurn;
  try {
    const thread = await resumableThread(engine, input);
    started = thread === null ? await startThread(engine, { ...roleFile, handoffSchema: outputSchema, hasHandoff: outputSchema !== null }, input, briefing, record) : await resumeThread(engine, thread, input, outputSchema, record);
  } catch (error) {
    if (!(error instanceof EngineError || error instanceof FactoryError)) throw error;
    return { events, end: { kind: "failed", error: error.message }, handoff: null };
  }
  try {
    const { turn, result } = await endedOrInterrupted(started.ended, input.cancelled, () => engine.interrupt(started.thread));
    const turnItems = (await transcriptItems(engine, started.thread)).filter((item) => item.turn === turn);
    const messages = piMessages(turnItems, result, input.agent.model);
    await appendSessionFile(input, workspace, messages);
    for (const event of piEvents(messages)) await deliver(event);
    const handoff = result.status === "completed" && outputSchema !== null ? (result.output ?? null) : null;
    return { events, end: threadEnd(result), handoff };
  } catch (error) {
    // A mid-turn engine failure ends the run `failed`, so the caller still compares and puts back the worktree.
    if (!(error instanceof EngineError || error instanceof FactoryError)) throw error;
    return { events, end: { kind: "failed", error: error.message }, handoff: null };
  }
}

/** A new thread of `roleFile` with its first turn; its record is written as its tool grant is bound, before the turn. */
async function startThread(engine: Engine, roleFile: Role, input: RoleLaunch, briefing: string, record: ThreadRecord): Promise<StartedTurn> {
  const grantRequest = { role: roleFile.name, tools: roleFile.serverTools[TOOL_SERVER_NAME] ?? [] };
  const server = await toolServerFor(grantRequest);
  let issued: ToolGrant | undefined;
  let isGrantSettled = false;
  const recordingServer: ToolServer = {
    ...server,
    issue(grant) {
      const own = server.issue(grant);
      issued = own;
      const bind = async (session: SessionId) => {
        isGrantSettled = true;
        await writeThreadRecord(session, record);
        await own.bind(session);
      };
      const revoke = async () => {
        isGrantSettled = true;
        await own.revoke();
      };
      return { ...own, bind, revoke };
    },
  };
  let run: Awaited<ReturnType<typeof runRole>>;
  try {
    run = await runRole(engine, roleFile, {
      workspace: record.workspace,
      task: input.prompt,
      ...(briefing === "" ? {} : { briefing }),
      model: input.agent.model as ModelId,
      ...(input.agent.thinking === null ? {} : { thinking: input.agent.thinking }),
      title: input.handle,
      toolServers: [recordingServer],
    });
  } catch (error) {
    // The tool server keeps an unsettled grant for the life of the machine-wide process; runRole revokes its own failures.
    if (!isGrantSettled) await (issued ?? server.issue(grantRequest)).revoke();
    throw error;
  }
  const thread = run.session.id;
  await writeThreads(input.dir, { ...(await readThreads(input.dir)), [input.sessionId]: thread });
  // The handoff settles with the turn; the result itself (usage included) is read from the engine.
  const ended = run.handoff.then(
    () => endedFirstTurn(engine, thread),
    () => endedFirstTurn(engine, thread),
  );
  return { thread, ended };
}

async function endedFirstTurn(engine: Engine, thread: SessionId): Promise<{ turn: TurnId; result: TurnResult }> {
  const [first] = await transcriptItems(engine, thread);
  if (first === undefined) throw new FactoryError("failed", `the thread ${thread} ended its first turn without a transcript`);
  return { turn: first.turn, result: await engine.awaitTurn(first.turn) };
}

async function resumeThread(engine: Engine, thread: SessionId, input: RoleLaunch, outputSchema: JsonSchema | null, record: ThreadRecord): Promise<StartedTurn> {
  await writeThreadRecord(thread, record);
  const turn = await engine.send(thread, { message: [{ type: "text", text: input.prompt }], ...(outputSchema === null ? {} : { outputSchema }) });
  return { thread, ended: engine.awaitTurn(turn).then((result) => ({ turn, result })) };
}

/** `ended`, interrupting the turn once `cancelled()`: an interrupted turn ends too. */
async function endedOrInterrupted<T>(ended: Promise<T>, cancelled: () => boolean, interrupt: () => Promise<void>): Promise<T> {
  let isEnded = false;
  const settled = ended.then(
    () => (isEnded = true),
    () => (isEnded = true),
  );
  while (!isEnded) {
    if (cancelled()) {
      await interrupt();
      break;
    }
    await Promise.race([settled, Bun.sleep(CANCEL_POLL_MS)]);
  }
  return ended;
}

function threadEnd(result: TurnResult): RunEnd {
  if (result.status === "completed") return { kind: "settled", error: null };
  if (result.status === "interrupted") return { kind: "cancelled", error: null };
  return { kind: "failed", error: result.message };
}

/** The session's folder when it points at the run's slot (`withRoleSlot` with a session), else the slot's own folder. */
async function threadWorkspace(input: RoleLaunch): Promise<string> {
  const session = { dir: input.dir, id: input.sessionId };
  return (await lastSlotDir(session)) === input.slot.dir ? sessionFolder(session) : input.slot.dir;
}

async function writeThreadRecord(thread: SessionId, record: ThreadRecord): Promise<void> {
  await writeAtomic(threadRecordPath(thread), JSON.stringify(record));
}

async function readThreads(dir: string): Promise<Record<string, SessionId>> {
  return JSON.parse(await ifMissing(readFile(join(dir, THREADS_FILE), "utf8"), "{}")) as Record<string, SessionId>;
}

const writeThreads = (dir: string, threads: Record<string, SessionId>) => writeAtomic(join(dir, THREADS_FILE), JSON.stringify(threads));

/** The session's thread to resume; null when it has none or the engine deleted it. */
async function resumableThread(engine: Engine, input: RoleLaunch): Promise<SessionId | null> {
  const thread = (await readThreads(input.dir))[input.sessionId];
  if (thread === undefined) return null;
  const isDeleted = await engine.getSession(thread).then(
    () => false,
    (error: unknown) => {
      if (error instanceof EngineError && error.code === "not_found") return true;
      throw error;
    },
  );
  return isDeleted ? null : thread;
}

/** Revokes the session's thread (its tokens and record) and drops it from `thread.json`: a later run starts a new one. */
async function forgetThread(input: RoleLaunch): Promise<void> {
  const { [input.sessionId]: thread, ...others } = await readThreads(input.dir);
  if (thread === undefined) return;
  await revokeThread(thread);
  await writeThreads(input.dir, others);
}

async function transcriptItems(engine: Engine, thread: SessionId): Promise<TranscriptItem[]> {
  const items: TranscriptItem[] = [];
  let page = await engine.transcript(thread);
  items.push(...page.items);
  while (page.nextCursor !== null) {
    page = await engine.transcript(thread, { cursor: page.nextCursor });
    items.push(...page.items);
  }
  return items;
}

type PiMessage = Record<string, unknown> & { role: string };

const ZERO_USAGE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { total: 0 } };

function piMessageUsage(usage: TurnUsage) {
  const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, costUsd } = usage;
  const totalTokens = inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;
  return { input: inputTokens, output: outputTokens, cacheRead: cacheReadTokens, cacheWrite: cacheWriteTokens, totalTokens, cost: { total: costUsd ?? 0 } };
}

/**
 * A turn's transcript items as Pi messages: a user message, one assistant message per text or tool call, one tool
 * result per result, and for a failed turn an assistant error (so `rateLimitError` reads it as on Pi). The turn's
 * usage goes on its first assistant message, the others have none: sums and the first answer's cache share hold.
 */
function piMessages(items: readonly TranscriptItem[], result: TurnResult, model: string): PiMessage[] {
  const slash = model.indexOf("/");
  const assistant = (content: Json[], stopReason: string, timestamp: number): PiMessage => ({ role: "assistant", content, provider: model.slice(0, slash), model: model.slice(slash + 1), usage: ZERO_USAGE, stopReason, timestamp });
  const toolNames = new Map<string, string>();
  const messages: PiMessage[] = [];
  for (const item of items) {
    const timestamp = Date.parse(item.at);
    if (item.type === "user") messages.push({ role: "user", content: item.content.filter((part) => part.type === "text"), timestamp });
    if (item.type === "assistant") messages.push(assistant([{ type: "text", text: item.text }], "stop", timestamp));
    if (item.type === "tool_call") {
      const name = item.name.startsWith(SERVER_TOOL_PREFIX) ? item.name.slice(SERVER_TOOL_PREFIX.length) : item.name;
      toolNames.set(item.callId, name);
      messages.push(assistant([{ type: "toolCall", id: item.callId, name, arguments: item.input }], "toolUse", timestamp));
    }
    if (item.type === "tool_result") messages.push({ role: "toolResult", toolCallId: item.callId, toolName: toolNames.get(item.callId) ?? "", content: [{ type: "text", text: item.output }], isError: item.isError, timestamp });
  }
  if (result.status === "failed") messages.push({ ...assistant([], "error", Date.now()), errorMessage: result.message });
  const firstAnswer = messages.find((message) => message.role === "assistant");
  if (firstAnswer !== undefined && result.status === "completed" && result.usage !== null) firstAnswer.usage = piMessageUsage(result.usage);
  return messages;
}

/** Pi's events of `messages`: each one's `message_end`, a tool result's `tool_execution_end` before it. */
function piEvents(messages: readonly PiMessage[]): PiEvent[] {
  return messages.flatMap((message): PiEvent[] => {
    const end = { type: "message_end", message };
    if (message.role !== "toolResult") return [end];
    const { toolCallId, toolName, isError, content } = message;
    return [{ type: "tool_execution_end", toolCallId, toolName, isError, result: { content } }, end];
  });
}

/** Appends `messages` to the session's Pi-shaped file, created with Pi's header (cwd: the workspace) when missing. */
async function appendSessionFile(input: RoleLaunch, workspace: string, messages: readonly PiMessage[]): Promise<void> {
  const existing = await sessionFile({ dir: input.dir, id: input.sessionId });
  const now = new Date().toISOString();
  const path = existing ?? join(input.dir, `${now.replace(/[:.]/g, "-")}_${input.sessionId}.jsonl`);
  const header = { type: "session", version: 3, id: input.sessionId, timestamp: now, cwd: workspace };
  const entries: Record<string, unknown>[] = existing === null ? [header] : [];
  let parentId = existing === null ? null : ((jsonLines<{ id?: string }>(await readFile(existing, "utf8")).at(-1)?.id ?? null));
  for (const message of messages) {
    const id = crypto.randomUUID().slice(0, 8);
    entries.push({ type: "message", id, parentId, timestamp: new Date(message.timestamp as number).toISOString(), message });
    parentId = id;
  }
  await appendFile(path, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
}
