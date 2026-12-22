/**
 * A task's coder or documenter as a t3 thread (contract thread-coders): the task flow the factory Pi extension runs for
 * a Pi coder (`pi/task-session.ts`), run by the task runner (`runner.ts`) over harness-bridge run hooks, on the same
 * operations (`ops.ts`).
 * - The thread starts from `roles/coder.role.md` (`runRole`) on the tier's harness, with the task's model and thinking;
 *   its briefing is the factory's system parts the role file lacks, the repository's coder prompt and the worktree
 *   section. One thread per task session (`thread.json`), kept for every later run; a later runner attaches its hooks
 * - Places (contract factory-place-resolution): the thread's start resolves the global place file and the workspace
 *   repository's `.agents/place.md` committed on its default branch around the role file (`threadPlaces`); the
 *   task's harness, model and thinking win, the `factory` grant stays the role file's. A message to an existing
 *   thread is never resolved again. A place or role error fails the start like the engine's: the task blocks
 * - Workspace: the session's folder pointed at the leased slot, so the thread's path holds in any slot
 * - The task log (the session file: Pi's header and the factory's entries) has one writer, this process; no transcript
 *   item goes there
 * - A message for the coder is delivered at once: a new run, steered into the active run, or, inside a run end, the
 *   `continue` of that run end. A message a run end drops (the task rests) stays in the log only
 * - At a run end: the tool outbox is drained (notes recorded; an ask makes the task wait and ends the run), then the
 *   round's steps and, for a passed round, its merge run before the hook answers
 * - Guards, as on Pi: `beforeTool` refuses a write outside the worktree (`worktreeRefusal`; a write it cannot name,
 *   bash's, passes) and every gated call after the output stop. `onUsage` stops the run once the round's output
 *   reaches `outputStopTokens`; its run end tells the stop and the coder gets one run for its handoff, whose end blocks
 *   the round with `OUTPUT_LIMIT_REASON`. Before the round's steps a run end carries the round on: a rate-limited run
 *   runs again after role-child's growing wait, and a sync of the worktree (`boundarySync`) the coder must read
 *   continues the run. A new run's message also carries such a sync (Pi's `before_agent_start`)
 * - The output stop counts the round's finished runs from the session's entries (`agentSessionEntries`), read once per
 *   run, plus the active run's usage; the stop told is a `custom_message` in the log, so a later runner sees it
 */
import { appendFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { EngineError, loadRole, runRole, type Engine, type HarnessId, type ModelId, type RunEnd, type RunEndDecision, type RunHooks, type SessionId, type TurnId } from "harness-bridge";
import type { AgentLaunch, State, TaskRole } from "../answers.ts";
import type { AgentSession, ContextPartRecord } from "../agents/agent-contexts.ts";
import { AGENT_ROLE_ENV } from "../agents/agent-roles.ts";
import { recordSessionThread, sessionFile, sessionThread } from "../agents/agent-runs.ts";
import { threadBriefing } from "../agents/context-launcher.ts";
import { ROLES_DIR } from "../agents/prompts.ts";
import { rateLimitError, rateLimitWaitMs, RATE_LIMIT_RETRIES, recordingToolServer, threadPlaces, waitUnlessCancelled } from "../agents/role-child.ts";
import { agentSessionEntries, piEvents, piMessages, transcriptItems } from "../agents/thread-transcript.ts";
import { threadRecordPath, TOOL_SERVER_NAME, type ThreadRecord } from "../agents/tool-server.ts";
import { recordTimeoutsIn } from "../base/run.ts";
import { moveSession, sessionFolder } from "../base/session-move.ts";
import { threadHarness } from "../base/settings.ts";
import { errorText, jsonLines, writeAtomic } from "../base/util.ts";
import type { PiEvent } from "../pool/pi-slot-host.ts";
import { DONE_REFUSAL, MERGING_REFUSAL, refusesDone, TASK_ID_VALUE } from "./launch.ts";
import {
  askSupervisor,
  conflictMessage,
  endRound,
  endState,
  finishMerge,
  newTaskSession,
  openRun,
  record,
  resumeAnswered,
  resumeTask,
  runTaskVerb,
  settleRun,
  startRun,
  taskFiles,
  worktreeSection,
  type CommitAsk,
  type OpResult,
  type OpsDeps,
} from "./ops.ts";
import { readFactoryStates, readInboxOffset, sessionEntries, TASK_SESSION_ENV, unreadInboxLines, writeInboxOffset } from "./session-inbox.ts";
import { isOutputStopped, isStopDue, OUTPUT_LIMIT_REASON, OUTPUT_STOP_REFUSAL, tellingDraft, type SessionEntry } from "./output-limits.ts";
import { isResting, rebuild, type Draft, type Snapshot } from "./state.ts";
import { readTask } from "./tasks.ts";
import { drainOutbox } from "./tool-outbox.ts";
import { boundarySync, SYNC_MESSAGE_TYPE, worktreeRefusal, type SyncFacts } from "./worktree-sync.ts";

/** The commands that start from a resting state and must leave it before the runner may end. */
export const LEAVES_REST = /^\/factory\s+(retry|reviewed)(\s|$)/;

const FACTORY_COMMAND = "/factory ";
const INBOX_POLL_MS = 250;
const RUN_DONE: RunEndDecision = { action: "done" };
const RATE_LIMIT_RERUN_MESSAGE = "Your last run ended on the provider's rate limit. Continue where you left off.";

export interface ThreadTaskInput {
  engine: Engine;
  taskId: string;
  role: TaskRole;
  /** The task's session: its log and its thread live in its dir. */
  session: AgentSession;
  /** The leased pi-slot's checkout the task works in. */
  slotDir: string;
  agent: AgentLaunch;
  /** The factory's composed system prompt and its parts, of which the briefing takes the ones the role file lacks. */
  systemPrompt: string;
  systemParts: readonly ContextPartRecord[];
  /** The runner's inbox: lines sent to the coder while the runner holds the task. */
  inboxPath: string;
  wave: OpsDeps["wave"];
  retitle: OpsDeps["retitle"];
  /** The plan's facts the target sync of the worktree is built from. */
  syncFacts: SyncFacts;
  /** The follow-ups of the task's changed contracts for the coder's next run, null when none. */
  contractNotes: () => Promise<string | null>;
  /** The Pi events of each ended run, its usage on its first assistant message (contract thread-live-events). */
  onRunEvents: (events: PiEvent[]) => void;
  /** Ends the runner's wait and interrupts an active run. */
  signal: AbortSignal;
}

/**
 * Runs `command` (a `/factory` verb or a message for the coder) on the task's thread until the task rests after it
 * left its rest, sending the inbox's lines meanwhile; resolves with the runner's exit code.
 */
export async function runThreadTask(input: ThreadTaskInput, command: string): Promise<number> {
  const { session } = input;
  const startCount = (await readFactoryStates(session.dir, session.id)).count;
  const task = await openThreadTask(input);
  const isPlain = !command.trimStart().startsWith("/");
  const mustLeave = isPlain || LEAVES_REST.test(command.trim());
  const commandResult = await task.command(command);
  if (!commandResult.ok) console.error(`runner: factory: ${commandResult.error}`);
  let inboxOffset = await readInboxOffset(input.inboxPath);
  while (!input.signal.aborted) {
    await Bun.sleep(INBOX_POLL_MS);
    const { count, last } = await readFactoryStates(session.dir, session.id);
    const hasLeftRest = !mustLeave || count > startCount;
    // Into an active run while the task runs; at rest a line opens the next run, once this runner's command left rest.
    const isInboxOpen = last !== undefined && (task.isRunActive() ? last.state === "running" : isResting(last.state) && hasLeftRest && commandResult.ok);
    const { texts, next } = await unreadInboxLines(input.inboxPath, inboxOffset);
    if (isInboxOpen && next > inboxOffset) {
      // The offset is stored before the lines go out: a line is never sent twice, by this runner or the next.
      await writeInboxOffset(input.inboxPath, next);
      inboxOffset = next;
      for (const text of texts) await task.command(text);
      continue;
    }
    if (task.isRunActive()) continue;
    // A refused command changed nothing: an unsent line goes with the next runner (`messageTask`).
    if (!commandResult.ok) break;
    // A line that cannot go out yet keeps the runner; one that comes after its end goes with the next runner.
    if (next > inboxOffset) continue;
    if (last !== undefined && isResting(last.state) && hasLeftRest) break;
  }
  if (input.signal.aborted) await task.interrupt();
  return 0;
}

interface ThreadTask {
  /** A `/factory` verb or a message for the coder, as the factory Pi extension takes them. */
  command(text: string): Promise<OpResult>;
  /** A run of the thread is active or about to start. */
  isRunActive(): boolean;
  interrupt(): Promise<void>;
}

/** The task of the session's log, its thread's hooks attached when it has a thread. */
async function openThreadTask(input: ThreadTaskInput): Promise<ThreadTask> {
  const { engine, session } = input;
  await moveSession(session, await sessionFile(session), input.slotDir);
  const workspace = sessionFolder(session);
  const log = await openTaskLog(session, workspace);
  const taskRecord = await readTask(input.taskId);
  const taskSession = newTaskSession();
  const threadRecord: ThreadRecord = {
    role: input.role,
    systemPrompt: input.systemPrompt,
    values: { [TASK_SESSION_ENV]: "1", [AGENT_ROLE_ENV]: input.role, [TASK_ID_VALUE]: input.taskId },
    startedAt: Date.now(),
    workspace,
  };
  let thread: SessionId | null = null;
  /** Texts for the coder not yet sent, joined into one message. */
  const outgoing: string[] = [];
  let isRunActive = false;
  let isInRunEnd = false;
  let sending = Promise.resolve();
  let commitAsk: CommitAsk | undefined;
  /** `onUsage` stopped the run on the output limit; its run end tells the stop. */
  let isStopAsked = false;
  /** The round the output stop was told in. */
  let stoppedRound: number | null = null;
  let rateLimitReruns = 0;
  /** The entries the output stop counts for the run `turn`: those of the round's finished runs. */
  let usageBase: { turn: TurnId; entries: Promise<SessionEntry[]> } | undefined;

  /** In a running round past its output stop every tool call is refused. */
  const isPastOutputStop = (): boolean => {
    const current = taskSession.snapshot;
    return current?.state === "running" && (isStopAsked || stoppedRound === current.round);
  };
  const isStopping = (): boolean => taskSession.runner.cancelled || input.signal.aborted;

  const deliver = (text: string) => {
    outgoing.push(text);
    if (isInRunEnd) return;
    const delivery = isRunActive ? "steer" : "send";
    isRunActive = true;
    sending = sending.then(() => send(delivery));
  };
  /** A message of the factory to the coder: in the log as Pi records it, and to the coder unless it waits for its next run. */
  const tell = (message: { customType: string; content: string; display: boolean }, isDelivered: boolean) => {
    log.append({ type: "custom_message", ...message });
    if (isDelivered) deliver(message.content);
  };
  const deps: OpsDeps = {
    session: taskSession,
    cwd: workspace,
    appendEntry: (customType, data) => log.append({ type: "custom", customType, data }),
    sendUserMessage: deliver,
    sendMessage: (message, { triggerTurn }) => tell(message, triggerTurn),
    setStatus: () => {},
    isIdle: () => !isRunActive,
    abort: () => void interrupt(),
    // The model goes with the thread's start: a model the harness lacks fails it.
    setModel: async () => true,
    hasPendingMessages: () => false,
    sessionId: () => session.id,
    contextSession: () => session,
    wave: input.wave,
    retitle: input.retitle,
  };
  recordTimeoutsIn((timeout) => record(deps, "factory-timeout", timeout));

  const hooks: RunHooks = {
    beforeTool: {
      decide: (call) => {
        if (isPastOutputStop()) return { allow: false, reason: OUTPUT_STOP_REFUSAL };
        // A write the harness cannot name (bash's) passes, as on Pi: the round's check of the main checkout catches it.
        const refusal = call.writes === "unknown" ? null : worktreeRefusal(call.name, call.writes, workspace);
        return refusal === null ? { allow: true } : { allow: false, reason: refusal };
      },
    },
    onUsage: async (usage) => {
      const current = taskSession.snapshot;
      const hasStop = (current?.task.settings.outputStopTokens ?? 0) > 0;
      if (current?.state !== "running" || !hasStop || isPastOutputStop()) return "continue";
      if (usageBase?.turn !== usage.turn) usageBase = { turn: usage.turn, entries: agentSessionEntries(session) as Promise<SessionEntry[]> };
      isStopAsked = isStopDue(await usageBase.entries, usage.run.outputTokens, current.task.settings);
      return isStopAsked ? "stop" : "continue";
    },
    onRunEnd: async (run) => {
      isInRunEnd = true;
      let decision = RUN_DONE;
      try {
        decision = await runEnded(run);
      } catch (error) {
        console.error(`runner: the end of the coder's run: ${errorText(error)}`);
        // No run follows: a task left running would keep the runner waiting.
        const current = taskSession.snapshot;
        if (current?.state === "running") endState(deps, current, "blocked", `pipeline_error: ${errorText(error)}`);
      } finally {
        isInRunEnd = false;
        isRunActive = decision.action === "continue";
      }
      return decision;
    },
  };

  /** The outgoing texts, with the changed contracts' follow-ups. */
  const nextMessage = async (): Promise<string> => {
    const notes = await input.contractNotes();
    return [...outgoing.splice(0), ...(notes === null ? [] : [notes])].join("\n\n");
  };
  /** Sends the outgoing texts: the thread's start, a new run, or steered into the active run. A failed send blocks a running task. */
  async function send(delivery: "send" | "steer"): Promise<void> {
    // An earlier send took these texts along.
    if (outgoing.length === 0) return;
    // Before a new run, as Pi's `before_agent_start`: the coder reads a sync with the message that starts it.
    const current = taskSession.snapshot;
    if (delivery === "send" && current?.state === "running") await queueSyncNotice(current);
    const message = await nextMessage();
    try {
      if (thread === null) thread = await startThread(message);
      else await engine.send(thread, { message: [{ type: "text", text: message }], delivery });
    } catch (error) {
      console.error(`runner: the coder's thread took no message: ${errorText(error)}`);
      const current = taskSession.snapshot;
      if (current?.state === "running") endState(deps, current, "blocked", `agent_error: ${errorText(error)}`);
      isRunActive = false;
    }
  }

  async function startThread(message: string): Promise<SessionId> {
    const roleFile = await loadRole(join(ROLES_DIR, "coder.role.md"));
    const files = await taskFiles(deps, taskSession.snapshot!.task);
    const briefing = [threadBriefing(input.systemParts), files.prompts.coder ?? "", await worktreeSection(workspace)].filter((text) => text !== "").join("\n\n");
    const tools = await recordingToolServer({ role: roleFile.name, tools: roleFile.serverTools[TOOL_SERVER_NAME] ?? [] }, threadRecord);
    let run: Awaited<ReturnType<typeof runRole>>;
    try {
      run = await runRole(engine, roleFile, {
        workspace,
        task: message,
        briefing,
        harness: threadHarness(input.agent.tier) as HarnessId,
        model: input.agent.model as ModelId,
        ...(input.agent.thinking === null ? {} : { thinking: input.agent.thinking }),
        title: `${input.role}:${input.taskId}`,
        toolServers: [tools.server],
        hooks,
        places: threadPlaces(),
      });
    } catch (error) {
      await tools.revokeUnsettled();
      throw error;
    }
    await recordSessionThread(session, run.session.id);
    return run.session.id;
  }

  async function runEnded(run: RunEnd): Promise<RunEndDecision> {
    const items = (await transcriptItems(engine, run.session)).filter((item) => item.turn === run.turn);
    const events = piEvents(piMessages(items, run.result, input.agent.model));
    input.onRunEvents(events);
    if (await drainToolOutbox()) return RUN_DONE;
    const current = taskSession.snapshot;
    if (current === undefined) return RUN_DONE;
    const carry = current.state === "running" && !isStopping() ? await carryOn(current, run, events) : null;
    if (carry === "continue") return { action: "continue", message: await nextMessage() };
    // A stop asked of a run that no round carries on is dropped with it.
    isStopAsked = false;
    const isAborted = run.result.status === "interrupted" || carry === "cancelled";
    let ended: State | undefined;
    if (current.state === "running" && !isAborted) {
      const stopReason = stoppedRound === current.round ? OUTPUT_LIMIT_REASON : run.result.status === "failed" ? "agent_error" : null;
      const asked = commitAsk;
      const { result, commitAsk: nextAsk } = await endRound(deps, current, { stopReason, answer: run.finalText ?? "" }, asked);
      commitAsk = nextAsk;
      recordRoundDrafts(result.entries);
      if (result.continue) return { action: "continue", message: await nextMessage() };
      ended = taskSession.snapshot?.state;
    }
    const settling = taskSession.snapshot ?? current;
    if (settleRun(deps, settling, ended, isAborted)) await finishMerge(deps, settling);
    return outgoing.length > 0 ? { action: "continue", message: await nextMessage() } : RUN_DONE;
  }

  /**
   * What carries the running round's run on before its steps, its message queued: the output stop's handoff run, a
   * rerun after a rate limit, a sync of the worktree the coder must read. "cancelled": a cancel or stop ended the
   * rerun's wait. Null: nothing does.
   */
  async function carryOn(current: Snapshot, run: RunEnd, events: PiEvent[]): Promise<"continue" | "cancelled" | null> {
    const { round, task } = current;
    if (isStopAsked) {
      isStopAsked = false;
      stoppedRound = round;
      tell(tellingDraft("stop", task.settings), true);
      return "continue";
    }
    const rateLimit = rateLimitError(events);
    if (rateLimit === null) rateLimitReruns = 0;
    else if (rateLimitReruns < RATE_LIMIT_RETRIES) {
      const waitMs = rateLimitWaitMs(rateLimitReruns);
      rateLimitReruns += 1;
      console.error(`runner: the coder hit a rate limit (${rateLimit}): rerun ${rateLimitReruns} of ${RATE_LIMIT_RETRIES} in ${Math.round(waitMs / 1000)}s`);
      if (!(await waitUnlessCancelled(waitMs, isStopping))) return "cancelled";
      deliver(RATE_LIMIT_RERUN_MESSAGE);
      return "continue";
    }
    if (run.result.status !== "completed") return null;
    return (await queueSyncNotice(current)) ? "continue" : null;
  }

  /** Syncs the running round's worktree; true when the coder must read of it: the message is logged and queued. */
  async function queueSyncNotice(current: Snapshot): Promise<boolean> {
    // A stopped coder may only write its handoff: no conflict to resolve is put before it.
    if (stoppedRound === current.round) return false;
    const notice = await boundarySync(taskSession.runner.run, workspace, current.task, taskRecord, input.syncFacts);
    if (notice === null) return false;
    tell({ customType: SYNC_MESSAGE_TYPE, content: notice, display: true }, false);
    outgoing.push(notice);
    return true;
  }

  /** The round's entries in the log; its feedback and commit message ask go to the coder. */
  function recordRoundDrafts(drafts: readonly Draft[]): void {
    for (const draft of drafts) {
      if (draft.type === "custom") record(deps, draft.customType, draft.data);
      else tell(draft, true);
    }
  }

  /** Records the coder tools' notes and ask; true when the coder asked, so the task waits for the answer. */
  async function drainToolOutbox(): Promise<boolean> {
    let hasAsked = false;
    for (const line of await drainOutbox(session)) {
      if (line.kind === "note") {
        record(deps, "factory-note", line.note);
        continue;
      }
      const current = taskSession.snapshot;
      if (current?.state !== "running") continue;
      askSupervisor(deps, current, line.question, line.ask ?? undefined);
      hasAsked = true;
    }
    return hasAsked;
  }

  async function interrupt(): Promise<void> {
    if (thread === null || !isRunActive) return;
    await engine.interrupt(thread).catch((error: unknown) => console.error(`runner: interrupting the coder's thread: ${errorText(error)}`));
  }

  /** A message for the coder, as the factory Pi extension's `input` and `before_agent_start` take it. */
  async function message(text: string): Promise<OpResult> {
    const atRest = taskSession.snapshot;
    if (atRest === undefined) return { ok: false, error: "this session holds no task" };
    if (atRest.state === "merging") return { ok: false, error: `the task ${MERGING_REFUSAL}` };
    // The answer to the coder's question continues its round: no rebase, so the worktree stays as the coder left it.
    if (atRest.state === "waiting_answer") resumeAnswered(deps, atRest);
    if (atRest.state === "waiting_answer" || !isResting(atRest.state)) {
      deliver(text);
      return { ok: true };
    }
    if (refusesDone(atRest.state, (await input.wave())?.id ?? null)) return { ok: false, error: `this task ${DONE_REFUSAL}` };
    const opening = await openRun(deps, atRest);
    if (opening.failed !== undefined) {
      endState(deps, atRest, "blocked", opening.failed);
      return { ok: false, error: `the message starts no run: ${opening.failed}` };
    }
    startRun(deps, atRest, "message", opening);
    // The message and the conflict both reach the coder in this run.
    if (opening.conflict !== undefined) deps.sendMessage(conflictMessage(atRest.round, opening.conflict), { triggerTurn: true });
    deliver(text);
    return { ok: true };
  }

  const logEntries = await sessionEntries(log.path);
  taskSession.snapshot = rebuild(logEntries);
  if (taskSession.snapshot && isOutputStopped(logEntries as SessionEntry[])) stoppedRound = taskSession.snapshot.round;
  thread = await attachedThread(engine, session, hooks);
  if (thread !== null) await writeAtomic(threadRecordPath(thread), JSON.stringify(threadRecord));
  // A run is active only inside the runner that started it: a task found in a state that does not rest was interrupted.
  if (taskSession.snapshot && !isResting(taskSession.snapshot.state)) await resumeTask(deps, taskSession.snapshot);

  return {
    async command(text) {
      const trimmed = text.trimStart();
      const result = trimmed.startsWith(FACTORY_COMMAND)
        ? await runTaskVerb(deps, trimmed.slice(FACTORY_COMMAND.length)).catch((error): OpResult => ({ ok: false, error: errorText(error) }))
        : trimmed.startsWith("/")
          ? { ok: false as const, error: `a thread coder runs no command ${trimmed.split(/\s/, 1)[0]}` }
          : await message(text);
      await sending;
      return result;
    },
    isRunActive: () => isRunActive || isInRunEnd,
    interrupt,
  };
}

/** The session's thread with `hooks` attached; null when it has none or the engine deleted it (a new one starts). */
async function attachedThread(engine: Engine, session: AgentSession, hooks: RunHooks): Promise<SessionId | null> {
  const thread = await sessionThread(session);
  if (thread === null) return null;
  try {
    await engine.attachHooks(thread, hooks);
    return thread;
  } catch (error) {
    // The new thread is recorded after it: the last one is the one to resume.
    if (!(error instanceof EngineError && error.code === "not_found")) throw error;
    return null;
  }
}

/** The task log: the session file with Pi's header (cwd: the workspace), created when missing; entries chained by id as Pi's. */
async function openTaskLog(session: AgentSession, workspace: string): Promise<{ path: string; append(entry: Record<string, unknown>): void }> {
  let path = await sessionFile(session);
  if (path === null) {
    const now = new Date().toISOString();
    path = join(session.dir, `${now.replace(/[:.]/g, "-")}_${session.id}.jsonl`);
    await mkdir(session.dir, { recursive: true });
    await writeFile(path, `${JSON.stringify({ type: "session", version: 3, id: session.id, timestamp: now, cwd: workspace })}\n`);
  }
  let parentId = jsonLines<{ id?: string }>(await readFile(path, "utf8")).at(-1)?.id ?? null;
  const logPath = path;
  return {
    path,
    append(entry) {
      // Synchronous: an entry is in the file before the next one, and before any reader is told.
      const id = crypto.randomUUID().slice(0, 8);
      appendFileSync(logPath, `${JSON.stringify({ ...entry, id, parentId, timestamp: new Date().toISOString() })}\n`);
      parentId = id;
    },
  };
}
