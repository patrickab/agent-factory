/**
 * A wave's orchestrator session as a look reads it (`readWaveOrchestrator`): its turns with their calls, answers and
 * usage, the running turn's subject and the coders' questions its turns answered.
 * - The running turn is the latest `orchestrator_launch`'s while `ORCHESTRATOR_TURN_LOCK` is held, also before its
 *   prompt reaches the session file
 * - Its entries come from `agentSessionEntries`: a Pi session's file or a thread's transcript alike
 * - Read by the wave's look (`wave-views.ts`), the orchestrator views of `waves.list` and the plan report
 */
import type { AgentLaunch, OrchestratorView, Usage, WaveDeclaration } from "../answers.ts";
import { join } from "node:path";
import { ORCHESTRATOR_TURN_LOCK, orchestratorHome } from "./orchestrator.ts";
import { agentSessionEntries } from "../agents/thread-transcript.ts";
import { sessionSummary, type SessionSummary } from "../task/task-views.ts";
import { messageText } from "../task/state.ts";
import { addUsage, isRecord } from "../base/util.ts";
import { lockHeld } from "../base/lock.ts";
import { agentSessions, type AgentRecord } from "../agents/agent-runs.ts";
import { callUsage } from "../agents/metrics.ts";
import { orchestratorTurnAt, type OrchestratorTurn, type WaveEvent } from "./wave-record.ts";

type OrchestratorCall = SessionTurn["calls"][number];

/** An orchestrator's `factory` call adding tasks to its wave (`waves.add`). */
export const isWavesAddCall = (call: OrchestratorCall): boolean => call.name === "factory" && call.arguments.action === "waves.add" && Array.isArray(call.arguments.tasks);

/** One turn of the orchestrator's session: its tool calls, its last answer, its usage, when it began and last wrote. */
type SessionTurn = { calls: { name: string; arguments: Record<string, unknown> }[]; answer: string; usage: Usage | null; began: string; last: string };

function orchestratorTurns(entries: Record<string, unknown>[]): SessionTurn[] {
  const turns: SessionTurn[] = [];
  for (const entry of entries) {
    const message = entry.type === "message" && isRecord(entry.message) ? entry.message : null;
    const at = String(entry.timestamp);
    if (message?.role === "user") turns.push({ calls: [], answer: "", usage: null, began: at, last: at });
    const turn = turns.at(-1);
    if (turn === undefined) continue;
    turn.usage = addUsage(turn.usage, callUsage(entry));
    if (message?.role !== "assistant") continue;
    turn.last = at;
    const text = messageText(message).trim();
    if (text !== "") turn.answer = text;
    const parts = Array.isArray(message.content) ? message.content : [];
    for (const part of parts) if (isRecord(part) && part.type === "toolCall") turn.calls.push({ name: String(part.name), arguments: isRecord(part.arguments) ? part.arguments : {} });
  }
  return turns;
}

/** A coder's question the orchestrator was asked, with its answer: the last message of the session turn its launch started. */
type OrchestratorQuestion = OrchestratorView["questions"][number];

/**
 * A wave's orchestrator session as read once per look: its turns, its summary, its running turn's subject, the questions its
 * turns answered, its last recorded launch. Subjects come from the turns recorded by the wave's launches.
 */
export type WaveOrchestrator = { turns: SessionTurn[]; summary: SessionSummary; subject: OrchestratorTurn | null; questions: OrchestratorQuestion[]; agent: AgentLaunch | null };

/** The orchestrator of `wave`, null before its first turn; `events`: the wave's log, `waveRecords`: its agent records. */
export async function readWaveOrchestrator(wave: WaveDeclaration, events: WaveEvent[], waveRecords: readonly AgentRecord[]): Promise<WaveOrchestrator | null> {
  const session = agentSessions(waveRecords, `orchestrator:${wave.id}`).at(-1);
  const entries = session === undefined ? [] : await agentSessionEntries(session);
  if (session === undefined || entries.length === 0) return null;
  const { dir } = orchestratorHome(wave.id);
  const turns = orchestratorTurns(entries);
  const launch = events.findLast((event) => event.kind === "orchestrator_launch");
  const isTurnRunning = await lockHeld(join(dir, ORCHESTRATOR_TURN_LOCK));
  // The running turn is the latest launch's, also before its prompt reaches the session file.
  const subject = isTurnRunning ? (launch?.turn ?? null) : null;
  const questions = turns.flatMap((turn) => {
    const asked = orchestratorTurnAt(events, turn.began);
    return asked !== null && typeof asked === "object" ? [{ task: asked.task, question: asked.question, answer: turn.answer }] : [];
  });
  return { turns, summary: await sessionSummary(session), subject, questions, agent: launch?.agent ?? null };
}

export function turnsTime(turns: SessionTurn[]): number {
  return turns.reduce((total, turn) => total + Date.parse(turn.last) - Date.parse(turn.began), 0);
}
