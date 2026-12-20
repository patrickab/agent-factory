/**
 * A wave's table (contract agent-table): one row per agent of its look with its session figures, wall time, cost and
 * its role's figures, the sums by role, the wave's flow and the one note on estimates.
 * - A final wave answers its kept table (`Kept.table`, recorded by `wave-kept.ts`), so it outlives the session files;
 *   a live wave's is computed now
 * - Joins sessions and records: `outputBeforeFirstChange`, `linesPerThousandOutput`, the orchestrator's
 *   `beforeFirstTask`, and a coder's `waiting_answer` time (`spentUntil`, as `WaveTime.waiting`) added to its `waitingMs`
 * - A task's state spans come from its session's `factory-task`, `factory-state` and `factory-gate` entries; gate time
 *   is its own `gates` span, never `running`
 * - Every session's entries come from `agentSessionEntries`: a thread's transcript reads as a Pi session's file
 * - Works with `session-figures.ts`, `wave-flow.ts` and `role-figures.ts`; no agent's brief or notice gets the table
 */
import type { AgentRow, AgentType, RoleSum, State, WaveTable, WaveTableRow } from "../answers.ts";
import { dirname } from "node:path";
import { agentSessions, readAgentRecords, type AgentRecord } from "../agents/agent-runs.ts";
import { agentSessionEntries } from "../agents/thread-transcript.ts";
import { CHARS_PER_TOKEN } from "../agents/agent-contexts.ts";
import { callUsage, sumKnown } from "../agents/metrics.ts";
import { outputBeforeFirstFileChange, sessionFigures, sumFigures } from "../agents/session-figures.ts";
import { waveFlow, type FlowState, type FlowTask, type Span } from "../agents/wave-flow.ts";
import type { ScoutView } from "../agents/scouts.ts";
import { isFinal } from "../task/state.ts";
import { readScouts, type TaskLook } from "../task/task-views.ts";
import { coderFigures, orchestratorFigures, reviewerFigures, scoutFigures } from "./role-figures.ts";
import type { WaveFile } from "./wave-record.ts";
import { readWave } from "./wave-store.ts";
import { lookWave, waveTaskViews, type WaveLook } from "./wave-views.ts";

type Entry = Record<string, unknown>;

const ESTIMATED = `Estimated: tool argument and result tokens (tool_*_out_tokens, tool_*_in_tokens, output toolArguments and text) are characters divided by ${CHARS_PER_TOKEN}.`;
const TOKENS_PER_THOUSAND = 1000;

/** The wave `waveId`'s table: its kept one once final, else computed now. */
export async function waveTable(waveId: string): Promise<WaveTable> {
  const { fold } = await readWave(waveId);
  return fold.kept?.table ?? computeWaveTable(await lookWave(waveId));
}

/** What every row reads of its wave, read once. */
type TableReads = {
  file: WaveFile;
  look: WaveLook;
  records: AgentRecord[];
  tasksById: Map<string, { look: TaskLook; entries: Entry[] | null; waitingAnswerMs: number }>;
  scoutsById: Map<string, ScoutView>;
  waveStartAt: number;
  firstTaskAt: number | null;
};

/** The table of the wave as `look` shows it, computed now. */
export async function computeWaveTable(look: WaveLook): Promise<WaveTable> {
  const now = Date.now();
  const file = await readWave(look.view.id);
  const { fold, events } = file;
  const { looks, spents } = await waveTaskViews(fold);
  const taskLooks = [...looks.values()];
  const taskRecords = await Promise.all(taskLooks.map((task) => readAgentRecords({ kind: "task", id: task.view.id })));
  const records = [...(await readAgentRecords({ kind: "wave", id: fold.id })), ...taskRecords.flat()];
  const tasksById = new Map(
    await Promise.all(
      [...looks].map(async ([key, task]) => {
        const entries = task.view.sessionPath === null ? null : await agentSessionEntries({ dir: dirname(task.view.sessionPath), id: task.view.sessionId });
        return [task.view.id, { look: task, entries, waitingAnswerMs: spents.get(key)?.waiting_answer ?? 0 }] as const;
      }),
    ),
  );
  const scoutViews = [...(await readScouts({ kind: "wave", id: fold.id })), ...taskLooks.flatMap((task) => task.scouts)].map((scout) => scout.view);
  const firstTaskEvent = events.find((event) => event.kind === "task");
  const reads: TableReads = {
    file,
    look,
    records,
    tasksById,
    scoutsById: new Map(scoutViews.map((scout) => [scout.id, scout])),
    waveStartAt: Date.parse(look.began ?? fold.createdAt),
    firstTaskAt: firstTaskEvent === undefined ? null : Date.parse(firstTaskEvent.at),
  };
  const rows = await Promise.all(look.agents.map((agent) => tableRow(agent, reads)));
  return { wave: fold.id, tag: fold.tag, plan: fold.plan ?? "", at: new Date(now).toISOString(), rows, byRole: byRole(rows), flow: flowOf(reads, scoutViews, now), estimated: ESTIMATED };
}

async function tableRow(agent: AgentRow, reads: TableReads): Promise<WaveTableRow> {
  const task = agent.type === "coder" || agent.type === "documenter" ? reads.tasksById.get(agent.task ?? "") : undefined;
  const entries = task === undefined ? await agentEntries(reads.records, agent.id) : task.entries;
  const figures = entries === null ? null : sessionFigures(entries);
  if (figures !== null && task !== undefined) figures.waitingMs += task.waitingAnswerMs;
  const isNamedByDescription = task !== undefined || agent.type === "scout";
  const row: WaveTableRow = {
    role: agent.type,
    name: isNamedByDescription ? agent.description : agent.name,
    id: agent.id,
    tier: agent.agent?.tier ?? null,
    model: agent.agent?.model ?? null,
    figures,
    wallMs: agent.time,
    cost: agent.usage?.cost ?? null,
  };
  if (task !== undefined) {
    const { linesChanged, rounds } = await coderFigures(task.look.view);
    const output = figures?.output.total ?? 0;
    const linesPerThousandOutput = linesChanged === null || output === 0 ? null : (linesChanged * TOKENS_PER_THOUSAND) / output;
    row.coder = { outputBeforeFirstChange: entries === null ? null : outputBeforeFirstFileChange(entries), linesChanged, linesPerThousandOutput, rounds };
  }
  if (agent.type === "orchestrator") {
    const turns = reads.look.orchestrator?.turns ?? [];
    row.orchestrator = { beforeFirstTask: beforeFirstTask(entries ?? [], reads), ...orchestratorFigures(reads.file, turns) };
  }
  if (agent.type === "reviewer") row.reviewer = await reviewerFigures(reads.file.fold.repo, reads.file.fold);
  const scout = agent.type === "scout" ? reads.scoutsById.get(agent.id.slice(agent.id.indexOf(":") + 1)) : undefined;
  if (scout !== undefined) row.scout = scoutFigures({ report: scout.report, usage: agent.usage });
  return row;
}

/** The entries of every session the records name for `handle`, each whole and in launch order; null without any. */
async function agentEntries(records: readonly AgentRecord[], handle: string): Promise<Entry[] | null> {
  const entries = (await Promise.all(agentSessions(records, handle).map(agentSessionEntries))).flat();
  return entries.length === 0 ? null : entries;
}

/** The orchestrator's calls before the wave's first task started, and the wave's time until then; null before one. */
function beforeFirstTask(entries: readonly Entry[], reads: TableReads): NonNullable<WaveTableRow["orchestrator"]>["beforeFirstTask"] {
  const { firstTaskAt, waveStartAt } = reads;
  if (firstTaskAt === null) return null;
  const calls = entries.filter((entry) => Date.parse(String(entry.timestamp)) < firstTaskAt).map(callUsage);
  const usages = calls.filter((usage) => usage !== null);
  const output = usages.reduce((total, usage) => total + usage.output, 0);
  const input = usages.reduce((total, usage) => total + usage.input + usage.cacheRead + usage.cacheWrite, 0);
  return { output, input, ms: firstTaskAt - waveStartAt };
}

function byRole(rows: readonly WaveTableRow[]): Partial<Record<AgentType, RoleSum>> {
  const roles = [...new Set(rows.map((row) => row.role))];
  return Object.fromEntries(
    roles.map((role) => {
      const ofRole = rows.filter((row) => row.role === role);
      const figures = sumFigures(ofRole.flatMap((row) => (row.figures === null ? [] : [row.figures])));
      return [role, { count: ofRole.length, figures, wallMs: sumKnown(ofRole.map((row) => row.wallMs)), cost: sumKnown(ofRole.map((row) => row.cost)) }];
    }),
  );
}

/** The wave's flow: its tasks' spans from their sessions, every agent's active spans, its span and its building window. */
function flowOf(reads: TableReads, scouts: readonly ScoutView[], now: number): WaveTable["flow"] {
  const { file, look, tasksById, waveStartAt, firstTaskAt } = reads;
  const waveEndAt = look.ended === null ? now : Date.parse(look.ended);
  const firstReviewing = file.events.find((event) => event.kind === "stage" && event.stage === "reviewing");
  const building = { from: firstTaskAt ?? waveStartAt, to: firstReviewing === undefined ? waveEndAt : Date.parse(firstReviewing.at) };
  const declaredAt = (key: string): number => {
    const declaring = file.events.find((event) => event.kind === "tasks" && event.tasks.some((task) => task.key === key));
    return Date.parse(declaring?.at ?? file.fold.createdAt);
  };
  const tasks: FlowTask[] = file.fold.tasks
    .filter((task) => task.dropped !== true)
    .map((task) => {
      const entries = tasksById.get(task.id)?.entries ?? [];
      return { key: task.key, after: task.after, declaredAt: declaredAt(task.key), states: stateSpans(entries, waveEndAt) };
    });
  const orchestratorTurns = (look.orchestrator?.turns ?? []).map((turn) => ({ from: Date.parse(turn.began), to: Date.parse(turn.last) }));
  const reviews = [...file.fold.taskReviews, ...file.fold.reviews].map((review) => ({ from: Date.parse(review.at) - review.wallMs, to: Date.parse(review.at) }));
  const runningTasks = tasks.flatMap((task) => task.states.filter((span) => span.state === "running"));
  const runningScouts = scouts.flatMap((scout) => (scout.runningSince === null ? [] : [{ from: Date.parse(scout.runningSince), to: scout.endedAt === null ? now : Date.parse(scout.endedAt) }]));
  const agentSpans: Span[] = [...orchestratorTurns, ...reviews, ...runningTasks, ...runningScouts];
  return waveFlow({ tasks, agentSpans, wave: { from: waveStartAt, to: waveEndAt }, building });
}

/**
 * A task's contiguous state spans from its session's entries; a final state is a span of no length at its start, an open
 * one ends at `endAt`. A round's gates run one after another but their `factory-gate` entries are written together at
 * its end: entries of one timestamp are one batch, whose summed durations end there.
 */
function stateSpans(entries: readonly Entry[], endAt: number): FlowTask["states"] {
  const spans: (Span & { state: FlowState })[] = [];
  let open: { state: FlowState; from: number } | null = null;
  // Typed by assertion: the closure below reassigns it, which TypeScript's narrowing of a `let` does not see.
  let gateBatch = null as { at: number; ms: number } | null;
  const push = (state: FlowState, from: number, to: number) => {
    if (to > from) spans.push({ state, from, to });
  };
  const closeGateBatch = () => {
    if (open === null || gateBatch === null) return;
    const gatesFrom = Math.max(open.from, gateBatch.at - gateBatch.ms);
    push(open.state, open.from, gatesFrom);
    push("gates", gatesFrom, gateBatch.at);
    open = { state: open.state, from: gateBatch.at };
    gateBatch = null;
  };
  for (const entry of entries) {
    if (entry.type !== "custom") continue;
    const at = Date.parse(String(entry.timestamp));
    const data = entry.data as Record<string, unknown>;
    const isGate = entry.customType === "factory-gate";
    if (!(isGate && gateBatch?.at === at)) closeGateBatch();
    if (entry.customType === "factory-task") open = { state: "running", from: at };
    if (open === null) continue;
    if (isGate) gateBatch = { at, ms: (gateBatch?.ms ?? 0) + Number(data.durationMs) };
    if (entry.customType === "factory-state") {
      push(open.state, open.from, at);
      open = { state: data.state as State, from: at };
    }
  }
  closeGateBatch();
  if (open === null) return spans;
  const isFinalState = open.state !== "gates" && isFinal(open.state);
  if (isFinalState) spans.push({ ...open, to: open.from });
  else push(open.state, open.from, endAt);
  return spans;
}
