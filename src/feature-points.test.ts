/** A plan's list of points (`feature-points.ts`): a wave's points, the list in a fake memory-store, `points.close`. */
import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "./core.ts";
import { caseDir, expectError, scratch, testPath, useCoreFixture } from "./core-test-kit.ts";
import { writeFakeMemoryStore, writeStore } from "./fake-memory-store.ts";
import { minorPointId, planPoints, recordWavePoints, wavePoints, type Point } from "./feature-points.ts";
import type { MinorFinding } from "./state.ts";
import { wave, waveTask } from "./view-fixtures.ts";
import type { WaveEvent, WaveView } from "./waves.ts";

useCoreFixture();

const STORE = "team/plan";
const AT = "2025-01-01T00:00:00.000Z";
const findings: MinorFinding[] = [
  { round: 1, file: "src/a.ts", line: 3, text: "first", task: "a" },
  { round: 1, file: "src/a.ts", line: null, text: "second", task: "a" },
  { round: 1, file: "src/m.ts", line: 1, text: "third", task: "minors" },
  { round: 1, file: "", line: null, text: "fourth" },
];
const firstId = minorPointId(wave().id, "a", findings[0]);
const leftNote = { kind: "left" as const, text: "not valid", task: "minors", point: firstId };
const withMinors = (state: "done" | "cancelled" = "done") => [waveTask("a", "done"), waveTask("minors", state)];

const states = (points: Point[]) => points.map((point) => [point.text, point.state, point.why, point.task]);

describe("wavePoints", () => {
  test.each([
    ["minors done, one left", withMinors(), [leftNote], [["first", "open", "not valid", "a"], ["second", "closed", null, "a"], ["third", "open", null, "minors"], ["fourth", "open", null, null]]],
    ["no minors task", [waveTask("a", "done")], [], [["first", "open", null, "a"], ["second", "open", null, "a"], ["third", "open", null, "minors"], ["fourth", "open", null, null]]],
    ["minors cancelled", withMinors("cancelled"), [], [["first", "open", null, "a"], ["second", "open", null, "a"], ["third", "open", null, "minors"], ["fourth", "open", null, null]]],
  ] as const)("%s", (_name, tasks, notes, expected) => {
    const view = wave({ tasks: [...tasks], minors: findings, notes: [...notes] });
    expect(states(wavePoints(view, []))).toEqual(expected.map((row) => [...row]));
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

  beforeEach(() => {
    const bin = join(scratch, "store-bin");
    if (!existsSync(join(bin, "memory-store"))) writeFakeMemoryStore(bin);
    Object.assign(process.env, { PATH: `${bin}:${testPath}`, FAKE_STORE_ROOT: join(caseDir, "stores"), MEMORY_STORE_ROOT: join(caseDir, "memory-store") });
    writeStore(join(caseDir, "stores"), STORE, { memories: {}, docs: {} });
    view = wave({ plan: STORE, tasks: withMinors(), minors: findings.slice(0, 2), notes: [leftNote, { kind: "risk", text: "r", task: "a" }] });
  });

  test("recording a wave twice keeps each point once", async () => {
    expect(await recordWavePoints(view, [])).toEqual({ fixed: 1, left: 1, open: 2, planOpen: 2 });
    expect((await recordWavePoints(view, [])).planOpen).toBe(2);
    expect(await planPoints(STORE)).toHaveLength(3);
  });

  test("points.close closes, drops for good and refuses unknown ids", async () => {
    await recordWavePoints(view, []);
    const [first, second, third] = await planPoints(STORE);
    const closed = (await callAction("points.close", { plan: STORE, ids: [third.id] })) as { open: number };
    expect(closed.open).toBe(1);
    expect((await planPoints(STORE)).find((point) => point.id === third.id)?.state).toBe("closed");

    await callAction("points.close", { plan: STORE, ids: [first.id], drop: true });
    await recordWavePoints(view, []);
    expect((await planPoints(STORE)).map((point) => point.id)).toEqual([second.id, third.id]);

    const before = await planPoints(STORE);
    await expectError(callAction("points.close", { plan: STORE, ids: [second.id, "ffffffff"] }), "not_found");
    expect(await planPoints(STORE)).toEqual(before);
  });
});
