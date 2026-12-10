/**
 * The factory tree and the agents table: the one view model every surface renders (`waves.list` answers it, the Pi
 * widget builds it from the looks it holds). Pure: raw numbers, nested rows; formatting, widths and open state are the
 * surface's. Contract `factory-tree`.
 *
 * - Three groups: `now` (work at it or waiting for a ruling), `plans` (the brainstorm, then open plans and open waves
 *   without a plan), `history` (ended plans, ended waves without a plan, finished tasks outside a wave)
 * - A plan is a brainstorm plan: its stores share one identity (`TreeInput.planIdentities`, contract waves-list-answer),
 *   whatever their names; a store no plan record claims is a plan of its own
 * - Row ids start with their group (`now/`, `plans/`, `history/`): a wave may stand in `now` and under its plan
 * - Waves come as looks (`WaveLook` of src/wave-views.ts) or, ended outside the listing, as folds only
 * - Agents: the table's rows are one window (`TreeInput.window`) and its foot sums them; its totals and the header's
 *   cost are the session's runs (`sessionRuns`), so they agree by construction
 */
import { basename } from "node:path";
import { scrub } from "./agent-view.ts";
import { slotWait, unreachableTasks } from "./cards.ts";
import type { BrainstormLook } from "./brainstorm.ts";
import { recordGraph, type GraphNode } from "./brainstorm-graph.ts";
import type { MapReport } from "./map-use.ts";
import type { AgentRow, WaveLook } from "./wave-views.ts";
import type { PlanView } from "./plan-views.ts";
import type { ModelRole, Tier } from "./settings.ts";
import { TASK_ROLES, type TaskRole } from "./task-shape.ts";
import { kiloTokens } from "./util.ts";
import { addDoneTasks, byType, cost, doneTasks, perTask, sumKnown, taskCost, taskCount, unknownRuns, type AgentRun, type AgentType, type DoneTasks, type PerTask, type PlanTasks, type Unknown, type Window } from "./metrics.ts";
import { RECENT_WAVES_MS, waveFinal, type EndedFold, type WaveStage, type WaveView } from "./waves.ts";

export type TreeRowKind = "architect" | "plan" | "wave" | "finished" | "orchestrator" | "reviewer" | "task" | "scout" | "why" | "brainstorm" | "brainstorm-item";
/** The type column: an agent's role, or the stage of a row that is no single agent. */
export type TreeRowType = ModelRole | TaskRole | "plan" | "wave";
export type TreeMark = "working" | "done" | "cancelled" | "attention" | "question" | "waiting";
/** `<done>/<total> tasks` or `<done>/<total> specifications`. */
export type TreeCount = { done: number; total: number; of: "tasks" | "specifications" };

const PLAN_MAP_KEYS = ["pagesDelivered", "pagesCurrent", "pagesCited", "confirms", "replacements", "refusedWrites"] as const;
/** A plan's map numbers, summed over its stores' map reports. */
export type PlanMap = Record<(typeof PLAN_MAP_KEYS)[number], number>;

export interface TreeRow {
  /** Unique in the tree and the same at every read, starting with its group: a surface keys its open state on it. */
  id: string;
  kind: TreeRowKind;
  mark: TreeMark | null;
  /** ms. */
  time: number | null;
  /** Tokens; null on a row that is no single agent. */
  context: number | null;
  tier: Tier | null;
  /** On a row that is no single agent: shown where context and tier are. null on an agent's row. */
  count: TreeCount | null;
  type: TreeRowType | null;
  name: string;
  /** The conventional `type(scope)` prefix of the row's title, with `!`; "" without one. */
  prefix: string;
  /** On a titled row (wave, task): the title's text after `prefix`. */
  description: string;
  /** What moves a wave of `now` now, or why it waits; "" on every other row. */
  step: string;
  /** Shown after the description, in order; the first to give way to the width. */
  facts: string[];
  /** Dollars, unrounded. */
  cost: number | null;
  /** One or two words; empty: none. */
  status: string;
  /** Open by default; without meaning for a row with no rows. */
  open: boolean;
  /** What a click opens: the task's id for `task`, the plan's store for `architect`, the wave's id for the others. */
  detail: { kind: "task" | "orchestrator" | "reviewer" | "architect"; id: string } | null;
  /** On a plan row whose stores have a map report; null elsewhere. */
  map: PlanMap | null;
  rows: TreeRow[];
}

export interface TreeHeader {
  /** Agents at work now. */
  active: number;
  /** Dollars, unrounded: the session's total (`sessionRuns`); null: none known. */
  cost: number | null;
  /** Over the done tasks of the newest `RECENT_PLANS` ended plans. */
  perTask: PerTask;
}
export interface FactoryTree {
  header: TreeHeader;
  now: TreeRow[];
  plans: TreeRow[];
  history: TreeRow[];
  /** What the tree's numbers could not know; empty when all is known. */
  unknown: Unknown[];
}

/** The done tasks of a looked wave summed (`doneTasks`): each its time and its whole usage's cost. */
function lookDoneTasks(view: WaveView): DoneTasks {
  return doneTasks(view.tasks.map((task) => ({ state: task.state, cost: task.usage?.cost ?? null, time: task.time })));
}

/** The done tasks of a kept wave summed as `lookDoneTasks` sums them: each its fact's time and its `taskCost`. */
function keptDoneTasks({ kept, taskReviews }: EndedFold): DoneTasks {
  const taskReviewsOf = (taskId: string) => taskReviews.filter((review) => review.taskId === taskId);
  return doneTasks(kept.tasks.map((task) => ({ state: task.state, cost: taskCost(kept.runs, taskReviewsOf(task.id), task.id), time: task.time })));
}

/** A wave for the tree: its view with its agents and runs and when it began and ended. */
export type TreeWave = Pick<WaveLook, "view" | "agents" | "runs" | "unknown" | "began" | "ended">;

export interface AgentTable {
  /** The agents of `window` (`agentTable`), by `started`, oldest first. */
  rows: AgentRow[];
  window: Window;
  /** `byType` over `rows`: one per type, in the order of the type's first row. */
  foot: TypeTotal[];
  /** `byType` over the session's runs (`sessionRuns`): their costs sum to `TreeHeader.cost`. */
  totals: TypeTotal[];
}

type TypeTotal = { type: AgentType; count: number; cost: number | null; time: number | null };

/** The agents window of a listing without `all`: its waves' window. */
export const LISTED_WINDOW: Window = { kind: "listed", ms: RECENT_WAVES_MS };

/** The ended plans the header's averages span, newest first. */
const RECENT_PLANS = 10;
const ATTENTION_TASK_STATES: readonly string[] = ["blocked", "waiting_approve"];
const SCOUT_ROW_STATUSES: readonly string[] = ["queued", "running", "interrupted"];
/** `type(scope)!: text`: the prefix without its colon, then the text. */
const CONVENTIONAL_TITLE = /^([a-z]+(?:\([^()]*\))?!?):\s*(.*)$/i;

/** A row's fields that most rows leave empty. */
const EMPTY_ROW = { mark: null, time: null, context: null, tier: null, count: null, type: null, prefix: "", description: "", step: "", facts: [], cost: null, status: "", open: true, detail: null, map: null, rows: [] } satisfies Omit<TreeRow, "id" | "kind" | "name">;

function oneLine(text: string): string {
  return scrub(text.replace(/\s+/g, " ").trim());
}

/** A title split into its conventional prefix and its text. */
function splitTitle(title: string): Pick<TreeRow, "prefix" | "description"> {
  const line = oneLine(title);
  const match = CONVENTIONAL_TITLE.exec(line);
  return match === null ? { prefix: "", description: line } : { prefix: match[1]!, description: match[2]! };
}

/** `WaveView.stuck`, or building with tasks that can never start (`unreachableTasks`). */
function isStuck(view: WaveView): boolean {
  return view.stuck || (view.stage === "building" && unreachableTasks(view.tasks).length > 0);
}

function needsSupervisor(view: WaveView): boolean {
  return view.attention || isStuck(view);
}

function agentNumbers(agent: AgentRow): Pick<TreeRow, "time" | "context" | "tier" | "cost" | "status" | "type"> {
  return { time: agent.time, context: agent.context, tier: agent.agent?.tier ?? null, cost: agent.usage?.cost ?? null, status: agent.status, type: agent.type };
}

function waveAgentMark(agent: AgentRow): TreeMark {
  if (agent.active) return "working";
  return agent.status === "done" ? "done" : "waiting";
}

function taskMark(task: WaveView["tasks"][number]): TreeMark {
  if (task.interrupted) return "attention";
  if (task.state === "done") return "done";
  if (task.state === "cancelled") return "cancelled";
  if (task.state === "pending") return "waiting";
  if (task.state === "waiting_answer") return "question";
  return ATTENTION_TASK_STATES.includes(task.state) ? "attention" : "working";
}

function waveMark(view: WaveView): TreeMark {
  if (view.stage === "merged") return "done";
  if (view.stage === "cancelled") return "cancelled";
  if (needsSupervisor(view)) return "attention";
  return view.stage === "queued" ? "waiting" : "working";
}

function waveStatus(view: WaveView): string {
  if (view.interrupted) return "interrupted";
  if (isStuck(view)) return "stuck";
  return view.stages.length > 0 ? view.stages.join(", ") : view.stage;
}

function taskRow(task: WaveView["tasks"][number], agents: readonly AgentRow[]): TreeRow {
  const base = { ...EMPTY_ROW, ...splitTitle(task.title), id: `task:${task.id}`, kind: "task" as const, type: task.role, mark: taskMark(task), name: oneLine(task.key) };
  if (task.state === "pending") {
    const facts = task.after.length > 0 ? [`after ${task.after.join(", ")}`] : [];
    return { ...base, tier: null, facts, status: "pending" };
  }
  const agent = agents.find((row) => row.id === `${task.role}:${task.id}`);
  const numbers = agent === undefined ? { tier: null, status: task.state } : agentNumbers(agent);
  const facts = task.stackedOn.length > 0 ? [`stacked on ${task.stackedOn.map(oneLine).join(", ")}`] : [];
  return { ...base, ...numbers, facts, detail: { kind: "task", id: task.id } };
}

function waveChildren({ view, agents }: TreeWave): TreeRow[] {
  const rows: TreeRow[] = [];
  for (const kind of ["orchestrator", "reviewer"] as const) {
    const agent = agents.find((candidate) => candidate.type === kind);
    if (agent === undefined) continue;
    const facts = kind === "orchestrator" && agent.usage !== null ? [`${kiloTokens(agent.usage.output)} out`] : [];
    rows.push({ ...EMPTY_ROW, ...agentNumbers(agent), id: agent.id, kind, mark: waveAgentMark(agent), name: kind, description: oneLine(agent.description), facts, detail: { kind, id: view.id } });
  }
  const why = needsSupervisor(view) ? oneLine(view.detail ?? view.reason ?? "") : "";
  if (why !== "") rows.push({ ...EMPTY_ROW, id: `why:${view.id}`, kind: "why", name: "", description: why });
  const isTaskFinished = (task: WaveView["tasks"][number]) => task.state === "done" || task.state === "cancelled";
  rows.push(...view.tasks.filter((task) => !isTaskFinished(task)).map((task) => taskRow(task, agents)));
  rows.push(...agents.filter((agent) => agent.type === "scout" && SCOUT_ROW_STATUSES.includes(agent.status)).map(scoutRow));
  const finished = view.tasks.filter(isTaskFinished).map((task) => taskRow(task, agents));
  if (finished.length === 0) return rows;
  rows.push({
    ...EMPTY_ROW,
    id: `finished:wave:${view.id}`,
    kind: "finished",
    type: "coder",
    name: "Finished",
    description: `${finished.length} tasks`,
    count: { done: finished.length, total: finished.length, of: "tasks" },
    time: sumKnown(finished.map((row) => row.time)),
    cost: sumKnown(finished.map((row) => row.cost)),
    open: false,
    rows: finished,
  });
  return rows;
}

/** The row of a looked wave; `tags` names the waves by id for `after`. */
function waveRow(wave: TreeWave, tags: ReadonlyMap<string, string>, now: number): TreeRow {
  const { view, began, ended } = wave;
  const rejections = view.reviews.filter((review) => review.verdict === "rejected").length;
  const isQueued = view.stage === "queued";
  const waveNames = (ids: readonly string[]) => ids.map((id) => oneLine(tags.get(id) ?? id.slice(0, 8))).join(", ");
  const facts = [
    isQueued && view.after.length > 0 ? `after ${waveNames(view.after)}` : "",
    view.stackedOn.length > 0 ? `stacked on ${waveNames(view.stackedOn)}` : "",
    slotWait(view.waitingForSlot),
    rejections > 0 ? `${rejections} rejections` : "",
  ].filter((fact) => fact !== "");
  return {
    ...EMPTY_ROW,
    ...splitTitle(view.title),
    id: `wave:${view.id}`,
    kind: "wave",
    type: "wave",
    mark: waveMark(view),
    time: (ended === null ? now : Date.parse(ended)) - Date.parse(began ?? view.createdAt),
    count: { done: view.counts.done, total: view.counts.total, of: "tasks" },
    name: oneLine(basename(view.repo)),
    facts,
    cost: cost(wave.runs),
    status: waveStatus(view),
    open: !waveFinal(view.stage) && !isQueued,
    rows: waveChildren(wave),
  };
}

/** The row of an ended wave known only by its fold: no rows, count, cost and time from its kept record. */
function foldRow(fold: EndedFold): TreeRow {
  const { kept } = fold;
  const rejections = fold.reviews.filter((review) => review.verdict === "rejected").length;
  return {
    ...EMPTY_ROW,
    ...splitTitle(fold.title),
    id: `wave:${fold.id}`,
    kind: "wave",
    type: "wave",
    mark: fold.stage === "merged" ? "done" : "cancelled",
    time: Date.parse(kept.ended) - Date.parse(kept.began),
    count: { ...taskCount(kept.tasks), of: "tasks" },
    name: oneLine(basename(fold.repo)),
    facts: rejections > 0 ? [`${rejections} rejections`] : [],
    cost: cost(kept.runs),
    status: fold.stage,
    open: false,
  };
}

/** What moves a wave now (its active agents, its working tasks), else why it waits. */
function waveStep({ view, agents }: TreeWave): string {
  const isTaskAgent = (agent: AgentRow) => TASK_ROLES.includes(agent.type as TaskRole);
  const activeAgents = agents.filter((agent) => agent.active && !isTaskAgent(agent)).map((agent) => oneLine(agent.description));
  const workingTasks = view.tasks.filter((task) => taskMark(task) === "working").map((task) => oneLine(task.key));
  const moving = [...activeAgents, ...workingTasks].filter((part) => part !== "");
  return moving.length > 0 ? moving.join(", ") : oneLine(view.detail ?? view.reason ?? "");
}

/** A wave as the groups and plans read it, looked or known only by its fold. */
interface WaveEntry {
  plan: string | null;
  specifications: readonly string[];
  stage: WaveStage;
  createdAt: string;
  /** null while it is not final. */
  ended: string | null;
  cost: number | null;
  done: DoneTasks;
  needsRuling: boolean;
  look: TreeWave | null;
  row: TreeRow;
}

function lookEntry(look: TreeWave, tags: ReadonlyMap<string, string>, now: number): WaveEntry {
  const { view } = look;
  return { plan: view.plan, specifications: view.specifications ?? [], stage: view.stage, createdAt: view.createdAt, ended: look.ended, cost: cost(look.runs), done: lookDoneTasks(view), needsRuling: needsSupervisor(view), look, row: waveRow(look, tags, now) };
}

function foldEntry(fold: EndedFold): WaveEntry {
  return { plan: fold.plan, specifications: fold.specifications ?? [], stage: fold.stage, createdAt: fold.createdAt, ended: fold.kept.ended, cost: cost(fold.kept.runs), done: keptDoneTasks(fold), needsRuling: false, look: null, row: foldRow(fold) };
}

function scoutRow(scout: AgentRow): TreeRow {
  const mark: TreeMark = scout.active ? "working" : scout.status === "interrupted" ? "attention" : "waiting";
  return { ...EMPTY_ROW, ...agentNumbers(scout), id: scout.id, kind: "scout", mark, name: "scout", description: oneLine(scout.description) };
}

function liveScouts(plan: PlanView): AgentRow[] {
  return plan.agents.filter((agent) => agent.type === "scout" && SCOUT_ROW_STATUSES.includes(agent.status));
}

/** The plan's architect row once it took a turn, then its scouts at work. */
function planAgentRows(plan: PlanView): TreeRow[] {
  const scouts = liveScouts(plan).map(scoutRow);
  return plan.architect === null ? scouts : [architectRow(plan), ...scouts];
}

function architectRow(plan: PlanView): TreeRow {
  const agent = plan.agents.find((candidate) => candidate.type === "architect")!;
  const latest = plan.architect!.turns.at(-1)!;
  const mark: TreeMark = agent.active ? "working" : latest.state === "done" ? "done" : "attention";
  return {
    ...EMPTY_ROW,
    ...agentNumbers(agent),
    id: `architect:${plan.plan}`,
    kind: "architect",
    mark,
    name: "architect",
    description: oneLine(agent.description),
    facts: [oneLine(plan.plan)],
    detail: { kind: "architect", id: plan.plan },
  };
}

/** A task outside a wave, from its agent's row. */
function outsideTaskRow(agent: AgentRow): TreeRow {
  const mark: TreeMark = agent.active ? "working" : agent.status === "done" ? "done" : agent.status === "cancelled" ? "cancelled" : agent.status === "waiting_answer" ? "question" : [...ATTENTION_TASK_STATES, "interrupted"].includes(agent.status) ? "attention" : "waiting";
  return { ...EMPTY_ROW, ...agentNumbers(agent), ...splitTitle(agent.description), id: agent.id, kind: "task", mark, name: "task", detail: { kind: "task", id: agent.id.slice(agent.id.indexOf(":") + 1) } };
}

/**
 * The repository's brainstorm: one closed row of its record graph (`recordGraph`), a node under each node it comes from.
 * The statuses are the brainstorm's alone: the work a record reached shows in the `graph` of `waves.list`'s brainstorm.
 */
function brainstormRow(look: BrainstormLook): TreeRow {
  const graph = recordGraph(look.logs);
  const reached = new Set<string>();
  const nodeRow = (parentId: string, node: GraphNode): TreeRow => {
    reached.add(node.id);
    const id = `${parentId}/${node.id}`;
    const isOnPath = (child: GraphNode) => id.split("/").includes(child.id);
    const children = graph.nodes.filter((child) => child.from.includes(node.id) && !isOnPath(child));
    const rows = children.map((child) => nodeRow(id, child));
    return { ...EMPTY_ROW, id, kind: "brainstorm-item", name: node.id, description: oneLine(node.title), status: node.status, open: false, rows };
  };
  const rows = graph.nodes.filter((node) => node.from.length === 0).map((node) => nodeRow("brainstorm", node));
  // A node only on a cycle has no root above it, so it stands at the top as well.
  for (const node of graph.nodes) if (!reached.has(node.id)) rows.push(nodeRow("brainstorm", node));
  const openQuestions = graph.nodes.filter((node) => node.kind === "question" && node.status === "open").length;
  const counts = [
    `${look.logs.idea.items.length} ideas`,
    `${look.logs.question.items.length} questions (${openQuestions} open)`,
    `${look.logs.decision.items.length} decisions`,
    `${look.logs.plan.items.length} plans`,
    `${look.logs.specification.items.length} specifications`,
  ];
  return { ...EMPTY_ROW, id: "brainstorm", kind: "brainstorm", name: "brainstorm", description: counts.join(" · "), open: false, rows };
}

/** A plan's waves and agents over all its stores, and what its row and the header's averages read. */
interface Plan {
  identity: PlanIdentity;
  stores: string[];
  waves: WaveEntry[];
  views: PlanView[];
  /** A wave not final, an agent active, or no wave declared yet. */
  isOpen: boolean;
  /** ISO: its oldest wave's declaration, else its first architect turn. */
  since: string;
  /** ISO: its newest wave's end; null while open or without a wave. */
  end: string | null;
  /** From its first wave's declaration to its last wave's end (now while open); null without a wave. */
  time: number | null;
  /** Its waves' and plan agents' cost (dollars); null: none known. */
  cost: number | null;
  done: DoneTasks;
  needsRuling: boolean;
}

function plansOf(waves: readonly WaveEntry[], views: readonly PlanView[], identities: TreeInput["planIdentities"], now: number): Plan[] {
  const stores = [...waves.flatMap((wave) => (wave.plan === null ? [] : [wave.plan])), ...views.map((view) => view.plan)];
  const identityByKey = new Map(stores.map((store) => [identities[store]!.key, identities[store]!]));
  const isOfPlan = (store: string | null, key: string) => store !== null && identities[store]!.key === key;
  return [...identityByKey].map(([key, identity]): Plan => {
    const planWaves = waves.filter((wave) => isOfPlan(wave.plan, key));
    const planViews = views.filter((view) => isOfPlan(view.plan, key));
    const stores = [...new Set([...planWaves.map((wave) => wave.plan!), ...planViews.map((view) => view.plan)])].sort();
    const isAgentActive = planViews.some((view) => view.agents.some((agent) => agent.active));
    const isOpen = planWaves.length === 0 || isAgentActive || planWaves.some((wave) => !waveFinal(wave.stage));
    const declared = planWaves.map((wave) => wave.createdAt).sort();
    const turns = planViews.flatMap((view) => view.architect?.turns.map((turn) => turn.at) ?? []).sort();
    const ends = planWaves.flatMap((wave) => (wave.ended === null ? [] : [wave.ended])).sort();
    const end = isOpen ? null : (ends.at(-1) ?? null);
    const first = declared[0];
    return {
      identity,
      stores,
      waves: planWaves,
      views: planViews,
      isOpen,
      since: first ?? turns[0] ?? "",
      end,
      time: first === undefined ? null : (end === null ? now : Date.parse(end)) - Date.parse(first),
      cost: sumKnown([...planWaves.map((wave) => wave.cost), ...planViews.map((view) => cost(view.agents))]),
      done: addDoneTasks(planWaves.map((wave) => wave.done)),
      needsRuling: planWaves.some((wave) => wave.needsRuling) || planViews.some((view) => view.architect !== null && architectRow(view).mark === "attention"),
    };
  });
}

function planMark(plan: Plan): TreeMark {
  if (plan.needsRuling) return "attention";
  if (!plan.isOpen) return "done";
  const isAgentActive = plan.views.some((view) => view.agents.some((agent) => agent.active));
  const isWaiting = !isAgentActive && plan.waves.every((wave) => waveFinal(wave.stage) || wave.stage === "queued");
  return isWaiting ? "waiting" : "working";
}

/** `maps`' reports of the plan's stores summed; null when none has one. */
function planMap(stores: readonly string[], maps: Readonly<Record<string, MapReport>>): PlanMap | null {
  const reports = stores.flatMap((store) => maps[store] ?? []);
  if (reports.length === 0) return null;
  const total = (key: keyof PlanMap) => reports.reduce((sum, report) => sum + report[key], 0);
  return Object.fromEntries(PLAN_MAP_KEYS.map((key) => [key, total(key)])) as PlanMap;
}

function planRow(plan: Plan, maps: Readonly<Record<string, MapReport>>): TreeRow {
  const specifications = new Set(plan.waves.flatMap((wave) => wave.specifications));
  const delivered = new Set(plan.waves.filter((wave) => wave.stage === "merged").flatMap((wave) => wave.specifications));
  const repositories = [...new Set(plan.stores.map((store) => store.slice(0, store.indexOf("/"))))];
  const oldestFirst = [...plan.waves].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const isServing = (wave: WaveEntry) => wave.specifications.length > 0;
  const waveRows = [...oldestFirst.filter(isServing), ...oldestFirst.filter((wave) => !isServing(wave))].map((wave) => wave.row);
  const mark = planMark(plan);
  return {
    ...EMPTY_ROW,
    id: `plan:${plan.identity.key}`,
    kind: "plan",
    type: "plan",
    mark,
    time: plan.time,
    count: { done: delivered.size, total: specifications.size, of: "specifications" },
    name: oneLine(plan.identity.name),
    description: oneLine(repositories.join(", ")),
    cost: plan.cost,
    status: mark,
    open: false,
    map: planMap(plan.stores, maps),
    rows: [...plan.views.flatMap(planAgentRows), ...waveRows],
  };
}

/** A row of `now` or `plans` with what orders it: what needs the supervisor first, then oldest first. */
type OpenRow = { row: TreeRow; needsRuling: boolean; since: string };
/** A row of `history`, newest end first. */
type ClosedRow = { row: TreeRow; end: string };

function openOrder(rows: OpenRow[]): TreeRow[] {
  return rows.sort((a, b) => Number(b.needsRuling) - Number(a.needsRuling) || a.since.localeCompare(b.since)).map(({ row }) => row);
}

/** `row` and its rows with ids that start with `group`. */
function inGroup(group: string, row: TreeRow): TreeRow {
  return { ...row, id: `${group}/${row.id}`, rows: row.rows.map((child) => inGroup(group, child)) };
}

/** The work at it now: open waves with what moves them, unfinished tasks outside a wave, a plan agent at work or failed. */
function nowRows(waves: readonly WaveEntry[], plans: readonly PlanView[], identities: TreeInput["planIdentities"], tasks: readonly AgentRow[]): TreeRow[] {
  const rows: OpenRow[] = [];
  for (const wave of waves) {
    if (wave.look === null || waveFinal(wave.stage) || wave.stage === "queued") continue;
    const planFact = wave.plan === null ? [] : [oneLine(identities[wave.plan]!.name)];
    const row = { ...wave.row, step: waveStep(wave.look), facts: [...planFact, ...wave.row.facts] };
    rows.push({ row, needsRuling: wave.needsRuling, since: wave.createdAt });
  }
  for (const task of tasks) {
    if (task.status === "done" || task.status === "cancelled") continue;
    const row = outsideTaskRow(task);
    rows.push({ row, needsRuling: row.mark === "attention" || row.mark === "question", since: task.started });
  }
  for (const plan of plans) {
    const architect = plan.architect === null ? null : architectRow(plan);
    if (architect !== null && architect.mark !== "done") rows.push({ row: architect, needsRuling: architect.mark === "attention", since: plan.architect!.turns.at(-1)!.at });
    for (const scout of liveScouts(plan)) rows.push({ row: scoutRow(scout), needsRuling: scout.status === "interrupted", since: scout.started });
  }
  return openOrder(rows);
}

/** A brainstorm plan (contract waves-list-answer, tree): `key` `<basename of the brainstorm repo>/<plan_name>`, `name` its `plan_name`; a store no plan record claims: `key` the store. */
export type PlanIdentity = { key: string; name: string };

/**
 * What `factoryTree` and `agentTable` are built from: state files only. `ended`: the folds of the session's ended waves
 * left out of `waves`; `unknown`: those of them whose record could not be read or computed; `maps`, `planIdentities`:
 * by plan store, every store of `waves`, `ended` and `plans` has its identity; `others`: the agents outside the waves and plans (`sessionAgents`); `window`: which agents the table's rows are.
 */
export type TreeInput = {
  waves: readonly TreeWave[];
  ended: readonly EndedFold[];
  unknown: readonly Unknown[];
  plans: readonly PlanView[];
  maps: Readonly<Record<string, MapReport>>;
  planIdentities: Readonly<Record<string, PlanIdentity>>;
  others: readonly AgentRow[];
  brainstorm: BrainstormLook | null;
  window: Window;
};

/** The session's runs (contract metrics): the listed waves', the ended waves' kept runs, every plan agent and every agent outside a wave. */
function sessionRuns(input: TreeInput): AgentRun[] {
  return [...input.waves.flatMap((wave) => wave.runs), ...input.ended.flatMap((fold) => fold.kept.runs), ...input.plans.flatMap((plan) => plan.agents), ...input.others];
}

function typeTotals(runs: readonly AgentRun[]): TypeTotal[] {
  return Object.entries(byType(runs)).map(([type, total]) => ({ type: type as AgentType, ...total }));
}

/** `now`: ISO time, the end of everything still open. */
export function factoryTree(input: TreeInput, now: string): FactoryTree {
  const nowMs = Date.parse(now);
  const tags = new Map(input.waves.map(({ view }) => [view.id, view.tag]));
  const waves = [...input.waves.map((look) => lookEntry(look, tags, nowMs)), ...input.ended.map(foldEntry)];
  const plans = plansOf(waves, input.plans, input.planIdentities, nowMs);
  const tasks = input.others.filter((agent) => TASK_ROLES.includes(agent.type as TaskRole));
  const loneWaves = waves.filter((wave) => wave.plan === null);

  const openRows: OpenRow[] = [
    ...plans.filter((plan) => plan.isOpen).map((plan) => ({ row: planRow(plan, input.maps), needsRuling: plan.needsRuling, since: plan.since })),
    ...loneWaves.filter((wave) => !waveFinal(wave.stage)).map((wave) => ({ row: wave.row, needsRuling: wave.needsRuling, since: wave.createdAt })),
  ];
  const brainstormRows = input.brainstorm === null ? [] : [brainstormRow(input.brainstorm)];

  const endedPlans = plans.filter((plan) => !plan.isOpen).sort((a, b) => (b.end ?? "").localeCompare(a.end ?? ""));
  const closedRows: ClosedRow[] = [
    ...endedPlans.map((plan) => ({ row: planRow(plan, input.maps), end: plan.end ?? "" })),
    ...loneWaves.flatMap((wave) => (wave.ended === null ? [] : [{ row: wave.row, end: wave.ended }])),
    ...tasks.filter((task) => task.status === "done" || task.status === "cancelled").map((task) => ({ row: outsideTaskRow(task), end: task.started })),
  ];
  const history = closedRows.sort((a, b) => b.end.localeCompare(a.end)).map(({ row }) => row);

  const agents = [...input.waves.flatMap((wave) => wave.agents), ...input.plans.flatMap((plan) => plan.agents), ...input.others];
  const outsideRuns = [...input.ended.flatMap((fold) => fold.kept.runs), ...input.plans.flatMap((plan) => plan.agents), ...input.others];
  const endedPlanTasks: PlanTasks[] = endedPlans.map((plan) => ({ done: plan.done, cost: plan.cost, time: plan.time }));
  const header: TreeHeader = {
    active: agents.filter((agent) => agent.active).length,
    cost: cost(sessionRuns(input)),
    perTask: perTask(endedPlanTasks, { kind: "plans", n: RECENT_PLANS }),
  };
  return {
    header,
    now: nowRows(waves, input.plans, input.planIdentities, tasks).map((row) => inGroup("now", row)),
    plans: [...brainstormRows, ...openOrder(openRows)].map((row) => inGroup("plans", row)),
    history: history.map((row) => inGroup("history", row)),
    unknown: [...input.waves.flatMap((wave) => wave.unknown), ...unknownRuns(outsideRuns), ...input.unknown],
  };
}

/**
 * The agents of `input.window`: every agent of the listed waves, and each plan agent and agent outside a wave that is
 * active or started within the window before `now` (all of them for window `all`). `now`: ISO time.
 */
export function agentTable(input: TreeInput, now: string): AgentTable {
  const { window } = input;
  const windowStart = window.kind === "listed" ? Date.parse(now) - window.ms : -Infinity;
  const isInWindow = (agent: AgentRow) => agent.active || Date.parse(agent.started) >= windowStart;
  const outside = [...input.plans.flatMap((plan) => plan.agents), ...input.others].filter(isInWindow);
  const rows = [...input.waves.flatMap((wave) => wave.agents), ...outside].sort((a, b) => a.started.localeCompare(b.started));
  return { rows, window, foot: typeTotals(rows), totals: typeTotals(sessionRuns(input)) };
}
