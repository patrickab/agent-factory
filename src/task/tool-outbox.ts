/**
 * A thread coder's tool outbox: what its tools (`pi/agent-tools.ts`, in the tool server's process) hand to the task
 * runner, which alone writes the task log. The runner drains it at each run end and records every line.
 * - File `<dir>/<id>.outbox.jsonl` beside the task log, one append per line, so writers never tear a line
 * - A drain answers the complete lines after `<outbox>.read` (bytes drained, the inbox's sidecar of
 *   `session-inbox.ts`) and moves it past them: each line is answered once; a line still being written waits
 */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { DecisionAsk } from "../answers.ts";
import type { AgentSession } from "../agents/agent-contexts.ts";
import { readInboxOffset, writeInboxOffset } from "./session-inbox.ts";
import type { EntryData } from "./state.ts";
import { ifMissing, jsonLines } from "../base/util.ts";

/** `question`: the rendered text, as Pi's `factory_ask_supervisor` records it; `ask`: the structured ask, if any. */
export type OutboxLine = { kind: "ask"; question: string; ask: DecisionAsk | null } | { kind: "note"; note: EntryData["factory-note"] };

const outboxPath = (session: AgentSession): string => join(session.dir, `${session.id}.outbox.jsonl`);

export async function appendOutbox(session: AgentSession, line: OutboxLine): Promise<void> {
  await mkdir(session.dir, { recursive: true });
  await appendFile(outboxPath(session), `${JSON.stringify(line)}\n`);
}

/** The lines appended since the last drain, oldest first; each line is answered once. */
export async function drainOutbox(session: AgentSession): Promise<OutboxLine[]> {
  const path = outboxPath(session);
  const bytes = await ifMissing(readFile(path), null);
  if (bytes === null) return [];
  const drained = await readInboxOffset(path);
  const completeEnd = bytes.lastIndexOf(0x0a) + 1;
  if (completeEnd <= drained) return [];
  await writeInboxOffset(path, completeEnd);
  return jsonLines<OutboxLine>(bytes.subarray(drained, completeEnd).toString("utf8"));
}
