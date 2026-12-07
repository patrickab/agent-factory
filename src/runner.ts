/**
 * The detached process that runs a task's Pi session for one message in a pi-slot, then releases the slot:
 * `bun runner.ts <taskId> <sessionDir> <sessionId> <inboxPath> <role> <message>`.
 * - Holds the slot's lease (`acquireSlot`, queued at the cap) and runs the agent in the slot's warm pi (`startAgent`)
 * - Closes the run once it is idle, no inbox line is unsent and the task rests after it left its rest (a command or
 *   message starts at rest). A `/` command or message the factory plugin did not handle is refused
 * - Commits the task's work on its branch (`commitRestingWork`) before it releases the lease
 * - Inbox lines go to Pi as follow-ups; how far it was sent is stored before the send, so no line goes out twice. A line
 *   that came after the run closed is the sender's to deliver (`messageTask`)
 * - Imports node built-ins, flat `src/` modules and packages from the checkout's `node_modules`
 */
import { TASK_ROLES, type TaskRole } from "./task-shape.ts";
import { open, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { contractCheck } from "./contracts.ts";
import { compose, recordContext, type ContextRole } from "./context-launcher.ts";
import { acquireSlot, lookPiSlots, type PiSlot } from "./pi-slots.ts";
import { startAgent, type AgentRun, type Assignment, type PiEvent } from "./pi-slot-host.ts";
import { moveSession } from "./session-move.ts";
import { readTask } from "./tasks.ts";
import { rebuild, isResting, type StartPayload, type StateData } from "./state.ts";
import { unlockFile } from "./lock.ts";
import { commitRestingWork } from "./merge.ts";
import { runCommand } from "./run.ts";
import { cacheHitRate, errorText, FactoryError, ifMissing, isRecord, jsonLines, piUsage, writeAtomic } from "./util.ts";
import { pokeWave, TASK_WAVE_ENV } from "./wave-poke.ts";
import { readWave, waveFinal } from "./waves.ts";

const DIALOG_METHODS = new Set(["select", "confirm", "input", "editor"]);
const CHECK_INTERVAL_MS = 2000;
const INBOX_POLL_MS = 250;
/** Set to `1` in the environment of the Pi a runner starts: that Pi holds a task's session (`tool.ts` reads it). */
export const TASK_SESSION_ENV = "FACTORY_TASK_SESSION";

/** The session file Pi writes for `sessionId` in `sessionDir` (`<timestamp>_<sessionId>.jsonl`), if it exists yet. */
export async function sessionFilePath(sessionDir: string, sessionId: string): Promise<string | undefined> {
  const name = (await ifMissing(readdir(sessionDir), [])).find((file) => file.endsWith(".jsonl") && file.includes(sessionId));
  return name === undefined ? undefined : join(sessionDir, name);
}

/**
 * The entries of the session file at `path` (none: none), only the `custom` ones of `customType` when given. A torn line
 * is skipped. With `customType` a line is parsed only if it holds the type's name: most of a session is tool output, and
 * every state read would parse all of it.
 */
export async function sessionEntries(path: string | undefined, customType?: string): Promise<Record<string, unknown>[]> {
  const text = path === undefined ? "" : await ifMissing(readFile(path, "utf8"), "");
  if (customType === undefined) return jsonLines(text);
  const lines = text.split("\n").filter((line) => line.includes(`"${customType}"`));
  return jsonLines(lines.join("\n")).filter((entry) => entry.type === "custom" && entry.customType === customType);
}

/** The `factory-state` entries of the session file so far: how many, and the data of the last one. */
export async function readFactoryStates(sessionDir: string, sessionId: string): Promise<{ count: number; last: StateData | undefined }> {
  const states = await sessionEntries(await sessionFilePath(sessionDir, sessionId), "factory-state");
  return { count: states.length, last: states.at(-1)?.data as StateData | undefined };
}

/** The branch the task merges into (`Task.mainBranch`), `undefined` before its `factory-task` entry is written. */
export async function taskMainBranch(sessionDir: string, sessionId: string): Promise<string | undefined> {
  return rebuild(await sessionEntries(await sessionFilePath(sessionDir, sessionId), "factory-task"))?.task.mainBranch;
}

/** Commits the task's work in `worktree` on its branch, whatever state its pi left it in; a failure is only logged. */
async function commitTaskWork(worktree: string, sessionDir: string, sessionId: string): Promise<void> {
  try {
    const task = rebuild(await sessionEntries(await sessionFilePath(sessionDir, sessionId), "factory-task"))?.task;
    if (task === undefined) return;
    const reason = await commitRestingWork(runCommand, worktree, task);
    if (reason !== null) console.error(`runner: the task's work stays uncommitted: ${reason}`);
  } catch (error) {
    console.error(`runner: committing the task's work: ${errorText(error)}`);
  }
}

/** What a coder launch reads of a task. */
type TaskLaunch = Partial<Pick<StartPayload, "settings" | "agents">>;

/** The task's settings and agents: the `/factory start` payload's in `message`, else the recorded `factory-task` entry's; undefined before either. */
export async function taskLaunch(sessionDir: string, sessionId: string, message: string): Promise<TaskLaunch | undefined> {
  const text = message.trimStart();
  if (text.startsWith(START_PREFIX)) return JSON.parse(text.slice(START_PREFIX.length)) as TaskLaunch;
  return rebuild(await sessionEntries(await sessionFilePath(sessionDir, sessionId), "factory-task"))?.task;
}

/** The data of the last `factory-state` entry of the session file, `undefined` before the first. */
export async function lastFactoryState(sessionDir: string, sessionId: string): Promise<StateData | undefined> {
  return (await readFactoryStates(sessionDir, sessionId)).last;
}

/** The commands that start from a resting state and must leave it before the runner may end. */
const LEAVES_REST = /^\/factory\s+(approve|retry|reviewed)(\s|$)/;

/** The sidecar of an inbox that holds how many of its bytes have been sent to Pi (`<inbox>.read`). */
export function inboxReadPath(inboxPath: string): string {
  return `${inboxPath}.read`;
}

export async function readInboxOffset(inboxPath: string): Promise<number> {
  const text = await readFile(inboxReadPath(inboxPath), "utf8").catch(() => "0");
  const offset = Number(text.trim());
  return Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
}

/** Atomic: a reader never sees a torn offset. */
async function writeInboxOffset(inboxPath: string, offset: number): Promise<void> {
  await writeAtomic(inboxReadPath(inboxPath), `${offset}\n`);
}

/** The complete lines of the inbox after `offset` (a line still being written stays), and the offset after them. */
async function unreadInboxLines(inboxPath: string, offset: number): Promise<{ texts: string[]; next: number }> {
  const bytes = await ifMissing(readFile(inboxPath), null);
  if (bytes === null) return { texts: [], next: offset };
  const end = bytes.lastIndexOf(0x0a) + 1;
  if (end <= offset) return { texts: [], next: offset };
  const texts: string[] = [];
  for (const line of bytes.subarray(offset, end).toString("utf8").split("\n")) {
    const text = inboxLineText(line);
    if (text !== undefined) texts.push(text);
  }
  return { texts, next: end };
}

/** The message of an inbox line; a line that is no `{"text": ...}` is reported and has none. */
function inboxLineText(line: string): string | undefined {
  if (line.trim() === "") return undefined;
  try {
    const entry: unknown = JSON.parse(line);
    if (isRecord(entry) && typeof entry.text === "string") return entry.text;
  } catch {
    // reported below
  }
  console.error(`runner: an inbox line that is no {"text": ...}: ${line.slice(0, 200)}`);
  return undefined;
}

const START_PREFIX = "/factory start ";

/** The follow-ups of the task's changed contracts (`contractCheck`), null when none; a failed look is logged and says none. */
async function contractNotes(sessionId: string): Promise<string | null> {
  try {
    return await contractCheck(sessionId);
  } catch (error) {
    console.error(`runner: looking at the task's contracts: ${errorText(error)}`);
    return null;
  }
}

/** The pi-slot of the task's last run: the one whose dir is the session header's cwd; undefined without either. */
async function lastSlotId(sessionFile: string | undefined): Promise<string | undefined> {
  if (sessionFile === undefined) return undefined;
  const header = JSON.parse((await readFile(sessionFile, "utf8")).split("\n", 1)[0]) as { cwd: string };
  return (await lookPiSlots()).slots.find(({ slot }) => slot.dir === header.cwd)?.slot.id;
}

/**
 * Runs the message to the task's rest in a pi-slot, sending the lines of `inboxPath` meanwhile, and resolves with the
 * runner's exit code. The slot's lease is released only after the task's work is committed on its branch.
 */
export async function runTaskCommand(taskId: string, sessionDir: string, sessionId: string, inboxPath: string, role: TaskRole, command: string): Promise<number> {
  const record = await readTask(taskId);
  let isStopping = false;
  let run: AgentRun | undefined;
  let endRun = () => {};
  const stop = (signal: NodeJS.Signals) => {
    console.error(`runner: ${signal}, stopping the agent`);
    isStopping = true;
    run?.abort();
    endRun();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  try {
    const sessionFile = await sessionFilePath(sessionDir, sessionId);
    const prefer = await lastSlotId(sessionFile);
    const lease = await acquireSlot({ repo: record.repo, checkout: { branch: record.branch }, owner: { kind: "task", id: taskId }, prefer, stop: () => isStopping });
    if (lease === null) return 0;
    try {
      if (sessionFile !== undefined) await moveSession(sessionFile, lease.slot.dir);
      return await runInSlot(lease.slot);
    } finally {
      await commitTaskWork(lease.slot.dir, sessionDir, sessionId);
      await lease.release();
    }
  } finally {
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
  }

  /** The command's run in the slot's warm pi, until the task rests after it left its rest; the run is closed after. */
  async function runInSlot(slot: PiSlot): Promise<number> {
    const startCount = (await readFactoryStates(sessionDir, sessionId)).count;
    /** Not a command: a message for the coder, which the factory plugin opens a run for (a `factory-state` entry). */
    const plain = !command.trimStart().startsWith("/");
    // Before a coder turn this runner starts: a changed contract goes with its message (an answer included).
    const startNotes = plain ? await contractNotes(sessionId) : null;
    const message = startNotes === null ? command : `${command}\n\n${startNotes}`;
    const mustLeave = plain || LEAVES_REST.test(message.trim());
    let inboxOffset = await readInboxOffset(inboxPath);
    const launch = await taskLaunch(sessionDir, sessionId, message);
    const coder = launch?.agents?.coder;
    if (coder === undefined) throw new FactoryError("failed", `task ${taskId} has no recorded coder model: its start never ran`);
    const contextRole: ContextRole = launch?.settings?.lane === "fast" ? `fast-${role}` : role;
    const composed = await compose(contextRole, { root: slot.dir });
    const contextSession = { dir: sessionDir, id: sessionId };
    // One launch per task session: only its start run records; the plugin appends the role section and first message.
    const isStartRun = startCount === 0;
    const assignment: Assignment = {
      role: contextRole,
      agent: coder,
      systemPrompt: composed.system,
      session: { dir: sessionDir, id: sessionId },
      values: { [TASK_SESSION_ENV]: "1" },
      message,
    };
    if (isStopping) return 0;
    if (isStartRun) {
      const systemParts = composed.parts.filter((part) => part.stable);
      await recordContext(contextSession, { type: "launch", at: new Date().toISOString(), role: contextRole, parts: systemParts });
    }
    let firstAnswerRecord: Promise<void> | undefined;
    let agent: AgentRun;
    try {
      agent = await startAgent({ slot, release: async () => {} }, assignment);
    } catch (error) {
      console.error(`runner: the agent did not start: ${errorText(error)}`);
      return 1;
    }
    run = agent;
    let answered = false;
    let refused = false;
    let isLost = false;
    /** The factory command reported an error before Pi answered: it changed nothing and starts no run. */
    let commandFailed = false;
    /** A plain message Pi started or queued a run for: the factory plugin must write a `factory-state` entry for it. */
    let plainRun = false;
    let runActive = false;
    /** How many `agent_start` events came so far. */
    let runsStarted = 0;
    /** Every prompt sent was answered, no agent run is active and nothing is queued (`AgentRun.idle`). */
    let isIdle = false;
    let isFinished = false;
    let checking = false;
    let recheck = false;
    let markFinished!: () => void;
    const finished = new Promise<void>((resolve) => (markFinished = resolve));
    const finish = () => {
      isFinished = true;
      markFinished();
    };
    endRun = finish;
    if (isStopping) finish();

    const watchIdle = () => {
      void agent.idle().then((end) => {
        if (end.kind === "lost") {
          isLost = true;
          console.error(`runner: the agent's pi is gone: ${end.error}`);
          return finish();
        }
        isIdle = true;
        void check();
      });
    };
    const refuse = (why: string) => {
      refused = true;
      console.error(`runner: ${why}`);
      agent.abort();
      finish();
    };
    const sendPrompt = (text: string) => {
      if (isFinished) return;
      isIdle = false;
      agent.message(text);
      watchIdle();
    };
    /**
     * Inbox lines go to Pi while the task's run is active and running, or while no run is active and the task rests
     * after this runner's command left its rest; never while it merges (the plugin would drop them).
     */
    const sendInbox = async (state: StateData | undefined, left: boolean): Promise<boolean> => {
      if (state === undefined || state.state === "merging") return false;
      const open = runActive ? state.state === "running" : isResting(state.state) && left && !commandFailed;
      if (!open) return false;
      const { texts, next } = await unreadInboxLines(inboxPath, inboxOffset);
      if (next === inboxOffset) return false;
      // The offset is stored before the lines go out: a line is never sent twice, by this runner or the next.
      await writeInboxOffset(inboxPath, next);
      inboxOffset = next;
      if (texts.length > 0) {
        const notes = await contractNotes(sessionId);
        if (notes !== null) texts[texts.length - 1] = `${texts.at(-1)}\n\n${notes}`;
      }
      for (const text of texts) sendPrompt(text);
      return texts.length > 0;
    };
    const inboxUnread = async (): Promise<boolean> => (await unreadInboxLines(inboxPath, inboxOffset)).next > inboxOffset;
    /** A coder run began (the plugin's next round, a retry): a changed contract goes to it as a follow-up. */
    const contractFollowUp = async () => {
      if ((await lastFactoryState(sessionDir, sessionId).catch(() => undefined))?.state !== "running" || isFinished) return;
      const notes = await contractNotes(sessionId);
      if (notes !== null) sendPrompt(notes);
    };
    /** One look at the session state and the inbox: sends unread lines, refuses or ends when it is time. */
    const checkOnce = async () => {
      const { count, last } = await readFactoryStates(sessionDir, sessionId);
      if (isFinished) return;
      const left = !mustLeave || count > startCount;
      if (await sendInbox(last, left)) return;
      if (!isIdle) return;
      if (plainRun && runsStarted > 0 && count === startCount) {
        return refuse("pi ran the message without the factory plugin (no factory-state entry): is the agent-factory Pi package installed (`pi install <path of the agent-factory clone>`)?");
      }
      // A line that came in and cannot go out yet keeps the run open; one that comes after the end goes with the next runner.
      if (await inboxUnread()) return;
      if (commandFailed) return finish();
      const resting = last !== undefined && isResting(last.state);
      if (resting && left) finish();
    };
    const check = async () => {
      if (!answered || isFinished) return;
      if (checking) {
        recheck = true;
        return;
      }
      checking = true;
      try {
        do {
          recheck = false;
          await checkOnce();
        } while (recheck && !isFinished);
      } catch (error) {
        console.error(`runner: reading the session state or the inbox: ${errorText(error)}`);
      } finally {
        checking = false;
      }
    };
    /** The first response answers the assignment's message; later ones a follow-up. */
    const onResponse = (event: PiEvent) => {
      const disposition = isRecord(event.data) ? event.data.disposition : undefined;
      if (answered) {
        if (event.success !== true) console.error(`runner: pi refused an inbox message: ${String(event.error)}`);
        return;
      }
      answered = true;
      if (event.success !== true) {
        refused = true;
        console.error(`runner: pi refused the prompt: ${String(event.error)}`);
        finish();
      } else if (plain && (disposition === "started" || disposition === "queued")) {
        plainRun = true;
      } else if (disposition !== "handled") {
        refuse(`pi did not run the prompt as a command (disposition ${String(disposition)}): is the agent-factory Pi package installed (\`pi install <path of the agent-factory clone>\`)?`);
      }
    };
    const onEvent = (event: PiEvent) => {
      const isFirstAnswer = isStartRun && firstAnswerRecord === undefined && event.type === "message_end" && isRecord(event.message) && event.message.role === "assistant";
      if (isFirstAnswer) {
        const cacheShare = cacheHitRate(piUsage((event.message as { usage?: unknown }).usage));
        firstAnswerRecord = recordContext(contextSession, { type: "first_answer", cacheShare });
      }
      if (event.type === "response") {
        onResponse(event);
      } else if (event.type === "agent_start") {
        runActive = true;
        runsStarted += 1;
        void contractFollowUp();
      } else if (event.type === "agent_settled") {
        runActive = false;
      } else if (event.type === "extension_ui_request" && typeof event.method === "string" && DIALOG_METHODS.has(event.method)) {
        agent.reply({ type: "extension_ui_response", id: event.id, cancelled: true });
      } else if (!answered && event.type === "extension_ui_request" && event.method === "notify" && event.notifyType === "error") {
        const text = String(event.message);
        console.error(`runner: ${text}`);
        if (text.startsWith("factory: ")) commandFailed = true;
      }
      void check();
    };
    const readEvents = (async () => {
      for await (const event of agent.events()) onEvent(event);
      if (!isFinished) {
        isLost = true;
        finish();
      }
    })();

    const tick = setInterval(() => void check(), CHECK_INTERVAL_MS);
    let inboxSize = -1;
    const inboxWatch = setInterval(() => {
      void stat(inboxPath).then(
        (stats) => {
          if (stats.size === inboxSize) return;
          inboxSize = stats.size;
          if (stats.size > inboxOffset) void check();
        },
        () => undefined,
      );
    }, INBOX_POLL_MS);
    watchIdle();
    await finished;
    // A signal from now on has no work to abort, and the host may be gone.
    run = undefined;
    clearInterval(tick);
    clearInterval(inboxWatch);
    await agent.close();
    await readEvents;
    await firstAnswerRecord;
    if (!answered) {
      console.error("runner: the agent ended before pi answered the prompt");
      return 1;
    }
    return refused || isLost ? 1 : 0;
  }
}

/**
 * The first unsent message of the inbox, marked sent (`<inbox>.read` moved past it), for the next runner's prompt;
 * undefined when every line was sent. A broken line before it is passed over.
 */
export async function takeInboxLine(inboxPath: string): Promise<string | undefined> {
  const bytes = await ifMissing(readFile(inboxPath), null);
  if (bytes === null) return undefined;
  for (let start = await readInboxOffset(inboxPath); ; ) {
    const end = bytes.indexOf(0x0a, start) + 1;
    if (end === 0) return undefined;
    const text = inboxLineText(bytes.subarray(start, end).toString("utf8"));
    start = end;
    if (text === undefined) continue;
    await writeInboxOffset(inboxPath, end);
    return text;
  }
}

/**
 * Takes back the caller's own `line` (as appended, newline included) while it is unsent: blanked in place, so the
 * offsets of the lines around it hold and every reader passes over it. An earlier sender's unsent line stays.
 */
export async function withdrawInboxLine(inboxPath: string, line: string): Promise<void> {
  const bytes = await ifMissing(readFile(inboxPath), null);
  const at = bytes?.lastIndexOf(line) ?? -1;
  if (at < (await readInboxOffset(inboxPath))) return;
  const handle = await open(inboxPath, "r+");
  try {
    await handle.write(" ".repeat(Buffer.byteLength(line) - 1), at);
  } finally {
    await handle.close();
  }
}

/**
 * Pokes the task's wave (`FACTORY_TASK_WAVE`) when the task rests. A merged or cancelled wave is not poked: a runner
 * started for it does nothing, and the task runners `waves.cancel` stops would start one after it stopped the wave's.
 */
async function pokeTaskWave(sessionDir: string, sessionId: string): Promise<void> {
  const wave = process.env[TASK_WAVE_ENV];
  if (wave === undefined || wave === "") return;
  const state = await lastFactoryState(sessionDir, sessionId);
  if (state === undefined || !isResting(state.state)) return;
  if (waveFinal((await readWave(wave)).fold.stage)) return;
  await pokeWave(wave);
}

if (import.meta.main) {
  const [taskId, sessionDir, sessionId, inboxPath, role, message] = process.argv.slice(2);
  if (!taskId || !sessionDir || !sessionId || !inboxPath || !TASK_ROLES.includes(role as TaskRole) || message === undefined) {
    console.error(`usage: bun runner.ts <taskId> <sessionDir> <sessionId> <inboxPath> <${TASK_ROLES.join("|")}> <message>`);
    process.exit(2);
  }
  runTaskCommand(taskId, sessionDir, sessionId, inboxPath, role as TaskRole, message)
    .catch((error: unknown) => {
      console.error(`runner: ${errorText(error)}`);
      return 1;
    })
    .then(async (code) => {
      await pokeTaskWave(sessionDir, sessionId).catch((error: unknown) => console.error(`runner: poking the task's wave: ${errorText(error)}`));
      // The task lock handed to this runner, unless it names another holder by now.
      const lock = process.env.FACTORY_TASK_LOCK;
      if (lock) await unlockFile(lock).catch((error: unknown) => console.error(`runner: releasing the task lock: ${errorText(error)}`));
      process.exit(code);
    });
}
