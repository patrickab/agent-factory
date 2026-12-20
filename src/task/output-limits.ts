/**
 * Output limits of a task's agent (coder, documenter), counted over its Pi session branch, without Pi or I/O.
 * - Tokens are the `usage.output` of assistant messages (thinking included); a span counts those after the last entry
 *   that opens it, so a runner restart inside a round loses nothing
 * - Round span: opened by a `factory-round` entry. Report span: also by a file change or a report call; the call's own
 *   message is not counted
 * - Each telling is a `custom_message` entry of its own type: told once per span, a new span may be told again
 * - The stop told in the current round means: no more tool calls, the round ends blocked with `OUTPUT_LIMIT_REASON`
 *   (`pi/task-session.ts` acts on it); `outputSpan` also serves the orchestrator's notice with its own span and type
 * - A thread coder (`thread-task.ts`) has only the stop: `isStopDue` adds its active run's output, which no entry holds yet
 */
import type { Settings } from "../answers.ts";
import { isRecord } from "../base/util.ts";
import { FILE_CHANGE_TOOLS } from "../agents/session-figures.ts";

/** The reason a task rests `blocked` with after its stop. */
export const OUTPUT_LIMIT_REASON = "output limit";
/** Why a tool call after the stop is refused. */
export const OUTPUT_STOP_REFUSAL = "the round reached its output limit: write your handoff as text, no tool call";
export const OUTPUT_REPORT_TYPE = "factory-output-report";
export const OUTPUT_STOP_TYPE = "factory-output-stop";

const REPORT_TOOL = "factory_ask_supervisor";

export type SessionEntry = { type: string; customType?: unknown; message?: unknown };
export type OutputSpan = { tokens: number; isTold: boolean };
export type OutputTelling = "report" | "stop";

function assistantMessage(entry: SessionEntry): Record<string, unknown> | undefined {
  const { message } = entry;
  return entry.type === "message" && isRecord(message) && message.role === "assistant" ? message : undefined;
}

function outputTokens(entry: SessionEntry): number {
  const usage = assistantMessage(entry)?.usage;
  return isRecord(usage) && typeof usage.output === "number" ? usage.output : 0;
}

/** Whether the entry is an assistant message calling one of `tools`. */
export function callsTool(entry: SessionEntry, tools: readonly string[]): boolean {
  const content = assistantMessage(entry)?.content;
  return Array.isArray(content) && content.some((part) => isRecord(part) && part.type === "toolCall" && tools.includes(part.name as string));
}

const isEntryOf = (entry: SessionEntry, type: string): boolean => (entry.type === "custom" || entry.type === "custom_message") && entry.customType === type;

/** The output tokens after the last entry `opensSpan` holds for, and whether a `toldType` message came after it. */
export function outputSpan(entries: Iterable<SessionEntry>, opensSpan: (entry: SessionEntry) => boolean, toldType: string): OutputSpan {
  let span: OutputSpan = { tokens: 0, isTold: false };
  for (const entry of entries) {
    if (opensSpan(entry)) span = { tokens: 0, isTold: false };
    else if (isEntryOf(entry, toldType)) span = { ...span, isTold: true };
    else span = { ...span, tokens: span.tokens + outputTokens(entry) };
  }
  return span;
}

const opensRound = (entry: SessionEntry): boolean => isEntryOf(entry, "factory-round");
const opensReport = (entry: SessionEntry): boolean => opensRound(entry) || callsTool(entry, [...FILE_CHANGE_TOOLS, REPORT_TOOL]);

/** Whether the stop was told in the current round: the agent's tool calls are refused and its round ends blocked. */
export function isOutputStopped(entries: Iterable<SessionEntry>): boolean {
  return outputSpan(entries, opensRound, OUTPUT_STOP_TYPE).isTold;
}

/** Whether the round's output, `entries` plus an active run's `runOutputTokens`, reached an untold stop under `settings`. */
export function isStopDue(entries: Iterable<SessionEntry>, runOutputTokens: number, settings: Settings): boolean {
  const { outputStopTokens = 0 } = settings;
  const round = outputSpan(entries, opensRound, OUTPUT_STOP_TYPE);
  return outputStopTokens > 0 && !round.isTold && round.tokens + runOutputTokens >= outputStopTokens;
}

/** The telling due now under the task's settings, null when none; a limit absent or 0 never fires. */
export function dueTelling(entries: readonly SessionEntry[], settings: Settings): OutputTelling | null {
  const { outputReportTokens = 0, outputStopTokens = 0 } = settings;
  const round = outputSpan(entries, opensRound, OUTPUT_STOP_TYPE);
  if (round.isTold) return null;
  if (outputStopTokens > 0 && round.tokens >= outputStopTokens) return "stop";
  const report = outputSpan(entries, opensReport, OUTPUT_REPORT_TYPE);
  if (outputReportTokens > 0 && !report.isTold && report.tokens >= outputReportTokens) return "report";
  return null;
}

/** The message that tells the agent, a user-role `custom_message` draft. */
export function tellingDraft(telling: OutputTelling, settings: Settings) {
  const text =
    telling === "report"
      ? `You have written ${settings.outputReportTokens} output tokens since your last file change or report. Report now through factory_ask_supervisor: where you are, what is unclear, what you would do next.`
      : `This round reached its output limit of ${settings.outputStopTokens} tokens. Write your report now as text, with no tool call. It ends with a handoff for the tasks after yours, at most ten lines: what you found that the request did not say, where you deviated from a contract and why, what a later task should not repeat. Since your task is stopped, add the state of each file and the next steps. Do no further work: every tool call is refused.`;
  return { type: "custom_message" as const, customType: telling === "report" ? OUTPUT_REPORT_TYPE : OUTPUT_STOP_TYPE, content: text, display: true };
}
