/** Declaring a wave, adding its tasks and starting a queued wave and the wave's tasks (`wave-start.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect, spyOn } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { waveCard } from "./cards.ts";
import { writeFakeMemoryStore } from "./fake-memory-store.ts";
import { callAction } from "./core.ts";
import type { TaskView } from "./core-tasks.ts";
import { caseDir, caseTests, expectError, fakeRecord, getWave, git, makeRepo, prompts, recordById, registeredRepo, reviewGate, spec, startWave, TAG, taskId, taskOf, until, useCoreFixture, waveId } from "./core-test-kit.ts";
import { startWaveTasks, WAVE_START_HANDLERS } from "./wave-start.ts";
import { listTasks, writeTask } from "./tasks.ts";
import { liveWaveRunners, pokeWave, stopWaveRunners, wavePokePath } from "./wave-poke.ts";
import { appendWaveEvent, createWave, listWaves, readWave, type WaveView } from "./waves.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
  test("a wave declared without an origin is accepted and its card says it reports to nobody", async () => {
    const repo = await registeredRepo();
    const params = { tag: TAG, title: "feat: Wave one", request: "r", tasks: [{ key: "a", title: "feat: A", request: "do a" }] };
    const { wave } = (await callAction("waves.start", params, { cwd: repo })) as { wave: WaveView };
    expect(wave.origin).toBeNull();
    expect(waveCard(wave, "started").rows?.map((row) => row.text)?.join("\n")).toContain("reports to nobody");
  });

  test("a task added while the wave orchestrates starts at once, the wave still orchestrating", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores"), FAKE_REVIEW_GATE: reviewGate() });
    const repo = await registeredRepo();
    const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const wave = await startWave(repo, undefined, { goal: "deliver a thing", plan: store });
    try {
      await callAction("waves.add", { id: wave.id, tasks: [spec("a")] });
      await until(async () => taskOf(await getWave(wave.id), "a").taskId !== null);
      expect((await getWave(wave.id)).stage).toBe("orchestrating");
    } finally {
      await stopWaveRunners(wave.id);
    }
  });

  test("a wave names the plan file's goals it serves; goals without a plan, an unknown id or a plan without a plan file are refused", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const newPlan = async () => ((await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string }).store;
    const plan = await newPlan();
    const goal = (id: string) => ({ id, title: `Goal ${id}`, requirements: [`${id} works`] });
    await callAction("plans.write", { plan, goals: [goal("a"), goal("b")] }, { cwd: repo });
    const planWithoutFile = await newPlan();
    const refused: [Record<string, unknown>, "invalid" | "refused"][] = [
      [{ goals: ["a"] }, "invalid"],
      [{ plan, goals: ["nope"] }, "invalid"],
      [{ plan: planWithoutFile, goals: ["a"] }, "refused"],
    ];
    for (const [extra, code] of refused) {
      await expectError(startWave(repo, [spec("a")], { tag: "factory/refused", ...extra }), code);
      expect((await listWaves(repo)).some((wave) => wave.declaration.tag === "factory/refused")).toBe(false);
    }
    const wave = await startWave(repo, [spec("a")], { plan, goals: ["a", "b", "a"] });
    expect((await getWave(wave.id)).goals).toEqual(["a", "b"]);
  });

  test("waves.add to a rejected wave returns it to building; after may name existing keys", async () => {
    const repo = await registeredRepo();
    const wave = await startWave(repo, [spec("a")]);
    await until(async () => taskOf(await getWave(wave.id), "a").taskId !== null);
    await appendWaveEvent(wave.id, { kind: "stage", stage: "rejected", reason: null });
    expect((await getWave(wave.id)).stage).toBe("rejected");
    // A stage change pokes the runner (as the actions do), which sees the wave rest and ends.
    await pokeWave(wave.id);
    await until(async () => (await liveWaveRunners(wave.id)).length === 0);
    const added = ((await callAction("waves.add", { id: wave.id.slice(0, 8), tasks: [spec("fix", ["a"]), spec("more")] })) as { wave: WaveView }).wave;
    expect(added.stage).toBe("building");
    expect(taskOf(added, "fix").state).toBe("pending");
    expect(added.counts).toEqual({ total: 3, done: 0 });
    // The poke started a runner again: it starts what can start.
    await until(async () => taskOf(await getWave(wave.id), "more").taskId !== null);
    expect(taskOf(await getWave(wave.id), "fix").taskId).toBeNull();
    await stopWaveRunners(wave.id);
    await expectError(callAction("waves.add", { id: wave.id, tasks: [spec("a")] }), "invalid");
    await appendWaveEvent(wave.id, { kind: "stage", stage: "merged", reason: null });
    await expectError(callAction("waves.add", { id: wave.id, tasks: [spec("late")] }), "refused");
    await expectError(callAction("waves.add", { id: "ffffffff", tasks: [spec("late")] }), "not_found");
  });

  test("a task may name a file a done task of the wave named", async () => {
    process.env.FAKE_PI_START_END = "done";
    const repo = await registeredRepo();
    const wave = await startWave(repo, [{ ...spec("a"), files: ["src/x.ts"] }]);
    await until(async () => taskOf(await getWave(wave.id), "a").state === "done");
    await callAction("waves.add", { id: wave.id, tasks: [{ ...spec("b"), files: ["src/x.ts"] }] });
    expect(taskOf(await getWave(wave.id), "b").after).toEqual([]);
    await stopWaveRunners(wave.id);
  });

  test("waves.add with replaces cancels the replaced blocked task and every after points at the new one", async () => {
    process.env.FAKE_PI_START_END = "blocked";
    const repo = await registeredRepo();
    const wave = await startWave(repo, [spec("a"), spec("c", ["a"])]);
    await until(async () => taskOf(await getWave(wave.id), "a").state === "blocked");
    await stopWaveRunners(wave.id);
    delete process.env.FAKE_PI_START_END;
    await callAction("waves.add", { id: wave.id, tasks: [{ ...spec("b"), replaces: "a" }] });
    expect(taskOf(await getWave(wave.id), "c").after).toEqual(["b"]);
    await until(async () => taskOf(await getWave(wave.id), "a").state === "cancelled");
    await stopWaveRunners(wave.id);
  });

  test("a wave's small task runs its coder on the small model, its neighbour and the reviewer on the big one", async () => {
    const repo = await registeredRepo();
    const models = { small: "c/d", big: "a/b" };
    const wave = await startWave(repo, [{ ...spec("cheap"), model: "small" }, spec("other")], { overrides: { models } });
    expect(taskOf(wave, "cheap").model).toBe("small");
    expect(taskOf(wave, "other").model).toBeUndefined();
    const settingsOf = async (key: string) => {
      const { agents } = (await callAction("tasks.get", { id: taskOf(await getWave(wave.id), key).taskId })) as TaskView;
      return agents && { coder: agents.coder.model, reviewer: agents.reviewer.model };
    };
    // The coder's session names its settings once its runner started it.
    await until(async () => (await getWave(wave.id)).tasks.every((task) => task.taskId !== null) && (await settingsOf("cheap")) !== null && (await settingsOf("other")) !== null);
    expect(await settingsOf("cheap")).toEqual({ coder: "c/d", reviewer: "a/b" });
    expect(await settingsOf("other")).toEqual({ coder: "a/b", reviewer: "a/b" });
    expect((await readWave(wave.id)).declaration.overrides.models).toMatchObject(models);
  });

  test("one validation error per check of waves.start (the specs' own: waves.test), and none leaves a branch or a wave", async () => {
    const repo = await registeredRepo();
    const start = (params: Record<string, unknown>, cwd = repo) =>
      callAction("waves.start", { tag: TAG, title: "feat: t", request: "r", tasks: [spec("a")], ...params }, { cwd });
    await expectError(callAction("waves.start", { title: "feat: t", request: "r", tasks: [spec("a")] }, { cwd: repo }), "invalid");
    await expectError(start({ tag: "a//b" }), "invalid");
    await expectError(start({ title: " " }), "invalid");
    await expectError(start({ title: "add a thing" }), "invalid");
    await expectError(start({ plan: "" }), "invalid");
    await expectError(start({ tasks: [] }), "invalid");
    await expectError(start({ thinking: "max" }), "invalid");
    await expectError(start({ overrides: { maxRounds: 0 } }), "invalid");
    await expectError(start({ overrides: { models: { big: "x/y" } } }), "refused");
    const unregistered = makeRepo(true, "other");
    await expectError(start({}, unregistered), "not_found");
    const bare = makeRepo(false, "bare");
    await callAction("repos.add", {}, { cwd: bare });
    await expectError(start({}, bare), "refused");
    expect(git(repo, "branch", "--list", "main-*")).toBe("");
    expect(await listWaves()).toEqual([]);
    expect(await listTasks()).toEqual([]);
    await expectError(callAction("waves.get", { id: "nothing" }), "not_found");
  });

  test("waves.start without a plan targets the branch checked out in the caller's cwd", async () => {
    const repo = await registeredRepo();
    const side = join(caseDir, "side");
    git(repo, "worktree", "add", "--quiet", "-b", "side", side);
    const unconfigured = join(caseDir, "unconfigured");
    git(repo, "worktree", "add", "--quiet", "-b", "unconfigured", unconfigured);
    git(unconfigured, "rm", "--quiet", "factory.yaml");
    git(unconfigured, "commit", "--quiet", "-m", "drop the config");
    const start = (cwd: string) => callAction("waves.start", { tag: TAG, title: "feat: t", request: "r", tasks: [spec("a")] }, { cwd });
    const { wave } = (await start(side)) as { wave: WaveView };
    try {
      const { declaration } = await readWave(wave.id);
      expect([declaration.target, declaration.branch]).toEqual(["side", `side-${TAG.replaceAll("/", "-")}`]);
      await expectError(start(unconfigured), "refused");
    } finally {
      await stopWaveRunners(wave.id);
    }
  });

  test("a wave stores the thinking level it is declared with", async () => {
    const repo = await registeredRepo();
    const low = await startWave(repo, [spec("a")], { tag: `${TAG}-low`, thinking: "low" });
    const unset = await startWave(repo, [spec("a")], { tag: `${TAG}-unset` });
    try {
      expect((await getWave(low.id)).thinking).toBe("low");
      expect("thinking" in (await getWave(unset.id))).toBe(false);
    } finally {
      await Promise.all([stopWaveRunners(low.id), stopWaveRunners(unset.id)]);
    }
  });

  test("a structured task's coder starts with its rendering, and waves.get answers the same text", async () => {
    const repo = await registeredRepo();
    const unitTest = { file: "src/a.test.ts", interface: "a()", given: "an a", when: "it runs", then: "it answers" };
    const structured = { key: "a", title: "feat: Task a", change: "Build the a module", contracts: [{ name: "api", fact: "shape" }], facts: ["map/a"], files: ["src/a.ts"], tests: { unit: [unitTest] } };
    const started = await startWave(repo, [structured]);
    await until(async () => taskOf(await getWave(started.id), "a").taskId !== null);
    const task = taskOf(await getWave(started.id), "a") as WaveView["tasks"][number] & Record<string, unknown>;
    expect(typeof task.request).toBe("string");
    expect(task.request).toContain("Build the a module");
    expect(task.request).toContain("src/a.test.ts");
    expect("change" in task || "tests" in task).toBe(false);
    const record = await recordById(task.taskId);
    const startPayload = JSON.parse(record.start.slice("/factory start ".length)) as { request: string };
    expect(startPayload.request).toBe(task.request as string);
  });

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
    await appendWaveEvent(id, { kind: "tasks", tasks: [spec("a"), spec("b"), spec("c")] });
    const gate = join(caseDir, "gate");
    process.env.FAKE_PI_GATE = gate;
    const starting = startWaveTasks(id);
    await until(() => prompts().length === 3);
    expect((await readWave(id)).fold.tasks.map((task) => task.taskId)).toEqual([null, null, null]);
    writeFileSync(gate, "");
    expect(await starting).toEqual(["a", "b", "c"]);
    expect((await readWave(id)).fold.tasks.every((task) => task.taskId !== null)).toBe(true);
  });

  test("a stopping runner starts no further task: the launch in progress is undone, nothing of it is left", async () => {
    const repo = makeRepo();
    writeFileSync(join(repo, "factory.yaml"), 'hooks:\n  after_create:\n    - ["sleep", "5"]\ngates: []\n');
    git(repo, "commit", "--quiet", "-am", "a slow hook");
    git(repo, "branch", "main-factory-w9");
    const id = waveId(2, 4);
    await createWave({ id, repo, tag: "factory/w9", plan: null, title: "feat: w", request: "r", branch: "main-factory-w9", target: "main", base: git(repo, "rev-parse", "main"), origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(id, { kind: "tasks", tasks: [spec("a"), spec("b")] });
    const stopped = new AbortController();
    stopped.abort();
    expect(await startWaveTasks(id, undefined, stopped.signal)).toEqual([]);
    // Stopped while the first launch runs its after_create hook: the hook is killed, its worktree and branch removed.
    const stopping = new AbortController();
    // Any firing time stops the launch: the abort fires long before the 5 s hook could end, before it or while it runs.
    setTimeout(() => stopping.abort(), 500);
    expect(await startWaveTasks(id, undefined, stopping.signal)).toEqual([]);
    expect(await listTasks()).toEqual([]);
    expect(git(repo, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
    expect(git(repo, "branch", "--format=%(refname:short)")).toBe("main\nmain-factory-w9");
    expect((await readWave(id)).fold.tasks.map((task) => task.taskId)).toEqual([null, null]);
    expect(prompts()).toEqual([]);
  });

  test("waves.start that fails midway (its runner does not start) leaves no branch and no record behind", async () => {
    const repo = await registeredRepo();
    const id = waveId(2, 6) as `${string}-${string}-${string}-${string}-${string}`;
    // The poke's marker cannot be written: a directory lies where it goes.
    mkdirSync(wavePokePath(id), { recursive: true });
    const uuid = spyOn(crypto, "randomUUID").mockReturnValue(id);
    try {
      await expectError(startWave(repo, [spec("a")]), "failed");
    } finally {
      uuid.mockRestore();
    }
    expect(git(repo, "branch", "--format=%(refname:short)")).toBe("main");
    expect(await listWaves()).toEqual([]);
    expect(existsSync(wavePokePath(id))).toBe(false);
    expect(await listTasks()).toEqual([]);
    // Nothing of it is in the way of the next declaration.
    const again = await startWave(repo, [spec("a")]);
    expect(again.branch).toBe("main-factory-w1");
    // Its runner's launch ends before the test does.
    await until(async () => taskOf(await getWave(again.id), "a").taskId !== null);
  });

  describe("a wave that waits for waves (after)", () => {
    const WAVE_N = (n: number) => waveId(5, n);

    /** A wave written directly on `repo` with its branch holding one commit (`<n>.txt`), resting `stage`. */
    async function predecessor(repo: string, tag: string, n: number, stage: "rejected" | "blocked" = "rejected"): Promise<string> {
      const id = WAVE_N(n);
      const branch = `main-${tag.replaceAll("/", "-")}`;
      const base = git(repo, "rev-parse", "main");
      git(repo, "checkout", "--quiet", "-b", branch);
      writeFileSync(join(repo, `${n}.txt`), `${n}\n`);
      git(repo, "add", "-A");
      git(repo, "commit", "--quiet", "-m", `feat: ${n}`);
      git(repo, "checkout", "--quiet", "main");
      await createWave({ id, repo, tag, plan: null, title: `feat: wave ${tag}`, request: "r", branch, target: "main", base, origin: null, createdAt: `2026-01-0${n}T00:00:00.000Z`, overrides: {} });
      await appendWaveEvent(id, { kind: "stage", stage, reason: stage === "blocked" ? "gates" : null });
      return id;
    }

    /** The predecessor reaches main and is merged; the poke runs its runner, which pokes the queued waves after it. */
    async function merge(repo: string, id: string): Promise<void> {
      const { declaration } = await readWave(id);
      git(repo, "merge", "--quiet", "--no-edit", declaration.branch);
      await appendWaveEvent(id, { kind: "stage", stage: "merged", reason: null });
      await pokeWave(id);
      await until(async () => (await liveWaveRunners(id)).length === 0, 40_000);
    }

    /** Declares factory/w3 after p1 with `mergeOnly` through the handler: the planner's path, which the spec does not check. */
    async function startWithMergeOnly(repo: string, mergeOnly: string[]): Promise<WaveView> {
      const params = { repo, tag: "factory/w3", title: "feat: Wave one", request: "review the wave", tasks: [spec("a")], after: ["factory/p1"], mergeOnly };
      const context = { cwd: repo, signal: undefined, env: process.env, origin: undefined };
      return ((await WAVE_START_HANDLERS["waves.start"](params, context)) as { wave: WaveView }).wave;
    }

    const restsQueued = async (id: string) => {
      await until(async () => (await liveWaveRunners(id)).length === 0, 40_000);
      return getWave(id);
    };

    test("queued until its one predecessor merged, then its branch moves to the target's tip with that code and its tasks start", async () => {
      const repo = await registeredRepo();
      const p1 = await predecessor(repo, "factory/p1", 1);
      const queued = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      expect(queued).toMatchObject({ stage: "queued", branch: "main-factory-w3", after: [p1], detail: null });
      expect((await readWave(queued.id)).declaration.after).toEqual([p1]);
      const waiting = await restsQueued(queued.id);
      expect([waiting.stage, waiting.interrupted, waiting.actions]).toEqual(["queued", false, ["waves.add", "waves.cancel", "waves.remove"]]);
      expect(taskOf(waiting, "a").taskId).toBeNull();
      // The predecessor: not removable while a queued wave waits for it.
      expect((await getWave(p1)).actions).not.toContain("waves.remove");
      await expectError(callAction("waves.remove", { id: p1 }), "refused");
      await merge(repo, p1);
      await until(async () => taskOf(await getWave(queued.id), "a").taskId !== null, 40_000);
      const started = await getWave(queued.id);
      const main = git(repo, "rev-parse", "main");
      const file = await readWave(queued.id);
      expect([started.stage, started.branch, file.fold.base]).toEqual(["building", "main-factory-w3", main]);
      expect(git(repo, "rev-parse", "refs/heads/main-factory-w3")).toBe(main);
      expect(git(repo, "show", "main-factory-w3:1.txt")).toBe("1");
      const record = await recordById(taskOf(started, "a").taskId);
      expect(git(record.worktree, "show", "HEAD:1.txt")).toBe("1");
    }, 40_000);

    test("it starts on a stack commit of a predecessor at reviewing; stackedOn names it until it merged", async () => {
      const repo = await registeredRepo();
      const p1 = await predecessor(repo, "factory/p1", 1);
      await appendWaveEvent(p1, { kind: "stage", stage: "reviewing", reason: null });
      const declared = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      await until(async () => taskOf(await getWave(declared.id), "a").taskId !== null, 40_000);
      const tip = git(repo, "rev-parse", "refs/heads/main-factory-w3");
      expect(git(repo, "rev-list", "--parents", "-n", "1", tip).split(" ").slice(1)).toEqual([git(repo, "rev-parse", "main")]);
      expect(git(repo, "show", `${tip}:1.txt`)).toBe("1");
      expect((await readWave(declared.id)).fold.base).toBe(tip);
      expect((await getWave(declared.id)).stackedOn).toEqual([p1]);
      const record = await recordById(taskOf(await getWave(declared.id), "a").taskId);
      expect(git(record.worktree, "show", "HEAD:1.txt")).toBe("1");
      await expectError(callAction("waves.remove", { id: p1 }), "refused");
      await appendWaveEvent(p1, { kind: "stage", stage: "building", reason: null });
      expect((await getWave(declared.id)).stackedOn).toEqual([p1]);
      await merge(repo, p1);
      expect((await getWave(declared.id)).stackedOn).toEqual([]);
    }, 40_000);

    test("a merge-only predecessor: it starts at once, its first task only once the predecessor reviews, on a branch holding its change; its cancel cancels the wave", async () => {
      const repo = await registeredRepo();
      const p1 = await predecessor(repo, "factory/p1", 1);
      await appendWaveEvent(p1, { kind: "stage", stage: "building", reason: null });
      const declared = await startWithMergeOnly(repo, ["factory/p1"]);
      await until(async () => (await getWave(declared.id)).stage === "building", 40_000);
      await stopWaveRunners(declared.id);
      const main = git(repo, "rev-parse", "main");
      expect([(await readWave(declared.id)).fold.base, git(repo, "rev-parse", "refs/heads/main-factory-w3")]).toEqual([main, main]);
      expect(await startWaveTasks(declared.id)).toEqual([]);
      expect(taskOf(await getWave(declared.id), "a").taskId).toBeNull();
      await appendWaveEvent(p1, { kind: "stage", stage: "reviewing", reason: null });
      expect(await startWaveTasks(declared.id)).toEqual(["a"]);
      const tip = git(repo, "rev-parse", "refs/heads/main-factory-w3");
      expect(git(repo, "show", `${tip}:1.txt`)).toBe("1");
      expect((await readWave(declared.id)).fold.base).toBe(tip);
      const record = await recordById(taskOf(await getWave(declared.id), "a").taskId);
      expect(git(record.worktree, "show", "HEAD:1.txt")).toBe("1");
      expect((await getWave(declared.id)).stackedOn).toEqual([p1]);
      await callAction("waves.cancel", { id: p1 });
      await pokeWave(declared.id);
      await until(async () => (await getWave(declared.id)).stage === "cancelled", 40_000);
    }, 40_000);

    test("mergeOnly naming a wave not in after: invalid, no wave declared", async () => {
      const repo = await registeredRepo();
      await predecessor(repo, "factory/p1", 1);
      await predecessor(repo, "factory/p2", 2);
      await expectError(startWithMergeOnly(repo, ["factory/p2"]), "invalid");
      expect((await listWaves(repo)).some((wave) => wave.declaration.tag === "factory/w3")).toBe(false);
      expect(git(repo, "branch", "--list", "main-factory-w3")).toBe("");
    }, 40_000);

    test("a stack that conflicts with the target rests silently until the predecessor merged, then it starts on the target's tip", async () => {
      const repo = await registeredRepo();
      const p1 = await predecessor(repo, "factory/p1", 1);
      writeFileSync(join(repo, "1.txt"), "main\n");
      git(repo, "add", "-A");
      git(repo, "commit", "--quiet", "-m", "feat: main's 1");
      await appendWaveEvent(p1, { kind: "stage", stage: "merging", reason: null });
      const declared = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      const declaredEvents = (await readWave(declared.id)).events.length;
      const waiting = await restsQueued(declared.id);
      expect([waiting.stage, waiting.attention, waiting.stuck]).toEqual(["queued", false, false]);
      expect((await readWave(declared.id)).events.length).toBe(declaredEvents);
      git(repo, "merge", "--quiet", "--no-edit", "-X", "theirs", "main-factory-p1");
      await appendWaveEvent(p1, { kind: "stage", stage: "merged", reason: null });
      await pokeWave(p1);
      await until(async () => (await getWave(declared.id)).stage !== "queued", 40_000);
      const started = await getWave(declared.id);
      expect([(await readWave(declared.id)).fold.base, started.stackedOn]).toEqual([git(repo, "rev-parse", "main"), []]);
    }, 40_000);

    test("a rejected predecessor keeps it queued (waves.add takes tasks and keeps it so); a cancelled one: it can never start", async () => {
      const repo = await registeredRepo();
      const p1 = await predecessor(repo, "factory/p1", 1);
      const queued = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      await restsQueued(queued.id);
      const added = ((await callAction("waves.add", { id: queued.id, tasks: [spec("b", ["a"])] })) as { wave: WaveView }).wave;
      expect([added.stage, added.tasks.map((task) => task.key)]).toEqual(["queued", ["a", "b"]]);
      const still = await restsQueued(queued.id);
      expect([still.stage, still.detail, still.tasks.every((task) => task.taskId === null)]).toEqual(["queued", null, true]);
      expect((await callAction("tasks.wait", { wave: queued.id, timeoutMs: 1000 })) as { attention: string[] }).toMatchObject({ attention: [] });
      await callAction("waves.cancel", { id: p1 });
      const never = await getWave(queued.id);
      expect([never.stage, never.detail === null]).toEqual(["queued", false]);
      // Recorded once: a poke of the queued wave records nothing more.
      const recorded = (await readWave(queued.id)).events.length;
      await pokeWave(queued.id);
      await restsQueued(queued.id);
      expect((await readWave(queued.id)).events).toHaveLength(recorded);
      expect(((await callAction("tasks.wait", { wave: queued.id })) as { attention: string[] }).attention).toEqual([queued.id]);
      // A cancelled wave is no name for a new one; the queued one is cancelled and removed (its branch too), then the named one.
      await expectError(startWave(repo, [spec("x")], { tag: "factory/w4", after: [p1] }), "invalid");
      await expectError(callAction("waves.remove", { id: p1 }), "refused");
      expect((await callAction("waves.cancel", { id: queued.id })) as { wave: WaveView }).toMatchObject({ wave: { stage: "cancelled" } });
      expect(await callAction("waves.remove", { id: queued.id })).toEqual({ removed: queued.id });
      expect(git(repo, "branch", "--list", "main-factory-w3")).toBe("");
      expect(await callAction("waves.remove", { id: p1 })).toEqual({ removed: p1 });
    }, 40_000);

    test("waves.remove of a wave that never started keeps its branch when it holds commits the target lacks", async () => {
      const repo = await registeredRepo();
      await predecessor(repo, "factory/p1", 1);
      const queued = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      git(repo, "worktree", "add", "--quiet", join(caseDir, "w3"), "main-factory-w3");
      writeFileSync(join(caseDir, "w3", "mine.txt"), "mine\n");
      git(join(caseDir, "w3"), "add", "-A");
      git(join(caseDir, "w3"), "commit", "--quiet", "-m", "mine");
      git(repo, "worktree", "remove", join(caseDir, "w3"));
      const tip = git(repo, "rev-parse", "main-factory-w3");
      await callAction("waves.cancel", { id: queued.id });
      expect(await callAction("waves.remove", { id: queued.id })).toEqual({ removed: queued.id });
      expect(git(repo, "rev-parse", "main-factory-w3")).toBe(tip);
    });

    const listedWaves = async (repo: string) => ((await callAction("waves.list", {}, { cwd: repo })) as { waves: WaveView[] }).waves;

    test("waves.start under a cancelled wave's tag frees its empty branch; waves.remove of the cancelled wave keeps the new wave's branch", async () => {
      const repo = await registeredRepo();
      await predecessor(repo, "factory/p1", 1);
      const cancelled = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      await callAction("waves.cancel", { id: cancelled.id });
      const again = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      expect(again.id).not.toBe(cancelled.id);
      expect(git(repo, "rev-parse", "main-factory-w3")).toBe(git(repo, "rev-parse", "main"));
      expect((await listedWaves(repo)).map((wave) => wave.id)).toEqual(expect.arrayContaining([cancelled.id, again.id]));
      await callAction("waves.remove", { id: cancelled.id });
      expect(git(repo, "rev-parse", "main-factory-w3")).toBe(git(repo, "rev-parse", "main"));
    });

    test("waves.start under a cancelled wave's tag keeps the commits of its branch under a renamed branch", async () => {
      const repo = await registeredRepo();
      await predecessor(repo, "factory/p1", 1);
      const cancelled = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      git(repo, "worktree", "add", "--quiet", join(caseDir, "w3"), "main-factory-w3");
      writeFileSync(join(caseDir, "w3", "mine.txt"), "mine\n");
      git(join(caseDir, "w3"), "add", "-A");
      git(join(caseDir, "w3"), "commit", "--quiet", "-m", "mine");
      git(repo, "worktree", "remove", join(caseDir, "w3"));
      const work = git(repo, "rev-parse", "main-factory-w3");
      await callAction("waves.cancel", { id: cancelled.id });
      await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      expect(git(repo, "rev-parse", "main-factory-w3")).toBe(git(repo, "rev-parse", "main"));
      expect(git(repo, "rev-parse", `main-factory-w3-${cancelled.id.slice(0, 8)}`)).toBe(work);
    });

    test("waves.start under the tag of an open wave is refused", async () => {
      const repo = await registeredRepo();
      await predecessor(repo, "factory/p1", 1);
      await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      await expectError(startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] }), "refused");
      expect((await listedWaves(repo)).filter((wave) => wave.tag === "factory/w3")).toHaveLength(1);
    });

    test("queued with every named wave merged and no runner (one died before it poked): interrupted, attention in tasks.wait, waves.retry starts it", async () => {
      const repo = await registeredRepo();
      const p1 = await predecessor(repo, "factory/p1", 1);
      const id = WAVE_N(9);
      git(repo, "branch", "main-factory-w3");
      await createWave({ id, repo, tag: "factory/w3", plan: null, title: "feat: w3", request: "r", branch: "main-factory-w3", target: "main", base: git(repo, "rev-parse", "main"), after: [p1], origin: null, createdAt: "2026-01-09T00:00:00.000Z", overrides: {} });
      await appendWaveEvent(id, { kind: "tasks", tasks: [spec("a")] });
      git(repo, "merge", "--quiet", "--no-edit", "main-factory-p1");
      await appendWaveEvent(p1, { kind: "stage", stage: "merged", reason: null });
      const stalled = await getWave(id);
      expect([stalled.stage, stalled.interrupted, stalled.actions.includes("waves.retry")]).toEqual(["queued", true, true]);
      expect(((await callAction("tasks.wait", { wave: id })) as { attention: string[]; timedOut: boolean })).toMatchObject({ attention: [id], timedOut: false });
      await callAction("waves.retry", { id });
      await until(async () => taskOf(await getWave(id), "a").taskId !== null);
      expect(git(repo, "show", "main-factory-w3:1.txt")).toBe("1");
    });

  });
});
