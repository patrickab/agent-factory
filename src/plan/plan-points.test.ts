/** A plan's list of points (`plan-points.ts`): a wave's points, the list in the memory-store under the case's root, `points.close`. */
import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { openBrainstorm } from "./brainstorm.ts";
import { callAction } from "../core.ts";
import { approvedPlanStore, expectError, makeRepo, startPlanStore, useCoreFixture } from "../task/core-test-kit.ts";
import { memoryStoreRoot } from "../base/store.ts";
import { MINORS_TASK, pointId, planPoints, recordWavePoints, wavePoints, type Point } from "./plan-points.ts";
import type { MinorFinding, WaveView } from "../answers.ts";
import { wave, waveTask } from "../views/view-fixtures.ts";
import type { WaveEvent } from "../wave/wave-record.ts";
import { createWave } from "../wave/wave-store.ts";

useCoreFixture();

const AT = "2025-01-01T00:00:00.000Z";
const findings: MinorFinding[] = [
  { round: 1, file: "src/a.ts", line: 3, text: "first", task: "a" },
  { round: 1, file: "src/a.ts", line: null, text: "second", task: "a" },
  { round: 1, file: "src/m.ts", line: 1, text: "third", task: "minors" },
  { round: 1, file: "", line: null, text: "fourth" },
];
const firstId = pointId(wave().id, { task: "a", kind: "minor", file: "src/a.ts", line: 3, text: "first" });
const leftNote = { kind: "left" as const, text: "not valid", task: "minors", point: firstId };
const withMinors = () => [waveTask("a", "done"), waveTask("minors", "done")];

const states = (points: Point[]) => points.map((point) => [point.text, point.state, point.why, point.task]);

describe("wavePoints", () => {
  test("every minor finding is an open point, also beside a done minors task with a left note", () => {
    const view = wave({ tasks: withMinors(), minors: findings, notes: [leftNote] });
    const allOpen = [["first", "open", null, "a"], ["second", "open", null, "a"], ["third", "open", null, "minors"], ["fourth", "open", null, null]];
    expect(states(wavePoints(view, []))).toEqual(allOpen);
  });

  test("notes and handovers to ended tasks are open points without a place", () => {
    const tasks = withMinors();
    const view = wave({ tasks, notes: [{ kind: "risk", text: "r", task: "a" }, { kind: "contract_change", text: "c", task: "a" }] });
    const events: WaveEvent[] = [
      { at: AT, kind: "note", text: "h", taskId: tasks[0].taskId, to: "b" },
      { at: AT, kind: "note", text: "plain", taskId: tasks[0].taskId },
    ];
    const points = wavePoints(view, events);
    expect(points.map((point) => [point.kind, point.task, point.state, point.file, point.line])).toEqual([
      ["risk", "a", "open", null, null],
      ["contract_change", "a", "open", null, null],
      ["handover", "a", "open", null, null],
    ]);
  });

  test("the same finding of two rounds is one point", () => {
    const view = wave({ minors: [findings[0], { ...findings[0], round: 2 }] });
    expect(wavePoints(view, [])).toHaveLength(1);
  });
});

describe("the plan's list", () => {
  let view: WaveView;
  let store: string;
  let repo: string;
  let planId: string;
  let id: string;

  beforeEach(async () => {
    repo = makeRepo();
    const approved = await approvedPlanStore(repo);
    store = approved.plan.plan;
    planId = approved.planId;
    id = wave().id;
    await createWave({ id, repo, tag: "p/w1", plan: store, title: "feat: w", request: "r", branch: "main-p-w1", target: "main", base: "abc", origin: null, createdAt: AT, overrides: {} });
    view = wave({ id, plan: store, tasks: [waveTask("a", "done")], minors: findings.slice(0, 2), notes: [{ kind: "risk", text: "r", task: "a" }] });
  });

  test("recording a wave twice keeps each point once, as brainstorm records of the plan", async () => {
    expect(await recordWavePoints(view, [])).toEqual({ fixed: 0, left: 0, open: 3, planOpen: 3 });
    expect((await recordWavePoints(view, [])).planOpen).toBe(3);
    const records = await (await openBrainstorm(repo)).logs.point.state();
    expect(records.map((record) => record.from)).toEqual([[planId], [planId], [planId]]);
    expect(await planPoints(store)).toHaveLength(3);
    expect(existsSync(join(memoryStoreRoot(), store, "run", "points.jsonl"))).toBe(false);
  });

  test("points.close closes, drops for good and refuses unknown ids; plans.report lists the same ids", async () => {
    await recordWavePoints(view, []);
    const [first, second, third] = await planPoints(store);
    const closed = (await callAction("points.close", { plan: store, ids: [third.id] })) as { open: number };
    expect(closed.open).toBe(2);
    expect((await planPoints(store)).find((point) => point.id === third.id)?.state).toBe("closed");

    await callAction("points.close", { plan: store, ids: [first.id], drop: true });
    await recordWavePoints(view, []);
    expect((await planPoints(store)).map((point) => point.id)).toEqual([second.id, third.id]);

    const before = await planPoints(store);
    await expectError(callAction("points.close", { plan: store, ids: [second.id, "ffffffff"] }), "not_found");
    expect(await planPoints(store)).toEqual(before);
    const report = (await callAction("plans.report", { plan: store })) as { points: { open: Point[]; closed: number } };
    expect([report.points.open.map((point) => point.id), report.points.closed]).toEqual([[second.id], 1]);
  });

  test("a merged minors wave closes the plan's earlier minor points but the one its task left", async () => {
    const earlier = wave({ id, plan: store, tasks: [waveTask("a", "done")], minors: [...findings.slice(0, 2), { round: 1, file: "src/b.ts", line: 2, text: "third", task: "a" }] });
    await recordWavePoints(earlier, []);
    const [first, second, third] = await planPoints(store);
    const minorsId = crypto.randomUUID();
    await createWave({ id: minorsId, repo, tag: "p/minors", plan: store, title: "fix: m", request: "r", branch: "main-p-minors", target: "main", base: "abc", origin: null, createdAt: AT, overrides: {} });
    const minorsWave = wave({ id: minorsId, plan: store, tasks: [waveTask(MINORS_TASK, "done")], notes: [{ kind: "left", text: "not valid", task: MINORS_TASK, point: second.id }] });

    expect(await recordWavePoints(minorsWave, [])).toEqual({ fixed: 2, left: 1, open: 0, planOpen: 1 });
    const settled = new Map((await planPoints(store)).map((point) => [point.id, [point.state, point.why]]));
    expect([first, second, third].map((point) => settled.get(point.id))).toEqual([["closed", null], ["open", "not valid"], ["closed", null]]);
  });
});

test("a store without a plan record keeps no points", async () => {
  const repo = makeRepo();
  const { plan: store } = await startPlanStore(repo);
  const id = wave().id;
  await createWave({ id, repo, tag: "p/w1", plan: store, title: "feat: w", request: "r", branch: "main-p-w1", target: "main", base: "abc", origin: null, createdAt: AT, overrides: {} });
  const view = wave({ id, plan: store, tasks: withMinors(), minors: findings.slice(0, 1) });
  expect(await recordWavePoints(view, [])).toEqual({ fixed: 0, left: 0, open: 1, planOpen: 0 });
  expect(await planPoints(store)).toEqual([]);
  expect(await (await openBrainstorm(repo)).logs.point.state()).toEqual([]);
});
