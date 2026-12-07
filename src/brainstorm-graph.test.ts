import { describe, expect, test } from "bun:test";
import type { Item } from "memory-store";
import { brainstormGraph, type BrainstormGraphInput, type GraphPlanInput, type GraphWaveInput } from "./brainstorm-graph.ts";
import type { WaveStage } from "./waves.ts";

type Logs = BrainstormGraphInput["logs"];
const items = (...fields: Record<string, unknown>[]) => ({ seq: fields.length, items: fields.map((field) => ({ from: [], ...field }) as unknown as Item) });
const logsOf = (partial: Partial<Logs>): Logs => ({ idea: items(), question: items(), decision: items(), plan: items(), specification: items(), ...partial });
const wave = (stage: WaveStage, goals: string[], cost = 0): GraphWaveInput => ({ id: "w1", tag: "p/w1", title: "feat", planName: "p", stage, goals, cost, tasks: [{ id: "t1", title: "task", state: "pending", cost: 0 }] });
const plan = (goalFrom: string[] | null, landed = false): GraphPlanInput => ({ planName: "p", goals: goalFrom === null ? [] : [{ id: "g1", title: "goal", requirements: ["r"], from: goalFrom }], landed });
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
    const graph = brainstormGraph({ logs, plans: [plan(["specification-1"])], waves: [wave("building", ["g1"])], tasks: [{ id: "t2", title: "alone", state: "running", cost: 0, from: ["idea-2"] }] });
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
    const graph = brainstormGraph({ logs, plans, waves, tasks: [] });
    expect([nodeOf(graph, "specification-1").state, nodeOf(graph, "idea-1").state]).toEqual([state, state]);
  });

  test("counts a work item once over several paths and walks cycles", () => {
    const logs = logsOf({
      idea: items({ id: "idea-1", title: "i1" }, { id: "idea-3", title: "i3", from: ["idea-4"] }, { id: "idea-4", title: "i4", from: ["idea-3"] }),
      decision: items({ id: "decision-1", title: "d", ideas: ["idea-1"] }),
      specification: items({ id: "specification-1", title: "s", plan_name: "p", ideas: ["idea-1"] }),
    });
    const plans = [plan(["specification-1", "decision-1"])];
    const graph = brainstormGraph({ logs, plans, waves: [wave("building", ["g1"], 1.5)], tasks: [{ id: "t2", title: "alone", state: "running", cost: 0.25, from: ["idea-1"] }] });
    expect(nodeOf(graph, "idea-1").cost).toBe(1.75);
    expect([nodeOf(graph, "idea-3").state, nodeOf(graph, "idea-4").state]).toEqual(["brainstorm", "brainstorm"]);
    expect(graph.roots).not.toContain("idea-3");
    expect(graph.roots).not.toContain("idea-4");
  });
  describe("status and needsOwner", () => {
    const idea = (extra: Record<string, unknown> = {}) => items({ id: "idea-1", title: "i", ...extra });
    const specification = items({ id: "specification-1", title: "s", plan_name: "p", ideas: ["idea-1"] });
    const planRecord = (approved: string) => items({ id: "plan-1", plan_name: "p", approved });
    const statusOf = (input: Partial<BrainstormGraphInput> & { logs: Logs }) => nodeOf(brainstormGraph({ plans: [], waves: [], tasks: [], ...input }), "idea-1").status;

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
      expect(statusOf({ logs, tasks: [{ id: "t2", title: "a", state: "done", cost: 0, from: ["idea-1"] }] })).toBe("landed");
    });

    test("needsOwner marks open questions and unapproved plans; roots count them", () => {
      const logs = logsOf({
        idea: idea(),
        question: items({ id: "question-1", title: "q", idea: ["idea-1"], state: "open" }),
        plan: items({ id: "plan-1", plan_name: "p", approved: "no" }, { id: "plan-2", plan_name: "q", approved: "yes" }),
      });
      const graph = brainstormGraph({ logs, plans: [], waves: [], tasks: [] });
      expect(graph.nodes.filter((node) => node.needsOwner).map((node) => node.id)).toEqual(["question-1", "plan-1"]);
      expect(nodeOf(graph, "idea-1").needsOwnerCount).toBe(1);
      expect(nodeOf(graph, "plan-1").needsOwnerCount).toBe(1);
      expect(nodeOf(graph, "question-1").needsOwnerCount).toBeUndefined();
    });
  });
});
