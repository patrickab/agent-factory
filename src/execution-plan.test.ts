import { describe, expect } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "./core.ts";
import {
  caseDir,
  caseTests,
  expectError,
  makeRepo,
  RUN,
  useCoreFixture,
} from "./core-test-kit.ts";
import {
  plannedStates,
  readExecutionPlan,
  writeExecutionPlan,
  type PlannedWave,
} from "./execution-plan.ts";
import type { FactoryErrorCode } from "./util.ts";
import { writeFakeMemoryStore } from "./fake-memory-store.ts";
import { memoryStoreRoot } from "./store.ts";
import { appendWaveEvent, createWave, type WaveStage } from "./waves.ts";

useCoreFixture();
const test = caseTests();

/** A plan with goals `a` (written task `t1`) and `b`. */
async function plannedGoals(): Promise<{ repo: string; store: string }> {
  writeFakeMemoryStore(join(caseDir, "bin"));
  mkdirSync(join(caseDir, "stores"));
  Object.assign(process.env, {
    PATH: `${join(caseDir, "bin")}:${process.env.PATH}`,
    FAKE_STORE_ROOT: join(caseDir, "stores"),
  });
  const repo = makeRepo();
  await callAction("repos.add", {}, { cwd: repo });
  const { store } = (await callAction(
    "plans.start",
    { name: `plan-${crypto.randomUUID()}` },
    { cwd: repo },
  )) as { store: string };
  const goals = [
    {
      id: "a",
      title: "Goal a",
      requirements: ["a works"],
      tasks: [{ key: "t1", title: "feat: t1", request: "do t1" }],
    },
    { id: "b", title: "Goal b", requirements: ["b works"] },
  ];
  await callAction("plans.write", { plan: store, goals }, { cwd: repo });
  return { repo, store };
}

const entry = (tag: string, extra: Partial<PlannedWave> = {}): PlannedWave => ({
  tag,
  title: `feat: ${tag}`,
  goals: ["b"],
  scope: "build it",
  after: [],
  reading: [],
  tasks: [],
  orchestrated: true,
  ...extra,
});
const one = entry("m1/one", { goals: ["a"], tasks: ["t1"], orchestrated: false });
const two = entry("m1/two", { after: ["m1/one"] });

async function waveOfPlan(
  plan: { repo: string; store: string },
  tag: string,
  stage: WaveStage,
): Promise<string> {
  const id = `61000000-${RUN}-4000-8000-000000000000`;
  await createWave({
    id,
    repo: plan.repo,
    tag,
    plan: plan.store,
    goals: ["a"],
    title: "feat: Wave",
    request: "review it",
    branch: "main-m1-one",
    target: "main",
    base: "abc",
    origin: null,
    createdAt: "2026-01-01T00:00:01.000Z",
    overrides: {},
  });
  await appendWaveEvent(id, { kind: "stage", stage, reason: null });
  return id;
}

describe("the execution plan", () => {
  test("a valid list is stored as a version, an equal one is not", async () => {
    const { store } = await plannedGoals();
    const written = await writeExecutionPlan(store, [one, two], "planner");
    expect(written).toMatchObject({
      changed: true,
      plan: { by: "planner", waves: [one, two] },
    });
    expect(await readExecutionPlan(store)).toEqual(written.plan);
    expect(
      await writeExecutionPlan(store, [one, two], "supervisor"),
    ).toMatchObject({ changed: false, plan: written.plan });
  });

  test("a thinking level is stored with its entry, an entry without one stays as it was", async () => {
    const { store } = await plannedGoals();
    const leveled = { ...one, thinking: "low" as const };
    await writeExecutionPlan(store, [leveled, two], "planner");
    const [first, second] = (await readExecutionPlan(store))!.waves;
    expect(first!.thinking).toBe("low");
    expect("thinking" in second!).toBe(false);
    expect(
      await writeExecutionPlan(store, [leveled, two], "planner"),
    ).toMatchObject({ changed: false });
  });

  test("an invalid list stores nothing; a valid reading list is stored", async () => {
    const { store } = await plannedGoals();
    const before = (await writeExecutionPlan(store, [one, two], "planner"))
      .plan;
    const t1In = (extra: Partial<PlannedWave>) =>
      entry("m1/one", { goals: ["a"], tasks: ["t1"], ...extra });
    const invalid: unknown[][] = [
      [t1In({ tag: "m1/no tag" })],
      [t1In({}), t1In({})],
      [t1In({ title: "do it" })],
      [t1In({ goals: [] })],
      [t1In({ goals: ["a", "zz"] })],
      [t1In({ scope: "" })],
      [t1In({ after: ["m9/none"] })],
      [t1In({ after: ["m1/two"] }), entry("m1/two", { after: ["m1/one"] })],
      [t1In({ reading: ["docs/x.md"] })],
      [t1In({ reading: ["map/a"] })],
      [t1In({ tasks: ["t1", "nope"] })],
      [t1In({ goals: ["b"] })],
      [entry("m1/one")],
      [t1In({}), entry("m1/two", { goals: ["a"], tasks: ["t1"] })],
      [entry("m1/one", { orchestrated: false })],
      [t1In({ thinking: "max" as PlannedWave["thinking"] })],
    ];
    for (const waves of invalid) {
      await expectError(writeExecutionPlan(store, waves, "planner"), "invalid");
      expect(await readExecutionPlan(store)).toEqual(before);
    }
    const reading = ["map/a/b"];
    const stored = await writeExecutionPlan(store, [t1In({ reading })], "planner");
    expect(stored.plan.waves[0].reading).toEqual(reading);
  });

  test("a written task and the one it waits for in different waves are invalid", async () => {
    const { repo, store } = await plannedGoals();
    const tasks = [
      { key: "t1", title: "feat: t1", request: "do t1" },
      { key: "t2", title: "feat: t2", request: "do t2", after: ["t1"] },
    ];
    await callAction(
      "plans.write",
      {
        plan: store,
        goals: [{ id: "a", title: "Goal a", requirements: ["a works"], tasks }],
      },
      { cwd: repo },
    );
    const apart = [
      entry("m1/one", { goals: ["a"], tasks: ["t1"] }),
      entry("m1/two", { goals: ["a"], tasks: ["t2"] }),
    ];
    await expectError(writeExecutionPlan(store, apart, "planner"), "invalid");
    expect(await readExecutionPlan(store)).toBeNull();
  });

  test("tasks written into an entry are stored normalised; their key keeps them", async () => {
    const { store } = await plannedGoals();
    const written = { key: "p1", title: "feat: p1", change: "build p1", files: ["x.ts"], after: ["t1"], tests: {} };
    const withTasks = (tasks: unknown[]) => [{ ...entry("m1/one", { goals: ["a", "b"], orchestrated: false }), tasks }];
    const first = await writeExecutionPlan(store, withTasks(["t1", written]), "planner");
    const normalised = { ...written, contracts: [], facts: [], tests: { acceptance: [], unit: [], integration: [] } };
    expect(first.plan.waves[0].tasks).toEqual(["t1", normalised]);
    expect(await writeExecutionPlan(store, withTasks(["t1", written]), "planner")).toMatchObject({ changed: false });
    expect(await writeExecutionPlan(store, withTasks(["t1", "p1"]), "planner")).toMatchObject({ changed: false });
    expect(await readExecutionPlan(store)).toEqual(first.plan);
    const versions = readFileSync(join(memoryStoreRoot(), store, "run", "execution-plan.jsonl"), "utf8").trim().split("\n");
    expect(versions).toHaveLength(1);
  });

  test("tasks breaking a rule store nothing; waves sharing a file are stored once ordered", async () => {
    const { store } = await plannedGoals();
    const before = await readExecutionPlan(store);
    const task = (key: string, extra: Record<string, unknown> = {}) => ({ key, title: `feat: ${key}`, change: `build ${key}`, files: [`${key}.ts`], tests: {}, ...extra });
    const holding = (tag: string, tasks: unknown[], extra: Partial<PlannedWave> = {}) => ({ ...entry(tag, { goals: ["b"], orchestrated: false, ...extra }), tasks });
    const sharedFile = ["x.ts"];
    const cases: [unknown[], FactoryErrorCode][] = [
      [[holding("m1/one", ["t1", task("p1")], { goals: ["a"], orchestrated: true })], "invalid"],
      [[holding("m1/one", ["t1", { key: "p1", title: "feat: p1", request: "do p1" }], { goals: ["a"] })], "invalid"],
      [[holding("m1/one", ["t1", { key: "p1", title: "feat: p1", change: "build p1" }], { goals: ["a"] })], "invalid"],
      [[holding("m1/one", ["t1", task("p1", { after: ["nope"] })], { goals: ["a"] })], "invalid"],
      [[holding("m1/one", ["t1", task("p1"), task("p1", { files: ["y.ts"] })], { goals: ["a"] })], "invalid"],
      [[holding("m1/one", ["t1", "p9"], { goals: ["a"] })], "invalid"],
      [[holding("m1/one", ["t1", task("p1", { files: sharedFile }), task("p2", { files: sharedFile })], { goals: ["a"] })], "refused"],
      [[holding("m1/one", ["t1", task("p1", { files: sharedFile })], { goals: ["a"] }), holding("m1/two", [task("p2", { files: sharedFile })])], "refused"],
    ];
    for (const [waves, code] of cases) {
      await expectError(writeExecutionPlan(store, waves, "planner"), code);
      expect(await readExecutionPlan(store)).toEqual(before);
    }
    const ordered = [
      holding("m1/one", ["t1", task("p1", { files: sharedFile })], { goals: ["a"] }),
      holding("m1/two", [task("p2", { files: sharedFile })], { after: ["m1/one"] }),
    ];
    expect(await writeExecutionPlan(store, ordered, "planner")).toMatchObject({ changed: true });
  });

  test("a store without a plan file is invalid", async () => {
    await expectError(
      writeExecutionPlan(`nobody/plan-${crypto.randomUUID()}`, [], "planner"),
      "invalid",
    );
  });

  for (const stage of ["merged", "merging", "reviewing", "building"] as const)
    test(`started entries are kept first and unchanged (wave ${stage})`, async () => {
      const plan = await plannedGoals();
      await writeExecutionPlan(plan.store, [one, two], "planner");
      const waveId = await waveOfPlan(plan, "m1/one", stage);
      const three = entry("m1/three", { after: ["m1/one"] });

      expect(
        (await writeExecutionPlan(plan.store, [three], "supervisor")).plan
          .waves,
      ).toEqual([one, three]);
      const states = await plannedStates(plan.store);
      expect(states).toEqual([
        { ...one, state: stage, wave: waveId, waits: [] },
        {
          ...three,
          state: "planned",
          wave: null,
          waits: stage === "building" ? ["m1/one"] : [],
        },
      ]);
      await expectError(
        writeExecutionPlan(plan.store, [one, three], "planner"),
        "invalid",
      );

      const answered = (await callAction(
        "plans.get",
        { plan: plan.store },
        { cwd: plan.repo },
      )) as { execution: { by: string; waves: unknown[] } };
      expect(answered.execution).toMatchObject({
        by: "supervisor",
        waves: states,
      });
    });

  test("plans.get answers no execution plan before one is written", async () => {
    const plan = await plannedGoals();
    expect(
      await callAction("plans.get", { plan: plan.store }, { cwd: plan.repo }),
    ).toMatchObject({ execution: null });
  });

  test("entries stored before the rename with advised are read with orchestrated", async () => {
    const { store } = await plannedGoals();
    const stored = { tag: "m1/one", title: "feat: one", goals: ["a"], scope: "s", after: [], reading: [], tasks: ["t1"] };
    const line = { at: "2026-01-01T00:00:00.000Z", by: "planner", waves: [{ ...stored, advised: true }, { ...stored, tag: "m1/two", advised: false }] };
    const runDir = join(memoryStoreRoot(), store, "run");
    mkdirSync(runDir, { recursive: true });
    writeFileSync(join(runDir, "execution-plan.jsonl"), `${JSON.stringify(line)}\n`);
    const plan = await readExecutionPlan(store);
    expect(plan?.waves.map((wave) => wave.orchestrated)).toEqual([true, false]);
    for (const wave of plan?.waves ?? []) expect(wave).not.toHaveProperty("advised");
  });
});
