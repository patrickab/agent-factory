/**
 * Agent factory's Pi extension: the pipeline of a task, run inside the task's own session, and the tools, notices,
 * cards and widget of every other session. Without a `factory-task` entry no task handler does anything.
 * - After every coder turn (`agent_before_settle`): gates, protected paths, review. The merge starts in `agent_settled`,
 *   the first place that knows whether the run was aborted; it is not awaited there: Pi defers every prompt,
 *   `/factory cancel` included, until those handlers return
 * - `factory.yaml` and the role prompts come from the task's base commit, never from the tree the coder edits
 */
import { primaryOf } from "../action.ts";
import { dirname, join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, type TuiMouseEvent } from "@earendil-works/pi-tui";
import { agentTable, factoryTree, type TreeInput } from "../view-rows.ts";
import { cardsToRule, clicked, dragged, initialWidgetState, MIN_WIDGET_LINES, scrolled, SPINNER_FRAME_MS, widgetLines, windowed, type WidgetCanvas, type WidgetLine, type WidgetState, type WidgetTone, type WidgetView } from "../session-widget.ts";
import { detailTarget, showDetail, type DetailTarget } from "./task-detail-tui.ts";
import { registerCardRenderers } from "./cards-tui.ts";
import { registerFeedbackTool } from "./feedback-tool.ts";
import { retitleSessionTask, sessionWave } from "../task-steps.ts";
import { handOver } from "../wave-update.ts";
import { DONE_REFUSAL, refusesDone } from "../launch.ts";
import { snapshotCommit, snapshotTree } from "../git.ts";
import { modelsCommand } from "../models.ts";
import { defaultsCommand } from "./defaults-command.ts";
import { isConventionalTitle, parseCommitMessage } from "../commitmsg.ts";
import { commitAnswerDrafts, messageRoundDrafts, runRound, type RoundResult } from "../pipeline.ts";
import {
  applyReviewed,
  approveTask,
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
} from "../ops.ts";
import type { State } from "../answers.ts";
import { applyEntry, followUpMessages, messageText, rebuild, isResting, stateDraft, type Draft } from "../state.ts";
import { recordTimeoutsIn, runCommand } from "../run.ts";
import { startNotifier, type Notifier } from "./notifier.ts";
import { createScoutTracker, registerScoutTool } from "./scout-tool.ts";
import { mapToolContext, registerMapTools } from "./map-tools.ts";
import { isTaskSession, registerFactoryTool, toolError, toolText } from "./tool.ts";
import { TASK_SESSION_ENV } from "../runner.ts";
import { recordToolFailures } from "../tool-failures.ts";
import { agentValue, isFactoryPi } from "./agent-values.ts";
import { brainstormDiffMessage, registerBrainstormTools } from "./brainstorm-session.ts";
import { errorText, FactoryError, isRecord } from "../util.ts";
import { sessionTask, type TaskRecord } from "../tasks.ts";

/** Tag of the system prompt section that carries `.factory/agents/coder.md`. */
const ROLE_SECTION = "factory_role";
/** Key of the widget above the editor that lists the session's waves. */
const WAVES_WIDGET = "factory-waves";
/** Terminal rows the widget never takes by dragging: left to Pi's editor and transcript. */
const ROWS_LEFT_TO_PI = 8;
/** The tree input before any wave, plan agent or agent exists. */
const EMPTY_TREE_INPUT: TreeInput = { waves: [], ended: [], plans: [], maps: {}, others: [], brainstorm: null };

/** The primary checkout of `cwd`'s repository; undefined outside a repository. */
async function sessionRepo(cwd: string): Promise<string | undefined> {
  try {
    return await primaryOf(cwd, undefined);
  } catch (error) {
    if (error instanceof FactoryError && error.code === "not_found") return undefined;
    throw error;
  }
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

/** The timestamp of the last assistant message of a session branch, null when there is none. */
function lastAssistantTimestamp(entries: Iterable<{ type: string; timestamp: string }>): string | null {
  let timestamp: string | null = null;
  for (const entry of entries) {
    const { message } = entry as { message?: { role?: unknown } };
    if (entry.type === "message" && message?.role === "assistant") timestamp = entry.timestamp;
  }
  return timestamp;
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

const OPTION_LETTERS = "abcd";

export default function (pi: ExtensionAPI) {
  const session = newTaskSession();
  // A task's Pi records the limits its steps ran into (`timedOut`) in the task's session.
  recordTimeoutsIn((timeout) => {
    if (agentValue(TASK_SESSION_ENV) !== "1" || !session.snapshot) return;
    pi.appendEntry("factory-timeout", timeout);
    session.snapshot = applyEntry(session.snapshot, "factory-timeout", timeout);
  });
  // A turn end with the commit message ask open waits for no scout (`agent_before_settle`): a scout then is not owed.
  const scouts = createScoutTracker({ isCoder: () => session.snapshot !== undefined, holds: () => session.snapshot?.state === "running" && commitAsk === undefined });
  const cards = registerCardRenderers(pi);
  registerFactoryTool(pi, scouts, cards);
  // A coder has no scout: it reads its files and the map, and asks. A factory pi's scout is the role children's.
  if (!isFactoryPi()) registerScoutTool(pi, scouts);
  // Inside a factory pi this module is the coder kinds' variant: factory-agent.ts records their failures.
  if (!isFactoryPi()) recordToolFailures(pi, async () => ({ role: "supervisor", plan: null }));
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
  /**
   * `feedback`, `factory_ask_supervisor`, `factory_note`, `map_read` and `map_write` exist in task sessions only:
   * registered once the session holds a task; a factory pi has them from the start, they refuse without a task.
   */
  const registerTaskTools = () => {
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
        "Ask whoever runs this factory task a question you cannot answer from the request or the code (a decision, missing information).\n- Your turn ends with the call; the answer arrives as the next message and you continue the same round\n- Refused next to another tool call in the same message, while a message is queued for you, and outside a running task\n- A choice: give `options` and say in the question which one you would take and why",
      promptSnippet: "Ask the task's supervisor a blocking question; the turn ends and the answer comes as the next message",
      parameters: {
        type: "object",
        required: ["question"],
        properties: {
          question: { type: "string", description: "The question, self-contained: the supervisor has not seen your work" },
          options: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4, description: "The ways to choose between, short: shown as a, b, c; a one-letter answer reaches you as its text" },
        },
      } as never,
      async execute(_toolCallId, params: unknown, _signal, _onUpdate, ctx) {
        const fail = (text: string) => toolError(`factory_ask_supervisor: ${text}`);
        if (session.snapshot?.state !== "running") return fail("only the coder of a running task may ask");
        const { question: asked, options } = isRecord(params) ? params : {};
        if (typeof asked !== "string" || asked.trim() === "") return fail("question must not be empty");
        const question = Array.isArray(options) && options.length > 0 ? [asked, ...options.slice(0, 4).map((option, index) => `${OPTION_LETTERS[index]}) ${option}`)].join("\n") : asked;
        if (lastAssistantToolCalls(ctx.sessionManager.getBranch()) > 1) return fail("call it alone, with no other tool call in the same message: the turn could not end with it");
        if (ctx.hasPendingMessages()) return fail("a message is queued for you: read it first, then ask if the question still stands");
        askSupervisor(deps(ctx), session.snapshot, question);
        return { ...toolText("Question recorded. Stop now: the answer arrives as the next message.", { question }), terminate: true };
      },
    });
    pi.registerTool({
      name: "factory_note",
      label: "Note",
      description:
        'Leave a note; your turn goes on. By kind:\n- "handover": a point of your task for the wave\'s task `task` (its key); it reaches that task whatever its state; refused for a task in no wave\n- "contract_change": a contract change you request, with its exact shape\n- "risk": an open risk\n- "left": a point your request lists by its id in brackets (`point`) that you do not fix, with why in `text`\nContract changes and risks reach the supervisor with the wave\'s report.',
      promptSnippet: "Hand a point to another task of the wave, request a contract change or name a risk",
      parameters: {
        type: "object",
        required: ["kind", "text"],
        properties: {
          kind: { type: "string", enum: ["handover", "contract_change", "risk", "left"], description: "What the note is; see the tool description" },
          text: { type: "string", description: "The note, self-contained: its reader has not seen your work" },
          task: { type: "string", description: "handover only, required there: the key of the wave's task it goes to" },
          point: { type: "string", description: "left only, required there: the id in brackets of the listed point you do not fix, without the brackets" },
        },
      } as never,
      async execute(_toolCallId, params: unknown, _signal, _onUpdate, ctx) {
        const fail = (text: string) => toolError(`factory_note: ${text}`);
        if (session.snapshot === undefined) return fail("only the coder of a task may note");
        const { kind, text, task, point } = isRecord(params) ? params : {};
        if (typeof text !== "string" || text.trim() === "") return fail("text must not be empty");
        if (point !== undefined && kind !== "left") return fail("point names a listed point of a left note only: leave it out");
        if (kind !== "handover") {
          if (kind !== "contract_change" && kind !== "risk" && kind !== "left") return fail('kind must be "handover", "contract_change", "risk" or "left"');
          if (task !== undefined) return fail("task names the receiver of a handover only: leave it out");
          if (kind === "left") {
            if (typeof point !== "string" || point.trim() === "") return fail("a left note needs point: the id of the listed point you leave");
            if (!session.snapshot.task.request.includes(`[${point}]`)) return fail(`your request lists no point [${point}]`);
            record(deps(ctx), "factory-note", { kind, text, point });
            return toolText(`Noted: point ${point} stays open with your reason.`, { kind, text, point });
          }
          record(deps(ctx), "factory-note", { kind, text });
          return toolText("Noted: the supervisor gets it with the wave's report.", { kind, text });
        }
        if (typeof task !== "string" || task.trim() === "") return fail("a handover needs task: the key of the wave's task it goes to");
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
  registerTaskTools();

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
    followUps: () => followUpMessages(ctx.sessionManager.getBranch()),
    sessionId: () => ctx.sessionManager.getSessionId(),
    contextSession: () => {
      const sessionFile = ctx.sessionManager.getSessionFile();
      if (sessionFile === undefined) throw new Error("factory: the task session has no session file to record its context beside");
      return { dir: dirname(sessionFile), id: ctx.sessionManager.getSessionId() };
    },
    wave: () => sessionWave(ctx.sessionManager.getSessionId()),
  });

  const command = (args: string, ops: OpsDeps): Promise<OpResult> => {
    const text = args.trim();
    const verb = text.split(/\s+/, 1)[0];
    if (verb === "start") {
      return startTask(ops, text.slice(verb.length).trim()).then((result) => {
        registerTaskTools();
        return result;
      });
    }
    if (verb === "init") return initConfig(ops);
    const current = session.snapshot;
    if (!current) return Promise.resolve({ ok: false, error: "this session holds no task" });
    if (verb === "approve") return approveTask(ops, current);
    if (verb === "retry") return retryTask(ops, current);
    if (verb === "cancel") return cancelTask(ops, current);
    if (verb === "reviewed") return applyReviewed(ops, current, text.slice(verb.length).trim());
    return Promise.resolve({ ok: false, error: `unknown command "${verb}"` });
  };

  pi.registerCommand("factory-defaults", {
    description: "The repository's model tiers and the tier of each role: show, pick a model or a tier",
    handler: (_args, ctx) => defaultsCommand(ctx),
  });

  pi.registerCommand("factory", {
    description: "Agent factory: init (draft factory.yaml) | models [add|remove|set ...] | waves (open all rows of the waves widget, close all, back to the default) | show <task id> (its brief, final message and messages) | show orchestrator [wave id] (what it wrote and answered) | show reviewer <wave id> (its reviews and findings) | show architect <plan store> (its turns, decisions and contracts per wave) | task: start <json> | approve | retry | cancel",
    handler: async (args, ctx) => {
      const [verb = ""] = args.trim().split(/\s+/, 1);
      if (verb === "models") {
        await modelsCommand(args.trim().slice(verb.length).trim(), ctx).catch((error) => ctx.ui.notify(`factory: ${errorText(error)}`, "error"));
        return;
      }
      if (verb === "show") {
        await showDetail(ctx, detailTarget(args.trim().slice(verb.length))).catch((error) => ctx.ui.notify(`factory: ${errorText(error)}`, "error"));
        return;
      }
      if (verb === "waves") {
        widget.state = clicked(widget.state, { kind: "depth" });
        showWidget();
        return;
      }
      const result = await command(args, deps(ctx)).catch((error): OpResult => ({ ok: false, error: errorText(error) }));
      if (!result.ok) ctx.ui.notify(`factory: ${result.error}`, "error");
      else if (result.message) ctx.ui.notify(`factory: ${result.message}`, "info");
    },
  });

  /**
   * The session's waves widget: the notifier's last look, the context of the session it shows in, what the user set
   * by mouse, and the timer that turns the marks of what is working.
   */
  const widget: { input: TreeInput; state: WidgetState; ctx: ExtensionContext | undefined; spin: ReturnType<typeof setInterval> | undefined } = {
    input: EMPTY_TREE_INPUT,
    state: initialWidgetState(),
    ctx: undefined,
    spin: undefined,
  };
  const hideWidget = () => {
    clearInterval(widget.spin);
    widget.spin = undefined;
    widget.ctx?.ui.setWidget(WAVES_WIDGET, undefined);
  };
  const showWidget = () => {
    const { ctx } = widget;
    if (ctx === undefined) return;
    const rulings = cardsToRule(ctx.sessionManager.getBranch());
    // Built at every render: the times of what is open run on between two looks.
    const view = (): WidgetView => {
      const { input } = widget;
      return { tree: factoryTree(input, new Date().toISOString()), agents: agentTable(input.waves, input.plans, input.others, input.ended), rulings };
    };
    const allLines = (canvas: WidgetCanvas) => widgetLines(view(), widget.state, canvas);
    if (allLines({ width: 0, frame: 0, paint: (_tone, text) => text }).length === 0) return hideWidget();
    clearInterval(widget.spin);
    widget.spin = undefined;
    ctx.ui.setWidget(WAVES_WIDGET, (tui, theme) => {
      const paint = (tone: WidgetTone, text: string) => (tone === "title" ? theme.fg("accent", theme.bold(text)) : theme.fg(tone === "cost" ? "warning" : tone, text));
      let total = 0;
      let drawn: WidgetLine[] = [];
      let drag: { lines: number; screenY: number } | undefined;
      // One timer, of the newest component: it redraws only while a drawn line shows the mark of something working.
      clearInterval(widget.spin);
      widget.spin = setInterval(() => {
        if (drawn.some((line) => line.isWorking)) tui.requestRender();
      }, SPINNER_FRAME_MS);
      widget.spin.unref?.();
      const openDetail = (target: DetailTarget) => {
        const targets = drawn.flatMap((line) => line.clicks.flatMap(({ click }) => (click.kind === "detail" ? [{ ...click.detail, name: click.name }] : [])));
        void showDetail(ctx, target, targets).catch((error) => ctx.ui.notify(`factory: ${errorText(error)}`, "error"));
      };
      return {
        render(width: number) {
          const lines = allLines({ width, frame: Math.floor(Date.now() / SPINNER_FRAME_MS), paint });
          total = lines.length;
          drawn = windowed(lines, widget.state);
          // The module counts code points; a wide character takes two columns, so pi-tui cuts every line to the width.
          return drawn.map((line) => truncateToWidth(line.text, width));
        },
        // Fullscreen mode only: Pi routes no mouse event otherwise.
        handleMouse(event: TuiMouseEvent) {
          if (event.type === "wheel") {
            widget.state = scrolled(widget.state, event.wheelDelta ?? 0, total);
            return { handled: true, render: true };
          }
          if (event.button !== "left" && event.type !== "drag") return undefined;
          if (event.type === "press" && event.y === 0) {
            drag = { lines: drawn.length, screenY: event.screenY };
            return { handled: true, capture: true };
          }
          if (event.type === "drag" && drag !== undefined) {
            const maxLines = Math.max(MIN_WIDGET_LINES, tui.terminal.rows - ROWS_LEFT_TO_PI);
            widget.state = dragged(widget.state, drag, event.screenY, maxLines);
            return { handled: true, render: true };
          }
          if (event.type === "release") drag = undefined;
          if (event.type !== "click") return undefined;
          drag = undefined;
          const range = drawn[event.y]?.clicks.find(({ from, to }) => event.x >= from && event.x < to);
          if (range === undefined) return undefined;
          const { click } = range;
          if (click.kind === "detail") openDetail({ ...click.detail, name: click.name });
          else widget.state = clicked(widget.state, click);
          return { handled: true, render: true };
        },
        invalidate: () => undefined,
      };
    });
  };
  /** A user's session without a task: a factory session once its origin is marked (`brainstorm.open`). */
  const isFactorySessionCandidate = (ctx: ExtensionContext) => !isFactoryPi() && !session.snapshot && !isTaskSession(ctx.sessionManager.getBranch());
  const registerFactorySessionTools = async (ctx: ExtensionContext) => {
    if (isFactorySessionCandidate(ctx)) await registerBrainstormTools(pi, ctx.sessionManager.getSessionId());
  };

  // A decision taken in a turn settles a card: the count follows without waiting for the notifier's next look.
  pi.on("turn_end", async (_event, ctx) => {
    showWidget();
    // The turn that called brainstorm.open ends before the next model request: its tools arrive here.
    await registerFactorySessionTools(ctx);
  });

  let notifier: Notifier | undefined;
  pi.on("session_start", async (_event, ctx) => {
    // Resolved before the old notifier stops: no await between its stop and the new one's start.
    const repo = isFactoryPi() ? undefined : await sessionRepo(ctx.cwd);
    notifier?.stop();
    notifier = undefined;
    hideWidget();
    widget.ctx = undefined;
    widget.input = EMPTY_TREE_INPUT;
    widget.state = initialWidgetState();
    // A factory pi serves the next agent: the factory tool's schema follows the assigned role.
    if (isFactoryPi()) registerFactoryTool(pi, scouts, cards);
    // A runner's Pi is a task's own session from the start; a session that gets its task later is checked per look.
    else {
      const taskSession = () => session.snapshot !== undefined || isTaskSession(ctx.sessionManager.getBranch());
      // The widget only in the interactive terminal UI: not in RPC, JSON or print mode.
      if (ctx.mode === "tui") widget.ctx = ctx;
      notifier = startNotifier({
        origin: ctx.sessionManager.getSessionId(),
        repo,
        lastTurnAt: lastAssistantTimestamp(ctx.sessionManager.getBranch()),
        send: (text, notice, startsTurn) => pi.sendMessage({ customType: "factory-notice", content: text, display: true, details: { key: notice.key, card: notice.card } }, { triggerTurn: startsTurn }),
        factoryCheckout: join(import.meta.dirname, "..", ".."),
        skipScout: (id) => scouts.waiting.has(id),
        isTaskSession: () => {
          const task = taskSession();
          if (task && widget.ctx !== undefined) {
            hideWidget();
            widget.ctx = undefined;
          }
          return task;
        },
        onWaves: (input) => {
          widget.input = input;
          showWidget();
        },
      });
    }
    session.snapshot = rebuild(ctx.sessionManager.getBranch());
    session.files = undefined;
    taskRecord = undefined;
    registerTaskTools();
    await registerFactorySessionTools(ctx);
    // A run is active only inside the process that started it: a task loaded in a state that does not rest was interrupted.
    if (session.snapshot && !isResting(session.snapshot.state)) await resumeTask(deps(ctx), session.snapshot);
  });

  pi.on("session_tree", (_event, ctx) => {
    session.snapshot = rebuild(ctx.sessionManager.getBranch());
    session.files = undefined;
  });

  pi.on("session_shutdown", () => {
    notifier?.stop();
    notifier = undefined;
    clearInterval(widget.spin);
    widget.ctx = undefined;
    session.disposed = true;
    session.runner.cancel();
  });

  pi.on("input", async (event, ctx) => {
    const atRest = session.snapshot;
    if (!atRest) return;
    if (atRest.state === "merging") {
      ctx.ui.notify("factory: a merge is running, send the message when it has ended", "warning");
      return { action: "handled" };
    }
    // The answer to the coder's question continues its round: no rebase, so the worktree stays as the coder left it.
    if (atRest.state === "waiting_answer") {
      const letter = event.text.trim().toLowerCase();
      const option = /^[a-d]$/.test(letter) ? atRest.question?.match(new RegExp(`^${letter}\\) (.*)$`, "m"))?.[1] : undefined;
      return option === undefined ? undefined : { action: "transform", text: `${event.text.trim()}: ${option}` };
    }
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
  });

  pi.on("before_agent_start", async (event, ctx) => {
    const atRest = session.snapshot;
    if (!atRest) {
      if (event.messageType !== "user" || !isFactorySessionCandidate(ctx)) return;
      const message = await brainstormDiffMessage(ctx.sessionManager.getSessionId(), ctx.sessionManager.getBranch());
      return message && { message };
    }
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
    // The user's message and the conflict both reach the coder in this run.
    if (opens && opening.conflict !== undefined) return { message: conflictMessage(atRest.round, opening.conflict) };
  });

  pi.on("agent_start", (_event, ctx) => {
    if (session.snapshot?.state === "running") ctx.ui.setStatus(STATUS_KEY, `round ${session.snapshot.round}: coder`);
  });

  pi.on("agent_before_settle", async (event, ctx) => {
    const current = session.snapshot;
    if (!current || current.state !== "running") return;
    // An aborted run is classified in `agent_settled`, which is also reached when this boundary is skipped.
    if (event.outcome === "aborted") return;
    // Held until the coder's scouts reported: their reports carry the run on, the round's steps wait for its next end.
    if (event.outcome !== "error" && commitAsk === undefined) {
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
    if (event.outcome === "error") {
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
  });

  pi.on("agent_settled", async (event, ctx) => {
    const current = session.snapshot;
    if (!current) return;
    const ops = deps(ctx);
    const ended = roundEnd === current.state ? roundEnd : undefined;
    roundEnd = undefined;
    // `running`: no step ended the run. `merging`: the round passed and its merge is due. An aborted run keeps neither,
    // and no approve or wave review either: the abort may have come while the round's steps ran, which they cannot see.
    const open = current.state === "running" || ended === "merging" || ((ended === "waiting_approve" || ended === "reviewing") && event.aborted);
    if (open && session.runner.cancelled) endState(ops, current, "cancelled", "cancelled");
    else if (open && event.aborted) endState(ops, current, "blocked", "stopped");
    else if (ended === "merging") {
      // Not awaited: Pi holds back every prompt until this handler returns, `/factory cancel` too.
      void finishMerge(ops, current).catch(() => undefined);
      return;
    } else if (current.state === "running") endState(ops, current, "blocked", "interrupted");
    ctx.ui.setStatus(STATUS_KEY, undefined);
    session.runner.reset();
  });
}
