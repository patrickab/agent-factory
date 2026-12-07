/**
 * The brainstorm's relation graph: brainstorm records, waves of its plans and tasks as nodes, each with the ids it
 * comes from (`from`, one relation kind over the record links, goals' `from` and tasks' `from`).
 * Ideas, decisions, specifications and plan records get a WorkState and a cost from the work items they lead to.
 * Pure: `brainstormAnswer` (wave-views.ts) gathers the input. `from` may hold cycles: every walk keeps a visited set.
 */
import type { Item } from "memory-store";
import { BRAINSTORM_RECORDS, type BrainstormLook, type BrainstormRecordName } from "./brainstorm.ts";
import type { Goal } from "./plan-file.ts";
import type { State } from "./state.ts";
import { cents } from "./util.ts";
import type { WaveStage } from "./waves.ts";

export type GraphNodeKind = BrainstormRecordName | "wave" | "task";
export type WorkState = "brainstorm" | "planned" | "factory" | "landed";
export type GraphNode = { kind: GraphNodeKind; id: string; title: string; state: string; cost: number; from: string[] };
export type BrainstormGraph = { nodes: GraphNode[]; roots: string[] };
export type GraphTaskInput = { id: string; title: string; state: State | "pending"; cost: number };
export type GraphWaveInput = { id: string; tag: string; title: string; planName: string; stage: WaveStage; goals: string[]; cost: number; tasks: GraphTaskInput[] };
export type GraphPlanInput = { planName: string; goals: Goal[]; landed: boolean };
export type BrainstormGraphInput = { logs: BrainstormLook["logs"]; plans: GraphPlanInput[]; waves: GraphWaveInput[]; tasks: (GraphTaskInput & { from: string[] })[] };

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
  for (const name of BRAINSTORM_RECORDS) {
    for (const item of input.logs[name].items) {
      const title = name === "plan" ? String(item.plan_name) : String(item.title);
      const state = name === "question" ? String(item.state) : "";
      draft.push({ node: { kind: name, id: item.id, title, state, cost: 0, from: [] }, parents: recordParents(name, item), work: null });
    }
  }
  for (const wave of input.waves) {
    const work = { isLanded: wave.stage === "merged" && landedPlans.has(wave.planName), isCancelled: wave.stage === "cancelled" };
    const node = { kind: "wave" as const, id: wave.id, title: `${wave.tag}: ${wave.title}`, state: wave.stage, cost: wave.cost, from: [] };
    draft.push({ node, parents: [...planRecordIds(wave.planName), ...goalFrom(wave)], work });
    for (const task of wave.tasks) draft.push({ node: { kind: "task", id: task.id, title: task.title, state: task.state, cost: task.cost, from: [] }, parents: [wave.id], work: null });
  }
  for (const task of input.tasks) {
    const work = { isLanded: task.state === "done", isCancelled: task.state === "cancelled" };
    draft.push({ node: { kind: "task", id: task.id, title: task.title, state: task.state, cost: task.cost, from: [] }, parents: task.from, work });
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

  const workById = new Map(draft.flatMap(({ node, work }) => (work === null ? [] : [[node.id, { work, cost: node.cost }] as const])));
  const goalFromIds = new Set(input.plans.flatMap((plan) => plan.goals.flatMap((goal) => goal.from ?? [])));
  const workState = (id: string, descendants: Set<string>, liveWork: WorkItem[]): WorkState => {
    if (liveWork.length > 0) return liveWork.every((work) => work.isLanded) ? "landed" : "factory";
    const isNamedInGoal = [id, ...descendants].some((relatedId) => goalFromIds.has(relatedId));
    return isNamedInGoal ? "planned" : "brainstorm";
  };
  for (const { node } of draft) {
    if (node.kind === "wave" || node.kind === "task" || node.kind === "question") continue;
    const descendants = descendantsOf(node.id);
    const workItems = [...descendants].flatMap((id) => workById.get(id) ?? []);
    node.state = workState(node.id, descendants, workItems.map(({ work }) => work).filter((work) => !work.isCancelled));
    node.cost = cents(workItems.reduce((sum, { cost }) => sum + cost, 0));
  }

  const nodes = draft.map(({ node }) => node);
  return { nodes, roots: nodes.filter((node) => node.from.length === 0).map((node) => node.id) };
}
