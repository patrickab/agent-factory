/**
 * A t3 thread's transcript in Pi's shapes, so every reader of Pi messages, entries and usage reads a thread as a Pi
 * session (contract thread-live-events). Nothing of a thread is copied: its data is read through harness-bridge's
 * `Engine` on demand; no t3 type.
 * - `agentSessionEntries` is the one reader of a session's entries: its file's entries (a Pi session's whole file, a
 *   thread coder's task log of factory entries) merged in time order with every thread of the session
 *   (`sessionThreads`) mapped to Pi message entries. Without an engine, or a thread the engine lost, the file's only
 * - `piMessages` maps one turn's items: user, assistant text, tool call (the factory tool server's `mcp__` prefix
 *   stripped, as Pi names its tools), tool result; reasoning and native items are dropped; a failed turn ends with an
 *   assistant error, so `rateLimitError` (`role-child.ts`) reads it as on Pi
 * - Usage: a turn's known usage goes on its first assistant message only, so sums (`metrics.ts`) count each turn once;
 *   unknown usage (a running turn, a failed one, none reported) is left off, never invented as zero
 * - A thread whose engine session runs has its last turn open: its result is not awaited, so a view never blocks
 */
import { EngineError, type Engine, type Json, type SessionId, type TranscriptItem, type TurnResult, type TurnUsage } from "harness-bridge";
import type { PiEvent } from "../pool/pi-slot-host.ts";
import { connectEngine } from "../base/engine.ts";
import { readJsonl } from "../base/util.ts";
import type { AgentSession } from "./agent-contexts.ts";
import { sessionFile, sessionThreads } from "./agent-runs.ts";
import { TOOL_SERVER_NAME } from "./tool-server.ts";

/** How a thread's harness names a tool of the factory's tool server; events carry the bare name, as on Pi. */
const SERVER_TOOL_PREFIX = `mcp__${TOOL_SERVER_NAME}__`;

type Entry = Record<string, unknown>;

/** Every item of the thread's transcript, oldest first, over all its pages. */
export async function transcriptItems(engine: Engine, thread: SessionId): Promise<TranscriptItem[]> {
  const items: TranscriptItem[] = [];
  let page = await engine.transcript(thread);
  items.push(...page.items);
  while (page.nextCursor !== null) {
    page = await engine.transcript(thread, { cursor: page.nextCursor });
    items.push(...page.items);
  }
  return items;
}

export type PiMessage = Record<string, unknown> & { role: string };

function piMessageUsage(usage: TurnUsage) {
  const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, costUsd } = usage;
  const totalTokens = inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;
  return { input: inputTokens, output: outputTokens, cacheRead: cacheReadTokens, cacheWrite: cacheWriteTokens, totalTokens, cost: { total: costUsd ?? 0 } };
}

/**
 * A turn's transcript items as Pi messages: a user message, one assistant message per text or tool call, one tool
 * result per result, and for a failed turn an assistant error at its last item's time. `result`: null for a turn still
 * running.
 */
export function piMessages(items: readonly TranscriptItem[], result: TurnResult | null, model: string): PiMessage[] {
  const slash = model.indexOf("/");
  const assistant = (content: Json[], stopReason: string, timestamp: number): PiMessage => ({ role: "assistant", content, provider: model.slice(0, slash), model: model.slice(slash + 1), stopReason, timestamp });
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
  if (result?.status === "failed") {
    const lastAt = items.length === 0 ? Date.now() : Date.parse(items[items.length - 1].at);
    messages.push({ ...assistant([], "error", lastAt), errorMessage: result.message });
  }
  const firstAnswer = messages.find((message) => message.role === "assistant");
  if (firstAnswer !== undefined && result?.status === "completed" && result.usage !== null) firstAnswer.usage = piMessageUsage(result.usage);
  return messages;
}

/** Pi's events of `messages`: each one's `message_end`, a tool result's `tool_execution_end` before it. */
export function piEvents(messages: readonly PiMessage[]): PiEvent[] {
  return messages.flatMap((message): PiEvent[] => {
    const end = { type: "message_end", message };
    if (message.role !== "toolResult") return [end];
    const { toolCallId, toolName, isError, content } = message;
    return [{ type: "tool_execution_end", toolCallId, toolName, isError, result: { content } }, end];
  });
}

/**
 * The session's entries in Pi's shapes: its file's entries merged in time order with its threads' transcripts as
 * message entries. A file entry keeps its place before a thread message of the same time.
 */
export async function agentSessionEntries(session: AgentSession): Promise<Entry[]> {
  const path = await sessionFile(session);
  const fileEntries = path === null ? [] : await readJsonl<Entry>(path);
  const threads = await sessionThreads(session);
  if (threads.length === 0) return fileEntries;
  // A view has no log of its own; the engine's absence is logged by the runs that need it.
  const engine = await connectEngine(() => {});
  if (engine === null) return fileEntries;
  const threadEntries = (await Promise.all(threads.map((thread) => threadEntriesOf(engine, thread)))).flat();
  const timeOf = (entry: Entry) => Date.parse(String(entry.timestamp));
  return [...fileEntries, ...threadEntries].sort((a, b) => timeOf(a) - timeOf(b));
}

/** The thread's transcript as Pi message entries, oldest first; none when the engine lost the thread. */
async function threadEntriesOf(engine: Engine, thread: SessionId): Promise<Entry[]> {
  try {
    const summary = await engine.getSession(thread);
    const turns = Map.groupBy(await transcriptItems(engine, thread), (item) => item.turn);
    const lastTurn = [...turns.keys()].at(-1);
    const messages: PiMessage[] = [];
    for (const [turn, items] of turns) {
      const isOpen = turn === lastTurn && summary.status === "running";
      messages.push(...piMessages(items, isOpen ? null : await engine.awaitTurn(turn), summary.model));
    }
    return messages.map((message, index) => ({ type: "message", id: `${thread}:${index}`, timestamp: new Date(message.timestamp as number).toISOString(), message }));
  } catch (error) {
    if (error instanceof EngineError && error.code === "not_found") return [];
    throw error;
  }
}
