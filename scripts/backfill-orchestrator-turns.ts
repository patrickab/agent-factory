/**
 * One-time backfill of the `turn` of `orchestrator_launch` wave events (contract orchestrator-turns, Backfill):
 * `bun scripts/backfill-orchestrator-turns.ts`, run once by the promotion; the supervisor deletes it later.
 * - A launch without `turn` gets the turn of the first user message of its wave's orchestrator sessions (agent records,
 *   handle `orchestrator:<wave id>`) at or after its `at` and before the next launch's; none, or a prompt of no known
 *   shape, leaves it without one
 * - The only place that still knows the prompt shapes of before the turn was recorded at launch
 * - Rewrites a wave log under its own lock and only when a line changes; every other line stays byte for byte, so
 *   seqs and the kept fold stay current (the fold ignores the launch event). A second run changes nothing
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { agentSessions, readAgentRecords, sessionFile } from "../src/agents/agent-runs.ts";
import { withLock } from "../src/base/lock.ts";
import { ifMissing, isRecord, readJsonl, writeAtomic } from "../src/base/util.ts";
import { messageText } from "../src/task/state.ts";
import type { OrchestratorTurn } from "../src/wave/wave-record.ts";
import { isWaveId, waveDir, wavePath, wavesDir } from "../src/wave/wave-store.ts";

const ORCHESTRATING_PROMPT = /^(?:A wave needs orchestrating|The goal of wave \S+ changed): its brief is in /;
const RULING_PROMPT = /^(?:Wave \S+ was rejected|Wave \S+ had its suites fail|Task \S+ \(\S+\) of wave \S+ is blocked)[^\n]*; rule on it:/;
const QUESTION_PROMPT = /^The coder of task (\S+) \([^)]*\) of wave \S+ asks, and waits for your answer:\n\n([\s\S]*)\n\nAnswer from the code/;
const RELAY_PROMPT = /^Changes reached wave \S+/;
const LOG_LOCK_WAIT_MS = 30_000;

/** A line of a wave log: a memory-store action whose `data` is the wave event. */
type LogLine = { data?: { kind?: unknown; at?: unknown; turn?: unknown } };
type LaunchLine = LogLine & { data: { at: string } };
type Prompt = { time: number; text: string };

/** The turn an orchestrator prompt of before the change started; null for none of the known shapes. */
function turnOfPrompt(prompt: string): OrchestratorTurn | null {
  if (ORCHESTRATING_PROMPT.test(prompt)) return "orchestrating";
  if (RULING_PROMPT.test(prompt)) return "ruling";
  if (RELAY_PROMPT.test(prompt)) return "relaying";
  const question = QUESTION_PROMPT.exec(prompt);
  return question ? { task: question[1] as string, question: question[2] as string } : null;
}

/** The user messages of every orchestrator session of the wave, oldest first. */
async function orchestratorPrompts(waveId: string): Promise<Prompt[]> {
  const records = await readAgentRecords({ kind: "wave", id: waveId });
  const prompts: Prompt[] = [];
  for (const session of agentSessions(records, `orchestrator:${waveId}`)) {
    const path = await sessionFile(session);
    if (path === null) continue;
    for (const entry of await readJsonl(path)) {
      const message = entry.type === "message" && isRecord(entry.message) ? entry.message : null;
      if (message?.role === "user") prompts.push({ time: Date.parse(String(entry.timestamp)), text: messageText(message) });
    }
  }
  return prompts.sort((a, b) => a.time - b.time);
}

/** The parsed line, or null for one a crash cut short (the log's reads skip it too, so it stays as it is). */
function parsedLine(text: string): LogLine | null {
  try {
    return JSON.parse(text) as LogLine;
  } catch {
    return null;
  }
}

const isLaunch = (line: LogLine | null): line is LaunchLine => line?.data?.kind === "orchestrator_launch";

/** Sets the missing turns of the wave's launches; resolves with how many it set. */
async function backfillWave(waveId: string): Promise<number> {
  const prompts = await orchestratorPrompts(waveId);
  return withLock(join(waveDir(waveId), "wave.lock"), `wave ${waveId} log is busy`, LOG_LOCK_WAIT_MS, async () => {
    const texts = (await readFile(wavePath(waveId), "utf8")).split("\n");
    const lines = texts.map(parsedLine);
    const launches = lines.flatMap((line, index) => (isLaunch(line) ? [{ index, line }] : []));
    let filled = 0;
    for (const [order, { index, line }] of launches.entries()) {
      if (line.data.turn !== undefined) continue;
      const next = launches[order + 1];
      const start = Date.parse(line.data.at);
      const end = next === undefined ? Infinity : Date.parse(next.line.data.at);
      const prompt = prompts.find(({ time }) => time >= start && time < end);
      const turn = prompt === undefined ? null : turnOfPrompt(prompt.text);
      if (turn === null) continue;
      texts[index] = JSON.stringify({ ...line, data: { ...line.data, turn } });
      filled += 1;
    }
    if (filled > 0) await writeAtomic(wavePath(waveId), texts.join("\n"));
    return filled;
  });
}

const waveIds = (await ifMissing(readdir(wavesDir()), [])).filter(isWaveId);
let filledTotal = 0;
for (const waveId of waveIds) {
  // A dangling link: its wave was removed.
  if (!existsSync(wavePath(waveId))) continue;
  filledTotal += await backfillWave(waveId);
}
console.log(`${filledTotal} orchestrator launches of ${waveIds.length} waves got their turn`);
