/** An adjustable plan (`core-plan.ts`): `tasks.update` and `waves.update`, over `core-test-kit.ts`. */
import { describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "./core.ts";
import { callFactoryTool } from "./factory-tool.ts";
import { handOver, launchSpec, orderWave } from "./core-plan.ts";
import { caseDir, expectError, fakeRecord, makeRepo, prompts, restingTask, RUN, runnerHolding, TASK_ENTRY, until, useCoreFixture, writeSession } from "./core-test-kit.ts";
import { writeTask, type TaskRecord } from "./tasks.ts";
import type { FactoryErrorCode } from "./util.ts";
import { liveWaveRunners, waveLockPath } from "./wave-poke.ts";
import { appendWaveEvent, createWave, readWave, type WaveDeclaration, type WaveReason, type WaveStage, type WaveTaskEntry, type WaveView } from "./waves.ts";
import { writePlanFile } from "./plan-file.ts";

useCoreFixture();

const spec = (key: string, after: string[] = []) => ({ key, title: `feat: Task ${key}`, request: `do ${key}`, after, id: crypto.randomUUID() });
const taskOf = (wave: WaveView, key: string) => wave.tasks.find((task) => task.key === key);
type Updated = { wave: WaveView; key: string; changed: boolean; told: boolean; request?: string };
const unitTest = (file: string) => ({ file, interface: "a()", given: "an a", when: "it runs", then: "it answers" });
const structured = (key: string) => ({ key, title: `feat: Task ${key}`, change: `CHANGE-${key}`, contracts: [{ name: "api" }], facts: ["map/a"], tests: { acceptance: [], unit: [unitTest("src/old.test.ts")], integration: [] }, after: [], id: crypto.randomUUID() });
const renderingOf = async (id: string, key: string) => ((await callAction("waves.get", { id })) as { wave: { tasks: { key: string; request: string }[] } }).wave.tasks.find((task) => task.key === key)?.request;
const update = async (params: Record<string, unknown>) => (await callAction("tasks.update", params)) as Updated;

/** A wave written directly, no runner; the tasks `started` get records and `task` events. */
async function writtenWave(n: number, tasks: WaveTaskEntry[], started: string[] = [], declared: Partial<WaveDeclaration> = {}): Promise<{ id: string; ids: Map<string, string> }> {
  const repo = makeRepo(true, `repo-${n}`);
  const id = `50000000-${RUN}-4000-8000-00000000000${n}`;
  await createWave({ id, repo, tag: `plan/w${n}`, plan: null, title: "feat: Wave", request: "review it", branch: `main-plan-w${n}`, target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, ...declared });
  const ids = new Map(tasks.map((task, index) => [task.key, `7${n}${index}00000-${RUN}-4000-8000-000000000000`]));
  await appendWaveEvent(id, { kind: "tasks", tasks: tasks.map((task) => ({ ...task, id: ids.get(task.key) as string })) });
  for (const key of started) {
    const record = { ...fakeRecord(ids.get(key) as string, repo), title: `feat: Task ${key}`, wave: id };
    await writeTask(record);
    await appendWaveEvent(id, { kind: "task", key, taskId: record.id, sessionId: record.sessionId });
  }
  return { id, ids };
}

/** A live stand-in of the wave's runner; resolves with the function that ends it. */
async function fakeRunner(id: string): Promise<() => Promise<void>> {
  const end = join(caseDir, "runner-end");
  const child = await runnerHolding(waveLockPath(id), id, { ...process.env, FAKE_RUNNER_END: end });
  await until(async () => (await liveWaveRunners(id)).length === 1);
  return async () => {
    writeFileSync(end, "");
    await child.exited;
  };
}

describe("tasks.update", () => {
  test("a pending task changes; a started, launching or recorded one and a task of an ended wave are refused", async () => {
    const { id, ids } = await writtenWave(1, [spec("p"), spec("q"), spec("s"), spec("l"), spec("r")], ["s"]);
    const of = (key: string) => ids.get(key) as string;
    // A live runner holds the wave: the poke after a change starts nothing.
    const end = await fakeRunner(id);
    try {
      expect(await launchSpec(id, "l", [])).toMatchObject({ key: "l" });
      // A record under its declared id without a `task` event: a runner died between the launch and the event.
      await writeTask({ ...fakeRecord(of("r"), (await readWave(id)).declaration.repo), title: "feat: Task r", wave: id });
      const changed = await update({ id: of("p").slice(0, 8), title: "feat: Task P", request: "do P", after: ["q"] });
      expect(changed.changed).toBe(true);
      expect(taskOf(changed.wave, "p")).toMatchObject({ title: "feat: Task P", after: ["q"] });
      expect((await update({ id: of("p"), title: "feat: Task P" })).changed).toBe(false);
      for (const key of ["s", "l", "r"]) await expectError(update({ id: of(key), request: "r" }), "refused");
    } finally {
      await end();
    }
    await appendWaveEvent(id, { kind: "stage", stage: "merged", reason: null });
    await expectError(update({ id: of("q"), request: "r" }), "refused");
    await expectError(callAction("waves.update", { id, request: "r" }), "refused");
  });
});

describe("tasks.update of a started task", () => {
  const OLD_REQUEST = "KEEP-LINE\nOLD-LINE\nLAST-LINE";
  const NEW_REQUEST = "KEEP-LINE\nNEW-LINE\nLAST-LINE";

  const requestOf = async (id: string) => ((await callAction("waves.get", { id })) as { wave: { tasks: { key: string; request: string }[] } }).wave.tasks.find((task) => task.key === "s")?.request;

  /** A building wave whose task `s` is a blocked coder's (it takes a message through a new runner). */
  async function startedTaskWave(n: number, task: WaveTaskEntry = { ...spec("s"), request: OLD_REQUEST }): Promise<{ id: string; record: TaskRecord }> {
    const blocked = await restingTask(makeRepo(true, `coder-${n}`), "blocked");
    const { id } = await writtenWave(n, [task]);
    const record = { ...blocked, wave: id };
    await writeTask(record);
    await appendWaveEvent(id, { kind: "task", key: "s", taskId: record.id, sessionId: record.sessionId });
    await appendWaveEvent(id, { kind: "stage", stage: "building", reason: null });
    return { id, record };
  }

  test("its coder is told only the changed parts and the wave stores the new request; the same request again tells nothing", async () => {
    const { id, record } = await startedTaskWave(1);
    const told = await update({ id: record.id, request: NEW_REQUEST });
    expect([told.changed, told.told]).toEqual([true, true]);
    expect(await requestOf(id)).toBe(NEW_REQUEST);
    await until(() => prompts().some((prompt) => prompt.includes("NEW-LINE")));
    const message = prompts().find((prompt) => prompt.includes("NEW-LINE")) as string;
    expect([message.includes("OLD-LINE"), message.includes("KEEP-LINE")]).toEqual([true, false]);
    const again = await update({ wave: id, key: "s", request: NEW_REQUEST });
    expect([again.changed, again.told]).toEqual([false, false]);
    expect(prompts().filter((prompt) => prompt.includes("NEW-LINE"))).toHaveLength(1);
  }, 30_000);

  test("a title, a done task and a wave that left building are refused and leave the request", async () => {
    const cases: [string, (id: string, record: TaskRecord) => Promise<unknown>, Record<string, unknown>][] = [
      ["title", async () => {}, { title: "feat: Other", request: NEW_REQUEST }],
      ["done", async (_id, record) => writeSession(record, [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state: "done", round: 1, reason: "merged" } }]), { request: NEW_REQUEST }],
      ["reviewing", (id) => appendWaveEvent(id, { kind: "stage", stage: "reviewing", reason: null }), { request: NEW_REQUEST }],
    ];
    for (const [index, [name, arrange, params]] of cases.entries()) {
      const { id, record } = await startedTaskWave(2 + index);
      await arrange(id, record);
      await expectError(update({ id: record.id, ...params }), "refused");
      expect(await requestOf(id), name).toBe(OLD_REQUEST);
    }
  }, 60_000);

  test("a structured task's new change is told to its coder and stored; a title is refused", async () => {
    const { id, record } = await startedTaskWave(6, structured("s"));
    const told = await update({ id: record.id, change: "NEW-CHANGE" });
    expect([told.changed, told.told]).toEqual([true, true]);
    expect(await renderingOf(id, "s")).toContain("NEW-CHANGE");
    await until(() => prompts().some((prompt) => prompt.includes("NEW-CHANGE")));
    await expectError(update({ id: record.id, title: "feat: Other" }), "refused");
  }, 30_000);
});

describe("tasks.update of a pending structured task", () => {
  test("body fields change by kind; the same values change nothing; a wrong field or body is invalid", async () => {
    const { id } = await writtenWave(7, [structured("st"), spec("tx")]);
    const newTests = { unit: [unitTest("src/new.test.ts")] };
    const changed = await update({ wave: id, key: "st", tests: newTests });
    expect(changed.changed).toBe(true);
    expect(changed.request).toContain("src/new.test.ts");
    expect(await renderingOf(id, "st")).toContain("src/new.test.ts");
    expect((await readWave(id)).fold.tasks.find((task) => task.key === "st")).toMatchObject({ change: "CHANGE-st" });
    expect((await update({ wave: id, key: "st", tests: newTests })).changed).toBe(false);
    const before = [await renderingOf(id, "st"), await renderingOf(id, "tx")];
    const refusals: Record<string, unknown>[] = [
      { key: "st", request: "do it" },
      { key: "st", tests: { unit: [{ ...unitTest("src/x.test.ts"), then: undefined }] } },
      { key: "tx", change: "a change" },
    ];
    for (const params of refusals) await expectError(update({ wave: id, ...params }), "invalid");
    expect([await renderingOf(id, "st"), await renderingOf(id, "tx")]).toEqual(before);
  });
});

describe("tasks.update by wave and key", () => {
  test("names the task as its id does; any other way of naming it is invalid", async () => {
    const { id, ids } = await writtenWave(2, [spec("p"), spec("q"), spec("s")], ["s"]);
    const wave = id.slice(0, 8);
    const updateCount = async () => (await readWave(id)).events.filter((event) => event.kind === "update").length;
    const end = await fakeRunner(id);
    try {
      const changed = await update({ wave, key: "p", title: "feat: Task P", after: ["q"] });
      expect([changed.changed, changed.key]).toEqual([true, "p"]);
      expect(taskOf(changed.wave, "p")).toMatchObject({ title: "feat: Task P", after: ["q"] });
      expect((await update({ wave, key: "p", title: "feat: Task P", after: ["q"] })).changed).toBe(false);
      const refusals: [Record<string, unknown>, FactoryErrorCode][] = [
        [{ wave, key: "s", request: "r" }, "refused"],
        [{ wave, key: "nope", request: "r" }, "not_found"],
        [{ wave: "ffffffff", key: "p", request: "r" }, "not_found"],
        [{ request: "r" }, "invalid"],
        [{ wave, request: "r" }, "invalid"],
        [{ key: "p", request: "r" }, "invalid"],
        [{ id: ids.get("p"), wave, key: "p", request: "r" }, "invalid"],
      ];
      const updatesBefore = await updateCount();
      for (const [params, code] of refusals) await expectError(update(params), code);
      expect(await updateCount()).toBe(updatesBefore);
    } finally {
      await end();
    }
  });

  test("a decision by wave and key answers the notice a decision by id answers", async () => {
    const origin = `plan-decide-${RUN}`;
    const { id, ids } = await writtenWave(3, [spec("a"), spec("b")]);
    await appendWaveEvent(id, { kind: "stage", stage: "blocked", reason: "rejected" });
    const byId = await callFactoryTool({ action: "tasks.update", id: ids.get("a"), request: "do A" }, "supervisor", { origin });
    const byKey = await callFactoryTool({ action: "tasks.update", wave: id, key: "b", request: "do B" }, "supervisor", { origin });
    expect(byId.card).toMatchObject({ kind: "decision", answers: expect.any(String) });
    expect(byKey.card).toMatchObject({ kind: "decision", answers: (byId.card as { answers: string }).answers });
  });
});

describe("waves.update", () => {
  test("goals replace the wave's link to the plan file without a stage change; unknown ids and a wave without a plan are refused", async () => {
    const plan = `plan-${crypto.randomUUID()}`;
    const goal = (goalId: string) => ({ id: goalId, title: `Goal ${goalId}`, requirements: [`${goalId} works`] });
    await writePlanFile(plan, [goal("a"), goal("b")]);
    const { id } = await writtenWave(4, [spec("p")], [], { plan, goals: ["a"] });
    const stage = (await readWave(id)).fold.stage;
    const updateGoals = async (goals: string[]) => (await callAction("waves.update", { id, goals })) as { wave: WaveView; changed: boolean };

    const first = await updateGoals(["b"]);
    expect(first.changed).toBe(true);
    expect(first.wave.goals).toEqual(["b"]);
    expect(first.wave.stage).toBe(stage);
    expect(first.wave.updates.at(-1)?.fields).toContain("goals");
    expect((await updateGoals(["b"])).changed).toBe(false);
    expect((await updateGoals([])).wave.goals ?? []).toEqual([]);
    await expectError(updateGoals(["nope"]), "invalid");
    const { id: withoutPlan } = await writtenWave(5, [spec("p")]);
    await expectError(callAction("waves.update", { id: withoutPlan, goals: ["a"] }), "refused");
  });

  test("replaces title and reviewer instructions, an event shown by waves.get; nothing changed without one", async () => {
    const { id } = await writtenWave(4, [spec("a")]);
    await expectError(callAction("waves.update", { id }), "invalid");
    const { wave, changed } = (await callAction("waves.update", { id, title: "feat: Wave two", request: "check the docs too" })) as { wave: WaveView; changed: boolean };
    expect([changed, wave.title, wave.request]).toEqual([true, "feat: Wave two", "check the docs too"]);
    expect(wave.updates).toEqual([{ at: expect.any(String), key: null, fields: ["title", "request"] }]);
    expect(((await callAction("waves.update", { id, title: "feat: Wave two" })) as { changed: boolean }).changed).toBe(false);
    expect((await readWave(id)).declaration.request).toBe("review it");
  });
});

describe("handOver", () => {
  test("a handover to a pending task of the wave is appended to its request", async () => {
    const { id, ids } = await writtenWave(5, [spec("from"), spec("to")], ["from"]);
    await handOver(id, ids.get("from") as string, "to", "keep the old name");
    const { request } = ((await readWave(id)).fold.tasks.find((task) => task.key === "to") ?? {}) as { request?: string };
    expect(request).toStartWith("do to\n\n");
    expect(request).toContain("keep the old name");
  });

  test("a handover to a pending structured task is appended to its change", async () => {
    const { id, ids } = await writtenWave(8, [spec("from"), structured("to")], ["from"]);
    const testsBefore = (await readWave(id)).fold.tasks.find((task) => task.key === "to") as { tests?: unknown };
    await handOver(id, ids.get("from") as string, "to", "keep the old name");
    expect(await renderingOf(id, "to")).toContain("keep the old name");
    const after = (await readWave(id)).fold.tasks.find((task) => task.key === "to") as { tests?: unknown };
    expect(after.tests).toEqual(testsBefore.tests);
  });
});

describe("waves.update with a goal", () => {
  type WaveUpdated = { wave: WaveView; changed: boolean };
  const updateWave = async (params: Record<string, unknown>) => (await callAction("waves.update", params)) as WaveUpdated;
  let count = 0;

  /** An orchestrated wave written directly (goal `G0`, or none), started unless `after` names a wave. */
  async function orchestratedWave(goal: string | undefined, after?: string[]): Promise<string> {
    count += 1;
    const id = `51000000-${RUN}-4000-8000-${String(count).padStart(12, "0")}`;
    const repo = makeRepo(true, `repo-goal-${count}`);
    await createWave({ id, repo, tag: `plan/goal${count}`, plan: null, title: "feat: Wave", request: "review it", branch: `main-goal-${count}`, target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, goal, after });
    return id;
  }

  /** Runs `call` while a stand-in runner holds the wave, so the poke starts nothing. */
  async function held<T>(id: string, call: () => Promise<T>): Promise<T> {
    const end = await fakeRunner(id);
    try {
      return await call();
    } finally {
      await end();
      rmSync(join(caseDir, "runner-end"), { force: true });
    }
  }

  const events = async (id: string) => (await readWave(id)).events;

  test("a started wave returns to orchestrating; a reviewing or closed one refuses", async () => {
    const returning: [WaveStage, WaveReason | null][] = [["building", null], ["blocked", "rejected"], ["blocked", "infra"]];
    for (const [stage, reason] of returning) {
      const id = await orchestratedWave("G0");
      await appendWaveEvent(id, { kind: "stage", stage, reason });
      const result = await held(id, () => updateWave({ id, goal: "G1" }));
      expect(result.changed).toBe(true);
      expect(result.wave).toMatchObject({ goal: "G1", stage: "orchestrating" });
      expect((await events(id)).slice(-2)).toMatchObject([{ kind: "update", goal: "G1" }, { kind: "stage", stage: "orchestrating" }]);
    }

    const orchestrating = await orchestratedWave("G0");
    const result = await held(orchestrating, () => updateWave({ id: orchestrating, goal: "G1" }));
    expect(result.changed).toBe(true);
    expect(result.wave.goal).toBe("G1");
    expect((await events(orchestrating)).filter((event) => event.kind === "stage")).toEqual([]);

    const closing: WaveStage[] = ["reviewing", "merging", "merged", "cancelled"];
    for (const stage of closing) {
      const id = await orchestratedWave("G0");
      await appendWaveEvent(id, { kind: "stage", stage, reason: null });
      const before = await events(id);
      await expectError(updateWave({ id, goal: "G1" }), "refused");
      await expectError(updateWave({ id, goal: "G1", title: "feat: Other" }), "refused");
      expect(await events(id)).toEqual(before);
    }
  });

  test("a wave with tasks refuses, a queued one keeps its stage, the same goal changes nothing", async () => {
    const withTasks = await orchestratedWave(undefined);
    const before = await events(withTasks);
    await expectError(updateWave({ id: withTasks, goal: "G1" }), "refused");
    expect(await events(withTasks)).toEqual(before);

    const queued = await orchestratedWave("G0", [withTasks]);
    const result = await held(queued, () => updateWave({ id: queued, goal: "G1" }));
    expect(result.changed).toBe(true);
    expect(result.wave).toMatchObject({ goal: "G1", stage: "queued" });

    const same = await orchestratedWave("G0");
    const sameBefore = await events(same);
    expect((await updateWave({ id: same, goal: "G0" })).changed).toBe(false);
    expect(await events(same)).toEqual(sameBefore);

    await expectError(updateWave({ id: same, goal: "" }), "invalid");
  });
});

describe("waves.update with after", () => {
  type WaveUpdated = { wave: WaveView; changed: boolean };
  const updateWave = async (params: Record<string, unknown>) => (await callAction("waves.update", params)) as WaveUpdated;
  const events = async (id: string) => (await readWave(id)).events;
  let count = 0;

  /** Waves written directly into one repository and target `main`. */
  function sharedRepo() {
    const repo = makeRepo(true, `repo-order-${count}`);
    /** A wave tagged `plan/order<n>`: orchestrated with `goal`, else declared with `tasks` (the keys `started` have records). */
    return async (options: { goal?: string; after?: string[]; tasks?: (ReturnType<typeof spec> & { files?: string[] })[]; started?: string[] }): Promise<{ id: string; tag: string }> => {
      count += 1;
      const id = `${String(count).padStart(8, "5")}-${RUN}-4000-8000-000000000052`;
      const tag = `plan/order${count}`;
      await createWave({ id, repo, tag, plan: null, title: "feat: Wave", request: "review it", branch: `main-order-${count}`, target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, goal: options.goal, after: options.after });
      const tasks = (options.tasks ?? []).map((task, index) => ({ ...task, id: `7${String(count).padStart(3, "0")}${index}000-${RUN}-4000-8000-000000000000` }));
      if (tasks.length > 0) await appendWaveEvent(id, { kind: "tasks", tasks });
      for (const key of options.started ?? []) {
        const task = tasks.find((candidate) => candidate.key === key)!;
        await writeTask({ ...fakeRecord(task.id, repo), title: task.title, wave: id });
        await appendWaveEvent(id, { kind: "task", key, taskId: task.id, sessionId: task.id });
      }
      return { id, tag };
    };
  }

  /** Runs `call` while a stand-in runner holds the wave, so the poke starts nothing. */
  async function held<T>(id: string, call: () => Promise<T>): Promise<T> {
    const end = await fakeRunner(id);
    try {
      return await call();
    } finally {
      await end();
      rmSync(join(caseDir, "runner-end"), { force: true });
    }
  }

  test("a wave without a started task is queued after other waves; invalid names and started or ended waves refuse", async () => {
    const wave = sharedRepo();
    const other = await wave({ tasks: [spec("x")] });
    const orchestrated = await wave({ goal: "G0" });
    const building = await wave({ tasks: [spec("a"), spec("b")] });
    const orderings = [
      { id: orchestrated.id, after: [other.tag] },
      { id: building.id, after: [other.id.slice(0, 8)] },
    ];
    for (const { id, after } of orderings) {
      const result = await held(id, () => updateWave({ id, after }));
      expect(result.changed).toBe(true);
      expect(result.wave).toMatchObject({ stage: "queued", after: [other.id] });
      expect((await events(id)).at(-1)).toMatchObject({ kind: "update", after: [other.id] });
    }
    const before = await events(building.id);
    expect((await held(building.id, () => updateWave({ id: building.id, after: [other.id] }))).changed).toBe(false);
    expect(await events(building.id)).toEqual(before);
    const cleared = await held(building.id, () => updateWave({ id: building.id, after: [] }));
    expect(cleared.changed).toBe(true);
    expect(cleared.wave.after).toEqual([]);

    const started = await wave({ tasks: [spec("s")], started: ["s"] });
    const merged = await wave({ tasks: [spec("m")] });
    await appendWaveEvent(merged.id, { kind: "stage", stage: "merged", reason: null });
    for (const { id } of [started, merged]) {
      const unchanged = await events(id);
      await expectError(updateWave({ id, after: [other.tag] }), "refused");
      expect(await events(id)).toEqual(unchanged);
    }

    const cancelled = await wave({ tasks: [spec("c")] });
    await appendWaveEvent(cancelled.id, { kind: "stage", stage: "cancelled", reason: null });
    const target = await wave({ tasks: [spec("t")] });
    for (const after of [["nope"], [target.tag], [cancelled.tag]]) await expectError(updateWave({ id: target.id, after }), "invalid");
    const waiting = await wave({ tasks: [spec("y")], after: [target.id] });
    await expectError(updateWave({ id: target.id, after: [waiting.tag] }), "invalid");
  });

  test("an order that lets its tasks overlap an open wave's files is refused", async () => {
    const wave = sharedRepo();
    const other = await wave({ tasks: [{ ...spec("x"), files: ["src/a.ts"] }] });
    const queued = await wave({ tasks: [{ ...spec("w"), files: ["src/a.ts"] }], after: [other.id] });
    const before = await events(queued.id);
    await expectError(updateWave({ id: queued.id, after: [] }), "refused");
    expect(await events(queued.id)).toEqual(before);
  });

  test("orderWave records its reason; a goal with after leaves the wave queued", async () => {
    const wave = sharedRepo();
    const other = await wave({ tasks: [spec("x")] });
    const orchestrated = await wave({ goal: "G0" });
    expect(await held(orchestrated.id, () => orderWave(orchestrated.id, [other.tag], "REASON-1"))).toBe(true);
    expect((await events(orchestrated.id)).at(-1)).toMatchObject({ kind: "update", after: [other.id], why: "REASON-1" });

    const started = await wave({ goal: "G0" });
    await appendWaveEvent(started.id, { kind: "stage", stage: "building", reason: null });
    const result = await held(started.id, () => updateWave({ id: started.id, goal: "G1", after: [other.tag] }));
    expect(result.wave).toMatchObject({ goal: "G1", stage: "queued" });
    expect((await events(started.id)).at(-1)).toMatchObject({ kind: "update", goal: "G1", after: [other.id] });
  });
});

describe("plans.write with goal from", () => {
  test("plans.get answers a goal's from, and no from key for a goal without one", async () => {
    const repo = makeRepo(true, "repo-goal-from");
    const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const goals = [
      { id: "g1", title: "G1", requirements: ["R"], from: ["specification-1", "idea-2"] },
      { id: "g2", title: "G2", requirements: ["R"] },
    ];
    await callAction("plans.write", { plan: store, goals });
    const answered = (await callAction("plans.get", { plan: store })) as { goals: Record<string, unknown>[] };
    const [first, second] = answered.goals;
    expect(first.from).toEqual(["specification-1", "idea-2"]);
    expect("from" in second).toBe(false);
  });
});
