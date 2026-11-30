/** A plan's planner and planned waves as clients see them. */
import { type PendingPlan, type PlannedRow } from "./view-rows.ts";
import { plannedStates, readExecutionPlan } from "./execution-plan.ts";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { readPlan } from "./feature-plans.ts";
import { plannersRoot, plannerDir, plannerLockPath, readPlannerLog, type PlannerCause, type PlannerTurnState } from "./planner.ts";
import { sessionSummary } from "./core-tasks.ts";
import { loadSettings, resolveSettings, type Tier } from "./settings.ts";
import { architectDir, readArchitectLog } from "./architect.ts";
import { addUsage, cents, type Usage } from "./util.ts";
import { lockHeld } from "./lock.ts";
import { scoutUsage } from "./scouts.ts";
import { pendingChanges } from "./plan-file.ts";
import { memoryStoreRoot } from "./store.ts";
import { type AgentRow, byStarted, readScouts, rowUsage, scoutAgentRow } from "./wave-views.ts";

/**
 * A plan's planner as clients see it: a row above the waves, read from its log and its turns' sessions.
 * `usage`: its turns' sessions, its scouts and its architect's turns together, cost in dollars rounded to cents;
 * `context`: the tokens its latest turn's session holds.
 */
export interface PlannerView {
  plan: string;
  tier: Tier;
  usage: Usage | null;
  context: number | null;
  /** Its turns' wall time in ms. */
  time: number;
  /** The cause kind of its running turn; null while none runs. */
  doing: PlannerCause["kind"] | null;
  /** Oldest first. */
  turns: PlannerTurnView[];
  /** The planner, its architect and its scouts (caller kind `plan`), by `started`. */
  agents: AgentRow[];
  /** null before the architect's first turn. */
  architect: ArchitectView | null;
}

/** The plan's architect: its turns' sessions and wall time (ms), cost in dollars rounded to cents. */
export interface ArchitectView {
  tier: Tier;
  usage: Usage | null;
  context: number | null;
  /** Its turns' first-turn usages summed. */
  firstTurn: Usage | null;
  time: number;
  /** Oldest first. */
  turns: ArchitectTurnView[];
}

export type ArchitectTurnView = { id: string; at: string; origin: string | null; state: "running" | "done" | "failed" | "interrupted"; error: string | null };

export type PlannerTurnView = {
  id: string;
  at: string;
  origin: string | null;
  cause: PlannerCause["kind"];
  state: PlannerTurnState;
  error: string | null;
  undeclared: { tag: string; error: string }[];
};

/** The Pi session file a turn wrote in its directory `dir`, null before it wrote one. */
async function turnSession(dir: string): Promise<string | null> {
  const name = (await readdir(dir).catch(() => [] as string[])).find((entry) => entry.endsWith(".jsonl"));
  return name === undefined ? null : join(dir, name);
}

/** The planner of `store`, null before its first turn. */
export async function plannerView(store: string): Promise<PlannerView | null> {
  const events = await readPlannerLog(store);
  const starts = events.flatMap((event) => (event.kind === "turn" ? [event] : []));
  if (starts.length === 0) return null;
  const isLockHeld = await lockHeld(plannerLockPath(plannerDir(store)));
  const turns: PlannerTurnView[] = [];
  let time = 0;
  for (const start of starts) {
    const end = events.find((event) => event.kind === "end" && event.id === start.id);
    const isLatest = start === starts.at(-1);
    const state: PlannerTurnState = end?.kind === "end" ? end.state : isLatest && isLockHeld ? "running" : "interrupted";
    const endedAt = end?.at ?? (state === "running" ? new Date().toISOString() : start.at);
    time += Date.parse(endedAt) - Date.parse(start.at);
    const error = end?.kind === "end" ? (end.error ?? null) : null;
    const undeclared = end?.kind === "end" ? (end.undeclared ?? []) : [];
    turns.push({ id: start.id, at: start.at, origin: start.origin, cause: start.cause.kind, state, error, undeclared });
  }
  const summaries = await Promise.all(starts.map(async (start) => sessionSummary(await turnSession(join(plannerDir(store), start.id)))));
  const turnsUsage = summaries.reduce<Usage | null>((sum, summary) => addUsage(sum, summary.usage), null);
  const scouts = await readScouts({ kind: "plan", id: store });
  const architect = await architectView(store);
  const usage = addUsage(addUsage(turnsUsage, await scoutUsage({ kind: "plan", id: store })), architect?.usage ?? null);
  const latest = turns.at(-1)!;
  const plan = await readPlan(store);
  const roles = resolveSettings(plan === undefined ? [] : [await loadSettings(plan.repo)]).roles;
  const tier = roles.planner;
  const plannerRow: AgentRow = {
    id: `planner:${store}`,
    type: "planner",
    started: turns[0]!.at,
    time,
    tier,
    wave: null,
    ...rowUsage(turnsUsage),
    context: summaries.at(-1)!.context,
    firstTurn: summaries.reduce<Usage | null>((sum, summary) => addUsage(sum, summary.firstTurnUsage), null),
    status: latest.state,
    active: latest.state === "running",
    name: "planner",
    description: latest.state === "running" ? latest.cause : (latest.error ?? latest.state),
  };
  const architectRows = architect === null ? [] : [architectAgentRow(store, architect)];
  const agents = byStarted([plannerRow, ...architectRows, ...scouts.map((scout) => scoutAgentRow(scout, roles.scout, null))]);
  return {
    plan: store,
    tier,
    usage: usage === null ? null : { ...usage, cost: cents(usage.cost) },
    context: summaries.at(-1)!.context,
    time,
    doing: latest.state === "running" ? latest.cause : null,
    turns,
    agents,
    architect,
  };
}

/** The architect of `store`, null before its first turn. */
export async function architectView(store: string): Promise<ArchitectView | null> {
  const events = await readArchitectLog(store);
  const starts = events.flatMap((event) => (event.kind === "turn" ? [event] : []));
  if (starts.length === 0) return null;
  const isLockHeld = await lockHeld(plannerLockPath(plannerDir(store)));
  const turns: ArchitectTurnView[] = [];
  let time = 0;
  for (const start of starts) {
    const end = events.find((event) => event.kind === "end" && event.id === start.id);
    const isLatest = start === starts.at(-1);
    const state = end?.kind === "end" ? end.state : isLatest && isLockHeld ? "running" : "interrupted";
    const endedAt = end?.at ?? (state === "running" ? new Date().toISOString() : start.at);
    time += Date.parse(endedAt) - Date.parse(start.at);
    const error = end?.kind === "end" && end.state === "failed" ? end.error : null;
    turns.push({ id: start.id, at: start.at, origin: start.origin, state, error });
  }
  const summaries = await Promise.all(starts.map(async (start) => sessionSummary(await turnSession(join(architectDir(store), start.id)))));
  const usage = summaries.reduce<Usage | null>((sum, summary) => addUsage(sum, summary.usage), null);
  const firstTurn = summaries.reduce<Usage | null>((sum, summary) => addUsage(sum, summary.firstTurnUsage), null);
  const plan = await readPlan(store);
  const tier = resolveSettings(plan === undefined ? [] : [await loadSettings(plan.repo)]).roles.architect;
  return { tier, usage: usage === null ? null : { ...usage, cost: cents(usage.cost) }, context: summaries.at(-1)!.context, firstTurn, time, turns };
}

function architectAgentRow(store: string, architect: ArchitectView): AgentRow {
  const latest = architect.turns.at(-1)!;
  return {
    id: `architect:${store}`,
    type: "architect",
    started: architect.turns[0]!.at,
    time: architect.time,
    tier: architect.tier,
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

/** Every planner with a turn. */
/** The stores of the plans `origin` started (`origin:` in their `run/plan.md`), so a plan with no wave and no planner turn yet belongs to its session. */
export async function startedPlans(origin: string): Promise<string[]> {
  const root = memoryStoreRoot();
  const repos = (await readdir(root, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory());
  const stores = await Promise.all(
    repos.map(async (repo) => {
      const plans = (await readdir(join(root, repo.name), { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory());
      const owned = await Promise.all(
        plans.map(async (plan) => {
          const text = await readFile(join(root, repo.name, plan.name, "run", "plan.md"), "utf8").catch(() => "");
          return text.split("\n").includes(`origin: ${origin}`) ? `${repo.name}/${plan.name}` : null;
        }),
      );
      return owned.filter((store) => store !== null);
    }),
  );
  return stores.flat();
}

export async function plannerViews(): Promise<PlannerView[]> {
  const stores = (await readdir(plannersRoot(), { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory()).map((entry) => decodeURIComponent(entry.name));
  return (await Promise.all(stores.map(plannerView))).filter((view) => view !== null);
}

/** The entries of the plan's execution plan whose wave is not declared yet. */
export async function plannedRows(store: string): Promise<PlannedRow[]> {
  const plan = await readExecutionPlan(store);
  if (plan === null) return [];
  const states = await plannedStates(store);
  return states.flatMap((entry) => (entry.state === "planned" ? [{ tag: entry.tag, title: entry.title, waits: entry.waits, at: plan.at }] : []));
}

/** Per plan, how many of its goals have a pending plan-file change. */
export async function pendingPlans(plans: readonly string[]): Promise<PendingPlan[]> {
  return Promise.all(plans.map(async (plan) => ({ plan, goals: (await pendingChanges(plan)).length })));
}
