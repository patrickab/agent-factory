/**
 * The brainstorm's relation graph: brainstorm records, waves of its plans and tasks as nodes, each with the ids it
 * comes from (`from`, one relation kind over the record links, the specifications a wave serves and tasks' `from`).
 * Every node gets one `status`: a question's open or answered (answered while a live decision closes it), a plan's its
 * plan's status from its stores (`GraphPlanInput`), any other node's derived for its subtree; `needsOwner` marks an open
 * question or an unapproved plan. A link to an id of no node is listed in the node's `missing`. Ideas, decisions and
 * specifications get a cost from the work items they lead to.
 * Work in a subtree: a started plan's records (landed with their plan, so records above an approved plan without waves
 * read building), a wave and its tasks (landed when its plan is landed, ignored when cancelled), a standalone task.
 * Pure: `brainstormAnswer` (wave-views.ts) gathers the input. `from` may hold cycles: every walk keeps a visited set.
 */
import type { Item } from "memory-store";
import { BRAINSTORM_RECORDS, type BrainstormLook, type BrainstormRecordName } from "./brainstorm.ts";
import type { State } from "./state.ts";
import { cacheHitRate, cents } from "./util.ts";
import type { AgentRow } from "./wave-views.ts";
import type { WaveStage } from "./waves.ts";

export type GraphNodeKind = BrainstormRecordName | "wave" | "task" | "agent";
type GraphStatus = "parked" | "open" | "answered" | "decided" | "planned" | "building" | "landed";
type GraphTokens = { input: number; output: number };
/** An agent node's launch (null while none is recorded), first-request cache share and its `contexts.get` handle. */
type GraphAgent = { role: AgentRow["type"]; tier: string | null; model: string | null; thinking: string | null; cacheShare: number | null; handle: string };
/**
 * `state`: a wave's stage, a task's state, an agent's status; null for a brainstorm record.
 * `cost` and `tokens`: an agent's own; a plan's, wave's and task's sum of the agents below it.
 * `needsOwnerCount` (roots only): nodes needing the owner in the root's subtree, the root included.
 */
export type GraphNode = { kind: GraphNodeKind; id: string; title: string; state: string | null; status: GraphStatus; cost: number; tokens: GraphTokens; from: string[]; missing: string[]; needsOwner: boolean; needsOwnerCount?: number; agent?: GraphAgent };
export type BrainstormGraph = { nodes: GraphNode[]; roots: string[] };
export type GraphTaskInput = { id: string; title: string; state: State | "pending" };
export type GraphWaveInput = { id: string; tag: string; title: string; planName: string; stage: WaveStage; specifications: string[]; tasks: GraphTaskInput[] };
/** A plan's status from its stores: `planned` names none, `building` names some not all landed, `landed` all landed. */
export type PlanStatus = "planned" | "building" | "landed";
export type GraphPlanInput = { planName: string; status: PlanStatus };
/** An agent hangs under its plan's plan records (`planName`) or under the wave or task `parentId`. */
export type GraphAgentInput = { row: AgentRow } & ({ planName: string } | { parentId: string });
export type BrainstormGraphInput = { logs: BrainstormLook["logs"]; plans: GraphPlanInput[]; waves: GraphWaveInput[]; tasks: (GraphTaskInput & { from: string[] })[]; agents: GraphAgentInput[] };

type WorkItem = { isLanded: boolean; isCancelled: boolean };

const idsOf = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : []);

/** A node's title: a plan's name, a point's or a feedback's kind and text, every other record's title. */
function recordTitle(name: BrainstormRecordName, item: Item): string {
  if (name === "plan") return String(item.plan_name);
  if (name === "point") return `${String(item.kind)}: ${String(item.text)}`;
  if (name === "feedback") return `${String(item.kind)}: ${String(item.what)}`;
  return String(item.title);
}

export function brainstormGraph(input: BrainstormGraphInput): BrainstormGraph {
  const planRecordIds = (planName: string) => input.logs.plan.items.filter((item) => item.plan_name === planName).map((item) => item.id);
  const recordParents = (name: BrainstormRecordName, item: Item): string[] => {
    const from = idsOf(item.from);
    if (name !== "specification") return from;
    return [...new Set([...planRecordIds(String(item.plan_name)), ...from])];
  };
  const planStatuses = new Map(input.plans.map((plan) => [plan.planName, plan.status]));
  const planStatusOf = (planName: string): PlanStatus => planStatuses.get(planName) ?? "planned";
  const planRecordStatuses = new Map<string, PlanStatus>();
  const answeredQuestions = new Set(input.logs.decision.items.flatMap((decision) => idsOf(decision.from)));

  const draft: { node: GraphNode; parents: string[]; work: WorkItem | null }[] = [];
  const newNode = (kind: GraphNodeKind, id: string, title: string, state: string | null, status: GraphStatus = "decided", needsOwner = false): GraphNode => ({ kind, id, title, state, status, cost: 0, tokens: { input: 0, output: 0 }, from: [], missing: [], needsOwner });
  const parkedIdeas = new Set<string>();
  const workStatusItems = new Map<string, WorkItem>();
  for (const name of BRAINSTORM_RECORDS) {
    for (const item of input.logs[name].items) {
      const title = recordTitle(name, item);
      const isOpenQuestion = name === "question" && !answeredQuestions.has(item.id);
      const questionStatus = isOpenQuestion ? "open" : "answered";
      const status = name === "question" ? questionStatus : "decided";
      const needsOwner = isOpenQuestion || (name === "plan" && item.approved !== "yes");
      if (name === "idea" && item.parked === "yes") parkedIdeas.add(item.id);
      if (name === "plan") {
        const planStatus = planStatusOf(String(item.plan_name));
        planRecordStatuses.set(item.id, planStatus);
        // Status only, not `draft.work`: the plan's cost already sums its waves', which are work nodes themselves.
        if (planStatus !== "planned") workStatusItems.set(item.id, { isLanded: planStatus === "landed", isCancelled: false });
      }
      draft.push({ node: newNode(name, item.id, title, null, status, needsOwner), parents: recordParents(name, item), work: null });
    }
  }
  for (const wave of input.waves) {
    const work = { isLanded: planStatusOf(wave.planName) === "landed", isCancelled: wave.stage === "cancelled" };
    const node = newNode("wave", wave.id, `${wave.tag}: ${wave.title}`, wave.stage);
    workStatusItems.set(wave.id, work);
    draft.push({ node, parents: [...planRecordIds(wave.planName), ...wave.specifications], work });
    for (const task of wave.tasks) {
      workStatusItems.set(task.id, work);
      draft.push({ node: newNode("task", task.id, task.title, task.state), parents: [wave.id], work: null });
    }
  }
  for (const task of input.tasks) {
    const work = { isLanded: task.state === "done", isCancelled: task.state === "cancelled" };
    workStatusItems.set(task.id, work);
    draft.push({ node: newNode("task", task.id, task.title, task.state), parents: task.from, work });
  }
  for (const { row, ...parent } of input.agents) {
    const node = newNode("agent", row.id, row.description, row.status);
    node.cost = row.usage?.cost ?? 0;
    node.tokens = { input: row.usage?.input ?? 0, output: row.usage?.output ?? 0 };
    node.agent = { role: row.type, tier: row.agent?.tier ?? null, model: row.agent?.model ?? null, thinking: row.agent?.thinking ?? null, cacheShare: cacheHitRate(row.firstTurn), handle: row.id };
    draft.push({ node, parents: "planName" in parent ? planRecordIds(parent.planName) : [parent.parentId], work: null });
  }

  const nodeIds = new Set(draft.map(({ node }) => node.id));
  for (const { node, parents } of draft) {
    const linked = [...new Set(parents)].filter((id) => id !== node.id);
    node.from = linked.filter((id) => nodeIds.has(id));
    node.missing = linked.filter((id) => !nodeIds.has(id));
  }

  const children = new Map<string, string[]>();
  for (const { node } of draft) for (const parent of node.from) children.set(parent, [...(children.get(parent) ?? []), node.id]);
  const descendantsOf = (id: string): Set<string> => {
    const visited = new Set<string>();
    const pending = [...(children.get(id) ?? [])];
    while (pending.length > 0) {
      const next = pending.pop()!;
      if (next === id || visited.has(next)) continue;
      visited.add(next);
      pending.push(...(children.get(next) ?? []));
    }
    return visited;
  };

  const nodeById = new Map(draft.map(({ node }) => [node.id, node]));
  const sumsAgents = (node: GraphNode) => node.kind === "plan" || node.kind === "wave" || node.kind === "task";
  for (const { node } of draft.filter(({ node }) => sumsAgents(node))) {
    const agents = [...descendantsOf(node.id)].map((id) => nodeById.get(id)!).filter((member) => member.kind === "agent");
    node.cost = cents(agents.reduce((sum, agent) => sum + agent.cost, 0));
    node.tokens = { input: agents.reduce((sum, agent) => sum + agent.tokens.input, 0), output: agents.reduce((sum, agent) => sum + agent.tokens.output, 0) };
  }

  const workNodes = new Set(draft.flatMap(({ node, work }) => (work === null ? [] : [node.id])));
  const sumsWork = (node: GraphNode) => node.kind === "idea" || node.kind === "decision" || node.kind === "specification";
  for (const { node } of draft.filter(({ node }) => sumsWork(node))) {
    const workItems = [...descendantsOf(node.id)].filter((id) => workNodes.has(id)).map((id) => nodeById.get(id)!);
    node.cost = cents(workItems.reduce((sum, workNode) => sum + workNode.cost, 0));
    node.tokens = { input: workItems.reduce((sum, workNode) => sum + workNode.tokens.input, 0), output: workItems.reduce((sum, workNode) => sum + workNode.tokens.output, 0) };
  }

  const statusOf = (node: GraphNode, subtree: GraphNode[]): GraphStatus => {
    if (node.kind === "question") return node.status;
    if (node.kind === "agent") return nodeById.get(node.from[0] ?? "")?.status ?? "decided";
    if (parkedIdeas.has(node.id)) return "parked";
    if (subtree.some((member) => member.kind === "question" && member.status === "open")) return "open";
    const planStatus = planRecordStatuses.get(node.id);
    if (planStatus !== undefined) return planStatus;
    const liveWork = subtree.flatMap((member) => workStatusItems.get(member.id) ?? []).filter((work) => !work.isCancelled);
    if (liveWork.length > 0) return liveWork.every((work) => work.isLanded) ? "landed" : "building";
    return subtree.some((member) => member.kind === "specification" || member.kind === "plan") ? "planned" : "decided";
  };
  const subtreeOf = (node: GraphNode): GraphNode[] => [node, ...[...descendantsOf(node.id)].map((id) => nodeById.get(id)!)];
  for (const { node } of draft) {
    const subtree = subtreeOf(node);
    node.status = statusOf(node, subtree);
    if (node.from.length === 0) node.needsOwnerCount = subtree.filter((member) => member.needsOwner).length;
  }

  const nodes = draft.map(({ node }) => node);
  return { nodes, roots: nodes.filter((node) => node.from.length === 0).map((node) => node.id) };
}

/** The graph of the brainstorm records alone, without the work they reached. */
export function recordGraph(logs: BrainstormLook["logs"]): BrainstormGraph {
  return brainstormGraph({ logs, plans: [], waves: [], tasks: [], agents: [] });
}
