/**
 * A plan's own agents (architect, plan scouts) as clients see them; the architect's turn sessions from the plan's agent
 * records (`agent-runs.ts`).
 */
import { readdir } from "node:fs/promises";
import { sessionSummary } from "./task-views.ts";
import type { AgentRow, ArchitectTurnView, ArchitectView, PlanView, Usage } from "./answers.ts";
import { architectLockPath, architectsRoot, readArchitectLog } from "./architect.ts";
import { agentSessions, readAgentRecords, sessionFile } from "./agent-runs.ts";
import { addUsage, NO_USAGE, roundDollars } from "./util.ts";
import { lockHeld } from "./lock.ts";
import { scoutUsage } from "./scouts.ts";
import { agentRow, byStarted, readScouts, scoutAgentRow } from "./wave-views.ts";

/** The plan's agents of `store`, null when it has neither an architect turn nor a scout. */
export async function planView(store: string): Promise<PlanView | null> {
  const scouts = await readScouts({ kind: "plan", id: store });
  const architect = await architectView(store);
  if (architect === null && scouts.length === 0) return null;
  const usage = addUsage(addUsage(NO_USAGE, await scoutUsage({ kind: "plan", id: store })), architect?.usage ?? null);
  const architectRows = architect === null ? [] : [architectAgentRow(store, architect)];
  return {
    plan: store,
    architect,
    usage: { ...usage, cost: roundDollars(usage.cost) },
    agents: byStarted([...architectRows, ...scouts.map((scout) => scoutAgentRow(scout, null))]),
  };
}

/** The architect of `store`, null before its first turn. */
export async function architectView(store: string): Promise<ArchitectView | null> {
  const events = await readArchitectLog(store);
  const starts = events.flatMap((event) => (event.kind === "turn" ? [event] : []));
  if (starts.length === 0) return null;
  const isLockHeld = await lockHeld(architectLockPath(store));
  const turns: ArchitectTurnView[] = [];
  let time = 0;
  for (const start of starts) {
    const end = events.find((event) => event.kind === "end" && event.id === start.id);
    const isLatest = start === starts.at(-1);
    const state = end?.kind === "end" ? end.state : isLatest && isLockHeld ? "running" : "interrupted";
    const endedAt = end?.at ?? (state === "running" ? new Date().toISOString() : start.at);
    time += Date.parse(endedAt) - Date.parse(start.at);
    const error = end?.kind === "end" && end.state === "failed" ? end.error : null;
    const specifications = end?.kind === "end" && end.state === "done" ? end.specifications : [];
    turns.push({ id: start.id, at: start.at, origin: start.origin, state, error, specifications });
  }
  const handle = `architect:${store}`;
  const records = (await readAgentRecords({ kind: "plan", id: store })).filter((record) => record.handle === handle);
  const summaries = await Promise.all(agentSessions(records, handle).map(async (session) => sessionSummary(await sessionFile(session))));
  const usage = summaries.reduce<Usage | null>((sum, summary) => addUsage(sum, summary.usage), null);
  const firstTurn = summaries.reduce<Usage | null>((sum, summary) => addUsage(sum, summary.firstTurnUsage), null);
  const agent = events.findLast((event) => event.kind === "launch")?.agent ?? null;
  // A turn records its launch after its `turn` event: a latest turn without a later launch has no session yet.
  const hasLatestTurnSession = (records.at(-1)?.at ?? "") >= starts.at(-1)!.at;
  const context = hasLatestTurnSession ? summaries.at(-1)!.context : null;
  return { agent, usage: usage === null ? null : { ...usage, cost: roundDollars(usage.cost) }, context, firstTurn, time, turns };
}

function architectAgentRow(store: string, architect: ArchitectView): AgentRow {
  const latest = architect.turns.at(-1)!;
  const caller = { started: architect.turns[0]!.at, time: architect.time, agent: architect.agent, wave: null, status: latest.state, active: latest.state === "running", name: "architect", description: latest.error ?? latest.state };
  return agentRow(`architect:${store}`, caller, architect);
}

/** Every plan with an architect turn. */
export async function planViews(): Promise<PlanView[]> {
  const stores = (await readdir(architectsRoot(), { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory()).map((entry) => decodeURIComponent(entry.name));
  return (await Promise.all(stores.map(planView))).filter((view) => view !== null);
}

/** The plans whose architect's latest turn is of the Pi session `origin`. */
export async function architectNoticePlans(origin: string): Promise<PlanView[]> {
  return (await planViews()).filter((view) => view.architect?.turns.at(-1)?.origin === origin);
}

/** The plans whose architect had a turn of the Pi session `origin`. */
export async function sessionPlanViews(origin: string): Promise<PlanView[]> {
  return (await planViews()).filter((view) => view.architect?.turns.some((turn) => turn.origin === origin) === true);
}
