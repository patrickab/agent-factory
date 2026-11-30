/** The core's wave actions, `tasks.wait` over waves and what the wave's runner asks (`core-waves.ts`), over the fixture of `core-test-kit.ts`. */
import { orchestratorHome } from "./orchestrator.ts";
import { describe, expect, spyOn } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { waveCard } from "./cards.ts";
import { writeFakeMemoryStore } from "./fake-memory-store.ts";
import { callAction } from "./core.ts";
import type { TaskView } from "./core-tasks.ts";
import { caseDigits, caseDir, caseSerial, caseTests, expectError, failure, fakeRecord, git, makeRepo, noted, prompts, RUN, runnerEnded, runnerHolding, stateOf, until, TASK_ENTRY, useCoreFixture, writeSession } from "./core-test-kit.ts";
import { turnSubject } from "./orchestrator.ts";
import { conflictTask, lookWave, sessionAgents, sessionWave, startWaveTasks, type OrchestratorView } from "./core-waves.ts";
import { appendPlannerEvent } from "./planner.ts";
import type { AgentTable, FactoryTree } from "./view-rows.ts";
import { appendScoutEvent, scoutDir, writeScoutDeclaration, type ScoutCaller } from "./scouts.ts";
import { resolveSettings } from "./settings.ts";
import { failingProof, proofsDir, proofView } from "./gates-prove.ts";
import { stopRunners } from "./launch.ts";
import { lastFactoryState, sessionFilePath } from "./runner.ts";
import { listTasks, taskLockPath, writeTask, type TaskRecord } from "./tasks.ts";
import { liveWaveRunners, pokeWave, stopWaveRunners, waveLockPath, wavePokePath, waveReviewsDir } from "./wave-poke.ts";
import { appendWaveEvent, createWave, listWaves, readWave, type WaveView } from "./waves.ts";

useCoreFixture();

const test = caseTests();
/** The running test's wave id of series `series` (1-9), number `n`; its task ids `taskId(n)`. */
const waveId = (series: number, n: number): string => `${series}0000000-${RUN}-4000-8000-${caseDigits(caseSerial() * 10 + n)}`;
const taskId = (n: number): string => `abc${n}0000-${RUN}-4000-8000-${caseDigits(caseSerial() * 10 + n)}`;

describe("waves", () => {
  const spec = (key: string, after: string[] = []) => ({ key, title: `feat: Task ${key}`, request: `do ${key}`, after, id: crypto.randomUUID() });
  const TAG = "factory/w1";

  async function registeredRepo(withConfig = true): Promise<string> {
    const repo = makeRepo(withConfig);
    await callAction("repos.add", {}, { cwd: repo });
    return repo;
  }

  async function startWave(repo: string, tasks: unknown, extra: Record<string, unknown> = {}): Promise<WaveView> {
    const params = { tag: TAG, title: "feat: Wave one", request: "review the wave", tasks, ...extra };
    return ((await callAction("waves.start", params, { cwd: repo, origin: "session-0" })) as { wave: WaveView }).wave;
  }

  const getWave = async (id: string) => ((await callAction("waves.get", { id })) as { wave: WaveView }).wave;
  const recordById = async (id: string | null) => {
    const record = (await listTasks()).find((task) => task.id === id);
    if (!record) throw new Error(`no task ${id}`);
    return record;
  };
  const taskOf = (wave: WaveView, key: string) => {
    const task = wave.tasks.find((candidate) => candidate.key === key);
    if (!task) throw new Error(`no task ${key}`);
    return task;
  };

  test("a wave declared without an origin is accepted and its card says it reports to nobody", async () => {
    const repo = await registeredRepo();
    const params = { tag: TAG, title: "feat: Wave one", request: "r", tasks: [{ key: "a", title: "feat: A", request: "do a" }] };
    const { wave } = (await callAction("waves.start", params, { cwd: repo })) as { wave: WaveView };
    expect(wave.origin).toBeNull();
    expect(waveCard(wave, "started").rows?.map((row) => row.text)?.join("\n")).toContain("reports to nobody");
  });

  test("plans.start makes the store, the central branch and its worktree; a wave of the plan targets that branch", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const name = `plan-${crypto.randomUUID()}`;
    const plan = (await callAction("plans.start", { name }, { cwd: repo })) as { store: string; branch: string; worktree: string };
    expect(git(plan.worktree, "rev-parse", "--abbrev-ref", "HEAD")).toBe(name);
    await expectError(callAction("plans.start", { name }, { cwd: repo }), "refused");
    const wave = await startWave(repo, [spec("a")], { plan: plan.store });
    expect(wave.target).toBe(name);
  });

  test("a wave takes tasks or a goal with a plan; with a goal it orchestrates, and an orchestrator that ends without orchestration_done blocks it", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const goal = "deliver a thing";
    for (const [extra, code] of [[{ plan: store }, "invalid"], [{ goal }, "invalid"]] as const) {
      await expectError(callAction("waves.start", { tag: TAG, title: "feat: t", request: "r", ...extra }, { cwd: repo }), code);
    }
    const wave = await startWave(repo, undefined, { goal, plan: store });
    await until(async () => (await getWave(wave.id)).stage === "blocked");
    const blocked = await getWave(wave.id);
    expect([blocked.reason, blocked.tasks]).toEqual(["infra", []]);
    await callAction("waves.retry", { id: wave.id });
    expect((await readWave(wave.id)).events.some((event) => event.kind === "stage" && event.stage === "orchestrating")).toBe(true);
  });

  test("a wave started with a goal and tasks orchestrates with its tasks", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores"), FAKE_REVIEW_GATE: reviewGate() });
    const repo = await registeredRepo();
    const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const wave = await startWave(repo, [spec("a")], { goal: "GOAL-WITH-TASKS", plan: store });
    try {
      const started = await getWave(wave.id);
      expect([started.stage, started.goal, started.tasks.map((task) => task.key)]).toEqual(["orchestrating", "GOAL-WITH-TASKS", ["a"]]);
    } finally {
      await stopWaveRunners(wave.id);
    }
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

  /** An orchestrated wave on `GOAL-ONE` whose first turn added the task `a` (held running): the wave builds, the orchestrator's gate stays open. The caller stops its runners. */
  async function buildingOrchestratedWave(): Promise<WaveView> {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores"), FAKE_REVIEW_GATE: reviewGate(), FAKE_ORCHESTRATION: "orchestrated", FAKE_PI_HOLD: "1" });
    const repo = await registeredRepo();
    const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const wave = await startWave(repo, undefined, { goal: "GOAL-ONE", plan: store });
    await callAction("waves.add", { id: wave.id, tasks: [spec("a")] });
    releaseOrchestrator();
    await until(async () => (await getWave(wave.id)).stage === "building", 60_000);
    return wave;
  }

  /** The fake orchestrator's marker file: each turn holds until it exists (`FAKE_REVIEW_GATE`). */
  const reviewGate = () => join(caseDir, "orchestrator-gate");
  const releaseOrchestrator = () => writeFileSync(reviewGate(), "");
  const holdOrchestrator = () => rmSync(reviewGate(), { force: true });

  const orchestratorCalls = () => noted<{ prompt: string; tools: string }>("reviewed").filter((call) => call.tools.includes("orchestration_done"));
  const briefFile = (prompt: string) => (/its brief is in (\S+),/.exec(prompt) as RegExpExecArray)[1] as string;
  const briefOf = (prompt: string) => readFileSync(briefFile(prompt), "utf8");
  const orchestratingEvents = async (id: string) =>
    (await readWave(id)).events.filter((event) => event.kind === "update" || event.kind === "orchestrated" || event.kind === "stage").map((event) => (event.kind === "stage" ? `stage ${event.stage}` : `${event.kind} ${event.goal}`));
  const orchestratedOn = async (id: string, goal: string) => (await orchestratingEvents(id)).includes(`orchestrated ${goal}`);
  const endOrchestratedWave = async (id: string) => {
    releaseOrchestrator();
    await stopWaveRunners(id);
  };

  test("a changed goal gets an orchestrator turn, told the goal before and the tasks, before the wave reviews", async () => {
    const wave = await buildingOrchestratedWave();
    try {
      await callAction("waves.update", { id: wave.id, goal: "GOAL-TWO" });
      expect((await getWave(wave.id)).stage).toBe("orchestrating");
      await until(() => orchestratorCalls().length === 2, 60_000);
      const brief = briefOf(orchestratorCalls()[1]?.prompt as string);
      for (const text of ["GOAL-TWO", "GOAL-ONE", "- a "]) expect(brief).toContain(text);
      await until(() => orchestratedOn(wave.id, "GOAL-TWO"), 60_000);
      const events = await orchestratingEvents(wave.id);
      const sinceUpdate = events.slice(events.indexOf("update GOAL-TWO"));
      expect(sinceUpdate.slice(0, sinceUpdate.indexOf("orchestrated GOAL-TWO"))).not.toContain("stage reviewing");
    } finally {
      await endOrchestratedWave(wave.id);
    }
  }, 60_000);

  test("a goal changed while its turn runs gets a turn of its own", async () => {
    const wave = await buildingOrchestratedWave();
    try {
      holdOrchestrator();
      await callAction("waves.update", { id: wave.id, goal: "GOAL-TWO" });
      const brief = briefFile(orchestratorCalls()[0]?.prompt as string);
      await until(() => readFileSync(brief, "utf8").includes("GOAL-TWO"), 60_000);
      await callAction("waves.update", { id: wave.id, goal: "GOAL-THREE" });
      releaseOrchestrator();
      await until(() => orchestratedOn(wave.id, "GOAL-THREE"), 60_000);
      const events = await orchestratingEvents(wave.id);
      const afterTwo = events.slice(events.indexOf("orchestrated GOAL-TWO"));
      expect(afterTwo[1]).toBe("stage orchestrating");
      expect(afterTwo.indexOf("orchestrated GOAL-THREE")).toBeGreaterThan(1);
      const lastBrief = readFileSync(brief, "utf8");
      for (const text of ["GOAL-THREE", "GOAL-TWO"]) expect(lastBrief).toContain(text);
    } finally {
      await endOrchestratedWave(wave.id);
    }
  }, 60_000);

  test("a message to a building wave gets a relay turn before the wave reviews", async () => {
    const wave = await buildingOrchestratedWave();
    try {
      await callAction("waves.message", { id: wave.id, text: "RELAY-ME" });
      await until(() => orchestratorCalls().length === 2, 60_000);
      const prompt = orchestratorCalls()[1]?.prompt as string;
      expect(prompt).toContain("RELAY-ME");
      expect(turnSubject(prompt)).toBe("relaying");
      const toldAfterMessage = async () => {
        const { events } = await readWave(wave.id);
        const sinceMessage = events.slice(events.findIndex((event) => event.kind === "message"));
        return sinceMessage.findIndex((event) => event.kind === "told" && event.count === 1);
      };
      await until(async () => (await toldAfterMessage()) > 0, 60_000);
      const { events } = await readWave(wave.id);
      const sinceMessage = events.slice(events.findIndex((event) => event.kind === "message"));
      const untilTold = sinceMessage.slice(0, await toldAfterMessage());
      expect(untilTold.some((event) => event.kind === "stage" && event.stage === "reviewing")).toBe(false);
    } finally {
      await endOrchestratedWave(wave.id);
    }
  }, 60_000);

  /** An open wave `hold/h1` of the wave's repository, written directly. */
  async function holdingWave(wave: WaveView): Promise<string> {
    const id = waveId(7, 1);
    await createWave({ id, repo: wave.repo, tag: "hold/h1", plan: null, title: "feat: h", request: "r", branch: "main-hold-h1", target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    return id;
  }

  test("a wave with a held task returns to its orchestrator once the wave holding its files merged", async () => {
    const wave = await buildingOrchestratedWave();
    try {
      const holder = await holdingWave(wave);
      await appendWaveEvent(wave.id, { kind: "held", key: "x", by: [holder] });
      await appendWaveEvent(holder, { kind: "stage", stage: "merged", reason: null });
      await until(() => orchestratorCalls().length === 2, 60_000);
      const brief = briefOf(orchestratorCalls()[1]?.prompt as string);
      for (const text of ["hold/h1", "- a "]) expect(brief).toContain(text);
      const returned = (await readWave(wave.id)).events.find((event) => event.kind === "stage" && event.stage === "orchestrating" && event.detail?.includes("hold/h1"));
      expect(returned).toBeDefined();
      await until(async () => (await orchestratingEvents(wave.id)).slice(-2).join() === "orchestrated GOAL-ONE,stage building", 60_000);
      expect((await getWave(wave.id)).heldBy).toEqual([]);
    } finally {
      await endOrchestratedWave(wave.id);
    }
  }, 60_000);

  test("a turn that added no task but held one builds, and orchestrates again once its holder is cancelled", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores"), FAKE_REVIEW_GATE: reviewGate(), FAKE_ORCHESTRATION: "orchestrated" });
    const repo = await registeredRepo();
    const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const wave = await startWave(repo, undefined, { goal: "GOAL-ONE", plan: store });
    try {
      const holder = await holdingWave(wave);
      await until(() => noted("reviewing").length === 1, 60_000);
      await appendWaveEvent(wave.id, { kind: "held", key: "x", by: [holder] });
      releaseOrchestrator();
      await until(() => orchestratedOn(wave.id, "GOAL-ONE"), 60_000);
      expect(await getWave(wave.id)).toMatchObject({ stage: "building", heldBy: [holder], tasks: [] });
      await appendWaveEvent(holder, { kind: "stage", stage: "cancelled", reason: null });
      const orchestratedAgain = async () => {
        const events = await orchestratingEvents(wave.id);
        return events.slice(events.indexOf("orchestrated GOAL-ONE")).includes("stage orchestrating");
      };
      await until(orchestratedAgain, 60_000);
    } finally {
      await endOrchestratedWave(wave.id);
    }
  }, 60_000);

  test("turnSubject answers orchestrating for a first and a goal-change turn, ruling for a ruling, relaying for a relay turn, and the task of a coder's question", () => {
    const cases: [string, ReturnType<typeof turnSubject>][] = [
      ["A wave needs orchestrating: its brief is in /orchestrator/brief.md, read it with the read tool.", "orchestrating"],
      ["The goal of wave plan/w1 changed: its brief is in /orchestrator/brief.md, read it with the read tool.", "orchestrating"],
      ["Task a (1234) of wave plan/w1 is blocked after its rounds; rule on it:\n\nwhy", "ruling"],
      ["Wave plan/w1 was rejected after its fix tasks; rule on it:\n\nwhy", "ruling"],
      ["Changes reached wave plan/w1 while it builds. Its tasks:\n\n- a (running): A", "relaying"],
      ["The coder of task a (feat: A) of wave plan/w1 asks, and waits for your answer:\n\nWhich?\n\nAnswer from the code.", { task: "a", question: "Which?" }],
    ];
    for (const [prompt, subject] of cases) expect(turnSubject(prompt)).toEqual(subject);
  });

  test("plans.report lists the waves of the plan with their tasks", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const plan = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const wave = await startWave(repo, [spec("a")], { plan: plan.store });
    const report = (await callAction("plans.report", { plan: plan.store }, { cwd: repo })) as { waves: { tag: string; tasks: unknown[]; feedback: number; cost: number; rejections: unknown[]; timeouts: number }[] };
    expect(report.waves.map((reported) => reported.tag)).toEqual([wave.tag]);
    expect(report.waves[0]).toMatchObject({ feedback: 0, cost: 0, rejections: [], timeouts: 0 });
  });

  test("waves.list counts the goals with a pending plan-file change in its tree's header until they are flushed", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const goal = (id: string, requirement = `${id} works`) => ({ id, title: `Goal ${id}`, requirements: [requirement] });
    await callAction("plans.write", { plan: store, goals: [goal("a"), goal("b")] }, { cwd: repo });
    await startWave(repo, [spec("a")], { plan: store });
    await callAction("plans.write", { plan: store, goals: [goal("a", "a works better"), goal("b")], pending: true }, { cwd: repo });
    const pendingOfList = async () => ((await callAction("waves.list", { repo }, { cwd: repo })) as { tree: FactoryTree }).tree.header.pending;
    expect(await pendingOfList()).toEqual({ goals: 1, plans: [store] });
    await callAction("plans.flush", { plan: store }, { cwd: repo });
    expect(await pendingOfList()).toEqual({ goals: 0, plans: [] });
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

  test("the brief of a plan's orchestrated wave holds the plan file's goals with their requirements and the goals it serves", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores"), FAKE_ORCHESTRATION: "orchestrated" });
    const repo = await registeredRepo();
    const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    await callAction("plans.write", { plan: store, goals: [{ id: "goal-marker", title: "Goal", requirements: ["REQ-MARKER"] }] }, { cwd: repo });
    const wave = await startWave(repo, undefined, { goal: "GOAL", plan: store, goals: ["goal-marker"] });
    await until(async () => (await getWave(wave.id)).stage !== "orchestrating");
    const brief = readFileSync(join(orchestratorHome(wave.id).dir, "brief.md"), "utf8");
    for (const text of ["REQ-MARKER", "goal-marker"]) expect(brief).toContain(text);
    await stopWaveRunners(wave.id);
  });

  test("plans.report adds each wave's orchestrator session to its cost and their sum as the orchestrator's", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const plan = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const first = await startWave(repo, [spec("a")], { plan: plan.store });
    const second = await startWave(repo, [spec("b")], { plan: plan.store, tag: "factory/w2" });
    const turn = (prompt: string, cost: number) => [
      { type: "message", timestamp: new Date().toISOString(), message: { role: "user", content: [{ type: "text", text: prompt }] } },
      { type: "message", timestamp: new Date().toISOString(), message: { role: "assistant", content: [{ type: "text", text: "done" }], usage: { input: 1, output: 1, cost: { total: cost } } } },
    ];
    const sessions: [string, object[]][] = [
      [first.id, turn("A wave needs orchestrating: its brief is in /x/brief.md, read it", 1.5)],
      [second.id, turn(`Wave ${second.tag} was rejected after its fix tasks; rule on it:`, 0.25)],
    ];
    for (const [id, entries] of sessions) {
      mkdirSync(orchestratorHome(id).dir, { recursive: true });
      writeFileSync(join(orchestratorHome(id).dir, `0_${orchestratorHome(id).sessionId}.jsonl`), entries.map((entry) => JSON.stringify(entry)).join("\n"));
    }
    const report = (await callAction("plans.report", { plan: plan.store }, { cwd: repo })) as { cost: number; orchestrator: { cost: number }; waves: { tag: string; cost: number }[] };
    const costOf = (tag: string) => report.waves.find((wave) => wave.tag === tag)?.cost;
    expect([costOf(first.tag), costOf(second.tag), report.orchestrator.cost, report.cost]).toEqual([1.5, 0.25, 1.75, 1.75]);
  });

  test("waves.list answers the orchestrator of an orchestrated wave with what it wrote, none for a wave declared with tasks", async () => {
    const repo = makeRepo();
    const declare = async (n: number, goal: string | undefined) => {
      const id = waveId(7, n);
      await createWave({ id, repo, tag: `plan/w${n}`, plan: "plan-store", ...(goal === undefined ? {} : { goal }), title: "feat: w", request: "r", branch: `main-plan-w${n}`, target: "main", base: "abc", origin: null, createdAt: new Date().toISOString(), overrides: {} });
      return id;
    };
    const orchestrated = await declare(1, "GOAL");
    const withTasks = await declare(2, undefined);
    await appendWaveEvent(withTasks, { kind: "tasks", tasks: [{ key: "t", title: "feat: T", request: "r", after: [], id: taskId(1) }] });
    const timestamp = new Date().toISOString();
    const calls = [
      { type: "toolCall", name: "contract_write", arguments: { name: "api", op: { fact: "f" } } },
      { type: "toolCall", name: "add_task", arguments: { key: "k", title: "feat: K" } },
    ];
    const session = [
      { type: "message", timestamp, message: { role: "user", content: [{ type: "text", text: "A wave needs orchestrating: its brief is in /x/brief.md, read it" }] } },
      { type: "message", timestamp, message: { role: "assistant", content: calls, usage: { input: 1, output: 1, cost: { total: 0.5 } } } },
    ];
    mkdirSync(orchestratorHome(orchestrated).dir, { recursive: true });
    writeFileSync(join(orchestratorHome(orchestrated).dir, `0_${orchestratorHome(orchestrated).sessionId}.jsonl`), session.map((entry) => JSON.stringify(entry)).join("\n"));
    const { orchestrators } = (await callAction("waves.list", {}, { cwd: repo })) as { orchestrators: OrchestratorView[] };
    expect(orchestrators).toHaveLength(1);
    expect(orchestrators[0]).toMatchObject({ wave: orchestrated, tag: "plan/w1", usage: { cost: 0.5 }, doing: null, contracts: [{ name: "api" }], tasks: [{ key: "k" }] });
  });

  test("a wave's look answers each of its agents with its own usage, when it began and when it ended; waves.get its task reviews", async () => {
    const repo = makeRepo();
    const id = waveId(7, 3);
    const at = (second: number) => `2026-01-01T00:00:0${second}.000Z`;
    const usage = (input: number, cacheRead: number, cost: number) => ({ input, output: 1, cacheRead, cacheWrite: 0, cost });
    const piMessage = (timestamp: string, text: string, role: string, cost?: { input: number; cacheRead: number; cost: number }) => ({
      type: "message",
      timestamp,
      message: { role, content: [{ type: "text", text }], ...(cost === undefined ? {} : { usage: { input: cost.input, output: 1, cacheRead: cost.cacheRead, cost: { total: cost.cost } } }) },
    });
    await createWave({ id, repo, tag: "plan/w3", plan: "plan-store", goal: "GOAL", title: "feat: w", request: "r", branch: "main-plan-w3", target: "main", base: "abc", origin: null, createdAt: at(0), overrides: {} });
    const record = { ...fakeRecord(taskId(1), repo), wave: id, createdAt: at(2) };
    await writeTask(record);
    await appendWaveEvent(id, { kind: "tasks", tasks: [{ key: "t", title: record.title, request: "r", after: [], id: record.id }] });
    await appendWaveEvent(id, { kind: "task", key: "t", taskId: record.id, sessionId: record.sessionId });
    await appendWaveEvent(id, { kind: "stage", stage: "building", reason: null });
    const review = { round: 1, at: at(3), sessionId: id, model: null, verdict: "approved" as const, status: "ok", findings: [], usage: usage(100, 0, 2), wallMs: 1000 };
    await appendWaveEvent(id, { kind: "task_review", ...review, key: "t", taskId: record.id, tree: "tree", base: "abc", change: "change", contracts: null });
    writeSession(record, [
      TASK_ENTRY,
      piMessage(at(2), "work", "assistant", { input: 10, cacheRead: 30, cost: 0.5 }),
      piMessage(at(2), "more", "assistant", { input: 10, cacheRead: 0, cost: 0.5 }),
      { type: "custom", customType: "factory-review", timestamp: at(3), data: { ...review, sessionFile: null } },
      { type: "custom", customType: "factory-state", timestamp: at(3), data: { state: "blocked", round: 1, reason: "gates" } },
    ]);
    const orchestrator = orchestratorHome(id);
    mkdirSync(orchestrator.dir, { recursive: true });
    const orchestratorTurn = [piMessage(at(1), "A wave needs orchestrating: its brief is in /x/brief.md, read it", "user"), piMessage(at(1), "done", "assistant", { input: 1, cacheRead: 0, cost: 0.5 })];
    writeFileSync(join(orchestrator.dir, `0_${orchestrator.sessionId}.jsonl`), orchestratorTurn.map((entry) => JSON.stringify(entry)).join("\n"));
    mkdirSync(waveReviewsDir(id), { recursive: true });
    writeFileSync(join(waveReviewsDir(id), `0_${id}.jsonl`), `${JSON.stringify(piMessage(at(3), "approved", "assistant", { input: 100, cacheRead: 0, cost: 2 }))}\n`);
    const scout = async (caller: ScoutCaller, createdAt: string, cost: number) => {
      const scoutId = crypto.randomUUID();
      const dir = scoutDir(caller, scoutId);
      await writeScoutDeclaration(dir, { id: scoutId, caller, repo, cwd: repo, concern: "c", questions: [], store: "map", plan: null, writes: ["map/a/b"], commit: "c", model: null, createdAt });
      await appendScoutEvent(dir, { kind: "usage", usage: usage(1, 0, cost) });
      await appendScoutEvent(dir, { kind: "state", state: "done" });
    };
    await scout({ kind: "wave", id }, at(4), 0.1);
    await scout({ kind: "task", id: record.id }, at(5), 0.25);

    const roles = resolveSettings([{}], "").roles;
    const building = await lookWave(id);
    expect(building.agents.map((agent) => [agent.type, agent.wave, agent.tier, agent.usage?.cost, agent.active])).toEqual([
      ["orchestrator", "plan/w3", roles.orchestrator, 0.5, false],
      ["coder", "plan/w3", roles.coder.at(-1), 1, false],
      ["reviewer", "plan/w3", roles.reviewer, 2, false],
      ["scout", "plan/w3", roles.scout, 0.1, false],
      ["scout", "plan/w3", roles.scout, 0.25, false],
    ]);
    const coder = building.agents[1]!;
    expect([coder.status, coder.cacheHit]).toEqual(["blocked", 30 / (20 + 30)]);
    expect([building.began, building.ended]).toEqual([at(0), null]);
    expect([building.view.usage?.cost, building.view.tasks[0]!.usage?.cost]).toEqual([3.85, 3.25]);
    const { wave } = (await callAction("waves.get", { id })) as { wave: { taskReviews: { key: string; usage: { cost: number } }[] } };
    expect(wave.taskReviews).toMatchObject([{ key: "t", usage: { cost: 2 } }]);

    await appendWaveEvent(id, { kind: "stage", stage: "cancelled", reason: null });
    const cancelled = await lookWave(id);
    expect(cancelled.ended).not.toBeNull();
    expect(cancelled.agents.filter((agent) => agent.type === "orchestrator" || agent.type === "reviewer").map((agent) => agent.status)).toEqual(["done", "done"]);
  });

  test("sessionAgents answers the coder, reviewer and scouts of a session's task outside a wave and the session's own scouts", async () => {
    const repo = makeRepo();
    const at = (second: number) => `2026-01-01T00:00:0${second}.000Z`;
    const own = { ...fakeRecord(taskId(1), repo), origin: "session-a", createdAt: at(1) };
    const other = { ...fakeRecord(taskId(2), repo), origin: "session-b", createdAt: at(1) };
    for (const record of [own, other]) await writeTask(record);
    const reviewUsage = { input: 100, output: 1, cacheRead: 0, cacheWrite: 0, cost: 2 };
    writeSession(own, [
      TASK_ENTRY,
      { type: "message", timestamp: at(2), message: { role: "assistant", content: [{ type: "text", text: "work" }], usage: { input: 10, output: 1, cost: { total: 0.5 } } } },
      { type: "custom", customType: "factory-review", timestamp: at(5), data: { round: 1, status: "ok", approved: true, findings: [], model: null, sessionFile: null, wallMs: 2000, usage: reviewUsage } },
      { type: "custom", customType: "factory-state", timestamp: at(5), data: { state: "blocked", round: 1, reason: "gates" } },
    ]);
    writeSession(other, [TASK_ENTRY]);
    const scout = async (caller: ScoutCaller, createdAt: string) => {
      const scoutId = crypto.randomUUID();
      const dir = scoutDir(caller, scoutId);
      await writeScoutDeclaration(dir, { id: scoutId, caller, repo, cwd: repo, concern: "c", questions: [], store: "map", plan: null, writes: ["map/a/b"], commit: "c", model: null, createdAt });
      await appendScoutEvent(dir, { kind: "usage", usage: { ...reviewUsage, cost: 0.25 } });
    };
    await scout({ kind: "task", id: own.id }, at(4));
    await scout({ kind: "session", id: "session-a" }, at(6));

    const agents = await sessionAgents("session-a");
    expect(agents.map((agent) => [agent.id, agent.wave, agent.usage?.cost])).toEqual([
      [`coder:${own.id}`, null, 0.5],
      [`reviewer:${own.id}`, null, 2],
      [expect.stringMatching(/^scout:/), null, 0.25],
      [expect.stringMatching(/^scout:/), null, 0.25],
    ]);
    expect(agents[1]).toMatchObject({ started: at(3), time: 2000, context: null });
  });

  const writeExecutionPlanFile = (store: string, entries: { tag: string; after: string[] }[]) => {
    const dir = join(String(process.env.MEMORY_STORE_ROOT), store, "run");
    mkdirSync(dir, { recursive: true });
    const waves = entries.map(({ tag, after }) => ({ tag, title: `feat: ${tag}`, goals: ["g"], scope: "s", after, reading: [], tasks: [], orchestrated: false }));
    writeFileSync(join(dir, "execution-plan.jsonl"), `${JSON.stringify({ at: "2026-01-01T00:00:00.000Z", by: "planner", waves })}\n`);
  };
  type Listing = { waves: WaveView[]; planners: { plan: string }[]; tree: FactoryTree; agents: AgentTable };

  test("waves.list answers the tree with planned entries and the agents table, with origin also the session's agents outside its waves", async () => {
    const repo = makeRepo();
    const store = `team/plan-${caseSerial()}`;
    writeExecutionPlanFile(store, [{ tag: "p/w1", after: [] }, { tag: "p/w2", after: ["p/w1"] }]);
    const id = waveId(6, 1);
    await createWave({ id, repo, tag: "p/w1", plan: store, title: "feat: p/w1", request: "r", branch: "main-p-w1", target: "main", base: "abc", origin: "session-a", createdAt: new Date().toISOString(), overrides: {} });
    await appendWaveEvent(id, { kind: "tasks", tasks: [{ key: "t", title: "feat: T", request: "r", after: [], id: taskId(1) }] });
    const inWave = { ...fakeRecord(taskId(1), repo), wave: id, origin: "session-a" };
    const outsideA = { ...fakeRecord(taskId(2), repo), origin: "session-a" };
    const outsideB = { ...fakeRecord(taskId(3), repo), origin: "session-b" };
    for (const record of [inWave, outsideA, outsideB]) {
      await writeTask(record);
      writeSession(record, [TASK_ENTRY]);
    }
    await appendWaveEvent(id, { kind: "task", key: "t", taskId: inWave.id, sessionId: inWave.sessionId });
    const list = async (params: object) => (await callAction("waves.list", params, { cwd: repo })) as Listing;

    const all = await list({});
    expect(all.tree.rows.map((row) => row.id)).toEqual(["group:p"]);
    expect(all.tree.rows[0]!.rows.map((row) => [row.kind, row.name, row.facts])).toEqual([
      ["wave", "w1", []],
      ["planned", "w2", ["after p/w1"]],
    ]);
    const waveAgents = (await lookWave(id)).agents.map((agent) => agent.id);
    expect(all.agents.rows.map((agent) => agent.id)).toEqual(waveAgents);
    expect(waveAgents).toContain(`coder:${inWave.id}`);

    const sessionA = await list({ origin: "session-a" });
    expect(sessionA.agents.rows.map((agent) => [agent.id, agent.wave])).toContainEqual([`coder:${outsideA.id}`, null]);

    const sessionB = await list({ origin: "session-b" });
    expect(sessionB.waves).toEqual([]);
    expect(sessionB.tree).toMatchObject({ rows: [], header: { costPerTask: null, timePerTask: null } });
    expect(sessionB.agents.rows.map((agent) => agent.id)).toEqual([`coder:${outsideB.id}`]);
  });

  test("waves.list {origin}: a plan's planner row and planned rows before its first wave is declared", async () => {
    const repo = makeRepo();
    const store = `team/plan-${caseSerial()}`;
    writeExecutionPlanFile(store, [{ tag: "p/w1", after: [] }, { tag: "p/w2", after: ["p/w1"] }]);
    const turn = crypto.randomUUID();
    await appendPlannerEvent(store, { kind: "turn", id: turn, cause: { kind: "asked" }, planFileAt: "2026-01-01T00:00:00.000Z", origin: "session-p" });
    await appendPlannerEvent(store, { kind: "end", id: turn, state: "done" });

    const listing = (await callAction("waves.list", { origin: "session-p" }, { cwd: repo })) as Listing;
    expect(listing.planners.map((planner) => planner.plan)).toEqual([store]);
    expect(listing.tree.rows.map((row) => row.kind)).toEqual(["planner", "milestone"]);
    expect(listing.tree.rows[1]!.rows.map((row) => [row.kind, row.name])).toEqual([
      ["planned", "w1"],
      ["planned", "w2"],
    ]);
    expect(listing.agents.rows.map((agent) => agent.id)).toEqual([`planner:${store}`]);
  });

  test("plans.finish lands the central branch on the repository's branch, rebased onto a moved target", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const plan = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string; worktree: string };
    writeFileSync(join(plan.worktree, "planned.txt"), "planned\n");
    git(plan.worktree, "add", "planned.txt");
    git(plan.worktree, "commit", "-qm", "feat: planned");
    writeFileSync(join(repo, "moved.txt"), "moved\n");
    git(repo, "add", "moved.txt");
    git(repo, "commit", "-qm", "feat: moved");
    await callAction("plans.finish", { plan: plan.store }, { cwd: repo });
    expect(git(repo, "ls-tree", "--name-only", "HEAD", "planned.txt", "moved.txt")).toBe("moved.txt\nplanned.txt");
  });

  test("a plan started with a target branches off it and plans.finish lands on it, not on the repository's branch", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    git(repo, "branch", "release");
    const plan = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}`, target: "release" }, { cwd: repo })) as { store: string; worktree: string };
    writeFileSync(join(plan.worktree, "planned.txt"), "planned\n");
    git(plan.worktree, "add", "planned.txt");
    git(plan.worktree, "commit", "-qm", "feat: planned");
    await callAction("plans.finish", { plan: plan.store }, { cwd: repo });
    expect(git(repo, "ls-tree", "--name-only", "release", "planned.txt")).toBe("planned.txt");
    expect(git(repo, "ls-tree", "--name-only", "HEAD", "planned.txt")).toBe("");
  });

  test("plans.finish on a tip whose proof failed proves it again and lands once the gates pass", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const green = join(caseDir, "green");
    writeFileSync(join(repo, "factory.yaml"), `merge_gates:\n  - [test, -f, ${green}]\n`);
    git(repo, "commit", "-qam", "feat: gated");
    const plan = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string; branch: string; worktree: string };
    writeFileSync(join(plan.worktree, "planned.txt"), "planned\n");
    git(plan.worktree, "add", "planned.txt");
    git(plan.worktree, "commit", "-qm", "feat: planned");
    const finish = () => callAction("plans.finish", { plan: plan.store }, { cwd: repo });
    await expectError(finish(), "refused");
    await until(async () => (await failingProof(repo, git(repo, "rev-parse", plan.branch))) !== undefined);
    writeFileSync(green, "");
    await expectError(finish(), "failed");
    await until(() => finish().then(() => true, () => false));
    expect(git(repo, "rev-parse", "HEAD")).toBe(git(repo, "rev-parse", plan.branch));
  });

  test("two landings of an ended plan started at once land it once, after one gate proof", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const gateRuns = join(caseDir, "gate-runs");
    writeFileSync(join(repo, "factory.yaml"), `merge_gates:\n  - [sh, -c, "echo ran >> ${gateRuns}"]\n`);
    git(repo, "commit", "-qam", "feat: gated");
    const plan = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string; branch: string; worktree: string };
    writeFileSync(join(plan.worktree, "planned.txt"), "planned\n");
    git(plan.worktree, "add", "planned.txt");
    git(plan.worktree, "commit", "-qm", "feat: planned");
    const finish = () => callAction("plans.finish", { plan: plan.store }, { cwd: repo }) as Promise<{ alreadyLanded: boolean }>;
    await expectError(finish(), "refused");
    const proofIds = () => readdirSync(proofsDir()).filter((name) => name.endsWith(".jsonl")).map((name) => name.slice(0, -".jsonl".length));
    await until(async () => (await Promise.all(proofIds().map(proofView))).every((proof) => proof.state === "passed"));
    const landings = await Promise.all([finish(), finish()]);
    expect(landings.map((landing) => landing.alreadyLanded).sort()).toEqual([false, true]);
    expect(git(repo, "rev-parse", "HEAD")).toBe(git(repo, "rev-parse", plan.branch));
    expect(git(repo, "log", "--format=%s", "-2")).toBe("feat: planned\nfeat: gated");
    expect(readFileSync(gateRuns, "utf8")).toBe("ran\n");
  });

  test("a task with after starts once its predecessor is done (its runner pokes the wave); a wave without changes ends merged", async () => {
    // The wave runner never polls in this test: only the pokes of the tasks' runners move it on.
    process.env.FACTORY_WAVE_POLL_MS = "600000";
    process.env.FAKE_PI_START_END = "done";
    const repo = await registeredRepo();
    const wave = await startWave(repo, [spec("a"), spec("b", ["a"])]);
    expect(taskOf(wave, "b").state).toBe("pending");
    await until(async () => taskOf(await getWave(wave.id), "b").taskId !== null);
    const a = await recordById(taskOf(await getWave(wave.id), "a").taskId);
    expect(await stateOf(a)).toBe("done");
    const b = await recordById(taskOf(await getWave(wave.id), "b").taskId);
    expect(b.wave).toBe(wave.id);
    // Nothing differs from the target: no review, no merge, the wave rests merged and its runner ends.
    await until(async () => (await getWave(wave.id)).stage === "merged");
    await until(async () => (await liveWaveRunners(wave.id)).length === 0);
    const done = await getWave(wave.id);
    expect([done.counts, done.merge, done.running, done.interrupted]).toEqual([{ total: 2, done: 2 }, null, false, false]);
  });

  test("a task whose pi exits before it answers blocks the wave (infra) and stays pending; waves.retry with a working pi starts it", async () => {
    process.env.FAKE_PI_EXIT = "1";
    const repo = await registeredRepo();
    const wave = await startWave(repo, [spec("a")]);
    await until(async () => (await getWave(wave.id)).stage === "blocked");
    await until(async () => (await liveWaveRunners(wave.id)).length === 0);
    const blocked = await getWave(wave.id);
    expect([blocked.reason, taskOf(blocked, "a").state, taskOf(blocked, "a").taskId, await listTasks()]).toEqual(["infra", "pending", null, []]);
    delete process.env.FAKE_PI_EXIT;
    await callAction("waves.retry", { id: wave.id });
    await until(async () => taskOf(await getWave(wave.id), "a").taskId !== null);
    expect(await stateOf(await recordById(taskOf(await getWave(wave.id), "a").taskId))).toBeDefined();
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

  /** A wave whose two tasks run held; then its runner and theirs are stopped: the wave and both tasks interrupted. */
  async function interruptedWave(repo: string): Promise<{ wave: WaveView; a: TaskRecord; c: TaskRecord }> {
    process.env.FAKE_PI_HOLD = "1";
    const started = await startWave(repo, [spec("a"), spec("c")]);
    await until(async () => (await getWave(started.id)).tasks.every((task) => task.taskId !== null));
    const wave = await getWave(started.id);
    const [a, c] = await Promise.all(["a", "c"].map((key) => recordById(taskOf(wave, key).taskId)));
    for (const record of [a, c]) await until(async () => (await stateOf(record)) === "running");
    await stopWaveRunners(wave.id);
    for (const record of [a, c]) await stopRunners(record);
    for (const record of [a, c]) expect(((await callAction("tasks.get", { id: record.id })) as TaskView).interrupted).toBe(true);
    delete process.env.FAKE_PI_HOLD;
    return { wave, a, c };
  }

  test("waves.retry of an interrupted wave retries its interrupted tasks; one whose retry is refused is named, the other runs", async () => {
    const repo = await registeredRepo();
    const { wave, a, c } = await interruptedWave(repo);
    expect((await getWave(wave.id)).interrupted).toBe(true);
    // c's runner cannot start: its retry fails, a's goes on.
    rmSync(c.worktree, { recursive: true, force: true });
    const answer = (await callAction("waves.retry", { id: wave.id })) as { wave: WaveView; retried: string[]; refused: { id: string; why: string }[] };
    expect(answer.retried).toEqual([a.id]);
    expect(answer.refused).toEqual([{ id: c.id, why: expect.any(String) }]);
    expect(prompts().filter((line) => line === "/factory retry")).toHaveLength(1);
    await until(async () => (await lastFactoryState(a.sessionDir, a.sessionId))?.reason === "gates");
  });

  test("a task whose runner died before its first state, its wave's runner gone: both interrupted, waves.retry starts it again", async () => {
    const repo = await registeredRepo();
    process.env.FAKE_PI_HOLD = "1";
    const started = await startWave(repo, [spec("a")]);
    await until(async () => taskOf(await getWave(started.id), "a").taskId !== null);
    const record = await recordById(taskOf(await getWave(started.id), "a").taskId);
    await until(async () => (await stateOf(record)) === "running");
    await stopWaveRunners(started.id);
    await stopRunners(record);
    // As if Pi had died before it answered: no session at all.
    rmSync((await sessionFilePath(record.sessionDir, record.sessionId)) as string);
    delete process.env.FAKE_PI_HOLD;
    const wave = await getWave(started.id);
    expect([wave.stage, wave.interrupted, taskOf(wave, "a").interrupted]).toEqual(["building", true, true]);
    expect(((await callAction("waves.retry", { id: wave.id })) as { retried: string[] }).retried).toEqual([record.id]);
    await until(async () => (await stateOf(record)) !== undefined);
    expect(prompts().filter((line) => line === record.start)).toHaveLength(2);
  });

  test("a wave's small task runs its coder on the small model, its neighbour and the reviewer on the big one", async () => {
    const repo = await registeredRepo();
    const models = { small: "c/d", big: "a/b" };
    const wave = await startWave(repo, [{ ...spec("cheap"), model: "small" }, spec("other")], { overrides: { models } });
    expect(taskOf(wave, "cheap").model).toBe("small");
    expect(taskOf(wave, "other").model).toBeUndefined();
    const settingsOf = async (key: string) => ((await callAction("tasks.get", { id: taskOf(await getWave(wave.id), key).taskId })) as TaskView).settings?.models;
    // The coder's session names its settings once its runner started it.
    await until(async () => (await getWave(wave.id)).tasks.every((task) => task.taskId !== null) && (await settingsOf("cheap")) !== undefined && (await settingsOf("other")) !== undefined);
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
    await expectError(start({ overrides: { branch: "nope" } }), "not_found");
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

  test("waves.list {origin}: the waves a session declared; {open: true}: those not merged or cancelled; both with repo and tag", async () => {
    const repo = await registeredRepo();
    const wave = async (n: number, tag: string, origin: string | null, stage?: "merged" | "cancelled" | "blocked", waveRepo = repo) => {
      const id = `5a000000-${RUN}-4000-8000-00000000000${n}`;
      await createWave({ id, repo: waveRepo, tag, plan: null, title: `feat: wave ${tag}`, request: "r", branch: `main-${tag}`, target: "main", base: "abc", origin, createdAt: `2026-01-01T00:00:0${n}.000Z`, overrides: {} });
      if (stage !== undefined) await appendWaveEvent(id, { kind: "stage", stage, reason: stage === "blocked" ? "infra" : null });
    };
    await wave(1, "o/w1", "session-a", "merged");
    await wave(2, "o/w2", "session-a", "blocked");
    await wave(3, "o/w3", "session-b", "cancelled");
    await wave(4, "p/w4", "session-a");
    await wave(5, "o/w5", null, undefined, "/elsewhere");
    const list = async (params: object) => ((await callAction("waves.list", params, { cwd: repo })) as { waves: WaveView[] }).waves.map((wave) => wave.tag);
    expect(await list({ origin: "session-a" })).toEqual(["o/w1", "o/w2", "p/w4"]);
    expect(await list({ origin: "session-c" })).toEqual([]);
    expect(await list({ open: true })).toEqual(["o/w2", "p/w4", "o/w5"]);
    expect(await list({ open: false })).toEqual(["o/w1", "o/w2", "o/w3", "p/w4", "o/w5"]);
    expect(await list({ origin: "session-a", open: true, tag: "o" })).toEqual(["o/w2"]);
    expect(await list({ open: true, repo })).toEqual(["o/w2", "p/w4"]);
    await expectError(list({ origin: "" }), "invalid");
    await expectError(list({ open: "yes" }), "invalid");
  });

  test("waves.get answers the wave's contracts and each task's request and files", async () => {
    const repo = await registeredRepo();
    const declare = async (n: number, contracts?: string[]) => {
      const id = `5b000000-${RUN}-4000-8000-00000000000${n}`;
      await createWave({ id, repo, tag: `g/w${n}`, plan: null, title: "feat: w", request: "r", branch: `main-g${n}`, target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, ...(contracts ? { contracts } : {}) });
      return id;
    };
    const id = await declare(1, ["api"]);
    await appendWaveEvent(id, { kind: "tasks", tasks: [{ ...spec("a"), files: ["src/a.ts", "docs/"] }, spec("b")] });
    await appendWaveEvent(id, { kind: "update", key: "b", request: "do b again" });
    const { wave } = (await callAction("waves.get", { id })) as { wave: { contracts: string[]; tasks: { key: string; request: string; files?: string[] }[] } };
    expect(wave.contracts).toEqual(["api"]);
    expect(wave.tasks.find((task) => task.key === "a")).toMatchObject({ request: "do a", files: ["src/a.ts", "docs/"] });
    const b = wave.tasks.find((task) => task.key === "b")!;
    expect(b.request).toBe("do b again");
    expect("files" in b).toBe(false);
    const bare = (await callAction("waves.get", { id: await declare(2) })) as { wave: { contracts: string[] } };
    expect(bare.wave.contracts).toEqual([]);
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

  test("the conflict task of a wave on a stack commit merges from the stack commit: the predecessor's landed form stays", async () => {
    const repo = makeRepo();
    const commit = (file: string, content: string, subject: string) => {
      writeFileSync(join(repo, file), content);
      git(repo, "add", "-A");
      git(repo, "commit", "--quiet", "-m", subject);
      return git(repo, "rev-parse", "HEAD");
    };
    git(repo, "checkout", "--quiet", "-b", "main-factory-w9");
    const stack = commit("f.txt", "reviewed\n", "factory: stack");
    commit("g.txt", "wave\n", "feat: the wave's g");
    git(repo, "checkout", "--quiet", "main");
    commit("f.txt", "landed\n", "feat: the predecessor's f");
    commit("g.txt", "main\n", "feat: main's g");
    const id = waveId(2, 7);
    await createWave({ id, repo, tag: "factory/w9", plan: null, title: "feat: w", request: "r", branch: "main-factory-w9", target: "main", base: stack, origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(id, { kind: "tasks", tasks: [] });
    const conflict = await conflictTask((await readWave(id)).fold, "review", []);
    if (conflict === null) throw new Error("no conflict task");
    for (const event of conflict.events) await appendWaveEvent(id, event);
    expect(conflict.events[0]).toMatchObject({ kind: "conflict", files: ["g.txt"] });
    expect(await startWaveTasks(id)).toEqual([conflict.key]);
    const record = await recordById(taskOf(await getWave(id), conflict.key).taskId);
    expect(readFileSync(join(record.worktree, "f.txt"), "utf8")).toBe("landed\n");
    expect(readFileSync(join(record.worktree, "g.txt"), "utf8")).toContain("<<<<<<<");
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

  test("tasks.start refuses the branch of a wave not merged or cancelled (invariant 13)", async () => {
    const repo = makeRepo();
    git(repo, "branch", "main-factory-w9");
    const id = waveId(2, 5);
    await createWave({ id, repo, tag: "factory/w9", plan: null, title: "feat: w", request: "r", branch: "main-factory-w9", target: "main", base: git(repo, "rev-parse", "main"), origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    const start = () => callAction("tasks.start", { title: "feat: t", request: "r", overrides: { branch: "main-factory-w9" } }, { cwd: repo });
    for (const stage of [null, "reviewing", "rejected", "blocked", "waiting_approve", "merging"] as const) {
      if (stage !== null) await appendWaveEvent(id, { kind: "stage", stage, reason: stage === "blocked" ? "gates" : null });
      await expectError(start(), "refused");
    }
    // A queued wave's branch (it waits for this one) is the wave's too.
    git(repo, "branch", "main-factory-w10");
    await createWave({ id: waveId(2, 7), repo, tag: "factory/w10", plan: null, title: "feat: q", request: "r", branch: "main-factory-w10", target: "main", base: git(repo, "rev-parse", "main"), origin: null, createdAt: "2026-01-01T00:00:01.000Z", overrides: {}, after: [id] });
    await expectError(callAction("tasks.start", { title: "feat: t", request: "r", overrides: { branch: "main-factory-w10" } }, { cwd: repo }), "refused");
    expect(await listTasks()).toEqual([]);
    expect(prompts()).toEqual([]);
    // Another target of the same repository is no wave's.
    expect(((await callAction("tasks.start", { title: "feat: t", request: "r" }, { cwd: repo })) as TaskView).wave).toBeNull();
    // Once the wave is merged its branch takes tasks again.
    await appendWaveEvent(id, { kind: "stage", stage: "merged", reason: null });
    expect(((await start()) as TaskView).wave).toBeNull();
    expect(await listTasks()).toHaveLength(2);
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

describe("waiting on waves and the wave actions", () => {
  const WAVE = (): string => waveId(5, 1);
  const spec = (key: string) => ({ key, title: `feat: Task ${key}`, request: `do ${key}`, after: [], id: crypto.randomUUID() });
  const stateEntry = (state: string) => ({ type: "custom", customType: "factory-state", timestamp: "t", data: { state, round: 1, reason: "r" } });
  type WaitResult = { tasks: TaskView[]; waves: WaveView[]; attention: string[]; timedOut: boolean };
  const wait = async (params: object) => (await callAction("tasks.wait", params)) as WaitResult;
  const getWave = async (id = WAVE()) => ((await callAction("waves.get", { id })) as { wave: WaveView }).wave;

  /** A wave written directly with two tasks in `states` (a, b), at `stage`. */
  async function writtenWave(repo: string, states: string[], stage?: "reviewing" | "rejected" | "merged" | "waiting_approve" | "blocked", branch = "main-factory-w1"): Promise<TaskRecord[]> {
    await createWave({ id: WAVE(), repo, tag: "factory/w1", plan: null, title: "feat: w", request: "r", branch, target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(WAVE(), { kind: "tasks", tasks: states.map((_, index) => spec(String.fromCharCode(97 + index))) });
    const records: TaskRecord[] = [];
    for (const [index, state] of states.entries()) {
      const record = { ...fakeRecord([taskId(1), taskId(2), taskId(3)][index], repo), tag: "factory/w1", wave: WAVE() };
      await writeTask(record);
      // "starting": no session file yet.
      if (state !== "starting") writeSession(record, [TASK_ENTRY, stateEntry(state)]);
      await appendWaveEvent(WAVE(), { kind: "task", key: String.fromCharCode(97 + index), taskId: record.id, sessionId: record.sessionId });
      records.push(record);
    }
    if (stage) await appendWaveEvent(WAVE(), { kind: "stage", stage, reason: stage === "blocked" ? "conflict" : null });
    return records;
  }

  test("waves.retry of a blocked wave with held tasks builds, it does not review", async () => {
    const repo = makeRepo();
    await writtenWave(repo, ["done"]);
    const holder = waveId(5, 2);
    await createWave({ id: holder, repo, tag: "hold/h1", plan: null, title: "feat: h", request: "r", branch: "main-hold-h1", target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(WAVE(), { kind: "orchestrated", summary: "s" });
    await appendWaveEvent(WAVE(), { kind: "held", key: "x", by: [holder] });
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "blocked", reason: "infra" });
    try {
      const { wave } = (await callAction("waves.retry", { id: WAVE() })) as { wave: WaveView };
      expect(wave.stage).toBe("building");
      expect((await readWave(WAVE())).events.some((event) => event.kind === "stage" && event.stage === "reviewing")).toBe(false);
    } finally {
      await stopWaveRunners(WAVE());
    }
  });

  /** A live stand-in of the wave's runner; resolves with the function that ends it. */
  async function fakeRunner(): Promise<() => Promise<void>> {
    const end = join(caseDir, "runner-end");
    const child = await runnerHolding(waveLockPath(WAVE()), WAVE(), { ...process.env, FAKE_RUNNER_END: end });
    await until(async () => (await liveWaveRunners(WAVE())).length === 1);
    return async () => {
      writeFileSync(end, "");
      await child.exited;
    };
  }

  test("by wave: not while it reviews with every task done; on merged, without attention", async () => {
    await writtenWave("/r", ["done", "done"], "reviewing");
    const stop = await fakeRunner();
    const busy = await wait({ wave: WAVE().slice(0, 8), timeoutMs: 1_500 });
    expect([busy.timedOut, busy.attention, busy.tasks.map((view) => view.id), busy.waves.map((wave) => [wave.id, wave.stage, wave.running])]).toEqual([
      true,
      [],
      [taskId(1), taskId(2)],
      [[WAVE(), "reviewing", true]],
    ]);
    const waiting = wait({ wave: WAVE() });
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "merged", reason: null });
    await stop();
    const merged = await waiting;
    expect([merged.timedOut, merged.attention, merged.waves[0].stage]).toEqual([false, [], "merged"]);
  });

  test("by wave: a task's question needs attention while the wave builds; a cancelled task of it does not", async () => {
    const [, asking] = await writtenWave("/r", ["cancelled", "starting"]);
    const stop = await fakeRunner();
    // The starting task's runner lives: without one it would be interrupted.
    const taskEnd = join(caseDir, "task-runner-end");
    const taskRunner = await runnerHolding(taskLockPath(asking.id), asking.sessionId, { ...process.env, FAKE_RUNNER_END: taskEnd });
    const quiet = await wait({ wave: WAVE(), timeoutMs: 1_000 });
    expect([quiet.timedOut, quiet.attention]).toEqual([true, []]);
    const waiting = wait({ wave: WAVE() });
    writeSession(asking, [TASK_ENTRY, stateEntry("waiting_answer")]);
    writeFileSync(taskEnd, "");
    const asked = await waiting;
    await taskRunner.exited;
    expect([asked.timedOut, asked.attention, asked.waves[0].stage]).toEqual([false, [taskId(2)], "building"]);
    await stop();
    // Without its runner the building wave is interrupted: attention.
    expect((await wait({ wave: WAVE() })).attention).toEqual([taskId(2), WAVE()]);
  });

  test("by wave: a launched task's question counts once the wave names it (until then its view shows it pending)", async () => {
    await createWave({ id: WAVE(), repo: "/r", tag: "factory/w1", plan: null, title: "feat: w", request: "r", branch: "main-factory-w1", target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(WAVE(), { kind: "tasks", tasks: [{ ...spec("a"), id: taskId(1) }] });
    const asking = { ...fakeRecord(taskId(1), "/r"), tag: "factory/w1", wave: WAVE() };
    await writeTask(asking);
    writeSession(asking, [TASK_ENTRY, stateEntry("waiting_answer")]);
    const stop = await fakeRunner();
    const unnamed = await wait({ wave: WAVE(), timeoutMs: 1_000 });
    expect([unnamed.timedOut, unnamed.attention, (await getWave()).tasks[0].state]).toEqual([true, [], "pending"]);
    await appendWaveEvent(WAVE(), { kind: "task", key: "a", taskId: asking.id, sessionId: asking.sessionId });
    expect((await wait({ wave: WAVE() })).attention).toEqual([taskId(1)]);
    await stop();
  });

  test("a task of a wave past building is not continued (invariant 2): retry, a message and approve refused, actions say so; its question is answered", async () => {
    const [cancelled, done, asking] = await writtenWave("/r", ["cancelled", "done", "waiting_answer"]);
    const actionsOf = async (record: TaskRecord) => ((await callAction("tasks.get", { id: record.id })) as TaskView).actions;
    // While the wave builds: as for any task.
    expect(await actionsOf(cancelled)).toEqual(["tasks.retry", "tasks.remove", "tasks.message"]);
    // A done task stays while its wave is neither merged nor cancelled (its own test below).
    expect(await actionsOf(done)).toEqual([]);
    expect(await actionsOf(asking)).toEqual(["tasks.cancel", "tasks.message"]);
    for (const stage of ["reviewing", "waiting_approve", "merging", "rejected", "blocked", "merged", "cancelled"] as const) {
      await appendWaveEvent(WAVE(), { kind: "stage", stage, reason: stage === "blocked" ? "gates" : null });
      expect(await actionsOf(cancelled)).toEqual(["tasks.remove"]);
      expect(await actionsOf(done)).toEqual(stage === "merged" || stage === "cancelled" ? ["tasks.remove"] : []);
      // The answer to a question continues the round it asked in: always allowed.
      expect(await actionsOf(asking)).toEqual(["tasks.cancel", "tasks.message"]);
      await expectError(callAction("tasks.retry", { id: cancelled.id }), "refused");
      await expectError(callAction("tasks.message", { id: done.id, text: "one more thing" }), "refused");
    }
    writeSession(done, [TASK_ENTRY, stateEntry("waiting_approve")]);
    expect(await actionsOf(done)).toEqual(["tasks.cancel", "tasks.remove"]);
    await expectError(callAction("tasks.approve", { id: done.id }), "refused");
    // Nothing reached a runner.
    expect(prompts()).toEqual([]);
    // Building again (waves.add): the task actions are back.
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "building", reason: null });
    expect(await actionsOf(cancelled)).toEqual(["tasks.retry", "tasks.remove", "tasks.message"]);
    expect(await actionsOf(done)).toEqual(["tasks.approve", "tasks.cancel", "tasks.remove", "tasks.message"]);
  });

  test("tasks.remove refuses a done task while its wave is neither merged nor cancelled: removed, it would strand the tasks after it", async () => {
    const repo = makeRepo();
    const [done, cancelled] = await writtenWave(repo, ["done", "cancelled"]);
    const actionsOf = async (record: TaskRecord) => ((await callAction("tasks.get", { id: record.id })) as TaskView).actions;
    for (const stage of [null, "reviewing", "rejected", "blocked", "waiting_approve", "merging"] as const) {
      if (stage !== null) await appendWaveEvent(WAVE(), { kind: "stage", stage, reason: stage === "blocked" ? "gates" : null });
      expect(await actionsOf(done)).not.toContain("tasks.remove");
      await expectError(callAction("tasks.remove", { id: done.id, force: true }), "refused");
    }
    // A cancelled task counts as cancelled either way; the wave itself is still removable with its done task.
    expect(await actionsOf(cancelled)).toContain("tasks.remove");
    expect((await getWave()).actions).toContain("waves.remove");
    expect(await callAction("tasks.remove", { id: cancelled.id })).toEqual({ removed: cancelled.id, dropped: null });
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "merged", reason: null });
    expect(await actionsOf(done)).toEqual(["tasks.remove"]);
    expect(await callAction("tasks.remove", { id: done.id })).toEqual({ removed: done.id, dropped: null });
    expect(await listTasks()).toEqual([]);
  });

  test("sessionWave answers the test files the wave's task names now, none for a text task", async () => {
    const [structured, text] = await writtenWave("/r", ["running", "running"]);
    const unitTest = { file: "src/a.test.ts", interface: "a()", given: "g", when: "w", then: "t" };
    const tests = { acceptance: [{ ...unitTest, file: "src/b.test.ts" }], unit: [unitTest], integration: [unitTest] };
    const body = { change: "c", contracts: [], facts: [] };
    await appendWaveEvent(WAVE(), { kind: "update", key: "a", ...body, tests });
    const testFilesOf = async (record: TaskRecord) => (await sessionWave(record.sessionId))?.testFiles;
    expect(await testFilesOf(structured)).toEqual(["src/b.test.ts", "src/a.test.ts"]);
    expect(await testFilesOf(text)).toEqual([]);
    await appendWaveEvent(WAVE(), { kind: "update", key: "a", tests: { acceptance: [], unit: [{ ...unitTest, file: "src/c.test.ts" }], integration: [] } });
    expect(await testFilesOf(structured)).toEqual(["src/c.test.ts"]);
  });

  test("a task's merge is refused once its wave's review began, whatever started it, until the wave builds again", async () => {
    const [record] = await writtenWave("/r", ["running"]);
    const refusal = async () => (await sessionWave(record.sessionId))?.mergeRefusal ?? null;
    expect(await refusal()).toBeNull();
    // A launch failed while it built: no review began, its running tasks still merge.
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "blocked", reason: "infra" });
    expect(await refusal()).toBeNull();
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "building", reason: null });
    for (const stage of ["reviewing", "blocked", "waiting_approve", "merging", "merged"] as const) {
      await appendWaveEvent(WAVE(), { kind: "stage", stage, reason: stage === "blocked" ? "gates" : null });
      expect(await refusal()).not.toBeNull();
    }
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "building", reason: null });
    expect(await refusal()).toBeNull();
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "reviewing", reason: null });
    // A task outside a wave: never refused.
    await writeTask({ ...record, wave: null });
    expect(await refusal()).toBeNull();
  });

  test("waves.cancel stops the wave's runner and its running tasks, the branch stays; then nothing moves; its home stays", async () => {
    process.env.FAKE_PI_HOLD = "1";
    const repo = makeRepo();
    await callAction("repos.add", {}, { cwd: repo });
    const plan = `plan-${crypto.randomUUID()}`;
    mkdirSync(join(String(process.env.MEMORY_STORE_ROOT), plan), { recursive: true });
    const started = ((await callAction("waves.start", { tag: "factory/w1", title: "feat: w", request: "r", plan, tasks: [spec("a"), spec("b")] }, { cwd: repo })) as { wave: WaveView }).wave;
    await until(async () => (await getWave(started.id)).tasks.every((task) => task.taskId !== null), 60_000);
    const records = (await listTasks()).filter((record) => record.wave === started.id);
    for (const record of records) await until(async () => (await stateOf(record)) === "running", 60_000);
    expect((await getWave(started.id)).running).toBe(true);
    await expectError(callAction("waves.remove", { id: started.id }), "refused");
    const cancelled = ((await callAction("waves.cancel", { id: started.id })) as { wave: WaveView }).wave;
    expect(cancelled.stage).toBe("cancelled");
    for (const record of records) {
      await until(async () => (await stateOf(record)) === "cancelled", 60_000);
      await until(() => runnerEnded(record), 60_000);
    }
    expect((await getWave(started.id)).tasks.map((task) => task.state)).toEqual(["cancelled", "cancelled"]);
    expect(git(repo, "branch", "--list", started.branch)).toBe(started.branch);
    await expectError(callAction("waves.cancel", { id: started.id }), "refused");
    await expectError(callAction("waves.add", { id: started.id, tasks: [spec("c")] }), "refused");
    // The cancelled tasks' runners poke the wave: a runner that looks sees it rest and starts nothing.
    await until(async () => (await liveWaveRunners(started.id)).length === 0, 60_000);
    const rested = await getWave(started.id);
    expect([rested.running, rested.actions]).toEqual([false, ["waves.remove"]]);
    expect((await listTasks()).filter((record) => record.wave === started.id)).toHaveLength(2);
    // Then remove: the tasks (no work of theirs), the record; the branch of a wave not merged stays.
    expect(await callAction("waves.remove", { id: started.id })).toEqual({ removed: started.id });
    expect((await listTasks()).filter((record) => record.wave === started.id)).toEqual([]);
    for (const record of records) expect(existsSync(record.worktree)).toBe(false);
    expect(git(repo, "branch", "--list", started.branch)).toBe(started.branch);
    const home = readdirSync(join(String(process.env.MEMORY_STORE_ROOT), plan, "run", "waves", "factory", "w1", started.id.slice(0, 8)), { recursive: true }).map(String);
    expect(["wave.jsonl", ...records.map((record) => record.sessionId)].every((name) => home.some((file) => file.includes(name)))).toBe(true);
  }, 60_000);

  test("waves.remove: refused for a waiting question and unmerged work without force; a merged wave's branch is deleted", async () => {
    const repo = makeRepo();
    git(repo, "branch", "main-factory-w1");
    const [a, b] = await writtenWave(repo, ["done", "waiting_answer"], "merged");
    for (const record of [a, b]) git(repo, "worktree", "add", "--quiet", "-b", record.branch, record.worktree, "main");
    await expectError(callAction("waves.remove", { id: WAVE(), force: true }), "refused");
    expect((await getWave()).actions).toEqual([]);
    writeSession(b, [TASK_ENTRY, stateEntry("cancelled")]);
    writeFileSync(join(a.worktree, "stray.txt"), "x\n");
    const refused = await failure(callAction("waves.remove", { id: WAVE() }));
    expect([refused.code, refused.detail]).toEqual(["refused", { force: true }]);
    // Nothing was deleted by the refusal.
    expect([existsSync(a.worktree), existsSync(b.worktree), (await listTasks()).length, (await listWaves()).length]).toEqual([true, true, 2, 1]);
    expect(await callAction("waves.remove", { id: WAVE(), force: true })).toEqual({ removed: WAVE() });
    expect([existsSync(a.worktree), existsSync(b.worktree), await listTasks(), await listWaves()]).toEqual([false, false, [], []]);
    expect(git(repo, "branch", "--list", "main-factory-w1")).toBe("");
    expect(readdirSync(join(caseDir, "agent", "factory", "waves"))).toEqual([]);
  });

});

