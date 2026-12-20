/**
 * A factory task's own session (`pi/index.ts` chooses it): the pipeline of the task, run inside its Pi session, its
 * tools and the `/factory` task verbs. All of its state is this session's: none is shared with the supervisor's kind.
 * - After every coder turn (`agent_before_settle`): gates, protected paths, review. The merge starts in `agent_settled`,
 *   the first place that knows whether the run was aborted; it is not awaited there: Pi defers every prompt,
 *   `/factory cancel` included, until those handlers return
 * - `factory.yaml` and the role prompts come from the task's base commit, never from the tree the coder edits
 * - The coder's scouts (`scout-tool.ts`) are owed to it: its turn end waits for their reports
 * - Output limits (`task/output-limits.ts`), read from the branch: a turn end tells the agent to report or stop; after
 *   the stop every tool call is refused and terminates the run, and the round ends `blocked` without its pipeline
 * - The task's worktree: a system prompt section names it and the main checkout, and a file-writing tool (`write`,
 *   `edit`, `hashline_edit`) is refused a path that resolves outside it. Reads go anywhere; `bash` is not guarded, the
 *   round's check of the main checkout (`task/pipeline.ts`) is what catches a change made there
 * - The section names the session folder `ctx.cwd` unresolved, never its pi-slot: a slot path in the system prompt
 *   would make a resume in another slot rewrite the session file (`base/session-move.ts`)
 * - Target sync (contract target-sync): at a running coder's `turn_end` and `before_agent_start`, never while a tool
 *   runs, its mainBranch's tip is merged into the worktree (`task/worktree-sync.ts`); a task outside a wave merges a
 *   repository target's tip only once `targetGate` is green. The coder is told only of a conflict, or, outside a
 *   wave, of an affected sync: a wave's orchestrator hears of the rest from the wave's own sync record
 */
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type {
  AgentBeforeSettleEvent,
  AgentBeforeSettleEventResult,
  AgentSettledEvent,
  BeforeAgentStartEvent,
  BeforeAgentStartEventResult,
  CustomMessageEntryDraft,
  ExtensionAPI,
  ExtensionContext,
  InputEvent,
  InputEventResult,
  ToolCallEvent,
  ToolCallEventResult,
  TurnEndEvent,
  TurnEndEventResult,
} from "@earendil-works/pi-coding-agent";
import { obj, oneOf, opt, str, type Static } from "@earendil-works/pi-schema";
import type { State } from "../answers.ts";
import { isConventionalTitle, parseCommitMessage } from "../task/commitmsg.ts";
import { withContractsLock } from "../wave/contracts.ts";
import { git, isAncestor, primaryCheckout, snapshotCommit, snapshotTree } from "../base/git.ts";
import { affectedFiles, changedFiles, syncMessage, targetGate, touchedFiles } from "../plan/sync-facts.ts";
import { syncWorktree } from "../task/worktree-sync.ts";
import { DONE_REFUSAL, refusesDone } from "../task/launch.ts";
import { dueTelling, isOutputStopped, OUTPUT_LIMIT_REASON, tellingDraft } from "../task/output-limits.ts";
import {
  applyReviewed,
  askSupervisor,
  cancelTask,
  conflictMessage,
  endState,
  finishMerge,
  initConfig,
  newTaskSession,
  openRun,
  pipelineSteps,
  record,
  resumeAnswered,
  resumeTask,
  retryTask,
  startRun,
  startTask,
  STATUS_KEY,
  taskFiles,
  type OpResult,
  type OpsDeps,
  type RunOpening,
} from "../task/ops.ts";
import { commitAnswerDrafts, messageRoundDrafts, runRound, type RoundResult } from "../task/pipeline.ts";
import { recordTimeoutsIn, runCommand } from "../base/run.ts";
import { TASK_SESSION_ENV } from "../task/session-inbox.ts";
import { applyEntry, isResting, messageText, rebuild, stateDraft, type Draft } from "../task/state.ts";
import { testFiles } from "../task/task-shape.ts";
import { sessionTask, writeTask, type TaskRecord } from "../task/tasks.ts";
import { errorText, FactoryError, isRecord, short } from "../base/util.ts";
import { DECISION_ASK_PARAMS, decisionAsk, renderDecisionAsk } from "../base/decision-ask.ts";
import type { WaveFile } from "../wave/wave-record.ts";
import { appendWaveEvents, readWave } from "../wave/wave-store.ts";
import { handOver } from "../wave/wave-update.ts";
import { agentValue, isFactoryPi } from "./agent-values.ts";
import { registerFeedbackTool } from "./feedback-tool.ts";
import { mapToolContext, registerMapTools } from "./map-tools.ts";
import { createScoutTracker, type ScoutTracker } from "./scout-tool.ts";
import { toolError, toolText } from "./tool.ts";

/** Tag of the system prompt section that carries `.factory/agents/coder.md`. */
const ROLE_SECTION = "factory_role";
/** Tag of the system prompt section that names the task's worktree and the repository's main checkout. */
const WORKTREE_SECTION = "factory_worktree";
/** Custom type of the message that tells the coder of a sync of its worktree. */
const SYNC_MESSAGE_TYPE = "factory-sync";
/** A `hashline_edit` input's file headers (`[PATH#TAG]`) and move targets (`MV PATH`); its body rows start with `+`. */
const HASHLINE_TARGETS = /^(?:\[(.+)#[0-9A-Fa-f]{4}\]|MV\s+(.+?))\s*$/gm;

/** The paths a call of a file-writing tool changes, as the call names them; none for any other tool. */
function writtenPaths(event: ToolCallEvent): string[] {
  const input: unknown = event.input;
  if (!isRecord(input)) return [];
  if (event.toolName === "write" || event.toolName === "edit") return typeof input.path === "string" ? [input.path] : [];
  if (event.toolName !== "hashline_edit" || typeof input.input !== "string") return [];
  return [...input.input.matchAll(HASHLINE_TARGETS)].map((match) => match[1] ?? match[2] ?? "");
}

/** `path` resolved from `cwd` as Pi's tools resolve it (`@` and `~` prefixes), symlinks of its existing part followed. */
function realTarget(path: string, cwd: string): string {
  const expanded = path.replace(/^@/, "").replace(/^~(?=$|\/)/, homedir());
  const missingParts: string[] = [];
  let existing = resolve(cwd, expanded);
  while (!existsSync(existing)) {
    missingParts.unshift(basename(existing));
    existing = dirname(existing);
  }
  return join(realpathSync(existing), ...missingParts);
}

function isInside(root: string, path: string): boolean {
  const fromRoot = relative(root, path);
  return fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot);
}

/** Why a file-writing tool call must not run: a path it writes lies outside the worktree `cwd`; undefined when it may. */
function outsideWorktreeRefusal(event: ToolCallEvent, cwd: string): string | undefined {
  const worktree = realpathSync(cwd);
  const outside = writtenPaths(event).filter((path) => !isInside(worktree, realTarget(path, cwd)));
  if (outside.length === 0) return undefined;
  return `${event.toolName} refused: ${outside.join(", ")} lies outside your worktree ${worktree}. Write with paths relative to the worktree; a path into the repository's main checkout means the same relative path in the worktree`;
}

/** The system prompt section that tells the agent where its work goes. */
async function worktreeSection(cwd: string): Promise<string> {
  const { primary } = await primaryCheckout(runCommand, cwd);
  return `Your worktree is ${cwd}: change files only there, with paths relative to it. ${primary} is this repository's main checkout, not yours: a path into it, also in your task, means the same relative path in your worktree.`;
}

const ASK_PARAMS = obj({
  question: str({ description: "The question, self-contained: the supervisor has not seen your work; one line in a structured ask" }),
  ...DECISION_ASK_PARAMS,
});

const NOTE_PARAMS = obj({
  kind: oneOf(["handover", "contract_change", "risk", "left"], { description: "What the note is; see the tool description" }),
  text: str({ description: "The note, self-contained: its reader has not seen your work" }),
  task: opt(str({ description: "handover only, required there: the key of the wave's task it goes to" })),
  point: opt(str({ description: "left only, required there: the id in brackets of the listed point you do not fix, without the brackets" })),
});

/**
 * The wave of the task in the Pi session `sessionId` (null: none) and why the task's merge must not land now
 * (`mergeRefusal`, null when it may; invariant 2): a task of a wave whose review began (`reviewBegan`) would bring commits onto the wave's branch that
 * its gates and reviewer never saw, or that are lost once it merged. The plugin asks right before a task merges, so
 * no path (an action, a `/factory` command typed into the session, a resume) gets past it. A task outside a wave
 * merges as before. `testFiles`: the test files the wave's task names now, read at every call so a `tasks.update`
 * holds for the next round. `key` (null when the wave lists no such task) and `plan` name the task's gate runs and merge
 * in the run facts.
 */
export async function sessionWave(sessionId: string): Promise<{ id: string; mergeRefusal: string | null; testFiles: string[]; key: string | null; plan: string | null } | null> {
  const record = await sessionTask(sessionId);
  if (record === undefined || record.wave === null) return null;
  const id = record.wave;
  let file: WaveFile;
  try {
    file = await readWave(id);
  } catch (error) {
    if (error instanceof FactoryError && error.code === "not_found") return { id, mergeRefusal: `its wave ${short(id)} is removed: nothing more reaches its branch`, testFiles: [], key: null, plan: null };
    throw error;
  }
  const { stage, branch, reviewBegan, tasks, plan } = file.fold;
  const waveTask = tasks.find((task) => task.id === record.id);
  const files = waveTask === undefined ? [] : testFiles(waveTask);
  const identity = { key: waveTask?.key ?? null, plan };
  if (!reviewBegan) return { id, mergeRefusal: null, testFiles: files, ...identity };
  return { id, mergeRefusal: `its wave ${short(id)} is ${stage}, its review began: nothing more reaches its branch ${branch} (the reviewed tree is what merges); give the work to the wave with waves.add`, testFiles: files, ...identity };
}

/** Sets the title of the task in the Pi session `sessionId`: its record and, for a wave's task, the wave's `update` event. */
export async function retitleSessionTask(sessionId: string, title: string): Promise<void> {
  // Read and written under the contracts lock, as every change of a started task's record: no stamp or note is lost.
  const record = await withContractsLock(async () => {
    const found = await sessionTask(sessionId);
    if (found !== undefined) await writeTask({ ...found, title });
    return found;
  });
  if (record === undefined) return;
  if (record.wave === null) return;
  await appendWaveEvents(record.wave, (fold) => {
    const task = fold.tasks.find((candidate) => candidate.id === record.id);
    return task === undefined ? null : [{ kind: "update", key: task.key, title }];
  });
}

/** The text of the last assistant message of a session branch, empty when there is none. */
function lastAssistantText(entries: Iterable<{ type: string }>): string {
  let text = "";
  for (const entry of entries) {
    const { message } = entry as { message?: { role?: unknown; content?: unknown } };
    if (entry.type === "message" && message?.role === "assistant") text = messageText(message);
  }
  return text;
}

/** The tool calls of the session's last assistant message: Pi records the message before it runs any of its calls. */
function lastAssistantToolCalls(entries: Iterable<{ type: string }>): number {
  let calls = 0;
  for (const entry of entries) {
    const { message } = entry as { message?: { role?: unknown; content?: unknown } };
    if (entry.type !== "message" || message?.role !== "assistant") continue;
    calls = Array.isArray(message.content) ? message.content.filter((part) => isRecord(part) && part.type === "toolCall").length : 0;
  }
  return calls;
}

/** The task session's part of the extension: `pi/index.ts` runs its hooks while the session is a task's. */
export interface TaskSession {
  /** The coder's scouts; the factory tool and the supervisor's `scout` tool start them through it. */
  scouts: ScoutTracker;
  /** Registers the task tools once the session holds a task; a factory pi has them from the start. */
  registerTools(): void;
  /** `/factory` with a task verb: start, init, retry, cancel, reviewed. */
  command(args: string, ctx: ExtensionContext): Promise<void>;
  sessionStart(ctx: ExtensionContext): Promise<void>;
  sessionTree(ctx: ExtensionContext): void;
  shutdown(): void;
  input(event: InputEvent, ctx: ExtensionContext): Promise<InputEventResult | undefined>;
  beforeAgentStart(event: BeforeAgentStartEvent, ctx: ExtensionContext): Promise<BeforeAgentStartEventResult | undefined>;
  agentStart(ctx: ExtensionContext): void;
  turnEnd(event: TurnEndEvent, ctx: ExtensionContext): Promise<TurnEndEventResult | undefined>;
  toolCall(event: ToolCallEvent, ctx: ExtensionContext): ToolCallEventResult | undefined;
  beforeSettle(event: AgentBeforeSettleEvent, ctx: ExtensionContext): Promise<AgentBeforeSettleEventResult | undefined>;
  settled(event: AgentSettledEvent, ctx: ExtensionContext): Promise<void>;
}

/** The task session of `pi`; `onTask` is told each time `/factory start` leaves the session holding a task. */
export function createTaskSession(pi: ExtensionAPI, onTask: () => void): TaskSession {
  const session = newTaskSession();
  // A task's Pi records the limits its steps ran into (`timedOut`) in the task's session.
  recordTimeoutsIn((timeout) => {
    if (agentValue(TASK_SESSION_ENV) !== "1" || !session.snapshot) return;
    pi.appendEntry("factory-timeout", timeout);
    session.snapshot = applyEntry(session.snapshot, "factory-timeout", timeout);
  });
  // A turn end with the commit message ask open waits for no scout (`agent_before_settle`): a scout then is not owed.
  const scouts = createScoutTracker({ isCoder: () => session.snapshot !== undefined, holds: () => session.snapshot?.state === "running" && commitAsk === undefined });
  /** The state the last `agent_before_settle` pipeline ended in, until `agent_settled` has acted on it. */
  let roundEnd: State | undefined;
  /** What the `input` handler checked for the user message whose run `before_agent_start` opens next. */
  let opened: RunOpening | undefined;
  /** The commit message ask of a passed round awaiting the coder's answer: the state it passed into, the tree that passed. */
  let commitAsk: { passedInto: State; tree: string } | undefined;
  let taskTools = false;
  /** The factory's record of this session's task, looked up once. */
  let taskRecord: Promise<TaskRecord | undefined> | undefined;
  const sessionRecord = (ctx: ExtensionContext): Promise<TaskRecord | undefined> => {
    taskRecord ??= sessionTask(ctx.sessionManager.getSessionId()).catch(() => undefined);
    return taskRecord;
  };

  const deps = (ctx: ExtensionContext): OpsDeps => ({
    session,
    cwd: ctx.cwd,
    appendEntry: (customType, data) => pi.appendEntry(customType, data),
    sendUserMessage: (text) => pi.sendUserMessage(text),
    sendMessage: (message, options) => pi.sendMessage(message, options),
    setStatus: (key, text) => ctx.ui.setStatus(key, text),
    isIdle: () => ctx.isIdle(),
    abort: () => ctx.abort(),
    setModel: async (name) => {
      const slash = name.indexOf("/");
      const model = ctx.modelRegistry.find(name.slice(0, slash), name.slice(slash + 1));
      if (model === undefined) return false;
      // Already on it (the runner starts Pi with `--model`): no switch, so no `model_select` that an extension could
      // persist into the worktree's `.pi/settings.json`.
      if (ctx.model?.provider === model.provider && ctx.model.id === model.id) return ctx.modelRegistry.hasConfiguredAuth(model);
      return pi.setModel(model);
    },
    hasPendingMessages: () => ctx.hasPendingMessages(),
    sessionId: () => ctx.sessionManager.getSessionId(),
    contextSession: () => {
      const sessionFile = ctx.sessionManager.getSessionFile();
      if (sessionFile === undefined) throw new Error("factory: the task session has no session file to record its context beside");
      return { dir: dirname(sessionFile), id: ctx.sessionManager.getSessionId() };
    },
    wave: () => sessionWave(ctx.sessionManager.getSessionId()),
  });

  /** Merges the mainBranch's tip into a running coder's worktree; the message the coder must read of it, if any. */
  const syncAtBoundary = async (ctx: ExtensionContext): Promise<CustomMessageEntryDraft | undefined> => {
    const current = session.snapshot;
    if (current?.state !== "running") return;
    const { task } = current;
    const exec = session.runner.run;
    const record = await sessionRecord(ctx);
    // Outside a wave the mainBranch is the repository's target: no orchestrator decides, and only a green tip merges.
    const isLone = record?.wave == null;
    const tip = await git(exec, ctx.cwd, ["rev-parse", `refs/heads/${task.mainBranch}`]);
    if (isLone) {
      if (await isAncestor(exec, ctx.cwd, tip, "HEAD")) return;
      const repo = record?.repo ?? (await primaryCheckout(exec, ctx.cwd)).primary;
      if ((await targetGate(repo, task.mainBranch, tip, record?.origin ?? null, process.env)).state !== "green") return;
    }
    const sync = await syncWorktree(exec, ctx.cwd, task, tip);
    if (sync === null) return;
    if (sync.conflicts.length === 0 && !isLone) return;
    const changed = await changedFiles(ctx.cwd, sync.from, sync.to);
    const files = await affectedFiles(ctx.cwd, null, changed, await touchedFiles(ctx.cwd, sync.to));
    if (sync.conflicts.length === 0 && files.length === 0) return;
    return { type: "custom_message", customType: SYNC_MESSAGE_TYPE, content: await syncMessage({ cwd: ctx.cwd, ...sync, files }), display: true };
  };
  /** `syncAtBoundary`, a failure logged: a sync that cannot run leaves the coder's turn as it is. */
  const syncedMessage = (ctx: ExtensionContext): Promise<CustomMessageEntryDraft | undefined> =>
    syncAtBoundary(ctx).catch((error: unknown) => {
      console.error(`factory: the sync of the worktree ${ctx.cwd} failed: ${errorText(error)}`);
      return undefined;
    });

  /**
   * `feedback`, `factory_ask_supervisor`, `factory_note`, `map_read` and `map_write` exist in task sessions only:
   * registered once the session holds a task; a factory pi has them from the start, they refuse without a task.
   */
  const registerTools = () => {
    if (taskTools || !(session.snapshot || isFactoryPi())) return;
    taskTools = true;
    registerFeedbackTool(pi, {
      role: "coder",
      context: async (ctx) => {
        const record = await sessionRecord(ctx);
        return record === undefined ? null : { task: record.id, wave: record.wave, plan: record.plan };
      },
    });
    // At a snapshot of the working tree: a coder never commits, and an overview written against it is current once
    // the same content merges.
    registerMapTools(pi, ["map_read", "map_write"], async (ctx) => {
      const record = await sessionRecord(ctx);
      if (record === undefined) throw new Error("the map tools run only in a task's session");
      const role = record.role ?? "coder";
      const commit = await snapshotCommit(runCommand, ctx.cwd, `chore: the working tree of task ${record.id}`);
      return mapToolContext(ctx.cwd, commit, { role, author: { role, id: record.id }, plan: record.plan, session: ctx.sessionManager.getSessionId() });
    });
    // A terminating call, so the turn ends with the question. Pi ends a turn early only when every call of the batch
    // terminates, and runs a queued message anyway: the call is refused next to another tool call or while a message
    // is queued, so an accepted question always ends the turn.
    pi.registerTool({
      name: "factory_ask_supervisor",
      label: "Ask the supervisor",
      description:
        "Ask whoever runs this factory task a question you cannot answer from the request or the code (a decision, missing information).\n- Your turn ends with the call; the answer arrives as the next message and you continue the same round\n- Refused next to another tool call in the same message, while a message is queued for you, and outside a running task\n- A decision: fill `problem`, `implications` and `options` (each with its implications, exactly one `recommended`), and `default` when an option is safe to take unanswered\n- `question` alone: a free-text ask",
      promptSnippet: "Ask the task's supervisor a blocking question; the turn ends and the answer comes as the next message",
      parameters: ASK_PARAMS,
      async execute(_toolCallId, params: Static<typeof ASK_PARAMS>, _signal, _onUpdate, ctx) {
        const fail = (text: string) => toolError(`factory_ask_supervisor: ${text}`);
        if (session.snapshot?.state !== "running") return fail("only the coder of a running task may ask");
        let ask;
        try {
          ask = decisionAsk(params);
        } catch (error) {
          return fail(errorText(error));
        }
        const question = ask ? renderDecisionAsk(ask) : params.question;
        if (lastAssistantToolCalls(ctx.sessionManager.getBranch()) > 1) return fail("call it alone, with no other tool call in the same message: the turn could not end with it");
        if (ctx.hasPendingMessages()) return fail("a message is queued for you: read it first, then ask if the question still stands");
        askSupervisor(deps(ctx), session.snapshot, question, ask ?? undefined);
        return { ...toolText("Question recorded. Stop now: the answer arrives as the next message.", { question }), terminate: true };
      },
    });
    pi.registerTool({
      name: "factory_note",
      label: "Note",
      description:
        'Leave a note; your turn goes on. By kind:\n- "handover": a point of your task for the wave\'s task `task` (its key); it reaches that task whatever its state; refused for a task in no wave\n- "contract_change": a contract change you request, with its exact shape\n- "risk": an open risk\n- "left": a point your request lists by its id in brackets (`point`) that you do not fix, with why in `text`\nContract changes and risks reach the supervisor with the wave\'s report.',
      promptSnippet: "Hand a point to another task of the wave, request a contract change or name a risk",
      parameters: NOTE_PARAMS,
      async execute(_toolCallId, { kind, text, task, point }: Static<typeof NOTE_PARAMS>, _signal, _onUpdate, ctx) {
        const fail = (text: string) => toolError(`factory_note: ${text}`);
        if (session.snapshot === undefined) return fail("only the coder of a task may note");
        if (text.trim() === "") return fail("text must not be empty");
        if (point !== undefined && kind !== "left") return fail("point names a listed point of a left note only: leave it out");
        if (kind !== "handover") {
          if (task !== undefined) return fail("task names the receiver of a handover only: leave it out");
          if (kind === "left") {
            if (point === undefined || point.trim() === "") return fail("a left note needs point: the id of the listed point you leave");
            if (!session.snapshot.task.request.includes(`[${point}]`)) return fail(`your request lists no point [${point}]`);
            record(deps(ctx), "factory-note", { kind, text, point });
            return toolText(`Noted: point ${point} stays open with your reason.`, { kind, text, point });
          }
          record(deps(ctx), "factory-note", { kind, text });
          return toolText("Noted: the supervisor gets it with the wave's report.", { kind, text });
        }
        if (task === undefined || task.trim() === "") return fail("a handover needs task: the key of the wave's task it goes to");
        const taskRecord = await sessionRecord(ctx);
        if (taskRecord?.wave == null) return fail("this task belongs to no wave: name the point in your last message");
        try {
          return toolText(`Handed over: ${await handOver(taskRecord.wave, taskRecord.id, task.trim(), text)}.`, { kind, text, task });
        } catch (error) {
          return fail(errorText(error));
        }
      },
    });
  };

  const runVerb = async (args: string, ops: OpsDeps): Promise<OpResult> => {
    const text = args.trim();
    const verb = text.split(/\s+/, 1)[0];
    if (verb === "start") {
      const result = await startTask(ops, text.slice(verb.length).trim());
      registerTools();
      if (session.snapshot !== undefined) onTask();
      return result;
    }
    if (verb === "init") return initConfig(ops);
    const current = session.snapshot;
    if (!current) return { ok: false, error: "this session holds no task" };
    if (verb === "retry") return retryTask(ops, current);
    if (verb === "cancel") return cancelTask(ops, current);
    if (verb === "reviewed") return applyReviewed(ops, current, text.slice(verb.length).trim());
    return { ok: false, error: `unknown command "${verb}"` };
  };

  return {
    scouts,
    registerTools,

    async command(args, ctx) {
      const result = await runVerb(args, deps(ctx)).catch((error): OpResult => ({ ok: false, error: errorText(error) }));
      if (!result.ok) ctx.ui.notify(`factory: ${result.error}`, "error");
      else if (result.message) ctx.ui.notify(`factory: ${result.message}`, "info");
    },

    async sessionStart(ctx) {
      session.snapshot = rebuild(ctx.sessionManager.getBranch());
      session.files = undefined;
      taskRecord = undefined;
      registerTools();
      // A run is active only inside the process that started it: a task loaded in a state that does not rest was interrupted.
      if (session.snapshot && !isResting(session.snapshot.state)) await resumeTask(deps(ctx), session.snapshot);
    },

    sessionTree(ctx) {
      session.snapshot = rebuild(ctx.sessionManager.getBranch());
      session.files = undefined;
    },

    shutdown() {
      session.disposed = true;
      session.runner.cancel();
    },

    async input(event, ctx) {
      const atRest = session.snapshot;
      if (!atRest) return;
      if (atRest.state === "merging") {
        ctx.ui.notify("factory: a merge is running, send the message when it has ended", "warning");
        return { action: "handled" };
      }
      // The answer to the coder's question continues its round: no rebase, so the worktree stays as the coder left it.
      if (atRest.state === "waiting_answer") return;
      if (!isResting(atRest.state)) return;
      if (refusesDone(atRest.state, (await sessionRecord(ctx))?.wave ?? null)) {
        ctx.ui.notify(`factory: this task ${DONE_REFUSAL}`, "error");
        return { action: "handled" };
      }
      const ops = deps(ctx);
      try {
        opened = await openRun(ops, atRest);
      } catch (error) {
        ctx.ui.notify(`factory: the message starts no run: ${errorText(error)}`, "error");
        return { action: "handled" };
      }
      if (opened.failed !== undefined) {
        const { failed } = opened;
        opened = undefined;
        endState(ops, atRest, "blocked", failed);
        ctx.ui.notify(`factory: the message starts no run: ${failed}`, "error");
        return { action: "handled" };
      }
    },

    async beforeAgentStart(event, ctx) {
      const atRest = session.snapshot;
      if (!atRest) return;
      const opening = opened ?? {};
      opened = undefined;
      const ops = deps(ctx);
      const answers = event.messageType === "user" && atRest.state === "waiting_answer";
      const opens = event.messageType === "user" && !answers && isResting(atRest.state);
      if (answers) resumeAnswered(ops, atRest);
      if (opens) startRun(ops, atRest, "message", opening);
      // A `factory.yaml` that does not parse is reported by the round, not here.
      const taskFilesNow = await taskFiles(ops, atRest.task).catch(() => undefined);
      if (taskFilesNow?.prompts.coder) event.systemPromptOptions.sections[ROLE_SECTION] = taskFilesNow.prompts.coder;
      event.systemPromptOptions.sections[WORKTREE_SECTION] = await worktreeSection(ctx.cwd);
      // The user's message and the conflict both reach the coder in this run.
      if (opens && opening.conflict !== undefined) return { message: conflictMessage(atRest.round, opening.conflict) };
      const synced = await syncedMessage(ctx);
      if (synced !== undefined) return { message: { customType: synced.customType, content: synced.content, display: synced.display } };
    },

    agentStart(ctx) {
      if (session.snapshot?.state === "running") ctx.ui.setStatus(STATUS_KEY, `round ${session.snapshot.round}: coder`);
    },

    async turnEnd(event, ctx) {
      const current = session.snapshot;
      if (current?.state !== "running" || event.outcome !== "completed") return;
      const branch = ctx.sessionManager.getBranch();
      const telling = dueTelling(branch, current.task.settings);
      // A stopped coder may only write its handoff: no conflict to resolve is put before it.
      const isStopping = telling === "stop" || isOutputStopped(branch);
      const synced = isStopping ? undefined : await syncedMessage(ctx);
      // A report is asked only of an agent that goes on; the stop always gets its one handoff turn.
      const goesOn = event.toolResults.length > 0 || synced !== undefined;
      const isTold = telling === "stop" || (telling === "report" && goesOn);
      const drafts = [...(synced === undefined ? [] : [synced]), ...(isTold ? [tellingDraft(telling, current.task.settings)] : [])];
      if (drafts.length === 0) return;
      return { entries: [...event.entries, ...drafts], continue: true };
    },

    toolCall(event, ctx) {
      if (!session.snapshot) return;
      if (session.snapshot.state === "running" && isOutputStopped(ctx.sessionManager.getBranch())) {
        return { block: true, reason: "the round reached its output limit: write your handoff as text, no tool call", terminate: true };
      }
      const refusal = outsideWorktreeRefusal(event, ctx.cwd);
      return refusal === undefined ? undefined : { block: true, reason: refusal };
    },

    async beforeSettle(event, ctx) {
      const current = session.snapshot;
      if (!current || current.state !== "running") return;
      // An aborted run is classified in `agent_settled`, which is also reached when this boundary is skipped.
      if (event.outcome === "aborted") return;
      const isStopped = isOutputStopped(ctx.sessionManager.getBranch());
      // Held until the coder's scouts reported: their reports carry the run on, the round's steps wait for its next end.
      if (event.outcome !== "error" && commitAsk === undefined && !isStopped) {
        const reports = await scouts.held(() => session.disposed || session.runner.cancelled);
        if (reports.length > 0) return { entries: [...event.entries, ...reports], continue: true };
      }
      const { round, task } = current;
      const stopped = (reason: string): RoundResult => {
        const entries: Draft[] = [stateDraft("blocked", round, reason)];
        // A message queued meanwhile runs right after this boundary: it gets its round.
        return ctx.hasPendingMessages() ? { entries: [...entries, ...messageRoundDrafts(round)], continue: true } : { entries, continue: false };
      };
      let result: RoundResult;
      const asked = commitAsk;
      commitAsk = undefined;
      if (isStopped) {
        result = stopped(OUTPUT_LIMIT_REASON);
      } else if (event.outcome === "error") {
        result = stopped("agent_error");
      } else {
        try {
          const ops = deps(ctx);
          const { runner } = session;
          // The answer to the commit message ask, unless the coder changed files with it: then the round runs again.
          if (asked && (await snapshotTree(runner.run, ctx.cwd)) === asked.tree) {
            const answer = lastAssistantText(ctx.sessionManager.getBranch());
            // The coder's subject becomes the title of a task dropped in plain words; a follow-up run keeps the first title.
            const subject = parseCommitMessage(answer)?.title;
            // A title that cannot be written leaves the old one: the commit still lands.
            if (subject !== undefined && !isConventionalTitle(current.task.title) && current.mergedCommit == null) {
              await retitleSessionTask(ctx.sessionManager.getSessionId(), subject).catch((error: unknown) => console.error(`factory: the commit subject did not become the task's title: ${errorText(error)}`));
            }
            result = commitAnswerDrafts(current, answer, asked.passedInto, ctx.hasPendingMessages());
          } else {
            result = await runRound(current, pipelineSteps(ops, task, await taskFiles(ops, task), false));
            if (result.commitAsk) commitAsk = { passedInto: result.commitAsk, tree: await snapshotTree(runner.run, ctx.cwd) };
          }
        } catch (error) {
          result = stopped(`pipeline_error: ${errorText(error)}`);
        }
      }
      // Pi commits the returned entries: the snapshot follows them without `appendEntry`.
      for (const draft of result.entries) if (draft.type === "custom") session.snapshot = applyEntry(session.snapshot, draft.customType, draft.data);
      roundEnd = session.snapshot?.state;
      const entries = [...event.entries, ...result.entries];
      return result.continue ? { entries, continue: true } : { entries };
    },

    async settled(event, ctx) {
      const current = session.snapshot;
      if (!current) return;
      const ops = deps(ctx);
      const ended = roundEnd === current.state ? roundEnd : undefined;
      roundEnd = undefined;
      // `running`: no step ended the run. `merging`: the round passed and its merge is due. An aborted run keeps neither,
      // and no wave review either: the abort may have come while the round's steps ran, which they cannot see.
      const open = current.state === "running" || ended === "merging" || (ended === "reviewing" && event.aborted);
      if (open && session.runner.cancelled) endState(ops, current, "cancelled", "cancelled");
      else if (open && event.aborted) endState(ops, current, "blocked", "stopped");
      else if (ended === "merging") {
        // Not awaited: Pi holds back every prompt until this handler returns, `/factory cancel` too.
        void finishMerge(ops, current).catch(() => undefined);
        return;
      } else if (current.state === "running") endState(ops, current, "blocked", "interrupted");
      ctx.ui.setStatus(STATUS_KEY, undefined);
      session.runner.reset();
    },
  };
}
