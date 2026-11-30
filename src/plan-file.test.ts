import { describe, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lockFile } from "./lock.ts";
import { orchestratorHome } from "./orchestrator.ts";
import { plannerDir, plannerLockPath } from "./planner.ts";
import { callAction } from "./core.ts";
import { callFactoryTool } from "./factory-tool.ts";
import { caseDir, caseTests, expectError, fakeRecord, makeRepo, RUN, TASK_ENTRY, useCoreFixture, writeSession } from "./core-test-kit.ts";
import { writeFakeMemoryStore } from "./fake-memory-store.ts";
import { writeTask } from "./tasks.ts";
import { appendWaveEvent, createWave } from "./waves.ts";

useCoreFixture();
const test = caseTests();

async function startedPlan(): Promise<{ repo: string; store: string }> {
  writeFakeMemoryStore(join(caseDir, "bin"));
  mkdirSync(join(caseDir, "stores"));
  Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
  const repo = makeRepo();
  await callAction("repos.add", {}, { cwd: repo });
  const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
  return { repo, store };
}

const goal = (id: string, requirements = [`${id} works`]) => ({ id, title: `Goal ${id}`, requirements });

describe("plans.write", () => {
  type Written = { goals: string[]; changed: boolean; changes: { goal: string; old: unknown; new: unknown }[] };

  test("an edit is known per goal", async () => {
    const { repo, store } = await startedPlan();
    const write = async (goals: unknown[]) => (await callAction("plans.write", { plan: store, goals }, { cwd: repo })) as Written;

    const first = await write([goal("a"), goal("b")]);
    expect(first).toMatchObject({ changed: true, goals: ["a", "b"] });
    expect(first.changes).toEqual([
      { goal: "a", old: null, new: goal("a") },
      { goal: "b", old: null, new: goal("b") },
    ]);

    expect(await write([goal("a"), goal("b")])).toMatchObject({ changed: false, changes: [] });

    const edited = goal("b", ["b works faster"]);
    expect((await write([edited, goal("c")])).changes).toEqual([
      { goal: "b", old: goal("b"), new: edited },
      { goal: "c", old: null, new: goal("c") },
      { goal: "a", old: goal("a"), new: null },
    ]);

    expect(await write([goal("c"), edited])).toMatchObject({ changed: true, changes: [], goals: ["c", "b"] });
  });

  test("an invalid plan file stores nothing", async () => {
    const { repo, store } = await startedPlan();
    const task = (key: string, extra: Record<string, unknown> = {}) => ({ key, title: `feat: ${key}`, request: `do ${key}`, ...extra });
    const refused: unknown[][] = [
      [],
      [goal("a"), goal("a")],
      [goal("a b")],
      [{ id: "a", title: "Goal a" }],
      [goal("a", [""])],
      [{ ...goal("a"), tasks: [task("t")] }, { ...goal("b"), tasks: [task("t")] }],
      [{ ...goal("a"), tasks: [task("t", { after: ["nope"] })] }],
      [{ ...goal("a"), tasks: [task("t", { title: "do it" })] }],
    ];
    for (const goals of refused) await expectError(callAction("plans.write", { plan: store, goals }, { cwd: repo }), "invalid");
    await expectError(callAction("plans.write", { plan: "nobody/none", goals: [goal("a")] }, { cwd: repo }), "not_found");

    const written = (await callAction("plans.write", { plan: store, goals: [goal("a"), goal("b")] }, { cwd: repo })) as Written;
    expect(written.changes.map((change) => [change.goal, change.old])).toEqual([
      ["a", null],
      ["b", null],
    ]);
  });
});

describe("pending changes", () => {
  type Written = { at: string; goals: string[]; changed: boolean; changes: unknown[] };
  type PlanGoals = { at: string; goals: { id: string; requirements: string[] }[] };
  const editedA = goal("a", ["a works faster"]);
  const editedB = goal("b", ["b works offline"]);

  /**
   * A started plan with the applied goals a and b, and pending changes to both.
   * - Holds the planner's lock: a planner runner started by a write would flush the pending changes before its turn
   */
  async function pendingPlan() {
    const plan = await startedPlan();
    mkdirSync(plannerDir(plan.store), { recursive: true });
    await lockFile(plannerLockPath(plannerDir(plan.store)), "held by the test");
    const call = async (action: string, params: Record<string, unknown> = {}) => callAction(action, { plan: plan.store, ...params }, { cwd: plan.repo });
    await call("plans.write", { goals: [goal("a"), goal("b")] });
    const applied = (await call("plans.get")) as PlanGoals;
    const first = (await call("plans.write", { goals: [editedA, goal("b")], pending: true })) as Written;
    const second = (await call("plans.write", { goals: [editedA, editedB], pending: true })) as Written;
    return { ...plan, call, applied, first, second };
  }
  const bothChanges = [
    { goal: "a", old: goal("a"), new: editedA },
    { goal: "b", old: goal("b"), new: editedB },
  ];

  test("a pending write changes nothing applied", async () => {
    const { repo, store, call, applied, first, second } = await pendingPlan();
    expect(first).toMatchObject({ changed: true, changes: [{ goal: "a", old: goal("a"), new: editedA }] });
    expect(second).toMatchObject({ changed: true, changes: bothChanges });
    const now = (await call("plans.get")) as PlanGoals;
    expect([now.at, now.goals.map((g) => g.requirements)]).toEqual([applied.at, [["a works"], ["b works"]]]);
    expect(await call("plans.pending")).toEqual({ store, changes: bothChanges });
    const { card } = await callFactoryTool({ action: "plans.pending", plan: store }, false, { cwd: repo });
    const text = (card as { text?: string }).text ?? "";
    expect(["a works", "a works faster", "b works", "b works offline"].map((requirement) => text.includes(`- ${requirement}\n`) || text.endsWith(`- ${requirement}`))).toEqual([true, true, true, true]);
    await expectError(call("plans.write", { goals: [goal("a"), goal("c")] }), "refused");
    expect(((await call("plans.get")) as PlanGoals).at).toBe(applied.at);
  });

  test("a flush applies every pending change as one version", async () => {
    const { call, applied } = await pendingPlan();
    expect(await call("plans.flush")).toMatchObject({ changed: true, goals: ["a", "b"], changes: bothChanges });
    const now = (await call("plans.get")) as PlanGoals;
    expect([now.at > applied.at, now.goals.map((g) => g.requirements)]).toEqual([true, [["a works faster"], ["b works offline"]]]);
    expect(await call("plans.pending")).toMatchObject({ changes: [] });
    expect(await call("plans.flush")).toMatchObject({ changed: false, changes: [] });
    expect(await call("plans.write", { goals: [editedA] })).toMatchObject({ changed: true });

    await call("plans.write", { goals: [goal("a")], pending: true });
    await call("plans.write", { goals: [editedA], pending: true });
    expect(await call("plans.pending")).toMatchObject({ changes: [] });
    expect(await call("plans.flush")).toMatchObject({ changed: false, changes: [] });
  });
});

describe("the plan by goal", () => {
  type WaveTask = { key: string; files?: string[] };
  /** A wave of the plan written directly, no runner; its tasks are pending. */
  async function plannedWave(plan: { repo: string; store: string }, n: number, goals: string[], tasks: WaveTask[]): Promise<{ id: string; tag: string; taskIds: string[] }> {
    const id = `6${n}000000-${RUN}-4000-8000-000000000000`;
    const tag = `plan/w${n}`;
    await createWave({ id, repo: plan.repo, tag, plan: plan.store, goals, title: "feat: Wave", request: "review it", branch: `main-plan-w${n}`, target: "main", base: "abc", origin: null, createdAt: `2026-01-01T00:00:0${n}.000Z`, overrides: {} });
    const taskIds = tasks.map((_task, index) => `8${n}${index}00000-${RUN}-4000-8000-000000000000`);
    const specs = tasks.map((task, index) => ({ ...task, title: `feat: Task ${task.key}`, request: `do ${task.key}`, after: [], id: taskIds[index] }));
    await appendWaveEvent(id, { kind: "tasks", tasks: specs });
    return { id, tag, taskIds };
  }

  async function mergedTask(waveId: string, key: string, taskId: string, repo: string, commit: string): Promise<void> {
    const record = { ...fakeRecord(taskId, repo), title: `feat: Task ${key}`, wave: waveId };
    await writeTask(record);
    await appendWaveEvent(waveId, { kind: "task", key, taskId, sessionId: record.sessionId });
    const at = "2026-01-01T00:00:01.000Z";
    writeSession(record, [
      TASK_ENTRY,
      { type: "custom", customType: "factory-merge", timestamp: at, data: { ok: true, commit, error: null, depsSynced: false } },
      { type: "custom", customType: "factory-state", timestamp: at, data: { state: "done", round: 1, reason: "merged" } },
    ]);
  }

  function orchestratorTurnServing(waveId: string, cost: number): void {
    const timestamp = new Date().toISOString();
    const turn = [
      { type: "message", timestamp, message: { role: "user", content: [{ type: "text", text: "A wave needs orchestrating: its brief is in /x/brief.md, read it" }] } },
      { type: "message", timestamp, message: { role: "assistant", content: [{ type: "text", text: "done" }], usage: { input: 1, output: 1, cost: { total: cost } } } },
    ];
    mkdirSync(orchestratorHome(waveId).dir, { recursive: true });
    writeFileSync(join(orchestratorHome(waveId).dir, `0_orchestrator.jsonl`), turn.map((entry) => JSON.stringify(entry)).join("\n"));
  }

  type WaveState = { tag: string; goals: string[]; cost: number; tasks: { key: string; state: string; commit: string | null; files: string[] }[] };
  type PlanState = { at: string | null; goals: { id: string; requirements: string[]; cost: number; waves: string[] }[]; waves: WaveState[] };
  type Report = { cost: number; goals: { id: string; cost: number; waves: string[] }[]; waves: { tag: string; goals: string[] }[] };

  test("plans.get and plans.report group the waves by goal, a wave counting whole in each", async () => {
    const plan = await startedPlan();
    const goals = [goal("a"), goal("b"), goal("c")];
    await callAction("plans.write", { plan: plan.store, goals }, { cwd: plan.repo });
    const one = await plannedWave(plan, 1, ["a"], [{ key: "pending", files: ["src/x.ts"] }, { key: "merged" }]);
    await mergedTask(one.id, "merged", one.taskIds[1], plan.repo, "c0ffee1234567890");
    const two = await plannedWave(plan, 2, ["a", "b"], [{ key: "t" }]);
    const three = await plannedWave(plan, 3, [], [{ key: "u" }]);
    orchestratorTurnServing(two.id, 1.5);

    const state = (await callAction("plans.get", { plan: plan.store }, { cwd: plan.repo })) as PlanState;
    expect(state.goals.map(({ id, requirements, cost, waves }) => ({ id, requirements, cost, waves }))).toEqual([
      { id: "a", requirements: ["a works"], cost: 1.5, waves: [one.tag, two.tag] },
      { id: "b", requirements: ["b works"], cost: 1.5, waves: [two.tag] },
      { id: "c", requirements: ["c works"], cost: 0, waves: [] },
    ]);
    expect(state.waves.map((wave) => [wave.tag, wave.goals, wave.cost])).toEqual([
      [one.tag, ["a"], 0],
      [two.tag, ["a", "b"], 1.5],
      [three.tag, [], 0],
    ]);
    expect(state.waves[0].tasks.map(({ key, state, commit, files }) => ({ key, state, commit, files }))).toEqual([
      { key: "pending", state: "pending", commit: null, files: ["src/x.ts"] },
      { key: "merged", state: "done", commit: "c0ffee1234567890", files: [] },
    ]);

    const report = (await callAction("plans.report", { plan: plan.store }, { cwd: plan.repo })) as Report;
    expect(report.goals.map(({ id, cost, waves }) => ({ id, cost, waves }))).toEqual(state.goals.map(({ id, cost, waves }) => ({ id, cost, waves })));
    expect(report.waves.map((wave) => [wave.tag, wave.goals])).toEqual([
      [one.tag, ["a"]],
      [two.tag, ["a", "b"]],
      [three.tag, []],
    ]);
    expect(report.cost).toBe(1.5);
  });

  test("a plan without a plan file answers no goals", async () => {
    const plan = await startedPlan();
    const wave = await plannedWave(plan, 4, [], [{ key: "t" }]);
    const state = (await callAction("plans.get", { plan: plan.store }, { cwd: plan.repo })) as PlanState;
    expect([state.at, state.goals, state.waves.map((planned) => planned.tag)]).toEqual([null, [], [wave.tag]]);
    expect(((await callAction("plans.report", { plan: plan.store }, { cwd: plan.repo })) as Report).goals).toEqual([]);
  });
});
