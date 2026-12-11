/**
 * What is read of a task's Pi session from outside it: its session file's entries (factory states, the task's main
 * branch) and its inbox, the file of messages a runner (`runner.ts`) sends to Pi as follow-ups.
 * - An inbox line is `{"text": ...}\n`; `<inbox>.read` holds how many bytes were sent, written atomically before the
 *   send, so no line goes out twice
 * - A withdrawn line is blanked in place: the offsets of the lines around it hold
 */
import { open, readFile } from "node:fs/promises";
import { sessionFile } from "../agents/agent-runs.ts";
import { rebuild, type StateData } from "./state.ts";
import { ifMissing, isRecord, jsonLines, writeAtomic } from "../base/util.ts";

/** Set to `1` in the environment of the Pi a runner starts: that Pi holds a task's session (`tool.ts` reads it). */
export const TASK_SESSION_ENV = "FACTORY_TASK_SESSION";

/**
 * The entries of the session file at `path` (none: none), only the `custom` ones of `customType` when given. A torn line
 * is skipped. With `customType` a line is parsed only if it holds the type's name: most of a session is tool output, and
 * every state read would parse all of it.
 */
export async function sessionEntries(path: string | null, customType?: string): Promise<Record<string, unknown>[]> {
  const text = path === null ? "" : await ifMissing(readFile(path, "utf8"), "");
  if (customType === undefined) return jsonLines(text);
  const lines = text.split("\n").filter((line) => line.includes(`"${customType}"`));
  return jsonLines(lines.join("\n")).filter((entry) => entry.type === "custom" && entry.customType === customType);
}

/** The `factory-state` entries of the session file so far: how many, and the data of the last one. */
export async function readFactoryStates(sessionDir: string, sessionId: string): Promise<{ count: number; last: StateData | undefined }> {
  const states = await sessionEntries(await sessionFile({ dir: sessionDir, id: sessionId }), "factory-state");
  return { count: states.length, last: states.at(-1)?.data as StateData | undefined };
}

/** The branch the task merges into (`Task.mainBranch`), `undefined` before its `factory-task` entry is written. */
export async function taskMainBranch(sessionDir: string, sessionId: string): Promise<string | undefined> {
  return rebuild(await sessionEntries(await sessionFile({ dir: sessionDir, id: sessionId }), "factory-task"))?.task.mainBranch;
}

/** The data of the last `factory-state` entry of the session file, `undefined` before the first. */
export async function lastFactoryState(sessionDir: string, sessionId: string): Promise<StateData | undefined> {
  return (await readFactoryStates(sessionDir, sessionId)).last;
}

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
export async function writeInboxOffset(inboxPath: string, offset: number): Promise<void> {
  await writeAtomic(inboxReadPath(inboxPath), `${offset}\n`);
}

/** The complete lines of the inbox after `offset` (a line still being written stays), and the offset after them. */
export async function unreadInboxLines(inboxPath: string, offset: number): Promise<{ texts: string[]; next: number }> {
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
