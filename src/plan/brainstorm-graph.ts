/**
 * The brainstorm's relation graph: brainstorm records, waves of its plans and tasks as nodes, each with the ids it
 * comes from (`from`, one relation kind over the record links, the specifications a wave serves and tasks' `from`).
 * Every node gets one `status`: a question's open or answered (answered while a live decision closes it), a plan's its
 * plan's status from its stores (`GraphPlanInput`), any other node's derived for its subtree; `needsOwner` marks an open
 * question or an unapproved plan. A link to an id of no node is listed in the node's `missing`. Ideas, decisions and
 * specifications get a cost from the agents of the work items they lead to; plans, waves and tasks from the agents
 * below them: each the `runsUsage` (metrics.ts) of those agents' runs, every run once, null while none is known.
 * Work in a subtree: a started plan's records (landed with their plan, so records above an approved plan without waves
 * read building; ignored when their plan is cancelled), a wave and its tasks (landed when its plan is landed, ignored
 * when cancelled), a standalone task. A cancelled plan's specification without live work below reads cancelled.
 * Timeline: waves and tasks carry the span (and a merged task its commit) their input gives; an agent's span runs from
 * its start to null while active, else to its last recorded fact (`lastFact`), never earlier than its start. A plan's
 * own agents hang under every wave of the plan's specifications, under its plan records while it has none; agent nodes
 * are listed by start, so those of one parent are too. An orchestrator's and a reviewer's title is "".
 * Pure: `brainstormAnswer` (views/brainstorm-answer.ts) gathers the input. `from` may hold cycles: every walk keeps a visited set.
 */
import type { Item } from "memory-store";
import { type AgentRow, BRAINSTORM_RECORDS, type BrainstormGraph, type BrainstormLook, type BrainstormRecordName, type GraphCommit, type GraphNode, type GraphNodeKind, type GraphSpan, type GraphStatus, type State, type WaveStage } from "../answers.ts";
import { runsUsage } from "../agents/metrics.ts";
import { cacheHitRate } from "../base/util.ts";

/** `span` null before the task started; `commit` once its change merged. */
export type GraphTaskInput = { id: string; title: string; state: State | "pending"; span: GraphSpan | null; commit?: GraphCommit };
/** `span` null before the wave started. */
export type GraphWaveInput = { id: string; tag: string; title: string; planName: string; stage: WaveStage; specifications: string[]; span: GraphSpan | null; tasks: GraphTaskInput[] };
/**
 * A plan's status from its stores: `planned` names none, `building` names some not all landed, `landed` all landed,
 * `cancelled` every store has waves, all cancelled, and none landed.
 */
export type PlanStatus = "planned" | "building" | "landed" | "cancelled";
export type GraphPlanInput = { planName: string; status: PlanStatus };
/**
 * An agent's run belongs to its plan (`planName`) or to the wave or task `parentId`. `lastFact`: the time of the last
 * fact its records hold of its run, null when they hold none.
 */
export type GraphAgentInput = { run: AgentRow; lastFact: string | null } & ({ planName: string } | { parentId: string });
export type BrainstormGraphInput = { logs: BrainstormLook["logs"]; plans: GraphPlanInput[]; waves: GraphWaveInput[]; tasks: (GraphTaskInput & { from: string[] })[]; agents: GraphAgentInput[] };

type WorkItem = { isLanded: boolean; isCancelled: boolean };

/** The work a plan's record stands for: none before a store, cancelled with an abandoned plan. */
const planRecordWork = (planStatus: PlanStatus): WorkItem | null =>
  planStatus === "planned" ? null : { isLanded: planStatus === "landed", isCancelled: planStatus === "cancelled" };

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
  const newNode = (kind: GraphNodeKind, id: string, title: string, state: string | null, status: GraphStatus = "decided", needsOwner = false): GraphNode => ({ kind, id, title, state, status, cost: null, tokens: null, from: [], missing: [], needsOwner });
  const taskNode = (task: GraphTaskInput): GraphNode => ({ ...newNode("task", task.id, task.title, task.state), span: task.span, ...(task.commit ? { commit: task.commit } : {}) });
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
        const work = planRecordWork(planStatus);
        if (work !== null) workStatusItems.set(item.id, work);
      }
      if (name === "specification") {
        const work = planRecordWork(planStatusOf(String(item.plan_name)));
        if (work !== null) workStatusItems.set(item.id, work);
      }
      draft.push({ node: newNode(name, item.id, title, null, status, needsOwner), parents: recordParents(name, item), work: null });
    }
  }
  for (const wave of input.waves) {
    const work = { isLanded: planStatusOf(wave.planName) === "landed", isCancelled: wave.stage === "cancelled" };
    const node = { ...newNode("wave", wave.id, `${wave.tag}: ${wave.title}`, wave.stage), span: wave.span };
    workStatusItems.set(wave.id, work);
    draft.push({ node, parents: [...planRecordIds(wave.planName), ...wave.specifications], work });
    for (const task of wave.tasks) {
      workStatusItems.set(task.id, work);
      draft.push({ node: taskNode(task), parents: [wave.id], work: null });
    }
  }
  for (const task of input.tasks) {
    const work = { isLanded: task.state === "done", isCancelled: task.state === "cancelled" };
    workStatusItems.set(task.id, work);
    draft.push({ node: taskNode(task), parents: task.from, work });
  }
  const runs = new Map<string, AgentRow>();
  const usageOf = (node: GraphNode, agentIds: Iterable<string>) => {
    const usage = runsUsage([...agentIds].map((id) => runs.get(id)!));
    node.cost = usage?.cost ?? null;
    node.tokens = usage === null ? null : { input: usage.input, output: usage.output, cacheWrite: usage.cacheWrite, cacheRead: usage.cacheRead };
  };
  const planAgentParents = (planName: string): string[] => {
    const specificationWaves = input.waves.filter((wave) => wave.planName === planName && wave.specifications.length > 0);
    return specificationWaves.length > 0 ? specificationWaves.map((wave) => wave.id) : planRecordIds(planName);
  };
  const agentsByStart = input.agents.toSorted((a, b) => a.run.started.localeCompare(b.run.started));
  for (const { run, lastFact, ...parent } of agentsByStart) {
    const isUntitled = run.type === "orchestrator" || run.type === "reviewer";
    const node = newNode("agent", run.id, isUntitled ? "" : run.description, run.status);
    runs.set(run.id, run);
    usageOf(node, [run.id]);
<<<<<<< 455dcdc2dab542a7083e6be47d42d1ce6b5b2f5f
    node.agent = { role: run.type, tier: run.agent?.tier ?? null, model: run.agent?.model ?? null, thinking: run.agent?.thinking ?? null, cacheShare: cacheHitRate(run.firstTurn), handle: run.id };
    const isFactBeforeStart = lastFact === null || lastFact < run.started;
    node.span = { start: run.started, end: run.active ? null : isFactBeforeStart ? run.started : lastFact };
    draft.push({ node, parents: "planName" in parent ? planAgentParents(parent.planName) : [parent.parentId], work: null });
=======
    node.agent = { role: run.type, tier: run.agent?.tier ?? null, model: run.agent?.model ?? null, thinking: run.agent?.thinking ?? null, cacheShare: cacheHitRate(run.firstTurn), handle: run.id, sessionIds: run.sessionIds };
    draft.push({ node, parents: "planName" in parent ? planRecordIds(parent.planName) : [parent.parentId], work: null });
>>>>>>> 4140cf781751407a56cd285eaf752a2512971e64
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
  const agentsBelow = (id: string) => [...descendantsOf(id)].filter((member) => runs.has(member));
  for (const { node } of draft.filter(({ node }) => sumsAgents(node))) usageOf(node, agentsBelow(node.id));

  const workNodes = new Set(draft.flatMap(({ node, work }) => (work === null ? [] : [node.id])));
  const sumsWork = (node: GraphNode) => node.kind === "idea" || node.kind === "decision" || node.kind === "specification";
  for (const { node } of draft.filter(({ node }) => sumsWork(node))) {
    const workItems = [...descendantsOf(node.id)].filter((id) => workNodes.has(id));
    // A set: a work item reached on two paths counts its agents once.
    usageOf(node, new Set(workItems.flatMap(agentsBelow)));
  }

  const statusOf = (node: GraphNode, subtree: GraphNode[]): GraphStatus => {
    if (node.kind === "question") return node.status;
    if (node.kind === "agent") return nodeById.get(node.from[0] ?? "")?.status ?? "decided";
    if (parkedIdeas.has(node.id)) return "parked";
    if (subtree.some((member) => member.kind === "question" && member.status === "open")) return "open";
    const planStatus = planRecordStatuses.get(node.id);
    if (planStatus !== undefined) return planStatus;
    const liveWorkOf = (members: GraphNode[]) => members.flatMap((member) => workStatusItems.get(member.id) ?? []).filter((work) => !work.isCancelled);
    // A specification's own entry stands for its plan's status: it counts only when no live work lies below it.
    const ownWork = liveWorkOf(subtree.filter((member) => member !== node));
    const liveWork = ownWork.length > 0 ? ownWork : liveWorkOf(subtree);
    if (liveWork.length > 0) return liveWork.every((work) => work.isLanded) ? "landed" : "building";
    const isCancelledWork = (member: GraphNode) => workStatusItems.get(member.id)?.isCancelled === true;
    if (node.kind === "specification" && isCancelledWork(node)) return "cancelled";
    // A cancelled plan and its specifications are no planning for the nodes above them.
    const isLivePlanning = (member: GraphNode) => (member.kind === "specification" || member.kind === "plan") && !isCancelledWork(member);
    return subtree.some(isLivePlanning) ? "planned" : "decided";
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
