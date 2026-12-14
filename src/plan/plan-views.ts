/**
 * A plan's own agents (architect, plan scouts) as clients see them; the architect's turn sessions from the plan's agent
 * records (`agent-runs.ts`).
 */
import { readScouts, scoutLastFacts, sessionSummary } from "../task/task-views.ts";
import type { AgentRow, ArchitectTurnView, ArchitectView, PlanView, Usage } from "../answers.ts";
import { architectJob } from "./architect.ts";
import { agentSessionIds, readAgentRecords, sessionFile } from "../agents/agent-runs.ts";
import { addUsage, NO_USAGE } from "../base/util.ts";
import { readJob } from "../base/job.ts";
import { runsUsage, sumKnown } from "../agents/metrics.ts";
import { sessionEntries } from "../task/session-inbox.ts";
import { agentRow, byStarted, scoutAgentRow } from "../wave/wave-views.ts";

/** The plan's agents of `store`, null when it has neither an architect turn nor a scout. */
export async function planView(store: string): Promise<PlanView | null> {
  return (await planLook(store))?.view ?? null;
}

/**
 * `planView` and the time of the last fact its records hold of each agent's run, by handle: the architect's last ended
 * turn, each scout's end; an agent without one is absent.
 */
export async function planLook(store: string): Promise<{ view: PlanView; lastFacts: Map<string, string> } | null> {
  const scouts = await readScouts({ kind: "plan", id: store });
<<<<<<< 455dcdc2dab542a7083e6be47d42d1ce6b5b2f5f
  const architectRead = await readArchitect(store);
  if (architectRead === null && scouts.length === 0) return null;
  const architect = architectRead?.view ?? null;
  const architectRows = architect === null ? [] : [architectAgentRow(store, architect)];
=======
  const architect = await architectView(store);
  if (architect === null && scouts.length === 0) return null;
  const architectRecords = await readAgentRecords({ kind: "plan", id: store });
  const architectRows = architect === null ? [] : [architectAgentRow(store, architect, agentSessionIds(architectRecords, `architect:${store}`))];
>>>>>>> 4140cf781751407a56cd285eaf752a2512971e64
  const place = { origin: null, plan: store, wave: null, task: null };
  const agents = byStarted([...architectRows, ...scouts.map((scout) => scoutAgentRow(scout, place, null))]);
  const lastFacts = new Map(scoutLastFacts(scouts));
  const architectEnded = architectRead?.ended ?? null;
  if (architectEnded !== null) lastFacts.set(`architect:${store}`, architectEnded);
  return { view: { plan: store, architect, usage: runsUsage(agents), agents }, lastFacts };
}

/** The architect of `store` and the end of its last ended turn (null: none known), null before its first turn. */
async function readArchitect(store: string): Promise<{ view: ArchitectView; ended: string | null } | null> {
  const { record: events, state: jobState } = await readJob(architectJob, store);
  const starts = events.flatMap((event) => (event.kind === "turn" ? [event] : []));
  if (starts.length === 0) return null;
  const handle = `architect:${store}`;
  const records = (await readAgentRecords({ kind: "plan", id: store })).filter((record) => record.handle === handle);
  const reads = await Promise.all(
    starts.map(async (start, index) => {
      // A turn records its launch after its `turn` event and before the next turn's: a turn without one has no session yet.
      const next = starts[index + 1]?.at;
      const record = records.find((candidate) => candidate.at >= start.at && (next === undefined || candidate.at < next));
      const sessionPath = record === undefined ? null : await sessionFile(record.session);
      const end = events.find((event) => event.kind === "end" && event.id === start.id);
      const isLatest = start === starts.at(-1);
      const state = end?.kind === "end" ? end.state : isLatest && jobState === "running" ? "running" : "interrupted";
      const error = end?.kind === "end" && end.state === "failed" ? end.error : null;
      const specifications = end?.kind === "end" && end.state === "done" ? end.specifications : [];
      const turn: ArchitectTurnView = { id: start.id, at: start.at, origin: start.origin, state, error, specifications };
      // An interrupted turn ends at its session's last entry; without a session its end is unknown.
      const lastEntry = state === "interrupted" && sessionPath !== null ? (await sessionEntries(sessionPath)).at(-1) : undefined;
      const endedAt = state === "running" ? new Date().toISOString() : state === "interrupted" ? (lastEntry === undefined ? null : String(lastEntry.timestamp)) : end!.at;
      const time = endedAt === null ? null : Date.parse(endedAt) - Date.parse(start.at);
      const summary = await sessionSummary(sessionPath);
      const isUsageUnknown = sessionPath === null && state !== "running";
      return { turn, time, endedAt, summary, usage: isUsageUnknown ? null : (summary.ownUsage ?? { ...NO_USAGE }) };
    }),
  );
  const isTimeKnown = reads.every((read) => read.time !== null);
  const isUsageKnown = reads.every((read) => read.usage !== null);
  const firstTurn = reads.reduce<Usage | null>((sum, read) => addUsage(sum, read.summary.firstTurnUsage), null);
  const agent = events.findLast((event) => event.kind === "launch")?.agent ?? null;
  const ended = reads.findLast((read) => read.turn.state !== "running" && read.endedAt !== null)?.endedAt ?? null;
  const view = {
    agent,
    usage: isUsageKnown ? runsUsage(reads) : null,
    context: reads.at(-1)!.summary.context,
    firstTurn,
    time: isTimeKnown ? sumKnown(reads.map((read) => read.time)) : null,
    turns: reads.map((read) => read.turn),
  };
  return { view, ended };
}

function architectAgentRow(store: string, architect: ArchitectView, sessionIds: string[]): AgentRow {
  const latest = architect.turns.at(-1)!;
  const caller = { origin: null, plan: store, wave: null, task: null, started: architect.turns[0]!.at, time: architect.time, agent: architect.agent, tag: null, status: latest.state, active: latest.state === "running", name: "architect", description: latest.error ?? latest.state };
  return agentRow(`architect:${store}`, caller, { ...architect, sessionIds });
}

/** Every plan with an architect turn. */
export async function planViews(): Promise<PlanView[]> {
  return (await Promise.all((await architectJob.ids()).map(planView))).filter((view) => view !== null);
}

/** The plans whose architect's latest turn is of the Pi session `origin`. */
export async function architectNoticePlans(origin: string): Promise<PlanView[]> {
  return (await planViews()).filter((view) => view.architect?.turns.at(-1)?.origin === origin);
}

/** The plans whose architect had a turn of the Pi session `origin`. */
export async function sessionPlanViews(origin: string): Promise<PlanView[]> {
  return (await planViews()).filter((view) => view.architect?.turns.some((turn) => turn.origin === origin) === true);
}
