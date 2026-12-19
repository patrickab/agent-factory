/**
 * The run of every read-only role child (reviewer, orchestrator, architect, scout): a Pi that reads its folder, never
 * changes it. A run is its events and how it ended.
 * - Every role child runs in a pi-slot (`withRoleSlot`) at a detached checkout, as an assignment of the slot's warm pi
 *   (`pi-slot-host.ts`); a folder it changed is put back and the run reports what it changed (`edited`); the request's
 *   `dependencies` are the slot folder's `.deps` links
 * - A run that ends on the provider's rate limit runs again after a wait (`runRoleChild`)
 * - Every run appends its agent record (`agent-runs.ts`) before it starts, a rerun included
 * - Its system prompt is a file in its session dir, written when its session starts: a resumed session keeps it
 * - A session's cwd is its folder (`session-move.ts`), pointed at the slot it runs in: a resume in another slot keeps
 *   its prompt cache
 * - Every run records its run facts (`recordLaunch`): its `facts` when given (the scout runner), else wave from a wave
 *   caller and plan from the role's plan value; the
 *   slot wait goes with the first run in a lease only (`slotWaits`, keyed by the leased slot object)
 */
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { git, nulList, snapshotTree } from "../base/git.ts";
import { compose, type ContextInput } from "./context-launcher.ts";
import { contextPart, recordContext, type ContextPartRecord } from "./agent-contexts.ts";
import { isAssistantEnd, RATE_LIMIT_PATTERN, recordLaunch, startAgent, type AgentRun, type Assignment, type LaunchRecord, type PiEvent, type RunEnd, type SlotWait } from "../pool/pi-slot-host.ts";
import { acquireSlot, type PiSlot, type SaveDeadHolderWork, type SlotOwner } from "../pool/pi-slots.ts";
import type { SlotCheckout, SlotDependencies } from "../pool/pi-slots-folder.ts";
import { ROLES, type AgentRole, type RoleRow } from "./agent-roles.ts";
import { factParts } from "./context-launcher.ts";
import { recordAgentLaunch, sessionFile, type AgentCaller } from "./agent-runs.ts";
import { runCommand } from "../base/run.ts";
import { lastSlotDir, moveSession, sessionFolder } from "../base/session-move.ts";
import type { AgentLaunch } from "../answers.ts";
import { cacheHitRate, FactoryError, piUsage } from "../base/util.ts";

/** Runs again after a rate limit; the n-th wait is `firstWaitMs * 2 ** n`: about 31 minutes in all. */
export const RATE_LIMIT_RETRIES = 5;
const FIRST_RATE_LIMIT_WAIT_MS = 60_000;
const CANCEL_POLL_MS = 1000;

/** The wait for each leased slot, taken by the first run in it: `withRoleSlot`'s callers hand the slot on, not the wait. */
const slotWaits = new WeakMap<PiSlot, SlotWait>();

/** The role child's system prompt in its session dir: written when its session starts, the assignment's `systemPrompt`. */
const SYSTEM_PROMPT_FILE = "system-prompt.md";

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
 */
export interface RoleRun {
  events: PiEvent[];
  end: RunEnd;
  durationMs: number;
  edited: string[];
  isSystemPromptWritten: boolean;
}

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
export async function runRoleChild(role: "reviewer" | "orchestrator" | "architect" | "scout", input: RoleLaunch): Promise<RoleRun | null> {
  let isSystemPromptWritten = false;
  for (let retry = 0; ; retry++) {
    const run = await runRoleChildOnce(role, input);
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

async function runRoleChildOnce(role: "reviewer" | "orchestrator" | "architect" | "scout", input: RoleLaunch): Promise<RoleRun> {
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
  const { events, end } = await runInHost(input, assignment, launch, async (usage) => recordContext(session, { type: "first_answer", cacheShare: cacheHitRate(piUsage(usage)) }));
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
  return { events, end, durationMs, edited, isSystemPromptWritten: isFileDue };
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

/**
 * One assignment in the slot's host: every event, and how it ended; a refused start ends `failed`.
 * `onFirstAnswer` gets the usage of the run's first assistant message.
 */
async function runInHost(input: RoleLaunch, assignment: Assignment, launch: LaunchRecord, onFirstAnswer: (usage: unknown) => Promise<void>): Promise<{ events: PiEvent[]; end: RunEnd }> {
  const events: PiEvent[] = [];
  let run: AgentRun;
  try {
    run = await startAgent({ slot: input.slot, release: async () => {} }, assignment);
  } catch (error) {
    if (!(error instanceof FactoryError)) throw error;
    return { events, end: { kind: "failed", error: error.message } };
  }
  const collected = (async () => {
    let isAnswered = false;
    for await (const event of run.events()) {
      events.push(event);
      launch.observe(event);
      if (!isAnswered && isAssistantEnd(event)) {
        isAnswered = true;
        await onFirstAnswer((event.message as { usage?: unknown }).usage);
      }
      await input.onEvent?.(event);
    }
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
