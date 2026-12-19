/**
 * The wave runner's plan stage (`plan-stage.ts`), run by `runWave` over real git repos with the fake `pi` of
 * `wave-test-kit.ts`.
 */
import { describe, expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadDefaults } from "../base/settings.ts";
import { basename, join } from "node:path";
import { openBrainstorm } from "./brainstorm.ts";
import { callAction } from "../core.ts";
import { git } from "../task/core-test-kit.ts";
import { isPlanLanded } from "./plan-store.ts";
import { startApprovedPlan } from "./plan-approval.ts";
import { appendPlanEvent, readPlanState } from "./plan-state.ts";
import { appendPoints, MINORS_TASK, type Point } from "./plan-points.ts";
import { landFinishedPlan } from "./plan-stage.ts";
import { callFactoryTool } from "../actions/factory-tool.ts";
import { appendWaveEvent, createWave, listWaves, readWave } from "../wave/wave-store.ts";
import { runWave } from "../wave/wave-runner.ts";
import { caseDir, commit, getWave, useWaveFixture, WAVE, waveRepo } from "../wave/wave-test-kit.ts";
import { memoryStoreRoot } from "../base/store.ts";

const test = useWaveFixture();

describe("the wave runner", () => {
  /** A wave of a declared plan whose tasks rest in `state`, and the path of the plan's report. */
  async function planWave(state: string): Promise<string> {
    const store = `report-${crypto.randomUUID()}`;
    // The store exists before the wave is declared, so the wave's home lies in it.
    mkdirSync(join(memoryStoreRoot(), store), { recursive: true });
    const repo = await waveRepo(undefined, state, {}, store);
    await appendPlanEvent(store, { kind: "declared", repo, planName: store, branch: "plan", worktree: repo, target: "main", brainstormRepo: repo, origin: null });
    return join(memoryStoreRoot(), store, "run", "report.md");
  }

  test("a runner that merges a plan's wave leaves the plan's report holding the wave as merged", async () => {
    const reportPath = await planWave("done");
    await runWave(WAVE());
    const wave = await getWave();
    expect(wave.stage).toBe("merged");
    expect(readFileSync(reportPath, "utf8")).toContain(`${wave.tag} (${wave.id.slice(0, 8)}): merged`);
  }, 30_000);

  test("a runner step that does not merge writes no report", async () => {
    const reportPath = await planWave("cancelled");
    await runWave(WAVE());
    expect(existsSync(reportPath)).toBe(false);
  });
});

describe("landFinishedPlan and the plan's minor findings", () => {
  const minor = (waveId: string, text: string): Point => ({ id: text, kind: "minor", state: "open", text, file: "a.ts", line: 1, waveId, wave: "p/specification-1", task: "a", why: null });

  /** An approved plan `p` whose only wave merged and left two open minor points. */
  async function endedPlan(name: string): Promise<{ repo: string; store: string; waveId: string }> {
    process.env.MEMORY_STORE_ROOT = join(caseDir, "stores");
    const repo = join(caseDir, name);
    mkdirSync(repo);
    git(repo, "init", "--quiet", "-b", "main");
    mkdirSync(join(caseDir, "agent", "factory"), { recursive: true });
    writeFileSync(join(caseDir, "agent", "factory", "models.yaml"), Bun.YAML.stringify(Object.values(loadDefaults().models)));
    commit(repo, "factory.yaml", "gates: []\n", "init");
    await callAction("repos.add", {}, { cwd: repo });
    const brainstorm = await openBrainstorm(repo);
    await brainstorm.logs.specification.add({ plan_name: "p", title: "feat: a", today: [], requirements: ["REQ a"], constraints: [] }, "user");
    await brainstorm.logs.plan.add({ plan_name: "p", approved: "yes" }, "user");
    await startApprovedPlan(repo, "p", {});
    const store = `${basename(repo)}/p`;
    const plan = (await readPlanState(store))!;
    commit(plan.worktree, "landed.txt", "landed\n", "feat: a");
    const [wave] = await listWaves({ repo });
    await appendWaveEvent(wave.declaration.id, { kind: "stage", stage: "merged", reason: null });
    await appendPoints(store, [minor(wave.declaration.id, "m1"), minor(wave.declaration.id, "m2")]);
    return { repo, store, waveId: wave.declaration.id };
  }
  const minorsWaves = async (repo: string) => (await listWaves({ repo })).filter((wave) => wave.declaration.tag === "p/minors");
  const land = async (waveId: string) => landFinishedPlan((await readWave(waveId)).fold, callFactoryTool);

  test("an ended plan with open minor points gets one minors wave and lands once it is final", async () => {
    const { repo, store, waveId } = await endedPlan("minors");
    await land(waveId);
    const [declared] = await minorsWaves(repo);
    const [task] = declared.fold.tasks;
    expect([declared.fold.tasks.length, task.key]).toEqual([1, MINORS_TASK]);
    const taskText = JSON.stringify(task);
    expect(taskText).toContain("[m1]");
    expect(taskText).toContain("[m2]");
    expect(await isPlanLanded(store)).toBe(false);
    await land(waveId);
    expect((await readPlanState(store))!.minorsWaves).toEqual([declared.declaration.id]);

    await appendWaveEvent(declared.declaration.id, { kind: "stage", stage: "cancelled", reason: null });
    await land(waveId);
    expect(await isPlanLanded(store)).toBe(true);
    expect(await minorsWaves(repo)).toHaveLength(1);
  });

  test("with fixMinors off an ended plan lands without a minors wave", async () => {
    const { repo, store, waveId } = await endedPlan("no-minors");
    await callAction("settings.set", { repo, settings: { fixMinors: false } });
    await land(waveId);
    expect(await isPlanLanded(store)).toBe(true);
    expect(await minorsWaves(repo)).toEqual([]);
  });

  /** The plan `p` ended without open minor points. */
  async function endedPlanWithoutMinors(name: string): Promise<{ repo: string; store: string; waveId: string }> {
    const ended = await endedPlan(name);
    await callAction("settings.set", { repo: ended.repo, settings: { fixMinors: false } });
    return ended;
  }

  test("a finished plan lands once and records it", async () => {
    const { store, waveId } = await endedPlanWithoutMinors("lands-once");
    await land(waveId);
    const { landed, stage } = (await readPlanState(store))!;
    expect([stage, landed?.target]).toEqual(["landed", "main"]);
    await land(waveId);
    expect((await readPlanState(store))!.landed).toEqual(landed);
  });

  test("a failed landing is recorded and tried again only after a wave of the plan ends", async () => {
    const { store, waveId } = await endedPlanWithoutMinors("fails");
    const dirt = join((await readPlanState(store))!.worktree, "dirt.txt");
    writeFileSync(dirt, "uncommitted\n");
    await land(waveId);
    expect((await readPlanState(store))!.stage).toBe("landing_failed");

    rmSync(dirt);
    await land(waveId);
    expect((await readPlanState(store))!.stage).toBe("landing_failed");

    await appendWaveEvent(waveId, { kind: "stage", stage: "merged", reason: null });
    await land(waveId);
    expect((await readPlanState(store))!.stage).toBe("landed");
  });

  test("a final wave runs the approval, so a specification added since gets its wave", async () => {
    const { repo, waveId } = await endedPlanWithoutMinors("approves");
    const brainstorm = await openBrainstorm(repo);
    await brainstorm.logs.specification.add({ plan_name: "p", title: "feat: b", today: [], requirements: ["REQ b"], constraints: [] }, "user");
    await land(waveId);
    expect(await listWaves({ repo })).toHaveLength(2);
  });

  test("a failing approval is noted as plan_failed and the landing is still decided", async () => {
    const { repo, store, waveId } = await endedPlanWithoutMinors("approval-fails");
    // The retitled specification already has its wave, so the plan can land although the approval refuses its title.
    const brainstorm = await openBrainstorm(repo);
    const [served] = await brainstorm.logs.specification.state();
    await brainstorm.logs.specification.edit(served.id, { title: "not conventional" }, "user", served.seq, "break the title");
    await land(waveId);
    const { events } = await readWave(waveId);
    expect(events.some((event) => event.kind === "note" && event.by === "plan_failed" && event.text.includes("approval"))).toBe(true);
    expect((await readPlanState(store))!.stage).toBe("landed");
  });

  test("a store with a specification still without a wave lands once every specification of its repository has a merged wave", async () => {
    const { repo, store, waveId } = await endedPlanWithoutMinors("unserved");
    const brainstorm = await openBrainstorm(repo);
    const { id: unserved } = await brainstorm.logs.specification.add({ plan_name: "p", title: "feat: b", today: [], requirements: ["REQ b"], constraints: [] }, "user");
    // Unapproved, so the approval declares no wave for the new specification and it stays without one.
    const [record] = await brainstorm.logs.plan.state();
    await brainstorm.logs.plan.edit(record.id, { approved: "no" }, "user", record.seq, "hold the plan");
    await land(waveId);
    const open = (await readPlanState(store))!;
    expect([open.landed, open.landingFailure]).toEqual([null, null]);

    const servingId = crypto.randomUUID();
    const base = git(repo, "rev-parse", open.branch);
    const serving = { id: servingId, repo, tag: "p/b", plan: store, title: "feat: b", request: "b", branch: "p-b", target: open.branch, base, origin: null, createdAt: new Date().toISOString(), overrides: {}, specifications: [unserved] };
    await createWave(serving);
    await appendWaveEvent(servingId, { kind: "stage", stage: "merged", reason: null });
    await land(servingId);
    expect((await readPlanState(store))!.stage).toBe("landed");
  });

  /** Makes `repo` a git repository with a commit of `factory.yaml` and registers it. */
  async function registeredRepo(repo: string): Promise<void> {
    mkdirSync(repo);
    git(repo, "init", "--quiet", "-b", "main");
    commit(repo, "factory.yaml", "gates: []\n", "init");
    await callAction("repos.add", {}, { cwd: repo });
  }

  /**
   * A plan `p` of two stores: specification-1 in `app` (the brainstorm's repository) builds on specification-2 in `base`,
   * added after it. Approved; the wave of specification-2 merged and its plan stage ran, so specification-1 has its wave.
   */
  async function twoStorePlan(name: string) {
    process.env.MEMORY_STORE_ROOT = join(caseDir, "stores");
    mkdirSync(join(caseDir, "agent", "factory"), { recursive: true });
    writeFileSync(join(caseDir, "agent", "factory", "models.yaml"), Bun.YAML.stringify(Object.values(loadDefaults().models)));
    const [app, base] = [join(caseDir, `${name}-app`), join(caseDir, `${name}-base`)];
    for (const repo of [app, base]) await registeredRepo(repo);
    const brainstorm = await openBrainstorm(app);
    const dependent = await brainstorm.logs.specification.add({ plan_name: "p", title: "feat: app", today: [], requirements: ["REQ app"], constraints: [] }, "user");
    const builtOn = await brainstorm.logs.specification.add({ plan_name: "p", title: "feat: base", today: [], requirements: ["REQ base"], constraints: [], repo: base }, "user");
    await brainstorm.logs.specification.edit(dependent.id, { from: [builtOn.id] }, "user", dependent.seq);
    await brainstorm.logs.plan.add({ plan_name: "p", approved: "yes" }, "user");
    await startApprovedPlan(app, "p", {});
    const [appStore, baseStore] = [`${basename(app)}/p`, `${basename(base)}/p`];
    const baseWave = await mergeSpecificationWave(base, baseStore);
    await land(baseWave);
    const [appWave] = await listWaves({ repo: app });
    return { appStore, baseStore, appWave: appWave.declaration.id };
  }

  /** Commits a change in the store's plan worktree and marks the store's only wave merged; answers the wave's id. */
  async function mergeSpecificationWave(repo: string, store: string): Promise<string> {
    commit((await readPlanState(store))!.worktree, `${basename(repo)}.txt`, "merged\n", "feat: merged");
    const [wave] = await listWaves({ repo });
    await appendWaveEvent(wave.declaration.id, { kind: "stage", stage: "merged", reason: null });
    return wave.declaration.id;
  }

  test("a plan of two stores lands only once every specification of both has a merged wave, the built-on store first", async () => {
    const { appStore, baseStore, appWave } = await twoStorePlan("two-stores");
    for (const store of [appStore, baseStore]) expect((await readPlanState(store))!.landed).toBeNull();

    await mergeSpecificationWave(join(caseDir, "two-stores-app"), appStore);
    await land(appWave);
    const [app, base] = [(await readPlanState(appStore))!.landed!, (await readPlanState(baseStore))!.landed!];
    expect(base.at < app.at).toBe(true);
  });

  test("a failed landing of the first store keeps the second from landing and notes the failure to the supervisor", async () => {
    const { appStore, baseStore, appWave } = await twoStorePlan("first-fails");
    writeFileSync(join((await readPlanState(baseStore))!.worktree, "dirt.txt"), "uncommitted\n");
    await mergeSpecificationWave(join(caseDir, "first-fails-app"), appStore);
    await land(appWave);

    const failure = (await readPlanState(baseStore))!.landingFailure!;
    expect((await readPlanState(appStore))!.landed).toBeNull();
    const notes = (await readWave(appWave)).events.filter((event) => event.kind === "note" && event.by === "plan_failed");
    expect(notes).toHaveLength(1);
    expect(JSON.stringify(notes[0])).toContain(JSON.stringify(failure.reason).slice(1, -1));
  });

  test("a wave declared after the landing reopens the plan", async () => {
    const { repo, store, waveId } = await endedPlanWithoutMinors("reopens");
    await land(waveId);
    expect(await isPlanLanded(store)).toBe(true);
    const tasks = [{ key: "a", title: "feat: b", request: "b" }];
    const { wave } = (await callAction("waves.start", { repo, tag: "p/later", title: "feat: b", request: "b", plan: store, tasks })) as { wave: { id: string } };
    expect(await isPlanLanded(store)).toBe(false);

    await appendWaveEvent(wave.id, { kind: "stage", stage: "cancelled", reason: null });
    await land(wave.id);
    expect(await isPlanLanded(store)).toBe(true);
  });
});
