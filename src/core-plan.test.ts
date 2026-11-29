/** An adjustable plan (`core-plan.ts`): `tasks.update` and `waves.update`, over `core-test-kit.ts`. */
import { describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "./core.ts";
import { callFactoryTool } from "./factory-tool.ts";
import { handOver, launchSpec } from "./core-plan.ts";
import { caseDir, expectError, fakeRecord, makeRepo, RUN, runnerHolding, until, useCoreFixture } from "./core-test-kit.ts";
import { writeTask } from "./tasks.ts";
import type { FactoryErrorCode } from "./util.ts";
import { liveWaveRunners, waveLockPath } from "./wave-poke.ts";
import { appendWaveEvent, createWave, readWave, type WaveStage, type WaveView } from "./waves.ts";

useCoreFixture();

const spec = (key: string, after: string[] = []) => ({ key, title: `feat: Task ${key}`, request: `do ${key}`, after, id: crypto.randomUUID() });
const taskOf = (wave: WaveView, key: string) => wave.tasks.find((task) => task.key === key);
type Updated = { wave: WaveView; key: string; changed: boolean };
const update = async (params: Record<string, unknown>) => (await callAction("tasks.update", params)) as Updated;

/** A wave written directly, no runner; the tasks `started` get records and `task` events. */
async function writtenWave(n: number, tasks: ReturnType<typeof spec>[], started: string[] = []): Promise<{ id: string; ids: Map<string, string> }> {
  const repo = makeRepo(true, `repo-${n}`);
  const id = `50000000-${RUN}-4000-8000-00000000000${n}`;
  await createWave({ id, repo, tag: `plan/w${n}`, plan: null, title: "feat: Wave", request: "review it", branch: `main-plan-w${n}`, target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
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
    await appendWaveEvent(id, { kind: "stage", stage: "rejected", reason: null });
    const byId = await callFactoryTool({ action: "tasks.update", id: ids.get("a"), request: "do A" }, false, { origin });
    const byKey = await callFactoryTool({ action: "tasks.update", wave: id, key: "b", request: "do B" }, false, { origin });
    expect(byId.card).toMatchObject({ kind: "decision", answers: expect.any(String) });
    expect(byKey.card).toMatchObject({ kind: "decision", answers: (byId.card as { answers: string }).answers });
  });
});

describe("waves.update", () => {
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
    const { request } = (await readWave(id)).fold.tasks.find((task) => task.key === "to") ?? {};
    expect(request).toStartWith("do to\n\n");
    expect(request).toContain("keep the old name");
  });
});

describe("waves.update with a goal", () => {
  type WaveUpdated = { wave: WaveView; changed: boolean };
  const updateWave = async (params: Record<string, unknown>) => (await callAction("waves.update", params)) as WaveUpdated;
  let count = 0;

  /** An advised wave written directly (goal `G0`, or none), started unless `after` names a wave. */
  async function advisedWave(goal: string | undefined, after?: string[]): Promise<string> {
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

  test("a started wave returns to advising; a reviewing or closed one refuses", async () => {
    const returning: WaveStage[] = ["building", "rejected", "blocked", "waiting_approve"];
    for (const stage of returning) {
      const id = await advisedWave("G0");
      await appendWaveEvent(id, { kind: "stage", stage, reason: stage === "blocked" ? "infra" : null });
      const result = await held(id, () => updateWave({ id, goal: "G1" }));
      expect(result.changed).toBe(true);
      expect(result.wave).toMatchObject({ goal: "G1", stage: "advising" });
      expect((await events(id)).slice(-2)).toMatchObject([{ kind: "update", goal: "G1" }, { kind: "stage", stage: "advising" }]);
    }

    const advising = await advisedWave("G0");
    const result = await held(advising, () => updateWave({ id: advising, goal: "G1" }));
    expect(result.changed).toBe(true);
    expect(result.wave.goal).toBe("G1");
    expect((await events(advising)).filter((event) => event.kind === "stage")).toEqual([]);

    const closing: WaveStage[] = ["reviewing", "merging", "merged", "cancelled"];
    for (const stage of closing) {
      const id = await advisedWave("G0");
      await appendWaveEvent(id, { kind: "stage", stage, reason: null });
      const before = await events(id);
      await expectError(updateWave({ id, goal: "G1" }), "refused");
      await expectError(updateWave({ id, goal: "G1", title: "feat: Other" }), "refused");
      expect(await events(id)).toEqual(before);
    }
  });

  test("a wave with tasks refuses, a queued one keeps its stage, the same goal changes nothing", async () => {
    const withTasks = await advisedWave(undefined);
    const before = await events(withTasks);
    await expectError(updateWave({ id: withTasks, goal: "G1" }), "refused");
    expect(await events(withTasks)).toEqual(before);

    const queued = await advisedWave("G0", [withTasks]);
    const result = await held(queued, () => updateWave({ id: queued, goal: "G1" }));
    expect(result.changed).toBe(true);
    expect(result.wave).toMatchObject({ goal: "G1", stage: "queued" });

    const same = await advisedWave("G0");
    const sameBefore = await events(same);
    expect((await updateWave({ id: same, goal: "G0" })).changed).toBe(false);
    expect(await events(same)).toEqual(sameBefore);

    await expectError(updateWave({ id: same, goal: "" }), "invalid");
  });
});
