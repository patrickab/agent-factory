/**
 * The brainstorm's relation graph: brainstorm records, waves of its plans and tasks as nodes, each with the ids it
 * comes from (`from`, one relation kind over the record links, goals' `from` and tasks' `from`).
 * Every node gets a `status` derived for its subtree and `needsOwner` (an open question or an unapproved plan).
 * Ideas, decisions, specifications and plan records get a WorkState and a cost from the work items they lead to.
 * Pure: `brainstormAnswer` (wave-views.ts) gathers the input. `from` may hold cycles: every walk keeps a visited set.
 */
import type { Item } from "memory-store";
import { BRAINSTORM_RECORDS, type BrainstormLook, type BrainstormRecordName } from "./brainstorm.ts";
import type { Goal } from "./plan-file.ts";
import type { State } from "./state.ts";
import { cacheHitRate, cents } from "./util.ts";
import type { AgentRow } from "./wave-views.ts";
import type { WaveStage } from "./waves.ts";

export type GraphNodeKind = BrainstormRecordName | "wave" | "task" | "agent";
export type WorkState = "brainstorm" | "planned" | "factory" | "landed";
type GraphStatus = "parked" | "open" | "decided" | "planned" | "building" | "landed";
type GraphTokens = { input: number; output: number };
/** An agent node's launch (null while none is recorded), first-request cache share and its `contexts.get` handle. */
type GraphAgent = { role: AgentRow["type"]; tier: string | null; model: string | null; thinking: string | null; cacheShare: number | null; handle: string };
/**
 * `cost` and `tokens`: an agent's own; a plan's, wave's and task's sum of the agents below it.
 * `needsOwnerCount` (roots only): nodes needing the owner in the root's subtree, the root included.
 */
export type GraphNode = { kind: GraphNodeKind; id: string; title: string; state: string; cost: number; tokens: GraphTokens; from: string[]; status: GraphStatus; needsOwner: boolean; needsOwnerCount?: number; agent?: GraphAgent };
export type BrainstormGraph = { nodes: GraphNode[]; roots: string[] };
export type GraphTaskInput = { id: string; title: string; state: State | "pending" };
export type GraphWaveInput = { id: string; tag: string; title: string; planName: string; stage: WaveStage; goals: string[]; tasks: GraphTaskInput[] };
export type GraphPlanInput = { planName: string; goals: Goal[]; landed: boolean };
/** An agent hangs under its plan's plan records (`planName`) or under the wave or task `parentId`. */
export type GraphAgentInput = { row: AgentRow } & ({ planName: string } | { parentId: string });
export type BrainstormGraphInput = { logs: BrainstormLook["logs"]; plans: GraphPlanInput[]; waves: GraphWaveInput[]; tasks: (GraphTaskInput & { from: string[] })[]; agents: GraphAgentInput[] };

type WorkItem = { isLanded: boolean; isCancelled: boolean };

const idsOf = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : []);

export function brainstormGraph(input: BrainstormGraphInput): BrainstormGraph {
  const planRecordIds = (planName: string) => input.logs.plan.items.filter((item) => item.plan_name === planName).map((item) => item.id);
  const recordParents = (name: BrainstormRecordName, item: Item): string[] => {
    const from = idsOf(item.from);
    if (name === "question") return [...idsOf(item.idea), ...from];
    if (name === "decision") return [...idsOf(item.closes_questions), ...idsOf(item.ideas), ...from];
    if (name === "specification") return [...idsOf(item.ideas), ...planRecordIds(String(item.plan_name)), ...from];
    return from;
  };
  const goalFrom = (wave: GraphWaveInput): string[] => {
    const goals = input.plans.find((plan) => plan.planName === wave.planName)?.goals ?? [];
    return wave.goals.flatMap((goalId) => goals.find((goal) => goal.id === goalId)?.from ?? []);
  };
  const landedPlans = new Set(input.plans.filter((plan) => plan.landed).map((plan) => plan.planName));

  const draft: { node: GraphNode; parents: string[]; work: WorkItem | null }[] = [];
  const newNode = (kind: GraphNodeKind, id: string, title: string, state: string, needsOwner = false): GraphNode => ({ kind, id, title, state, cost: 0, tokens: { input: 0, output: 0 }, from: [], status: "decided", needsOwner });
  const parkedIdeas = new Set<string>();
  const workStatusItems = new Map<string, WorkItem>();
  for (const name of BRAINSTORM_RECORDS) {
    for (const item of input.logs[name].items) {
      const title = name === "plan" ? String(item.plan_name) : String(item.title);
      const state = name === "question" ? String(item.state) : "";
      const needsOwner = (name === "question" && item.state === "open") || (name === "plan" && item.approved !== "yes");
      if (name === "idea" && item.parked === "yes") parkedIdeas.add(item.id);
      draft.push({ node: newNode(name, item.id, title, state, needsOwner), parents: recordParents(name, item), work: null });
    }
  }
  for (const wave of input.waves) {
    const work = { isLanded: wave.stage === "merged" && landedPlans.has(wave.planName), isCancelled: wave.stage === "cancelled" };
    const node = newNode("wave", wave.id, `${wave.tag}: ${wave.title}`, wave.stage);
    workStatusItems.set(wave.id, work);
    draft.push({ node, parents: [...planRecordIds(wave.planName), ...goalFrom(wave)], work });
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
  for (const { node, parents } of draft) node.from = [...new Set(parents)].filter((id) => id !== node.id && nodeIds.has(id));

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

  const workById = new Map(draft.flatMap(({ node, work }) => (work === null ? [] : [[node.id, { work, node }] as const])));
  const goalFromIds = new Set(input.plans.flatMap((plan) => plan.goals.flatMap((goal) => goal.from ?? [])));
  const workState = (id: string, descendants: Set<string>, liveWork: WorkItem[]): WorkState => {
    if (liveWork.length > 0) return liveWork.every((work) => work.isLanded) ? "landed" : "factory";
    const isNamedInGoal = [id, ...descendants].some((relatedId) => goalFromIds.has(relatedId));
    return isNamedInGoal ? "planned" : "brainstorm";
  };
  for (const { node } of draft) {
    if (node.kind === "wave" || node.kind === "task" || node.kind === "question" || node.kind === "agent") continue;
    const descendants = descendantsOf(node.id);
    const workItems = [...descendants].flatMap((id) => workById.get(id) ?? []);
    node.state = workState(node.id, descendants, workItems.map(({ work }) => work).filter((work) => !work.isCancelled));
    if (node.kind === "plan") continue;
    node.cost = cents(workItems.reduce((sum, { node: workNode }) => sum + workNode.cost, 0));
    node.tokens = { input: workItems.reduce((sum, { node: workNode }) => sum + workNode.tokens.input, 0), output: workItems.reduce((sum, { node: workNode }) => sum + workNode.tokens.output, 0) };
  }

  const statusOf = (node: GraphNode, subtree: GraphNode[]): GraphStatus => {
    if (parkedIdeas.has(node.id)) return "parked";
    if (subtree.some((member) => member.kind === "question" && member.state === "open")) return "open";
    const liveWork = subtree.flatMap((member) => workStatusItems.get(member.id) ?? []).filter((work) => !work.isCancelled);
    if (liveWork.length > 0) return liveWork.every((work) => work.isLanded) ? "landed" : "building";
    return subtree.some((member) => member.kind === "specification" || member.kind === "plan") ? "planned" : "decided";
  };
  const subtreeOf = (node: GraphNode): GraphNode[] => [node, ...[...descendantsOf(node.id)].map((id) => nodeById.get(id)!)];
  for (const { node } of draft) {
    const subtree = subtreeOf(node);
    node.status = node.kind === "agent" ? (nodeById.get(node.from[0] ?? "")?.status ?? "decided") : statusOf(node, subtree);
    if (node.from.length === 0) node.needsOwnerCount = subtree.filter((member) => member.needsOwner).length;
  }

  const nodes = draft.map(({ node }) => node);
  return { nodes, roots: nodes.filter((node) => node.from.length === 0).map((node) => node.id) };
}
