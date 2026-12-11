/** The brainstorm answer of waves.list and brainstorm.get (`brainstorm-answer.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { markBrainstormSession, openBrainstorm } from "../plan/brainstorm.ts";
import { callAction } from "../core.ts";
import { startPlanStore, caseDir, caseTests, fakeRecord, git, makeRepo, registeredRepo, spec, startWave, taskId, useCoreFixture } from "../task/core-test-kit.ts";
import { appendPlanEvent } from "../plan/plan-state.ts";
import type { FactoryTree } from "../answers.ts";
import { writeTask } from "../task/tasks.ts";
import { appendWaveEvent, RECENT_WAVES_MS } from "../wave/wave-store.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
  test("waves.list {origin} answers the brainstorm of a session marked by brainstorm.open, null for an unmarked one", async () => {
    const repo = makeRepo();
    await openBrainstorm(repo);
    await callAction("brainstorm.call", { repo, record: "idea", op: "add", data: { title: "an idea", text: "t", priority: 1 } });
    await callAction("brainstorm.call", { repo, record: "question", op: "add", data: { title: "a question", text: "t" } });
    const marked = `marked-${crypto.randomUUID()}`;
    await markBrainstormSession(marked, repo);
    type BrainstormListing = { brainstorm: unknown; tree: FactoryTree };
    const list = async (origin: string) => (await callAction("waves.list", { origin }, { cwd: repo })) as BrainstormListing;
    const markedList = await list(marked);
    expect(markedList.brainstorm).toEqual(await callAction("brainstorm.get", { repo }));
    expect(markedList.tree.plans.some((row) => row.kind === "brainstorm")).toBe(true);
    const unmarkedList = await list(`unmarked-${crypto.randomUUID()}`);
    expect(unmarkedList.brainstorm).toBeNull();
    expect(unmarkedList.tree.plans.some((row) => row.kind === "brainstorm")).toBe(false);
  });

  test("waves.list answers a standalone task from an idea in the brainstorm graph", async () => {
    const repo = makeRepo();
    await openBrainstorm(repo);
    await callAction("brainstorm.call", { repo, record: "idea", op: "add", data: { title: "an idea", text: "t", priority: 1 } });
    const marked = `marked-${crypto.randomUUID()}`;
    await markBrainstormSession(marked, repo);
    await writeTask({ ...fakeRecord(taskId(1), repo), from: ["idea-1"] });
    type Graph = { nodes: { kind: string; id: string; status: string; from: string[] }[]; roots: string[] };
    const { brainstorm } = (await callAction("waves.list", { origin: marked }, { cwd: repo })) as { brainstorm: { graph: Graph } };
    const task = brainstorm.graph.nodes.find((node) => node.kind === "task")!;
    expect(task.from).toEqual(["idea-1"]);
    expect(brainstorm.graph.nodes.find((node) => node.id === "idea-1")!.status).toBe("building");
    expect(brainstorm.graph.roots).toContain("idea-1");
    expect(brainstorm.graph.roots).not.toContain(task.id);
    expect(brainstorm).toEqual((await callAction("brainstorm.get", { repo })) as typeof brainstorm);
  });

  test("the brainstorm graph shows the waves of a plan in another repository, linked by factory_plans: landed whatever the wave's age, building once started", async () => {
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores") });
    const brainstormRepo = makeRepo(true, "brainstormed");
    const factoryRepo = await registeredRepo();
    await openBrainstorm(brainstormRepo);
    const { plan: store, target, worktree } = await startPlanStore(factoryRepo);
    const { plan: startedStore } = await startPlanStore(factoryRepo);
    const specification = { plan_name: "idea-plan", title: "s" };
    await callAction("brainstorm.call", { repo: brainstormRepo, record: "specification", op: "add", data: specification });
    // Written by the log, not brainstorm.call: this test links stores by hand instead of approving the plans.
    const plans = (await openBrainstorm(brainstormRepo)).logs.plan;
    await plans.add({ plan_name: "idea-plan", approved: "yes" }, "user");
    await plans.edit("plan-1", { factory_plans: [store] }, "factory", 1);
    const startedPlan = await plans.add({ plan_name: "started-plan", approved: "yes" }, "user");
    await plans.edit(startedPlan.id, { factory_plans: [startedStore] }, "factory", startedPlan.seq);
    const { id } = await startWave(factoryRepo, [spec("a")], { plan: store });
    const longAgo = new Date(Date.now() - 2 * RECENT_WAVES_MS).toISOString();
    await appendWaveEvent(id, { at: longAgo, kind: "stage", stage: "merged", reason: null });
    await appendPlanEvent(store, { kind: "landed", target, commit: git(worktree, "rev-parse", "HEAD").trim() });
    type Graph = { nodes: { kind: string; id: string; status: string; from: string[] }[] };
    const { graph } = (await callAction("brainstorm.get", { repo: brainstormRepo })) as { graph: Graph };
    const waveNode = graph.nodes.find((node) => node.kind === "wave")!;
    expect([waveNode.id, waveNode.from.includes("plan-1") || waveNode.from.includes("specification-1")]).toEqual([id, true]);
    const statusOf = (nodeId: string) => graph.nodes.find((node) => node.id === nodeId)!.status;
    expect([statusOf("plan-1"), statusOf("plan-2")]).toEqual(["landed", "building"]);
  });

  test("a plan reads cancelled once every wave of its stores is cancelled, building while one is not", async () => {
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores") });
    const brainstormRepo = makeRepo(true, "brainstormed");
    const factoryRepo = await registeredRepo();
    const plans = (await openBrainstorm(brainstormRepo)).logs.plan;
    const planWithWaves = async (planName: string, stages: ("cancelled" | "merged")[]) => {
      const { plan: store } = await startPlanStore(factoryRepo);
      const plan = await plans.add({ plan_name: planName, approved: "yes" }, "user");
      await plans.edit(plan.id, { factory_plans: [store] }, "factory", plan.seq);
      for (const stage of stages) {
        const { id } = await startWave(factoryRepo, [spec("a")], { plan: store });
        await appendWaveEvent(id, { at: new Date().toISOString(), kind: "stage", stage, reason: null });
      }
      return plan.id;
    };
    const abandoned = await planWithWaves("abandoned", ["cancelled"]);
    const partlyMerged = await planWithWaves("partly-merged", ["cancelled", "merged"]);
    type Graph = { nodes: { id: string; status: string }[] };
    const { graph } = (await callAction("brainstorm.get", { repo: brainstormRepo })) as { graph: Graph };
    const statusOf = (nodeId: string) => graph.nodes.find((node) => node.id === nodeId)!.status;
    expect([statusOf(abandoned), statusOf(partlyMerged)]).toEqual(["cancelled", "building"]);
  });
});
