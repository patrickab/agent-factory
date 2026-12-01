/**
 * The factory tree and the agents table: the one view model every surface renders (`waves.list` answers it, the Pi
 * widget builds it from the looks it holds). Pure: raw numbers, nested rows; formatting, widths and open state are the
 * surface's.
 *
 * Consumes `WaveLook` (view, agents, began, ended) and `PlannerView` of src/wave-views.ts and src/plan-views.ts, planned entries of the
 * execution plans and the session's other agents. Provides `factoryTree` and `agentTable`.
 */
import { scrub } from "./agent-view.ts";
import { slotWait, unreachableTasks } from "./cards.ts";
import { brainstormTree, type BrainstormIdeaNode, type BrainstormLook, type BrainstormPlanNode, type BrainstormSpecificationNode } from "./brainstorm.ts";
import type { Item as BrainstormItem } from "./records.ts";
import type { AgentRow, WaveLook } from "./wave-views.ts";
import type { PlannerView } from "./plan-views.ts";
import type { ModelRole, Tier } from "./settings.ts";
import { TASK_ROLES, type TaskRole } from "./task-shape.ts";
import { cents, kiloTokens } from "./util.ts";
import { waveFinal, type WaveView } from "./waves.ts";

export type TreeRowKind = "planner" | "architect" | "milestone" | "wave" | "planned" | "finished" | "orchestrator" | "reviewer" | "task" | "scout" | "why" | "brainstorm" | "brainstorm-item" | "tasks";
/** The type column: an agent's role, or the stage of a row that is no single agent. */
export type TreeRowType = ModelRole | TaskRole | "plan" | "milestone" | "wave";
export type TreeMark = "working" | "done" | "cancelled" | "attention" | "question" | "waiting";
/** `<done>/<total> tasks` or `<done>/<total> waves`. */
export type TreeCount = { done: number; total: number; of: "tasks" | "waves" };

export interface TreeRow {
  /** Unique in the tree and the same at every read: a surface keys its open state on it. */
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
  description: string;
  /** ISO time the description speaks of; only on the row of a planner not at work: when it last planned. */
  at: string | null;
  /** Shown after the description, in order; the first to give way to the width. */
  facts: string[];
  /** Dollars rounded to cents. */
  cost: number | null;
  /** One or two words; empty: none. */
  status: string;
  /** Open by default; without meaning for a row with no rows. */
  open: boolean;
  /** What a click opens: the task's id for `task`, the plan's store for `planner` and `architect`, the wave's id for the others. */
  detail: { kind: "task" | "orchestrator" | "reviewer" | "planner" | "architect"; id: string } | null;
  rows: TreeRow[];
}

/** The `Factory` row; its type column reads `plan`. `count`: of waves. `tasks`: the done tasks. */
export interface TreeHeader {
  time: number;
  count: TreeCount;
  cost: number;
  active: number;
  tasks: number;
  costPerTask: number | null;
  timePerTask: number | null;
  /** `goals`: the goals with a pending plan-file change, over all plans of the input. `plans`: the stores of the plans that have one, in the input's order. */
  pending: { goals: number; plans: string[] };
}
export interface FactoryTree {
  header: TreeHeader;
  rows: TreeRow[];
}
/** A wave for the tree: its view with its agents and when it began and ended. */
export type TreeWave = Pick<WaveLook, "view" | "agents" | "began" | "ended">;
/** An entry of an execution plan whose wave is not declared yet; `at`: its execution plan's `at`. */
export type PlannedRow = { tag: string; title: string; waits: string[]; at: string };

export interface AgentTable {
  /** Every agent given, by `started`, oldest first. */
  rows: AgentRow[];
  /** One per type that has a row, in the order of the type's first row: count, summed cost (cents) and time (ms). */
  foot: { type: AgentRow["type"]; count: number; cost: number; time: number }[];
}

const ATTENTION_TASK_STATES: readonly string[] = ["blocked", "waiting_approve"];
const SCOUT_ROW_STATUSES: readonly string[] = ["queued", "running", "interrupted"];

/** A wave, a planned entry, or a milestone of them under one tag segment. */
type Item =
  | { kind: "wave"; name: string; wave: TreeWave }
  | { kind: "planned"; name: string; planned: PlannedRow }
  | { kind: "milestone"; name: string; path: string; items: Item[] };
type Group = { leaves: Item[]; groups: Map<string, Group> };

/** A row's fields that most rows leave empty. */
const EMPTY_ROW = { mark: null, time: null, context: null, tier: null, count: null, type: null, description: "", at: null, facts: [], cost: null, status: "", open: true, detail: null, rows: [] } satisfies Omit<TreeRow, "id" | "kind" | "name">;

function oneLine(text: string): string {
  return scrub(text.replace(/\s+/g, " ").trim());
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

/** The length of the union of the waves' intervals `[began, ended ?? now]`, ms. */
function wallTime(waves: readonly TreeWave[], now: number): number {
  const intervals = waves
    .flatMap(({ began, ended }) => (began === null ? [] : [[Date.parse(began), ended === null ? now : Date.parse(ended)] as const]))
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let reached = -Infinity;
  for (const [start, end] of intervals) {
    const from = Math.max(start, reached);
    if (end > from) total += end - from;
    reached = Math.max(reached, end);
  }
  return total;
}

function wavesOf(item: Item): TreeWave[] {
  if (item.kind === "wave") return [item.wave];
  return item.kind === "milestone" ? item.items.flatMap(wavesOf) : [];
}

function plannedOf(item: Item): PlannedRow[] {
  if (item.kind === "planned") return [item.planned];
  return item.kind === "milestone" ? item.items.flatMap(plannedOf) : [];
}

function isItemFinished(item: Item): boolean {
  const waves = wavesOf(item);
  return plannedOf(item).length === 0 && waves.length > 0 && waves.every(({ view }) => waveFinal(view.stage));
}

function itemCreatedAt(item: Item, pick: "oldest" | "newest"): string {
  const times = wavesOf(item).map(({ view }) => view.createdAt).sort();
  return (pick === "oldest" ? times[0] : times.at(-1)) ?? "";
}

/** Items in a milestone: what needs the supervisor, then open waves oldest first, then planned entries in their order. */
function openOrder(item: Item): number {
  if (wavesOf(item).some(({ view }) => needsSupervisor(view))) return 0;
  return wavesOf(item).length > 0 ? 1 : 2;
}

function itemsOf(group: Group, path: string): Item[] {
  const items = [...group.leaves];
  for (const [segment, child] of group.groups) {
    const below = itemsOf(child, `${path}${segment}/`);
    const [only] = below;
    if (below.length === 1 && only !== undefined) items.push({ ...only, name: `${segment}/${only.name}` });
    else items.push({ kind: "milestone", name: segment, path: `${path}${segment}`, items: below });
  }
  return items;
}

function tagTree(waves: readonly TreeWave[], planned: readonly PlannedRow[]): Item[] {
  const root: Group = { leaves: [], groups: new Map() };
  const place = (tag: string, leaf: (name: string) => Item) => {
    const segments = tag.split("/");
    let group = root;
    for (const segment of segments.slice(0, -1)) {
      const next = group.groups.get(segment) ?? { leaves: [], groups: new Map() };
      group.groups.set(segment, next);
      group = next;
    }
    group.leaves.push(leaf(segments.at(-1) ?? tag));
  };
  for (const wave of waves) place(wave.view.tag, (name) => ({ kind: "wave", name, wave }));
  for (const entry of planned) place(entry.tag, (name) => ({ kind: "planned", name, planned: entry }));
  return itemsOf(root, "");
}

function agentNumbers(agent: AgentRow): Pick<TreeRow, "time" | "context" | "tier" | "cost" | "status" | "type"> {
  return { time: agent.time, context: agent.context, tier: agent.tier, cost: agent.usage?.cost ?? null, status: agent.status, type: agent.type };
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
  const base = { ...EMPTY_ROW, id: `task:${task.id}`, kind: "task" as const, type: task.role, mark: taskMark(task), name: oneLine(task.key), description: oneLine(task.title) };
  if (task.state === "pending") {
    const facts = task.after.length > 0 ? [`after ${task.after.join(", ")}`] : [];
    return { ...base, tier: task.model ?? null, facts, status: "pending" };
  }
  const agent = agents.find((row) => row.id === `${task.role}:${task.id}`);
  const numbers = agent === undefined ? { tier: task.model ?? null, status: task.state } : agentNumbers(agent);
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
  for (const scout of agents.filter((agent) => agent.type === "scout" && SCOUT_ROW_STATUSES.includes(agent.status))) {
    const mark: TreeMark = scout.active ? "working" : scout.status === "interrupted" ? "attention" : "waiting";
    rows.push({ ...EMPTY_ROW, ...agentNumbers(scout), id: scout.id, kind: "scout", mark, name: "scout", description: oneLine(scout.description) });
  }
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

/** Builds the rows of one tree; `tags` names the waves by id for `after`. */
function treeRows(tags: ReadonlyMap<string, string>, now: number) {
  const nowIso = new Date(now).toISOString();
  const since = (at: string) => now - Date.parse(at);

  const waveRow = (name: string, wave: TreeWave): TreeRow => {
    const { view, began, ended } = wave;
    const rejections = view.reviews.filter((review) => review.verdict === "rejected").length;
    const isQueued = view.stage === "queued";
    const facts = [
      (view.goals ?? []).join(", "),
      isQueued && view.after.length > 0 ? `after ${view.after.map((id) => oneLine(tags.get(id) ?? id.slice(0, 8))).join(", ")}` : "",
      view.stackedOn.length > 0 ? `stacked on ${view.stackedOn.map((id) => oneLine(tags.get(id) ?? id.slice(0, 8))).join(", ")}` : "",
      slotWait(view.waitingForSlot),
      rejections > 0 ? `${rejections} rejections` : "",
    ].filter((fact) => fact !== "");
    return {
      ...EMPTY_ROW,
      id: `wave:${view.id}`,
      kind: "wave",
      type: "wave",
      mark: waveMark(view),
      time: Date.parse(ended ?? nowIso) - Date.parse(began ?? view.createdAt),
      count: { done: view.counts.done, total: view.counts.total, of: "tasks" },
      name: oneLine(name),
      description: oneLine(view.title),
      facts,
      cost: view.usage?.cost ?? null,
      status: waveStatus(view),
      open: !waveFinal(view.stage) && !isQueued,
      rows: waveChildren(wave),
    };
  };

  const plannedRow = (name: string, entry: PlannedRow): TreeRow => ({
    ...EMPTY_ROW,
    id: `planned:${entry.tag}`,
    kind: "planned",
    type: "wave",
    mark: "waiting",
    time: since(entry.at),
    name: oneLine(name),
    description: oneLine(entry.title),
    facts: entry.waits.length > 0 ? [`after ${entry.waits.join(", ")}`] : [],
    status: "planned",
  });

  /** The wall time of `waves`; when none began, the time since the earliest declaration. */
  const spanTime = (waves: readonly TreeWave[], planned: readonly PlannedRow[]): number => {
    if (waves.some(({ began }) => began !== null)) return wallTime(waves, now);
    const declared = [...waves.map(({ view }) => view.createdAt), ...planned.map((entry) => entry.at)].sort();
    return declared[0] === undefined ? 0 : since(declared[0]);
  };

  const milestoneRow = (item: Extract<Item, { kind: "milestone" }>, fold: boolean): TreeRow => {
    const views = wavesOf(item).map(({ view }) => view);
    const planned = plannedOf(item);
    const finals = views.filter((view) => waveFinal(view.stage)).length;
    const isWaiting = views.every((view) => waveFinal(view.stage) || view.stage === "queued");
    const mark: TreeMark = views.some(needsSupervisor) ? "attention" : isItemFinished(item) ? "done" : isWaiting ? "waiting" : "working";
    return {
      ...EMPTY_ROW,
      id: `group:${item.path}`,
      kind: "milestone",
      type: "milestone",
      mark,
      time: spanTime(wavesOf(item), planned),
      count: { done: finals, total: views.length + planned.length, of: "waves" },
      name: oneLine(item.name),
      cost: sumCost(views.map((view) => view.usage?.cost ?? null)),
      status: mark,
      rows: level(item.items, `${item.path}/`, fold),
    };
  };

  const itemRow = (item: Item, fold: boolean): TreeRow => {
    if (item.kind === "wave") return waveRow(item.name, item.wave);
    if (item.kind === "planned") return plannedRow(item.name, item.planned);
    return milestoneRow(item, fold);
  };

  /** `fold`: the finished items go under one `finished` row, newest first. */
  const level = (items: readonly Item[], path: string, fold: boolean): TreeRow[] => {
    if (!fold) return [...items].sort((a, b) => itemCreatedAt(b, "newest").localeCompare(itemCreatedAt(a, "newest"))).map((item) => itemRow(item, false));
    const open = items.filter((item) => !isItemFinished(item));
    const finished = items.filter(isItemFinished);
    const ordered = open.sort((a, b) => openOrder(a) - openOrder(b) || (openOrder(a) === 2 ? 0 : itemCreatedAt(a, "oldest").localeCompare(itemCreatedAt(b, "oldest"))));
    const rows = ordered.map((item) => itemRow(item, true));
    if (finished.length === 0) return rows;
    const waves = finished.flatMap(wavesOf);
    const done = waves.reduce((sum, { view }) => sum + view.counts.done, 0);
    const total = waves.reduce((sum, { view }) => sum + view.counts.total, 0);
    rows.push({
      ...EMPTY_ROW,
      id: `finished:${path}`,
      kind: "finished",
      type: "wave",
      time: spanTime(waves, []),
      count: { done, total, of: "tasks" },
      name: "Finished",
      description: `${waves.length}`,
      cost: path === "" ? null : sumCost(waves.map(({ view }) => view.usage?.cost ?? null)),
      open: false,
      rows: level(finished, path, false),
    });
    return rows;
  };

  return { level };
}

function plannerRow(planner: PlannerView): TreeRow {
  const agent = planner.agents.find((candidate) => candidate.type === "planner")!;
  const latest = planner.turns.at(-1)!;
  const hasFailed = latest.state !== "done" || latest.undeclared.length > 0;
  const mark: TreeMark = agent.active ? "working" : hasFailed ? "attention" : "waiting";
  return {
    ...EMPTY_ROW,
    ...agentNumbers(agent),
    id: `planner:${planner.plan}`,
    kind: "planner",
    mark,
    context: planner.context,
    name: "planner",
    description: oneLine(agent.description),
    at: agent.active ? null : latest.at,
    facts: [oneLine(planner.plan)],
    detail: { kind: "planner", id: planner.plan },
  };
}

/** The planner's row, followed by its architect's row once the architect took a turn. */
function plannerRows(planner: PlannerView): TreeRow[] {
  return planner.architect === null ? [plannerRow(planner)] : [plannerRow(planner), architectRow(planner)];
}

function architectRow(planner: PlannerView): TreeRow {
  const agent = planner.agents.find((candidate) => candidate.type === "architect")!;
  const latest = planner.architect!.turns.at(-1)!;
  const mark: TreeMark = agent.active ? "working" : latest.state === "done" ? "done" : "attention";
  return {
    ...EMPTY_ROW,
    ...agentNumbers(agent),
    id: `architect:${planner.plan}`,
    kind: "architect",
    mark,
    name: "architect",
    description: oneLine(agent.description),
    facts: [oneLine(planner.plan)],
    detail: { kind: "architect", id: planner.plan },
  };
}

type BrainstormItemRowFields = { description: unknown; status: string; open: boolean; rows: (id: string) => TreeRow[] };

function brainstormItemRow(parentId: string, name: string, fields: BrainstormItemRowFields): TreeRow {
  const id = `${parentId}/${name}`;
  const description = typeof fields.description === "string" ? oneLine(fields.description) : "";
  return { ...EMPTY_ROW, id, kind: "brainstorm-item", name, description, status: fields.status, open: fields.open, rows: fields.rows(id) };
}

/** The repository's brainstorm: one closed row of its linked tree (`brainstormTree`), an item under each place it links to. */
function brainstormRow(look: BrainstormLook): TreeRow {
  const byId = (record: keyof BrainstormLook["logs"], id: string): BrainstormItem => look.logs[record].items.find((item) => item.id === id)!;
  const leafRow = (parentId: string, record: "question" | "decision", id: string): TreeRow => {
    const item = byId(record, id);
    const status = record === "question" ? (item.state as string) : "";
    return brainstormItemRow(parentId, id, { description: item.title, status, open: false, rows: () => [] });
  };
  const ideaRow = (parentId: string, node: BrainstormIdeaNode): TreeRow => {
    const openQuestions = node.questions.filter((id) => byId("question", id).state === "open").length;
    return brainstormItemRow(parentId, node.idea, {
      description: byId("idea", node.idea).title,
      status: openQuestions > 0 ? `${openQuestions} open` : "",
      open: false,
      rows: (id) => [...node.questions.map((question) => leafRow(id, "question", question)), ...node.decisions.map((decision) => leafRow(id, "decision", decision))],
    });
  };
  const specificationRow = (parentId: string, node: BrainstormSpecificationNode): TreeRow =>
    brainstormItemRow(parentId, node.specification, {
      description: byId("specification", node.specification).title,
      status: "",
      open: true,
      rows: (id) => node.ideas.map((idea) => ideaRow(id, idea)),
    });
  const planRow = (node: BrainstormPlanNode): TreeRow => {
    const plan = node.plan === null ? null : byId("plan", node.plan);
    return brainstormItemRow("brainstorm", node.plan ?? node.plan_name, {
      description: plan === null ? "" : node.plan_name,
      status: plan?.approved === "yes" ? "approved" : "",
      open: true,
      rows: (id) => node.specifications.map((specification) => specificationRow(id, specification)),
    });
  };
  const tree = brainstormTree(look.logs);
  const rows = [
    ...tree.plans.map(planRow),
    ...tree.ideas.map((idea) => ideaRow("brainstorm", idea)),
    ...tree.questions.map((question) => leafRow("brainstorm", "question", question)),
    ...tree.decisions.map((decision) => leafRow("brainstorm", "decision", decision)),
  ];
  const specifications = look.logs.specification.items;
  const openQuestions = look.logs.question.items.filter((item) => item.state === "open").length;
  const counts = [
    `${look.logs.idea.items.length} ideas`,
    `${look.logs.question.items.length} questions (${openQuestions} open)`,
    `${look.logs.decision.items.length} decisions`,
    `${look.logs.plan.items.length} plans`,
    `${specifications.length} specifications`,
  ];
  return { ...EMPTY_ROW, id: "brainstorm", kind: "brainstorm", name: "brainstorm", description: counts.join(" · "), open: false, rows };
}

/** The tasks the session started outside a wave, newest first, under one closed row. `others`: `sessionAgents`. */
function tasksRow(others: readonly AgentRow[]): TreeRow[] {
  const taskAgents = others.filter((agent) => TASK_ROLES.includes(agent.type as TaskRole)).sort((a, b) => b.started.localeCompare(a.started));
  if (taskAgents.length === 0) return [];
  const rows = taskAgents.map((agent): TreeRow => ({ ...EMPTY_ROW, ...agentNumbers(agent), id: agent.id, kind: "task", mark: waveAgentMark(agent), name: "task", description: oneLine(agent.description), detail: { kind: "task", id: agent.id.slice(agent.id.indexOf(":") + 1) } }));
  return [{ ...EMPTY_ROW, id: "tasks", kind: "tasks", name: "Tasks", description: `· ${taskAgents.length}`, cost: sumCost(rows.map((row) => row.cost)), open: false, rows }];
}

/** A plan of the input with how many of its goals have a pending change (0: none). */
export type PendingPlan = { plan: string; goals: number };

/** What `factoryTree` is built from. */
export type TreeInput = { waves: readonly TreeWave[]; planners: readonly PlannerView[]; planned: readonly PlannedRow[]; others: readonly AgentRow[]; pending: readonly PendingPlan[]; brainstorm: BrainstormLook | null };

/** `others`: the agents outside the waves and planners (`sessionAgents`). `now`: ISO time, the end of everything still open. */
export function factoryTree(input: TreeInput, now: string): FactoryTree {
  const { waves, planners, planned, others, pending } = input;
  const nowMs = Date.parse(now);
  const tags = new Map(waves.map(({ view }) => [view.id, view.tag]));
  const tree = treeRows(tags, nowMs).level(tagTree(waves, planned), "", true);
  const finishedRow = tree.find((row) => row.kind === "finished");
  const isPlanFinished = (planner: PlannerView) => {
    const own = waves.filter(({ view }) => view.plan === planner.plan);
    const isActive = planner.agents.some((agent) => agent.type === "planner" && agent.active);
    return !isActive && own.length > 0 && own.every(({ view }) => waveFinal(view.stage)) && (planner.turns.at(-1)?.undeclared.length ?? 0) === 0;
  };
  // A finished plan's planner goes under the finished row, so only planners of open plans stand at the top.
  const finishedPlanners = finishedRow === undefined ? [] : planners.filter(isPlanFinished);
  if (finishedRow !== undefined) finishedRow.rows = [...finishedPlanners.flatMap(plannerRows), ...finishedRow.rows];
  const brainstormRows = input.brainstorm === null ? [] : [brainstormRow(input.brainstorm)];
  const rows = [...tasksRow(others), ...brainstormRows, ...planners.filter((planner) => !finishedPlanners.includes(planner)).flatMap(plannerRows), ...tree];

  const agents = [...waves.flatMap((wave) => wave.agents), ...planners.flatMap((planner) => planner.agents), ...others];
  const time = wallTime(waves, nowMs);
  const tasks = waves.reduce((sum, { view }) => sum + view.counts.done, 0);
  const costs = [...waves.map(({ view }) => view.usage?.cost ?? null), ...planners.map((planner) => planner.usage?.cost ?? null), ...others.map((agent) => agent.usage?.cost ?? null)];
  const cost = sumCost(costs) ?? 0;
  const finals = waves.filter(({ view }) => waveFinal(view.stage)).length;
  const header: TreeHeader = {
    time,
    count: { done: finals, total: waves.length + planned.length, of: "waves" },
    cost,
    active: agents.filter((agent) => agent.active).length,
    tasks,
    costPerTask: tasks === 0 ? null : cents(cost / tasks),
    timePerTask: tasks === 0 ? null : time / tasks,
    pending: {
      goals: pending.reduce((sum, entry) => sum + entry.goals, 0),
      plans: pending.filter((entry) => entry.goals > 0).map((entry) => entry.plan),
    },
  };
  return { header, rows };
}

/** `others`: the agents outside the waves and planners (`sessionAgents`). */
export function agentTable(waves: readonly Pick<WaveLook, "agents">[], planners: readonly PlannerView[], others: readonly AgentRow[]): AgentTable {
  const all = [...waves.flatMap((wave) => wave.agents), ...planners.flatMap((planner) => planner.agents), ...others];
  const rows = all.sort((a, b) => a.started.localeCompare(b.started));
  const foot = new Map<AgentRow["type"], AgentTable["foot"][number]>();
  for (const row of rows) {
    const entry = foot.get(row.type) ?? { type: row.type, count: 0, cost: 0, time: 0 };
    foot.set(row.type, entry);
    entry.count += 1;
    entry.cost = cents(entry.cost + (row.usage?.cost ?? 0));
    entry.time += row.time;
  }
  return { rows, foot: [...foot.values()] };
}
