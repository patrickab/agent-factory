/** A plan's own agents (architect, plan scouts) as clients see them. */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { sessionSummary } from "./core-tasks.ts";
import { type AgentLaunch } from "./state.ts";
import { architectDir, architectLockPath, architectsRoot, readArchitectLog, type SpecificationContracts } from "./architect.ts";
import { addUsage, cents, NO_USAGE, type Usage } from "./util.ts";
import { lockHeld } from "./lock.ts";
import { scoutUsage } from "./scouts.ts";
import { type AgentRow, byStarted, readScouts, rowUsage, scoutAgentRow } from "./wave-views.ts";

/**
 * A plan's own agents as clients see them: its architect and its scouts (caller kind `plan`), rows above the waves.
 * `usage`: the architect's turns and the scouts together, cost in dollars rounded to cents.
 */
export interface PlanView {
  plan: string;
  /** null before the architect's first turn. */
  architect: ArchitectView | null;
  usage: Usage;
  /** Its architect and its scouts, by `started`. */
  agents: AgentRow[];
}

/** The plan's architect: its turns' sessions and wall time (ms), cost in dollars rounded to cents. */
export interface ArchitectView {
  /** The `agent` of its log's last `launch` event; null before one. */
  agent: AgentLaunch | null;
  usage: Usage | null;
  context: number | null;
  /** Its turns' first-turn usages summed. */
  firstTurn: Usage | null;
  time: number;
  /** Oldest first. */
  turns: ArchitectTurnView[];
}

/** `specifications`: a done turn's contracts per specification, else empty. */
export type ArchitectTurnView = { id: string; at: string; origin: string | null; state: "running" | "done" | "failed" | "interrupted"; error: string | null; specifications: SpecificationContracts[] };

/** The Pi session file a turn wrote in its directory `dir`, null before it wrote one. */
export async function turnSession(dir: string): Promise<string | null> {
  const name = (await readdir(dir).catch(() => [] as string[])).find((entry) => entry.endsWith(".jsonl"));
  return name === undefined ? null : join(dir, name);
}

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
    usage: { ...usage, cost: cents(usage.cost) },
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
  const summaries = await Promise.all(starts.map(async (start) => sessionSummary(await turnSession(join(architectDir(store), start.id)))));
  const usage = summaries.reduce<Usage | null>((sum, summary) => addUsage(sum, summary.usage), null);
  const firstTurn = summaries.reduce<Usage | null>((sum, summary) => addUsage(sum, summary.firstTurnUsage), null);
  const agent = events.findLast((event) => event.kind === "launch")?.agent ?? null;
  return { agent, usage: usage === null ? null : { ...usage, cost: cents(usage.cost) }, context: summaries.at(-1)!.context, firstTurn, time, turns };
}

function architectAgentRow(store: string, architect: ArchitectView): AgentRow {
  const latest = architect.turns.at(-1)!;
  return {
    id: `architect:${store}`,
    type: "architect",
    started: architect.turns[0]!.at,
    time: architect.time,
    agent: architect.agent,
    wave: null,
    ...rowUsage(architect.usage),
    context: architect.context,
    firstTurn: architect.firstTurn,
    status: latest.state,
    active: latest.state === "running",
    name: "architect",
    description: latest.error ?? latest.state,
  };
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
