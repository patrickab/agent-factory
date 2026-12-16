/** The brainstorm answer of waves.list and brainstorm.get (`brainstorm-answer.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { markBrainstormSession, openBrainstorm } from "../plan/brainstorm.ts";
import { callAction } from "../core.ts";
import { startPlanStore, caseDir, caseTests, fakeRecord, git, makeRepo, registeredRepo, runnerHolding, spec, startWave, TASK_ENTRY, taskId, useCoreFixture, writeSession } from "../task/core-test-kit.ts";
import { appendPlanEvent } from "../plan/plan-state.ts";
import type { BrainstormGraph, FactoryTree } from "../answers.ts";
import { taskLockPath, writeTask } from "../task/tasks.ts";
import { appendWaveEvent, createWave, RECENT_WAVES_MS } from "../wave/wave-store.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
  test("waves.list {origin} answers the brainstorm of a session marked by brainstorm.open, null for an unmarked one", async () => {
    const repo = makeRepo();
    await openBrainstorm(repo);
    await callAction("brainstorm.call", { repo, record: "idea", op: "add", data: { title: "an idea", text: "t", priority: 1 } }, { origin: "view-session" });
    await callAction("brainstorm.call", { repo, record: "question", op: "add", data: { title: "a question", text: "t" } }, { origin: "view-session" });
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
    await callAction("brainstorm.call", { repo, record: "idea", op: "add", data: { title: "an idea", text: "t", priority: 1 } }, { origin: "view-session" });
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
    await callAction("brainstorm.call", { repo: brainstormRepo, record: "specification", op: "add", data: specification }, { origin: "view-session" });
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

  test("the graph's timeline: a merged task's commit, a finished agent's span ends, an active one's is open, a queued wave has none", async () => {
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const { plan: store } = await startPlanStore(repo);
    const plans = (await openBrainstorm(repo)).logs.plan;
    const planRecord = await plans.add({ plan_name: "timeline", approved: "yes" }, "user");
    await plans.edit(planRecord.id, { factory_plans: [store] }, "factory", planRecord.seq);
    const declare = async (tag: string, after: string[]) => {
      const id = crypto.randomUUID();
      await createWave({ id, repo, tag, plan: store, specifications: [], title: "feat: timeline", request: "r", branch: `main-${tag.replace("/", "-")}`, target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, after });
      return id;
    };
    const building = await declare("timeline/building", []);
    const queued = await declare("timeline/queued", [building]);
    const merged = git(repo, "rev-parse", "HEAD").trim();
    const subject = git(repo, "log", "-1", "--format=%s").trim();
    const stateEntry = (state: string, timestamp: string) => ({ type: "custom", customType: "factory-state", timestamp, data: { state, round: 1, reason: "test" } });
    const done = { ...fakeRecord(taskId(1), repo), wave: building, plan: store };
    const running = { ...fakeRecord(taskId(2), repo), wave: building, plan: store };
    await writeTask(done);
    await writeTask(running);
    const mergeEntry = { type: "custom", customType: "factory-merge", timestamp: "2026-01-01T00:00:05.000Z", data: { ok: true, commit: merged, error: null, depsSynced: false } };
    writeSession(done, [TASK_ENTRY, stateEntry("running", "2026-01-01T00:00:02.000Z"), mergeEntry, stateEntry("done", "2026-01-01T00:00:06.000Z")]);
    writeSession(running, [TASK_ENTRY, stateEntry("running", "2026-01-01T00:00:03.000Z")]);
    await appendWaveEvent(building, { kind: "tasks", tasks: [{ ...spec("done"), id: done.id }, { ...spec("running"), id: running.id }] });
    for (const [key, record] of [["done", done], ["running", running]] as const) await appendWaveEvent(building, { kind: "task", key, taskId: record.id, sessionId: record.sessionId });
    const runnerEnd = join(caseDir, "runner-end");
    const runner = await runnerHolding(taskLockPath(running.id), running.sessionId, { ...process.env, FAKE_RUNNER_END: runnerEnd });
    try {
      const { graph } = (await callAction("brainstorm.get", { repo })) as { graph: BrainstormGraph };
      const nodeOf = (id: string) => graph.nodes.find((node) => node.id === id)!;
      expect(nodeOf(done.id).commit).toEqual({ hash: git(repo, "rev-parse", "--short", "HEAD").trim(), title: subject });
      const finished = nodeOf(`coder:${done.id}`).span!;
      expect(finished.end !== null && finished.end >= finished.start).toBe(true);
      expect(nodeOf(`coder:${running.id}`).span!.end).toBeNull();
      expect(nodeOf(queued).span).toBeNull();
    } finally {
      writeFileSync(runnerEnd, "");
      await runner.exited;
    }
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
