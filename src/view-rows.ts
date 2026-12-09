/**
 * The factory tree and the agents table: the one view model every surface renders (`waves.list` answers it, the Pi
 * widget builds it from the looks it holds). Pure: raw numbers, nested rows; formatting, widths and open state are the
 * surface's. Contract `factory-tree`.
 *
 * - Three groups: `now` (work at it or waiting for a ruling), `plans` (the brainstorm, then open plans and open waves
 *   without a plan), `history` (ended plans, ended waves without a plan, finished tasks outside a wave)
 * - A plan is the plan name of its stores (`planNameOf`): stores of several repositories with one name are one row
 * - Row ids start with their group (`now/`, `plans/`, `history/`): a wave may stand in `now` and under its plan
 * - Waves come as looks (`WaveLook` of src/wave-views.ts) or, ended outside the listing, as folds only
 */
import { basename } from "node:path";
import { scrub } from "./agent-view.ts";
import { slotWait, unreachableTasks } from "./cards.ts";
import type { BrainstormLook } from "./brainstorm.ts";
import { recordGraph, type GraphNode } from "./brainstorm-graph.ts";
import { planNameOf } from "./feature-plans.ts";
import type { MapReport } from "./map-use.ts";
import type { AgentRow, WaveLook } from "./wave-views.ts";
import type { PlanView } from "./plan-views.ts";
import type { ModelRole, Tier } from "./settings.ts";
import { TASK_ROLES, type TaskRole } from "./task-shape.ts";
import { cents, kiloTokens } from "./util.ts";
import { waveFinal, type AgentTotal, type EndedFold, type Totals, type WaveStage, type WaveView } from "./waves.ts";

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
  /** Dollars rounded to cents. */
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
  /** Dollars, cents-rounded: the session's total. */
  cost: number;
  /** Dollars, cents-rounded: the mean of the done tasks' own cost over the done tasks of the averaged plans; null without one. */
  costPerTask: number | null;
  /** ms: the mean of the done tasks' own time, over the same tasks; null without one. */
  timePerTask: number | null;
  /** Dollars, cents-rounded: the averaged plans' whole cost (every agent) over the same tasks; null without one. */
  allInCostPerTask: number | null;
  /** ms, throughput: the averaged plans' durations over the same tasks; null without one. */
  planTimePerTask: number | null;
  /** How many ended plans the per-task numbers span, 0..`RECENT_PLANS`, newest first. */
  averagedPlans: number;
}
export interface FactoryTree {
  header: TreeHeader;
  now: TreeRow[];
  plans: TreeRow[];
  history: TreeRow[];
}
/** A done task's own time (ms, all its states) and cost (dollars). */
type DoneTask = { time: number; cost: number };

/** The done tasks of a looked wave; its kept `Totals` sum the same. */
export function doneWaveTasks(view: WaveView): DoneTask[] {
  return view.tasks.filter((task) => task.state === "done").map((task) => ({ time: task.time, cost: task.usage?.cost ?? 0 }));
}

/** A wave for the tree: its view with its agents and when it began and ended. */
export type TreeWave = Pick<WaveLook, "view" | "agents" | "began" | "ended">;

export interface AgentTable {
  /** Every agent given, by `started`, oldest first. */
  rows: AgentRow[];
  /**
   * One per type of the rows and of the ended folds' kept agents, in the order of the type's first row, then of the
   * folds: count, summed cost (cents) and time (ms) over both.
   */
  foot: { type: AgentRow["type"]; count: number; cost: number; time: number }[];
}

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

function sumCost(costs: readonly (number | null)[]): number | null {
  const known = costs.filter((cost) => cost !== null);
  return known.length === 0 ? null : cents(known.reduce((sum, cost) => sum + cost, 0));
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
  const times = finished.flatMap((row) => (row.time === null ? [] : [row.time]));
  rows.push({
    ...EMPTY_ROW,
    id: `finished:wave:${view.id}`,
    kind: "finished",
    type: "coder",
    name: "Finished",
    description: `${finished.length} tasks`,
    count: { done: finished.length, total: finished.length, of: "tasks" },
    time: times.reduce((sum, time) => sum + time, 0),
    cost: sumCost(finished.map((row) => row.cost)),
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
    cost: view.usage?.cost ?? null,
    status: waveStatus(view),
    open: !waveFinal(view.stage) && !isQueued,
    rows: waveChildren(wave),
  };
}

/** The row of an ended wave known only by its fold: no rows, count, cost and time from its totals. */
function foldRow(fold: EndedFold): TreeRow {
  const rejections = fold.reviews.filter((review) => review.verdict === "rejected").length;
  return {
    ...EMPTY_ROW,
    ...splitTitle(fold.title),
    id: `wave:${fold.id}`,
    kind: "wave",
    type: "wave",
    mark: fold.stage === "merged" ? "done" : "cancelled",
    time: Date.parse(fold.totals.ended) - Date.parse(fold.totals.began),
    count: { done: fold.totals.tasks, total: fold.tasks.length, of: "tasks" },
    name: oneLine(basename(fold.repo)),
    facts: rejections > 0 ? [`${rejections} rejections`] : [],
    cost: cents(fold.totals.cost),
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
  doneTasks: number;
  /** The done tasks' own cost (dollars) and time (ms), summed. */
  doneTaskCost: number;
  doneTaskTime: number;
  needsRuling: boolean;
  look: TreeWave | null;
  row: TreeRow;
}

function lookEntry(look: TreeWave, tags: ReadonlyMap<string, string>, now: number): WaveEntry {
  const { view } = look;
  const doneTasks = doneWaveTasks(view);
  const doneTaskCost = doneTasks.reduce((sum, task) => sum + task.cost, 0);
  const doneTaskTime = doneTasks.reduce((sum, task) => sum + task.time, 0);
  return { plan: view.plan, specifications: view.specifications ?? [], stage: view.stage, createdAt: view.createdAt, ended: look.ended, cost: view.usage?.cost ?? null, doneTasks: doneTasks.length, doneTaskCost, doneTaskTime, needsRuling: needsSupervisor(view), look, row: waveRow(look, tags, now) };
}

function foldEntry(fold: EndedFold): WaveEntry {
  const { totals } = fold;
  return { plan: fold.plan, specifications: fold.specifications ?? [], stage: fold.stage, createdAt: fold.createdAt, ended: totals.ended, cost: totals.cost, doneTasks: totals.tasks, doneTaskCost: totals.doneTaskCost, doneTaskTime: totals.doneTaskTime, needsRuling: false, look: null, row: foldRow(fold) };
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
  name: string;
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
  cost: number | null;
  doneTasks: number;
  doneTaskCost: number;
  doneTaskTime: number;
  needsRuling: boolean;
}

function plansOf(waves: readonly WaveEntry[], views: readonly PlanView[], now: number): Plan[] {
  const names = new Set([...waves.flatMap((wave) => (wave.plan === null ? [] : [planNameOf(wave.plan)])), ...views.map((view) => planNameOf(view.plan))]);
  return [...names].map((name): Plan => {
    const planWaves = waves.filter((wave) => wave.plan !== null && planNameOf(wave.plan) === name);
    const planViews = views.filter((view) => planNameOf(view.plan) === name);
    const stores = [...new Set([...planWaves.map((wave) => wave.plan!), ...planViews.map((view) => view.plan)])].sort();
    const isAgentActive = planViews.some((view) => view.agents.some((agent) => agent.active));
    const isOpen = planWaves.length === 0 || isAgentActive || planWaves.some((wave) => !waveFinal(wave.stage));
    const declared = planWaves.map((wave) => wave.createdAt).sort();
    const turns = planViews.flatMap((view) => view.architect?.turns.map((turn) => turn.at) ?? []).sort();
    const ends = planWaves.flatMap((wave) => (wave.ended === null ? [] : [wave.ended])).sort();
    const end = isOpen ? null : (ends.at(-1) ?? null);
    const first = declared[0];
    return {
      name,
      stores,
      waves: planWaves,
      views: planViews,
      isOpen,
      since: first ?? turns[0] ?? "",
      end,
      time: first === undefined ? null : (end === null ? now : Date.parse(end)) - Date.parse(first),
      cost: sumCost([...planWaves.map((wave) => wave.cost), ...planViews.map((view) => view.usage.cost)]),
      doneTasks: planWaves.reduce((sum, wave) => sum + wave.doneTasks, 0),
      doneTaskCost: planWaves.reduce((sum, wave) => sum + wave.doneTaskCost, 0),
      doneTaskTime: planWaves.reduce((sum, wave) => sum + wave.doneTaskTime, 0),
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
    id: `plan:${plan.name}`,
    kind: "plan",
    type: "plan",
    mark,
    time: plan.time,
    count: { done: delivered.size, total: specifications.size, of: "specifications" },
    name: oneLine(plan.name),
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
function nowRows(waves: readonly WaveEntry[], plans: readonly PlanView[], tasks: readonly AgentRow[]): TreeRow[] {
  const rows: OpenRow[] = [];
  for (const wave of waves) {
    if (wave.look === null || waveFinal(wave.stage) || wave.stage === "queued") continue;
    const planFact = wave.plan === null ? [] : [oneLine(planNameOf(wave.plan))];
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

/**
 * What `factoryTree` is built from: state files only. `ended`: the folds of the session's ended waves left out of
 * `waves`; `maps`: by plan store.
 */
export type TreeInput = {
  waves: readonly TreeWave[];
  ended: readonly EndedFold[];
  plans: readonly PlanView[];
  maps: Readonly<Record<string, MapReport>>;
  others: readonly AgentRow[];
  brainstorm: BrainstormLook | null;
};

/** `others`: the agents outside the waves and plans (`sessionAgents`). `now`: ISO time, the end of everything still open. */
export function factoryTree(input: TreeInput, now: string): FactoryTree {
  const nowMs = Date.parse(now);
  const tags = new Map(input.waves.map(({ view }) => [view.id, view.tag]));
  const waves = [...input.waves.map((look) => lookEntry(look, tags, nowMs)), ...input.ended.map(foldEntry)];
  const plans = plansOf(waves, input.plans, nowMs);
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
  const costs = [...waves.map((wave) => wave.cost), ...input.plans.map((plan) => plan.usage.cost), ...input.others.map((agent) => agent.usage?.cost ?? null)];
  const averaged = endedPlans.slice(0, RECENT_PLANS);
  const sumOverAveraged = (value: (plan: Plan) => number) => averaged.reduce((sum, plan) => sum + value(plan), 0);
  const averagedTasks = sumOverAveraged((plan) => plan.doneTasks);
  const perAveragedTask = (total: number) => (averagedTasks === 0 ? null : total / averagedTasks);
  const perTaskCost = perAveragedTask(sumOverAveraged((plan) => plan.doneTaskCost));
  const allInCost = perAveragedTask(sumOverAveraged((plan) => plan.cost ?? 0));
  const header: TreeHeader = {
    active: agents.filter((agent) => agent.active).length,
    cost: sumCost(costs) ?? 0,
    costPerTask: perTaskCost === null ? null : cents(perTaskCost),
    timePerTask: perAveragedTask(sumOverAveraged((plan) => plan.doneTaskTime)),
    allInCostPerTask: allInCost === null ? null : cents(allInCost),
    planTimePerTask: perAveragedTask(sumOverAveraged((plan) => plan.time ?? 0)),
    averagedPlans: averaged.length,
  };
  return {
    header,
    now: nowRows(waves, input.plans, tasks).map((row) => inGroup("now", row)),
    plans: [...brainstormRows, ...openOrder(openRows)].map((row) => inGroup("plans", row)),
    history: history.map((row) => inGroup("history", row)),
  };
}

/** `rows`' agents by type, in the order of each type's first row (a wave's kept `Totals.agents`). */
export function agentTotals(rows: readonly AgentRow[]): Totals["agents"] {
  const totals: Totals["agents"] = {};
  for (const row of rows) {
    const total = (totals[row.type] ??= { count: 0, cost: 0, time: 0 });
    total.count += 1;
    total.cost += row.usage?.cost ?? 0;
    total.time += row.time;
  }
  return totals;
}

/** `others`: the agents outside the waves and plans (`sessionAgents`); `ended`: the session's ended folds outside `waves`, in the foot only. */
export function agentTable(waves: readonly Pick<WaveLook, "agents">[], plans: readonly PlanView[], others: readonly AgentRow[], ended: readonly EndedFold[]): AgentTable {
  const all = [...waves.flatMap((wave) => wave.agents), ...plans.flatMap((plan) => plan.agents), ...others];
  const rows = all.sort((a, b) => a.started.localeCompare(b.started));
  const foot = new Map<AgentRow["type"], AgentTable["foot"][number]>();
  for (const totals of [agentTotals(rows), ...ended.map((fold) => fold.totals.agents)]) {
    for (const [type, total] of Object.entries(totals) as [AgentRow["type"], AgentTotal][]) {
      const entry = foot.get(type) ?? { type, count: 0, cost: 0, time: 0 };
      foot.set(type, entry);
      entry.count += total.count;
      entry.cost += total.cost;
      entry.time += total.time;
    }
  }
  return { rows, foot: [...foot.values()].map((entry) => ({ ...entry, cost: cents(entry.cost) })) };
}
