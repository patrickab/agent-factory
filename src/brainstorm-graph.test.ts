import { describe, expect, test } from "bun:test";
import type { Item } from "memory-store";
import type { AgentRow } from "./wave-views.ts";
import { brainstormGraph, type BrainstormGraphInput, type GraphAgentInput, type GraphPlanInput, type GraphWaveInput } from "./brainstorm-graph.ts";
import type { WaveStage } from "./waves.ts";

type Logs = BrainstormGraphInput["logs"];
const items = (...fields: Record<string, unknown>[]) => ({ seq: fields.length, items: fields.map((field) => ({ from: [], ...field }) as unknown as Item) });
const logsOf = (partial: Partial<Logs>): Logs => ({ idea: items(), question: items(), decision: items(), plan: items(), specification: items(), ...partial });
const wave = (stage: WaveStage, goals: string[]): GraphWaveInput => ({ id: "w1", tag: "p/w1", title: "feat", planName: "p", stage, goals, tasks: [{ id: "t1", title: "task", state: "pending" }] });
const plan = (goalFrom: string[] | null, landed = false): GraphPlanInput => ({ planName: "p", goals: goalFrom === null ? [] : [{ id: "g1", title: "goal", requirements: ["r"], from: goalFrom }], landed });
const agentIn = (id: string, cost: number, parent: { parentId: string } | { planName: string }, type: AgentRow["type"] = "coder"): GraphAgentInput => ({
  row: { id, type, started: "", time: 0, agent: { tier: "big", model: "a/b", thinking: "high" }, wave: null, usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost }, context: null, cacheHit: null, firstTurn: { input: 50, output: 1, cacheRead: 150, cacheWrite: 0, cost: 0 }, status: "done", active: false, name: id, description: id },
  ...parent,
});
const nodeOf = (graph: ReturnType<typeof brainstormGraph>, id: string) => graph.nodes.find((node) => node.id === id)!;

describe("brainstormGraph", () => {
  test("answers every node once with its parents and the parentless nodes as roots", () => {
    const logs = logsOf({
      idea: items({ id: "idea-1", title: "i1", from: ["idea-9"] }, { id: "idea-2", title: "i2", from: ["idea-1", "decision-1", "idea-2"] }),
      question: items({ id: "question-1", title: "q", idea: ["idea-1"], state: "open" }),
      decision: items({ id: "decision-1", title: "d", closes_questions: ["question-1"], ideas: ["idea-1"] }),
      plan: items({ id: "plan-1", plan_name: "p" }),
      specification: items({ id: "specification-1", title: "s", plan_name: "p", ideas: ["idea-1"] }),
    });
    const graph = brainstormGraph({ logs, plans: [plan(["specification-1"])], waves: [wave("building", ["g1"])], tasks: [{ id: "t2", title: "alone", state: "running", from: ["idea-2"] }], agents: [] });
    const ids = graph.nodes.map((node) => node.id);
    expect(ids).toEqual(["idea-1", "idea-2", "question-1", "decision-1", "plan-1", "specification-1", "w1", "t1", "t2"]);
    const fromOf = (id: string) => nodeOf(graph, id).from;
    expect(fromOf("idea-2")).toEqual(["idea-1", "decision-1"]);
    expect(fromOf("decision-1")).toEqual(["question-1", "idea-1"]);
    expect(fromOf("specification-1")).toEqual(["idea-1", "plan-1"]);
    expect(fromOf("w1")).toEqual(["plan-1", "specification-1"]);
    expect(fromOf("t1")).toEqual(["w1"]);
    expect(fromOf("t2")).toEqual(["idea-2"]);
    expect(graph.roots).toEqual(["idea-1", "plan-1"]);
  });

  const cases: [string, GraphPlanInput[], GraphWaveInput[], string][] = [
    ["no goal, no wave", [], [], "brainstorm"],
    ["goal, no wave", [plan(["specification-1"])], [], "planned"],
    ["cancelled wave only", [plan(["specification-1"])], [wave("cancelled", ["g1"])], "planned"],
    ["building wave", [plan(["specification-1"])], [wave("building", ["g1"])], "factory"],
    ["merged, plan not landed", [plan(["specification-1"])], [wave("merged", ["g1"])], "factory"],
    ["merged, plan landed", [plan(["specification-1"], true)], [wave("merged", ["g1"])], "landed"],
  ];
  test.each(cases)("state with %s", (_name, plans, waves, state) => {
    const logs = logsOf({ idea: items({ id: "idea-1", title: "i" }), specification: items({ id: "specification-1", title: "s", plan_name: "q", ideas: ["idea-1"] }) });
    const graph = brainstormGraph({ logs, plans, waves, tasks: [], agents: [] });
    expect([nodeOf(graph, "specification-1").state, nodeOf(graph, "idea-1").state]).toEqual([state, state]);
  });

  test("counts a work item once over several paths and walks cycles", () => {
    const logs = logsOf({
      idea: items({ id: "idea-1", title: "i1" }, { id: "idea-3", title: "i3", from: ["idea-4"] }, { id: "idea-4", title: "i4", from: ["idea-3"] }),
      decision: items({ id: "decision-1", title: "d", ideas: ["idea-1"] }),
      specification: items({ id: "specification-1", title: "s", plan_name: "p", ideas: ["idea-1"] }),
    });
    const plans = [plan(["specification-1", "decision-1"])];
    const agents = [agentIn("coder:t1", 1.5, { parentId: "t1" }), agentIn("coder:t2", 0.25, { parentId: "t2" })];
    const graph = brainstormGraph({ logs, plans, waves: [wave("building", ["g1"])], tasks: [{ id: "t2", title: "alone", state: "running", from: ["idea-1"] }], agents });
    expect(nodeOf(graph, "idea-1").cost).toBe(1.75);
    expect([nodeOf(graph, "idea-3").state, nodeOf(graph, "idea-4").state]).toEqual(["brainstorm", "brainstorm"]);
    expect(graph.roots).not.toContain("idea-3");
    expect(graph.roots).not.toContain("idea-4");
  });
  describe("status and needsOwner", () => {
    const idea = (extra: Record<string, unknown> = {}) => items({ id: "idea-1", title: "i", ...extra });
    const specification = items({ id: "specification-1", title: "s", plan_name: "p", ideas: ["idea-1"] });
    const planRecord = (approved: string) => items({ id: "plan-1", plan_name: "p", approved });
    const statusOf = (input: Partial<BrainstormGraphInput> & { logs: Logs }) => nodeOf(brainstormGraph({ plans: [], waves: [], tasks: [], agents: [], ...input }), "idea-1").status;

    test("parked, open and decided", () => {
      expect(statusOf({ logs: logsOf({ idea: idea({ parked: "yes" }) }) })).toBe("parked");
      const question = (state: string) => items({ id: "question-1", title: "q", idea: ["idea-1"], state });
      expect(statusOf({ logs: logsOf({ idea: idea(), question: question("open") }) })).toBe("open");
      expect(statusOf({ logs: logsOf({ idea: idea(), question: question("answered") }) })).toBe("decided");
    });

    test("planned, building and landed follow the work below", () => {
      const logs = logsOf({ idea: idea(), specification, plan: planRecord("yes") });
      expect(statusOf({ logs, plans: [plan(["specification-1"])] })).toBe("planned");
      expect(statusOf({ logs, plans: [plan(["specification-1"])], waves: [wave("building", ["g1"])] })).toBe("building");
      expect(statusOf({ logs, plans: [plan(["specification-1"], true)], waves: [wave("merged", ["g1"])] })).toBe("landed");
      expect(statusOf({ logs, tasks: [{ id: "t2", title: "a", state: "done", from: ["idea-1"] }] })).toBe("landed");
    });

    test("needsOwner marks open questions and unapproved plans; roots count them", () => {
      const logs = logsOf({
        idea: idea(),
        question: items({ id: "question-1", title: "q", idea: ["idea-1"], state: "open" }),
        plan: items({ id: "plan-1", plan_name: "p", approved: "no" }, { id: "plan-2", plan_name: "q", approved: "yes" }),
      });
      const graph = brainstormGraph({ logs, plans: [], waves: [], tasks: [], agents: [] });
      expect(graph.nodes.filter((node) => node.needsOwner).map((node) => node.id)).toEqual(["question-1", "plan-1"]);
      expect(nodeOf(graph, "idea-1").needsOwnerCount).toBe(1);
      expect(nodeOf(graph, "plan-1").needsOwnerCount).toBe(1);
      expect(nodeOf(graph, "question-1").needsOwnerCount).toBeUndefined();
    });
  });
  test("agents hang under their plan, wave and task; plans, waves and tasks sum them", () => {
    const logs = logsOf({ plan: items({ id: "plan-1", plan_name: "p", approved: "yes" }) });
    const agents = [
      agentIn("planner:s/p", 1, { planName: "p" }, "planner"),
      agentIn("orchestrator:w1", 2, { parentId: "w1" }, "orchestrator"),
      agentIn("reviewer:w1", 4, { parentId: "w1" }, "reviewer"),
      agentIn("coder:t1", 8, { parentId: "t1" }),
      agentIn("scout:s1", 16, { parentId: "t1" }, "scout"),
    ];
    const graph = brainstormGraph({ logs, plans: [plan([])], waves: [wave("building", [])], tasks: [], agents });
    expect(nodeOf(graph, "scout:s1").from).toEqual(["t1"]);
    expect(nodeOf(graph, "planner:s/p").from).toEqual(["plan-1"]);
    expect(nodeOf(graph, "coder:t1")).toMatchObject({ kind: "agent", state: "done", cost: 8, tokens: { input: 10, output: 5 }, agent: { role: "coder", tier: "big", model: "a/b", thinking: "high", cacheShare: 0.75, handle: "coder:t1" } });
    expect(nodeOf(graph, "t1")).toMatchObject({ cost: 24, tokens: { input: 20, output: 10 } });
    expect(nodeOf(graph, "w1")).toMatchObject({ cost: 30, tokens: { input: 40, output: 20 } });
    expect(nodeOf(graph, "plan-1")).toMatchObject({ cost: 31, tokens: { input: 50, output: 25 } });
  });
});
