/** The core's wave actions, `tasks.wait` over waves and what the wave's runner asks (`core-waves.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBrainstorm } from "./brainstorm.ts";
import { writeFakeMemoryStore } from "./fake-memory-store.ts";
import { callAction } from "./core.ts";
import type { TaskView } from "./core-tasks.ts";
import { caseDir, caseTests, getWave, expectError, fakeRecord, failure, git, makeRepo, noted, prompts, recordById, registeredRepo, reviewGate, runnerEnded, runnerHolding, spec, startWave, stateOf, TAG, taskId, taskOf, until, TASK_ENTRY, useCoreFixture, waveId, writeSession } from "./core-test-kit.ts";
import { loadSettings, resolveSettings, saveSettings, WAVE_TIERS } from "./settings.ts";
import { orchestratorHome, turnSubject } from "./orchestrator.ts";
import { sessionWave } from "./core-waves.ts";
import { failingProof, proofsDir, proofView } from "./gates-prove.ts";
import { stopRunners } from "./launch.ts";
import { lastFactoryState, sessionFilePath } from "./runner.ts";
import { listTasks, taskLockPath, writeTask, type TaskRecord } from "./tasks.ts";
import { liveWaveRunners, stopWaveRunners, waveLockPath } from "./wave-poke.ts";
import { appendWaveEvent, createWave, DEFAULT_THINKING, listWaves, readWave, type WaveView } from "./waves.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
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

  test("an orchestrator turn that ends on a rate limit runs again in its session after a wait and orchestrates", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores"), FAKE_ORCHESTRATION: "orchestrated", FAKE_RATE_LIMIT: "1", FACTORY_RATE_LIMIT_WAIT_MS: "50", FAKE_PI_HOLD: "1" });
    const repo = await registeredRepo();
    const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const wave = await startWave(repo, [spec("a")], { goal: "GOAL-RATE-LIMITED", plan: store });
    try {
      await until(async () => (await readWave(wave.id)).events.some((event) => event.kind === "orchestrated"), 60_000);
      const sessionPaths = orchestratorSessions(wave.id);
      expect([noted("rate_limited").length, sessionPaths.length, new Set(sessionPaths).size]).toEqual([1, 2, 1]);
      const stages = (await readWave(wave.id)).events.filter((event) => event.kind === "stage").map((event) => event.stage);
      expect(stages).not.toContain("blocked");
    } finally {
      await stopWaveRunners(wave.id);
    }
  });

  test("waves.retry runs the orchestrator on the model of the tier the repository's settings name now, in the same session", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    delete process.env.FAKE_ORCHESTRATION;
    const repo = await registeredRepo();
    const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const wave = await startWave(repo, [spec("a")], { goal: "GOAL-RETRIED", plan: store });
    try {
      await until(async () => (await getWave(wave.id)).stage === "blocked", 60_000);
      const settings = resolveSettings([await loadSettings(repo)]);
      const newTier = WAVE_TIERS.find((tier) => tier !== settings.roles.orchestrator && settings.models[tier] !== settings.models[settings.roles.orchestrator]);
      if (!newTier) throw new Error("the default settings hold no tier with a model other than the orchestrator's");
      await saveSettings(repo, { roles: { orchestrator: newTier } });
      process.env.FAKE_ORCHESTRATION = "orchestrated";
      await callAction("waves.retry", { id: wave.id }, { cwd: repo });
      await until(() => orchestratorSessions(wave.id).length === 2, 60_000);
      const model = noted<{ type: string; provider: string; modelId: string }>("rpc").findLast((command) => command.type === "set_model")!;
      expect(`${model.provider}/${model.modelId}`).toBe(settings.models[newTier]);
      expect(new Set(orchestratorSessions(wave.id)).size).toBe(1);
    } finally {
      await stopWaveRunners(wave.id);
    }
  }, 60_000);

  test("each orchestrator turn records its launch: the tier the repository's settings name at that turn, its model, the wave's thinking level", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    delete process.env.FAKE_ORCHESTRATION;
    const repo = await registeredRepo();
    const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
    const wave = await startWave(repo, [spec("a")], { goal: "GOAL-RETRIED", plan: store });
    try {
      await until(async () => (await getWave(wave.id)).stage === "blocked", 60_000);
      const settings = resolveSettings([await loadSettings(repo)]);
      const newTier = WAVE_TIERS.find((tier) => tier !== settings.roles.orchestrator && settings.models[tier] !== settings.models[settings.roles.orchestrator]);
      if (!newTier) throw new Error("the default settings hold no tier with a model other than the orchestrator's");
      await saveSettings(repo, { roles: { orchestrator: newTier } });
      process.env.FAKE_ORCHESTRATION = "orchestrated";
      await callAction("waves.retry", { id: wave.id }, { cwd: repo });
      await until(() => orchestratorSessions(wave.id).length === 2, 60_000);
      const oldTier = settings.roles.orchestrator;
      const launches = (await readWave(wave.id)).events.filter((event) => event.kind === "orchestrator_launch");
      expect(launches.map((event) => event.agent)).toEqual([
        { tier: oldTier, model: settings.models[oldTier], thinking: DEFAULT_THINKING },
        { tier: newTier, model: settings.models[newTier], thinking: DEFAULT_THINKING },
      ]);
    } finally {
      await stopWaveRunners(wave.id);
    }
  }, 60_000);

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

  const releaseOrchestrator = () => writeFileSync(reviewGate(), "");
  const holdOrchestrator = () => rmSync(reviewGate(), { force: true });

  const orchestratorCalls = () => noted<{ prompt: string; role: string }>("reviewed").filter((call) => call.role === "orchestrator");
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

  test("a plan started from a linked worktree branches off its branch and plans.finish lands there, not on main", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = await registeredRepo();
    const release = join(caseDir, "release");
    git(repo, "worktree", "add", "--quiet", "-b", "release", release);
    const plan = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: release })) as { store: string; worktree: string; target: string };
    expect(plan.target).toBe("release");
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

  test("plans.finish commits the brainstorm's decisions to DECISIONS.md once, highest priority first, and lands them", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores"), MEMORY_STORE_ROOT: join(caseDir, "memory-store") });
    const repo = await registeredRepo();
    writeFileSync(join(repo, "factory.yaml"), "merge_gates:\n  - [\"true\"]\n");
    git(repo, "commit", "-qam", "feat: gated");
    const plan = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string; branch: string; worktree: string };
    writeFileSync(join(plan.worktree, "planned.txt"), "planned\n");
    git(plan.worktree, "add", "planned.txt");
    git(plan.worktree, "commit", "-qm", "feat: planned");
    const { logs } = await openBrainstorm(repo);
    const question = await logs.question.add({ title: "which store", text: "where it lives", idea: [], state: "open" }, "user");
    const low = await logs.decision.add({ title: "low decision", text: "later", closes_questions: [], priority: 1 }, "user");
    const high = await logs.decision.add({ title: "high decision", text: "first", closes_questions: [question.id], priority: 5 }, "user");
    const finish = () => callAction("plans.finish", { plan: plan.store }, { cwd: repo }) as Promise<{ alreadyLanded: boolean }>;
    await expectError(finish(), "refused");
    await until(() => finish().then(() => true, () => false));
    const decisions = git(repo, "show", "HEAD:DECISIONS.md");
    expect(decisions.indexOf(`## high decision (${high.id})`)).toBeLessThan(decisions.indexOf(`## low decision (${low.id})`));
    expect(decisions).toContain(`Answers: ${question.id}`);
    expect(git(repo, "log", "--format=%H", "--", "DECISIONS.md").split("\n")).toHaveLength(1);
    expect((await finish()).alreadyLanded).toBe(true);
    expect(git(repo, "rev-parse", "HEAD")).toBe(git(repo, "rev-parse", plan.branch));
  });

  test("plans.finish of a repository without a brainstorm writes no DECISIONS.md", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"));
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores"), MEMORY_STORE_ROOT: join(caseDir, "memory-store") });
    const repo = await registeredRepo();
    const plan = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string; branch: string; worktree: string };
    writeFileSync(join(plan.worktree, "planned.txt"), "planned\n");
    git(plan.worktree, "add", "planned.txt");
    git(plan.worktree, "commit", "-qm", "feat: planned");
    await callAction("plans.finish", { plan: plan.store }, { cwd: repo });
    expect(git(repo, "ls-tree", "--name-only", "HEAD", "DECISIONS.md")).toBe("");
    expect(git(repo, "rev-parse", "HEAD")).toBe(git(repo, "rev-parse", plan.branch));
    expect(git(repo, "log", "--format=%s", "-1")).toBe("feat: planned");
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
    git(repo, "update-ref", "-d", `refs/heads/${c.branch}`);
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

  test("tasks.start refuses the branch of a wave not merged or cancelled (invariant 13)", async () => {
    const repo = makeRepo();
    const waveCheckout = join(caseDir, "w9");
    git(repo, "worktree", "add", "--quiet", "-b", "main-factory-w9", waveCheckout);
    const id = waveId(2, 5);
    await createWave({ id, repo, tag: "factory/w9", plan: null, title: "feat: w", request: "r", branch: "main-factory-w9", target: "main", base: git(repo, "rev-parse", "main"), origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    const start = () => callAction("tasks.start", { title: "feat: t", request: "r", }, { cwd: waveCheckout });
    for (const stage of [null, "reviewing", "rejected", "blocked", "waiting_approve", "merging"] as const) {
      if (stage !== null) await appendWaveEvent(id, { kind: "stage", stage, reason: stage === "blocked" ? "gates" : null });
      await expectError(start(), "refused");
    }
    // A queued wave's branch (it waits for this one) is the wave's too.
    const queuedCheckout = join(caseDir, "w10");
    git(repo, "worktree", "add", "--quiet", "-b", "main-factory-w10", queuedCheckout);
    await createWave({ id: waveId(2, 7), repo, tag: "factory/w10", plan: null, title: "feat: q", request: "r", branch: "main-factory-w10", target: "main", base: git(repo, "rev-parse", "main"), origin: null, createdAt: "2026-01-01T00:00:01.000Z", overrides: {}, after: [id] });
    await expectError(callAction("tasks.start", { title: "feat: t", request: "r", }, { cwd: queuedCheckout }), "refused");
    expect(await listTasks()).toEqual([]);
    expect(prompts()).toEqual([]);
    // Another target of the same repository is no wave's.
    expect(((await callAction("tasks.start", { title: "feat: t", request: "r" }, { cwd: repo })) as TaskView).wave).toBeNull();
    // Once the wave is merged its branch takes tasks again.
    await appendWaveEvent(id, { kind: "stage", stage: "merged", reason: null });
    expect(((await start()) as TaskView).wave).toBeNull();
    expect(await listTasks()).toHaveLength(2);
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

  test("waves.retry of a blocked started wave stacked on an unmerged wave builds, it does not review", async () => {
    const repo = makeRepo();
    const holder = waveId(5, 2);
    const declaration = { repo, plan: null, title: "feat: h", request: "r", target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} };
    await createWave({ ...declaration, id: holder, tag: "hold/h1", branch: "main-hold-h1" });
    await createWave({ ...declaration, id: WAVE(), tag: "factory/w1", branch: "main-factory-w1", after: [holder] });
    await appendWaveEvent(WAVE(), { kind: "start", base: "abc" });
    await appendWaveEvent(WAVE(), { kind: "orchestrated", summary: "s" });
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "blocked", reason: "infra" });
    try {
      const { wave } = (await callAction("waves.retry", { id: WAVE() })) as { wave: WaveView };
      expect(wave.stage).toBe("building");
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
    for (const record of records) expect(git(repo, "branch", "--list", record.branch)).toBe("");
    expect(git(repo, "branch", "--list", started.branch)).toBe(started.branch);
    const home = readdirSync(join(String(process.env.MEMORY_STORE_ROOT), plan, "run", "waves", "factory", "w1", started.id.slice(0, 8)), { recursive: true }).map(String);
    expect(["wave.jsonl", ...records.map((record) => record.sessionId)].every((name) => home.some((file) => file.includes(name)))).toBe(true);
  }, 60_000);

  test("waves.remove: refused for a waiting question and unmerged work without force; a merged wave's branch is deleted", async () => {
    const repo = makeRepo();
    git(repo, "branch", "main-factory-w1");
    const [a, b] = await writtenWave(repo, ["done", "waiting_answer"], "merged");
    for (const record of [a, b]) git(repo, "branch", record.branch, "main");
    await expectError(callAction("waves.remove", { id: WAVE(), force: true }), "refused");
    expect((await getWave()).actions).toEqual([]);
    writeSession(b, [TASK_ENTRY, stateEntry("cancelled")]);
    const work = join(caseDir, "work-b");
    git(repo, "worktree", "add", "--quiet", work, b.branch);
    writeFileSync(join(work, "stray.txt"), "x\n");
    git(work, "add", "stray.txt");
    git(work, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "-m", "work of b");
    git(repo, "worktree", "remove", work);
    const refused = await failure(callAction("waves.remove", { id: WAVE() }));
    expect([refused.code, refused.detail]).toEqual(["refused", { force: true }]);
    // Nothing was deleted by the refusal.
    const hasBranch = (record: TaskRecord) => git(repo, "branch", "--list", record.branch) !== "";
    expect([hasBranch(a), hasBranch(b), (await listTasks()).length, (await listWaves()).length]).toEqual([true, true, 2, 1]);
    expect(await callAction("waves.remove", { id: WAVE(), force: true })).toEqual({ removed: WAVE() });
    expect([hasBranch(a), hasBranch(b), await listTasks(), await listWaves()]).toEqual([false, false, [], []]);
    expect(git(repo, "branch", "--list", "main-factory-w1")).toBe("");
    expect(readdirSync(join(caseDir, "agent", "factory", "waves"))).toEqual([]);
  });

  test("waves.remove detaches the wave branch in a pi-slot whose holder died, then deletes the branch", async () => {
    const repo = makeRepo();
    git(repo, "branch", "main-factory-w1");
    // Merged: `waves.remove` deletes only a merged or never-started wave's branch.
    await writtenWave(repo, [], "merged");
    const script = join(caseDir, "hold-review-slot.ts");
    writeFileSync(
      script,
      `import { acquireSlot } from ${JSON.stringify(join(import.meta.dir, "pi-slots.ts"))};\n` +
        `const lease = await acquireSlot({ repo: ${JSON.stringify(repo)}, checkout: { branch: "main-factory-w1" }, owner: { kind: "wave", id: ${JSON.stringify(WAVE())} }, stop: () => false });\n` +
        `console.log(lease!.slot.dir);\n`,
    );
    const holder = Bun.spawn(["bun", script], { stdout: "pipe", env: process.env });
    expect(await holder.exited).toBe(0);
    const slotDir = (await new Response(holder.stdout).text()).trim();
    expect(git(slotDir, "symbolic-ref", "HEAD")).toBe("refs/heads/main-factory-w1");

    expect(await callAction("waves.remove", { id: WAVE() })).toEqual({ removed: WAVE() });

    expect([await listWaves(), git(repo, "branch", "--list", "main-factory-w1"), git(slotDir, "rev-parse", "--abbrev-ref", "HEAD")]).toEqual([[], "", "HEAD"]);
  });

});

/** The session file each orchestrator run of wave `id` switched its pi-slot's pi to, oldest first. */
function orchestratorSessions(id: string): string[] {
  const switches = noted<{ type: string; sessionPath: string }>("rpc").filter((command) => command.type === "switch_session");
  return switches.map((command) => command.sessionPath).filter((path) => path.startsWith(orchestratorHome(id).dir));
}
