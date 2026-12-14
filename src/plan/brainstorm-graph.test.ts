import { describe, expect, test } from "bun:test";
import type { Item } from "memory-store";
import type { AgentRow, GraphNode, WaveStage } from "../answers.ts";
import { brainstormGraph, type BrainstormGraphInput, type GraphAgentInput, type GraphPlanInput, type GraphWaveInput, type PlanStatus } from "./brainstorm-graph.ts";

type Logs = BrainstormGraphInput["logs"];
const items = (...fields: Record<string, unknown>[]) => ({ seq: fields.length, items: fields.map((field) => ({ from: [], ...field }) as unknown as Item) });
const logsOf = (partial: Partial<Logs>): Logs => ({ idea: items(), question: items(), decision: items(), plan: items(), specification: items(), point: items(), feedback: items(), ...partial });
const wave = (stage: WaveStage, specifications: string[]): GraphWaveInput => ({ id: "w1", tag: "p/w1", title: "feat", planName: "p", stage, specifications, span: null, tasks: [{ id: "t1", title: "task", state: "pending", span: null }] });
const plan = (status: PlanStatus = "building"): GraphPlanInput => ({ planName: "p", status });
<<<<<<< 455dcdc2dab542a7083e6be47d42d1ce6b5b2f5f
const agentIn = (id: string, cost: number, parent: { parentId: string } | { planName: string }, type: AgentRow["type"] = "coder", started = ""): GraphAgentInput => ({
  run: { id, type, origin: null, plan: null, wave: null, task: null, started, time: 0, agent: { tier: "big", model: "a/b", thinking: "high" }, tag: null, usage: { input: 10, output: 5, cacheRead: 3, cacheWrite: 2, cost }, context: null, cacheHit: null, firstTurn: { input: 50, output: 1, cacheRead: 150, cacheWrite: 0, cost: 0 }, status: "done", active: false, name: id, description: id },
  lastFact: null,
=======
const agentIn = (id: string, cost: number, parent: { parentId: string } | { planName: string }, type: AgentRow["type"] = "coder"): GraphAgentInput => ({
  run: { id, type, origin: null, plan: null, wave: null, task: null, started: "", time: 0, agent: { tier: "big", model: "a/b", thinking: "high" }, tag: null, usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost }, sessionIds: [`s-${id}`], context: null, cacheHit: null, firstTurn: { input: 50, output: 1, cacheRead: 150, cacheWrite: 0, cost: 0 }, status: "done", active: false, name: id, description: id },
>>>>>>> 4140cf781751407a56cd285eaf752a2512971e64
  ...parent,
});
const nodeOf = (graph: ReturnType<typeof brainstormGraph>, id: string) => graph.nodes.find((node) => node.id === id)!;

describe("brainstormGraph", () => {
  test("answers every node once with its parents, the parentless nodes as roots and links to no node as missing", () => {
    const logs = logsOf({
      idea: items({ id: "idea-1", title: "i1", from: ["idea-9"] }, { id: "idea-2", title: "i2", from: ["idea-1", "decision-1", "idea-2"] }),
      question: items({ id: "question-1", title: "q", from: ["idea-1"] }),
      decision: items({ id: "decision-1", title: "d", from: ["question-1", "idea-1"] }),
      plan: items({ id: "plan-1", plan_name: "p" }),
      specification: items({ id: "specification-1", title: "s", plan_name: "p", from: ["idea-1", "plan-1"] }),
    });
    const graph = brainstormGraph({ logs, plans: [plan()], waves: [wave("building", ["specification-1"])], tasks: [{ id: "t2", title: "alone", state: "running", span: null, from: ["idea-2"] }], agents: [] });
    const ids = graph.nodes.map((node) => node.id);
    expect(ids).toEqual(["idea-1", "idea-2", "question-1", "decision-1", "plan-1", "specification-1", "w1", "t1", "t2"]);
    const fromOf = (id: string) => nodeOf(graph, id).from;
    expect(fromOf("idea-2")).toEqual(["idea-1", "decision-1"]);
    expect(fromOf("decision-1")).toEqual(["question-1", "idea-1"]);
    expect(fromOf("specification-1")).toEqual(["plan-1", "idea-1"]);
    expect(fromOf("w1")).toEqual(["plan-1", "specification-1"]);
    expect(fromOf("t1")).toEqual(["w1"]);
    expect(fromOf("t2")).toEqual(["idea-2"]);
    expect(graph.roots).toEqual(["idea-1", "plan-1"]);
    expect(graph.nodes.filter((node) => node.missing.length > 0).map((node) => [node.id, node.missing])).toEqual([["idea-1", ["idea-9"]]]);
  });

  const cases: [string, Partial<BrainstormGraphInput>, GraphNode["status"]][] = [
    ["no plan, no wave", {}, "planned"],
    ["plan, no wave", { plans: [plan()] }, "planned"],
    ["cancelled wave only", { plans: [plan()], waves: [wave("cancelled", ["specification-1"])] }, "planned"],
    ["building wave", { plans: [plan()], waves: [wave("building", ["specification-1"])] }, "building"],
    ["merged, plan not landed", { plans: [plan()], waves: [wave("merged", ["specification-1"])] }, "building"],
    ["merged, plan landed", { plans: [plan("landed")], waves: [wave("merged", ["specification-1"])] }, "landed"],
    ["standalone task done", { tasks: [{ id: "t2", title: "a", state: "done", span: null, from: ["specification-1"] }] }, "landed"],
  ];
  test.each(cases)("status with %s", (_name, work, status) => {
    const logs = logsOf({ idea: items({ id: "idea-1", title: "i" }), specification: items({ id: "specification-1", title: "s", plan_name: "q", from: ["idea-1"] }) });
    const graph = brainstormGraph({ logs, plans: [], waves: [], tasks: [], agents: [], ...work });
    expect([nodeOf(graph, "specification-1").status, nodeOf(graph, "idea-1").status]).toEqual([status, status]);
  });

  describe("a plan's status from its stores", () => {
    const logs = logsOf({
      idea: items({ id: "idea-1", title: "i" }),
      plan: items({ id: "plan-1", plan_name: "p", approved: "yes", from: ["idea-1"] }),
      specification: items({ id: "specification-1", title: "s", plan_name: "p" }),
    });
    const statusesOf = (input: Partial<BrainstormGraphInput>) => {
      const graph = brainstormGraph({ logs, plans: [], waves: [], tasks: [], agents: [], ...input });
      return ["plan-1", "specification-1", "idea-1"].map((id) => nodeOf(graph, id).status);
    };
    test("a started plan without waves reads building on the plan node and its idea", () => {
      const [planStatus, , ideaStatus] = statusesOf({ plans: [plan("building")] });
      expect([planStatus, ideaStatus]).toEqual(["building", "building"]);
    });
    test("a landed plan reads landed on the plan node, its specifications and idea", () => {
      expect(statusesOf({ plans: [plan("landed")], waves: [wave("blocked", ["specification-1"])] })).toEqual(["landed", "landed", "landed"]);
    });
    test("a landed plan whose wave names no specification reads landed on the specification and its idea", () => {
      const specificationFromIdea = items({ id: "specification-1", title: "s", plan_name: "p", from: ["idea-1"] });
      const graph = brainstormGraph({ logs: logsOf({ idea: items({ id: "idea-1", title: "i" }), specification: specificationFromIdea }), plans: [plan("landed")], waves: [wave("merged", [])], tasks: [], agents: [] });
      expect(["specification-1", "idea-1"].map((id) => nodeOf(graph, id).status)).toEqual(["landed", "landed"]);
    });
    test("a plan naming no store reads planned", () => {
      expect(statusesOf({ plans: [plan("planned")] })).toEqual(["planned", "planned", "planned"]);
    });
  });

  describe("a cancelled plan is no live work above it", () => {
    const landedAndCancelled = logsOf({
      idea: items({ id: "idea-1", title: "i" }),
      plan: items({ id: "plan-1", plan_name: "landed", approved: "yes", from: ["idea-1"] }, { id: "plan-2", plan_name: "abandoned", approved: "yes", from: ["idea-1"] }),
      specification: items({ id: "specification-1", title: "s", plan_name: "landed" }, { id: "specification-2", title: "s", plan_name: "abandoned" }),
    });
    const planWave = (id: string, planName: string, stage: WaveStage, specifications: string[]): GraphWaveInput => ({ id, tag: `${planName}/${id}`, title: "feat", planName, stage, specifications, span: null, tasks: [] });
    test("an idea whose other plan landed reads landed; the cancelled plan and its specification read cancelled", () => {
      const plans: GraphPlanInput[] = [{ planName: "landed", status: "landed" }, { planName: "abandoned", status: "cancelled" }];
      const waves = [planWave("w1", "landed", "merged", ["specification-1"]), planWave("w2", "abandoned", "cancelled", ["specification-2"])];
      const graph = brainstormGraph({ logs: landedAndCancelled, plans, waves, tasks: [], agents: [] });
      expect(["idea-1", "plan-1", "plan-2", "specification-2"].map((id) => nodeOf(graph, id).status)).toEqual(["landed", "landed", "cancelled", "cancelled"]);
    });
    test("an idea whose only plan is cancelled reads decided", () => {
      const logs = logsOf({ ...landedAndCancelled, plan: items({ id: "plan-2", plan_name: "abandoned", approved: "yes", from: ["idea-1"] }), specification: items({ id: "specification-2", title: "s", plan_name: "abandoned" }) });
      const graph = brainstormGraph({ logs, plans: [{ planName: "abandoned", status: "cancelled" }], waves: [planWave("w2", "abandoned", "cancelled", ["specification-2"])], tasks: [], agents: [] });
      expect(["idea-1", "plan-2", "specification-2"].map((id) => nodeOf(graph, id).status)).toEqual(["decided", "cancelled", "cancelled"]);
    });
  });

  test("counts a work item once over several paths and walks cycles", () => {
    const logs = logsOf({
      idea: items({ id: "idea-1", title: "i1" }, { id: "idea-3", title: "i3", from: ["idea-4"] }, { id: "idea-4", title: "i4", from: ["idea-3"] }),
      decision: items({ id: "decision-1", title: "d", from: ["idea-1"] }),
      specification: items({ id: "specification-1", title: "s", plan_name: "p", from: ["idea-1", "decision-1"] }),
    });
    const plans = [plan()];
    const agents = [agentIn("coder:t1", 1.5, { parentId: "t1" }), agentIn("coder:t2", 0.25, { parentId: "t2" })];
    const graph = brainstormGraph({ logs, plans, waves: [wave("building", ["specification-1"])], tasks: [{ id: "t2", title: "alone", state: "running", span: null, from: ["idea-1"] }], agents });
    expect(nodeOf(graph, "idea-1").cost).toBe(1.75);
    expect([nodeOf(graph, "idea-3").status, nodeOf(graph, "idea-4").status]).toEqual(["decided", "decided"]);
    expect(graph.roots).not.toContain("idea-3");
    expect(graph.roots).not.toContain("idea-4");
  });
  describe("status and needsOwner", () => {
    const idea = (extra: Record<string, unknown> = {}) => items({ id: "idea-1", title: "i", ...extra });
    const statusOf = (input: Partial<BrainstormGraphInput> & { logs: Logs }) => nodeOf(brainstormGraph({ plans: [], waves: [], tasks: [], agents: [], ...input }), "idea-1").status;

    test("parked, open and decided", () => {
      expect(statusOf({ logs: logsOf({ idea: idea({ parked: "yes" }) }) })).toBe("parked");
      const question = items({ id: "question-1", title: "q", from: ["idea-1"] });
      expect(statusOf({ logs: logsOf({ idea: idea(), question }) })).toBe("open");
      const decision = items({ id: "decision-1", title: "d", from: ["question-1"] });
      expect(statusOf({ logs: logsOf({ idea: idea(), question, decision }) })).toBe("decided");
    });

    const questionCases: [string, Parameters<typeof items>, GraphNode["status"]][] = [
      ["no decision", [], "open"],
      ["a decision from the question", [{ id: "decision-1", title: "d", from: ["question-1"] }], "answered"],
      ["a decision from the idea only", [{ id: "decision-1", title: "d", from: ["idea-1"] }], "open"],
    ];
    test.each(questionCases)("a question with %s", (_name, decisions, status) => {
      const logs = logsOf({ idea: idea(), question: items({ id: "question-1", title: "q", from: ["idea-1"] }), decision: items(...decisions) });
      expect(nodeOf(brainstormGraph({ logs, plans: [], waves: [], tasks: [], agents: [] }), "question-1").status).toBe(status);
    });

    test("needsOwner marks open questions and unapproved plans; roots count them", () => {
      const logs = logsOf({
        idea: idea(),
        question: items({ id: "question-1", title: "q", from: ["idea-1"] }),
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
      agentIn("architect:s/p", 1, { planName: "p" }, "architect"),
      agentIn("orchestrator:w1", 2, { parentId: "w1" }, "orchestrator"),
      agentIn("reviewer:w1", 4, { parentId: "w1" }, "reviewer"),
      agentIn("coder:t1", 8, { parentId: "t1" }),
      agentIn("scout:s1", 16, { parentId: "t1" }, "scout"),
    ];
    const graph = brainstormGraph({ logs, plans: [plan()], waves: [wave("building", [])], tasks: [], agents });
    expect(nodeOf(graph, "scout:s1").from).toEqual(["t1"]);
    expect(nodeOf(graph, "architect:s/p").from).toEqual(["plan-1"]);
    expect(nodeOf(graph, "coder:t1")).toMatchObject({ kind: "agent", state: "done", cost: 8, tokens: { input: 10, output: 5, cacheWrite: 2, cacheRead: 3 }, agent: { role: "coder", tier: "big", model: "a/b", thinking: "high", cacheShare: 0.75, handle: "coder:t1" } });
    expect(nodeOf(graph, "t1")).toMatchObject({ cost: 24, tokens: { input: 20, output: 10, cacheWrite: 4, cacheRead: 6 } });
    expect(nodeOf(graph, "w1")).toMatchObject({ cost: 30, tokens: { input: 40, output: 20, cacheWrite: 8, cacheRead: 12 } });
    expect(nodeOf(graph, "plan-1")).toMatchObject({ cost: 31, tokens: { input: 50, output: 25, cacheWrite: 10, cacheRead: 15 } });
  });

  describe("the timeline", () => {
    const logs = logsOf({ plan: items({ id: "plan-1", plan_name: "p", approved: "yes" }), specification: items({ id: "specification-1", title: "s", plan_name: "p" }, { id: "specification-2", title: "s", plan_name: "p" }) });
    const span = { start: "2026-01-01T00:00:00.000Z", end: "2026-01-01T01:00:00.000Z" };
    const commit = { hash: "0ab12cd", title: "feat: x" };
    const specificationWave = (id: string, specification: string): GraphWaveInput => ({ id, tag: `p/${id}`, title: "feat", planName: "p", stage: "building", specifications: [specification], span, tasks: [] });
    const doneTask = { id: "t1", title: "task", state: "done" as const, span, commit };
    const timeline = brainstormGraph({
      logs,
      plans: [plan()],
      waves: [{ ...specificationWave("w1", "specification-1"), tasks: [doneTask] }, specificationWave("w2", "specification-2"), { ...specificationWave("minors", ""), specifications: [] }],
      tasks: [],
      agents: [
        agentIn("coder:late", 1, { parentId: "t1" }, "coder", "2026-01-01T00:30:00.000Z"),
        { ...agentIn("coder:t1", 2, { parentId: "t1" }, "coder", "2026-01-01T00:10:00.000Z"), lastFact: "2026-01-01T00:20:00.000Z" },
        { ...agentIn("scout:early", 4, { parentId: "t1" }, "scout", "2026-01-01T00:05:00.000Z"), lastFact: "2026-01-01T00:01:00.000Z" },
        agentIn("architect:s/p", 8, { planName: "p" }, "architect", "2026-01-01T00:00:00.000Z"),
        agentIn("orchestrator:w1", 16, { parentId: "w1" }, "orchestrator"),
        agentIn("reviewer:w1", 32, { parentId: "w1" }, "reviewer"),
      ],
    });

    test("a plan's agents hang under every wave of its specifications, task-bound agents under their task", () => {
      expect(nodeOf(timeline, "architect:s/p").from).toEqual(["w1", "w2"]);
      expect(nodeOf(timeline, "coder:t1").from).toEqual(["t1"]);
    });

    test("lists the agent nodes of one parent by span.start", () => {
      const taskAgents = timeline.nodes.filter((node) => node.kind === "agent" && node.from[0] === "t1").map((node) => node.id);
      expect(taskAgents).toEqual(["scout:early", "coder:t1", "coder:late"]);
    });

    test("counts each agent once in a plan's tokens, though it hangs under two waves", () => {
      expect(nodeOf(timeline, "plan-1").tokens).toEqual({ input: 60, output: 30, cacheWrite: 12, cacheRead: 18 });
      expect(nodeOf(timeline, "w2").tokens).toEqual({ input: 10, output: 5, cacheWrite: 2, cacheRead: 3 });
    });

    test("passes wave and task spans and a task's commit through; an agent ends at its last fact, never before its start", () => {
      expect([nodeOf(timeline, "w1").span, nodeOf(timeline, "t1").span, nodeOf(timeline, "t1").commit]).toEqual([span, span, commit]);
      expect(nodeOf(timeline, "coder:t1").span).toEqual({ start: "2026-01-01T00:10:00.000Z", end: "2026-01-01T00:20:00.000Z" });
      expect(nodeOf(timeline, "scout:early").span).toEqual({ start: "2026-01-01T00:05:00.000Z", end: "2026-01-01T00:05:00.000Z" });
      const finished = agentIn("coder:t9", 1, { parentId: "t9" });
      const active = { ...finished, run: { ...finished.run, active: true }, lastFact: "2026-01-02T00:00:00.000Z" };
      const running = brainstormGraph({ logs, plans: [], waves: [], tasks: [], agents: [active] });
      expect(nodeOf(running, "coder:t9").span?.end).toBeNull();
    });

    test("an orchestrator's and a reviewer's title is empty, another agent's its description", () => {
      expect(["orchestrator:w1", "reviewer:w1", "coder:t1"].map((id) => nodeOf(timeline, id).title)).toEqual(["", "", "coder:t1"]);
    });
  });
});
