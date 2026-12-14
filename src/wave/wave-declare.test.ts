/** Declaring a wave and adding its tasks (`wave-declare.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect, spyOn } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { waveCard } from "../views/cards.ts";
import { callAction } from "../core.ts";
import type { TaskView } from "../task/task-views.ts";
import { approvedPlanStore, startPlanStore, caseDir, caseTests, expectError, getWave, git, makeRepo, recordById, registeredRepo, reviewGate, spec, startWave, TAG, taskOf, until, useCoreFixture, waveId } from "../task/core-test-kit.ts";
import { listTasks } from "../task/tasks.ts";
import { liveWaveRunners, pokeWave, stopWaveRunners, wavePokePath, appendWaveEvent, listWaves, readWave } from "./wave-store.ts";
import type { WaveView } from "../answers.ts";
import { FactoryError } from "../base/util.ts";
import { readPromptText, readRunFacts } from "../base/run-facts.ts";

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

  test("a declared wave is covered by the run facts, its factory.yaml at its base readable by the wave fact's hash", async () => {
    const repo = await registeredRepo();
    const wave = await startWave(repo, [spec("a")]);
    try {
      const facts = await readRunFacts({ wave: wave.id });
      expect(facts.coveredWaves).toEqual([wave.id]);
      const [fact] = facts.waves;
      expect(fact!.base).toBe((await readWave(wave.id)).fold.base);
      expect((await readPromptText(fact!.factoryYaml!))?.trim()).toBe(git(repo, "show", `${fact!.base}:factory.yaml`));
    } finally {
      await stopWaveRunners(wave.id);
    }
  });

  test("a task added while the wave orchestrates starts at once, the wave still orchestrating", async () => {
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores"), FAKE_REVIEW_GATE: reviewGate() });
    const repo = await registeredRepo();
    const { plan: store } = await startPlanStore(repo);
    const wave = await startWave(repo, undefined, { goal: "deliver a thing", plan: store });
    try {
      await callAction("waves.add", { id: wave.id, tasks: [spec("a")] });
      await until(async () => taskOf(await getWave(wave.id), "a").taskId !== null);
      expect((await getWave(wave.id)).stage).toBe("orchestrating");
    } finally {
      await stopWaveRunners(wave.id);
    }
  });

  test("a wave names the plan's specifications it serves; specifications without a plan, an unknown id or a plan without a plan record are refused", async () => {
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const specification = (id: string) => ({ title: `feat: ${id}`, requirements: [`${id} works`] });
    const { plan: { plan }, specificationIds: [a, b] } = await approvedPlanStore(repo, [specification("a"), specification("b")]);
    const { plan: planWithoutRecord } = await startPlanStore(repo);
    const refused: [Record<string, unknown>, "invalid" | "not_found"][] = [
      [{ specifications: [a] }, "invalid"],
      [{ plan, specifications: ["nope"] }, "invalid"],
      [{ plan: planWithoutRecord, specifications: [a] }, "not_found"],
    ];
    for (const [extra, code] of refused) {
      await expectError(startWave(repo, [spec("a")], { tag: "factory/refused", ...extra }), code);
      expect((await listWaves({ repo })).some((wave) => wave.declaration.tag === "factory/refused")).toBe(false);
    }
    const wave = await startWave(repo, [spec("a")], { plan, specifications: [a, b, a] });
    expect((await getWave(wave.id)).specifications).toEqual([a, b]);
  });

  test("waves.add to a rejected wave returns it to building; after may name existing keys", async () => {
    const repo = await registeredRepo();
    const wave = await startWave(repo, [spec("a")]);
    await until(async () => taskOf(await getWave(wave.id), "a").taskId !== null);
    await appendWaveEvent(wave.id, { kind: "stage", stage: "blocked", reason: "rejected" });
    expect((await getWave(wave.id)).stage).toBe("blocked");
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

  test("waves.add with replaces accepts a replacement that keeps the order of a task that waited for the replaced one", async () => {
    process.env.FAKE_PI_START_END = "blocked";
    const repo = await registeredRepo();
    const wave = await startWave(repo, [{ ...spec("a"), files: ["src/x.ts"] }, { ...spec("c", ["a"]), files: ["src/x.ts"] }]);
    await until(async () => taskOf(await getWave(wave.id), "a").state === "blocked");
    await stopWaveRunners(wave.id);
    delete process.env.FAKE_PI_START_END;
    await callAction("waves.add", { id: wave.id, tasks: [{ ...spec("b"), files: ["src/x.ts"], replaces: "a" }] });
    expect(taskOf(await getWave(wave.id), "c").after).toEqual(["b"]);
    await stopWaveRunners(wave.id);
  });

  test("waves.add names every overlapping pair in one refusal", async () => {
    const repo = await registeredRepo();
    const wave = await startWave(repo, [spec("a")]);
    await stopWaveRunners(wave.id);
    const tasks = [
      { ...spec("y-one"), files: ["src/y.ts"] },
      { ...spec("y-two"), files: ["src/y.ts"] },
      { ...spec("z-one"), files: ["src/z.ts"] },
      { ...spec("z-two"), files: ["src/z.ts"] },
    ];
    const error = await callAction("waves.add", { id: wave.id, tasks }).catch((caught: unknown) => caught as FactoryError);
    expect(error).toBeInstanceOf(FactoryError);
    expect((error as FactoryError).code).toBe("refused");
    for (const key of ["y-one", "y-two", "z-one", "z-two"]) expect((error as FactoryError).message).toContain(key);
  });

  test("a wave's small task runs its coder on the small model, its neighbour and the reviewer on the big one", async () => {
    const repo = await registeredRepo();
    const models = { small: "c/d", big: "a/b" };
    const wave = await startWave(repo, [{ ...spec("cheap"), model: "small" }, spec("other")], { overrides: { models } });
    expect(taskOf(wave, "cheap").model).toBe("small");
    expect(taskOf(wave, "other").model).toBeUndefined();
    const settingsOf = async (key: string) => {
      const { agents } = (await callAction("tasks.get", { id: taskOf(await getWave(wave.id), key).taskId })) as TaskView;
      return agents && agents.coder.model;
    };
    // The coder's session names its settings once its runner started it.
    await until(async () => (await getWave(wave.id)).tasks.every((task) => task.taskId !== null) && (await settingsOf("cheap")) !== null && (await settingsOf("other")) !== null);
    expect(await settingsOf("cheap")).toBe("c/d");
    expect(await settingsOf("other")).toBe("a/b");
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
    const unitTest = { file: "src/a.test.ts", kind: "lasting", proves: "a answers when it runs" };
    const structured = { key: "a", title: "feat: Task a", change: "Build the a module", contracts: [{ name: "api", fact: "shape" }], files: ["src/a.ts"], tests: [unitTest] };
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
});
