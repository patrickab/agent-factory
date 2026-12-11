/** Starting a wave's tasks (`wave-task-start.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { caseDir, caseTests, fakeRecord, getWave, git, makeRepo, prompts, spec, taskEntry, taskId, taskOf, until, useCoreFixture, waveId } from "../task/core-test-kit.ts";
import { startWaveTasks } from "./wave-task-start.ts";
import { listTasks, writeTask } from "../task/tasks.ts";
import { appendWaveEvent, createWave, readWave } from "./wave-store.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
  test("a record of the wave no task event names (its runner died after the launch) is adopted, not launched again", async () => {
    const repo = makeRepo();
    git(repo, "branch", "main-factory-w9");
    const id = waveId(2, 2);
    await createWave({ id, repo, tag: "factory/w9", plan: null, title: "feat: w", request: "r", branch: "main-factory-w9", target: "main", base: git(repo, "rev-parse", "main"), origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(id, { kind: "tasks", tasks: [{ ...spec("a"), id: taskId(1) }] });
    const orphan = { ...fakeRecord(taskId(1), repo), title: "feat: Task a", tag: "factory/w9", wave: id };
    await writeTask(orphan);
    // Another wave's record is no orphan of this task.
    await writeTask({ ...fakeRecord(taskId(2), repo), title: "feat: Task a", wave: waveId(2, 3) });
    expect(await startWaveTasks(id)).toEqual(["a"]);
    expect(taskOf(await getWave(id), "a")).toMatchObject({ taskId: taskId(1), sessionId: orphan.sessionId });
    expect((await listTasks()).map((record) => record.id)).toEqual([taskId(1), taskId(2)]);
    expect(prompts()).toEqual([]);
  });

  test("the startable tasks launch together: every Pi started before any launch ended", async () => {
    const repo = makeRepo();
    git(repo, "branch", "main-factory-w9");
    const id = waveId(2, 6);
    await createWave({ id, repo, tag: "factory/w9", plan: null, title: "feat: w", request: "r", branch: "main-factory-w9", target: "main", base: git(repo, "rev-parse", "main"), origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(id, { kind: "tasks", tasks: [taskEntry("a"), taskEntry("b"), taskEntry("c")] });
    const gate = join(caseDir, "gate");
    process.env.FAKE_PI_GATE = gate;
    const starting = startWaveTasks(id);
    await until(() => prompts().length === 3);
    expect((await readWave(id)).fold.tasks.map((task) => task.started)).toEqual([false, false, false]);
    writeFileSync(gate, "");
    expect(await starting).toEqual(["a", "b", "c"]);
    expect((await readWave(id)).fold.tasks.every((task) => task.started)).toBe(true);
  });

  test("a stopping runner starts no further task: the launch in progress is undone, nothing of it is left", async () => {
    const repo = makeRepo();
    writeFileSync(join(repo, "factory.yaml"), 'hooks:\n  after_create:\n    - ["sleep", "2"]\ngates: []\n');
    git(repo, "commit", "--quiet", "-am", "a slow hook");
    git(repo, "branch", "main-factory-w9");
    const id = waveId(2, 4);
    await createWave({ id, repo, tag: "factory/w9", plan: null, title: "feat: w", request: "r", branch: "main-factory-w9", target: "main", base: git(repo, "rev-parse", "main"), origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(id, { kind: "tasks", tasks: [taskEntry("a"), taskEntry("b")] });
    const stopped = new AbortController();
    stopped.abort();
    expect(await startWaveTasks(id, undefined, stopped.signal)).toEqual([]);
    // Stopped while the launch's runner waits for its pi-slot (the pool runs the slow hook): its branch and record are removed.
    const stopping = new AbortController();
    // Any firing time stops the launch: the abort fires long before the 2 s hook could end, before it or while it runs.
    setTimeout(() => stopping.abort(), 500);
    expect(await startWaveTasks(id, undefined, stopping.signal)).toEqual([]);
    expect(await listTasks()).toEqual([]);
    expect(git(repo, "branch", "--format=%(refname:short)")).toBe("main\nmain-factory-w9");
    expect((await readWave(id)).fold.tasks.map((task) => task.started)).toEqual([false, false]);
    expect(prompts()).toEqual([]);
  });
});
