/** `plans.report` and the plan's document `run/report.md` (`feature-report.ts`), over the fixture of `core-test-kit.ts`. */
import { expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "./core.ts";
import { caseDir, caseTests, fakeRecord, makeRepo, TASK_ENTRY, useCoreFixture, writeSession } from "./core-test-kit.ts";
import { writeFakeMemoryStore } from "./fake-memory-store.ts";
import { writePlanReport } from "./feature-report.ts";
import { orchestratorHome } from "./orchestrator.ts";
import { memoryStoreRoot } from "./store.ts";
import { writeTask } from "./tasks.ts";
import { appendWaveEvent, createWave } from "./waves.ts";

useCoreFixture();

const test = caseTests();
const ORCHESTRATOR_OUTPUT = 4321;
const ORCHESTRATOR_COST = 0.75;

/** A plan with an orchestrated wave (level low, one pending task, one orchestrator turn) and a wave without a goal. */
async function planWithTwoWaves(): Promise<{ store: string; orchestrated: string; plain: string }> {
  writeFakeMemoryStore(join(caseDir, "bin"));
  mkdirSync(join(caseDir, "stores"));
  Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
  const repo = makeRepo();
  await callAction("repos.add", {}, { cwd: repo });
  const { store } = (await callAction("plans.start", { name: `plan-${crypto.randomUUID()}` }, { cwd: repo })) as { store: string };
  const declare = async (n: number, extra: Record<string, unknown>) => {
    const id = crypto.randomUUID();
    await createWave({ id, repo, tag: `plan/w${n}`, plan: store, title: "feat: w", request: "r", branch: `main-plan-w${n}`, target: "main", base: "abc", origin: null, createdAt: new Date().toISOString(), overrides: {}, ...extra });
    return id;
  };
  const orchestrated = await declare(1, { goal: "GOAL", thinking: "low" });
  const plain = await declare(2, {});
  await appendWaveEvent(orchestrated, { kind: "tasks", tasks: [{ key: "lone", title: "feat: Lone", request: "r", after: [], id: crypto.randomUUID() }] });
  const timestamp = new Date().toISOString();
  const session = [
    { type: "message", timestamp, message: { role: "user", content: [{ type: "text", text: "orchestrate" }] } },
    { type: "message", timestamp, message: { role: "assistant", content: [{ type: "text", text: "done" }], usage: { input: 1, output: ORCHESTRATOR_OUTPUT, cost: { total: ORCHESTRATOR_COST } } } },
  ];
  const home = orchestratorHome(orchestrated);
  mkdirSync(home.dir, { recursive: true });
  writeFileSync(join(home.dir, `0_${home.sessionId}.jsonl`), session.map((entry) => JSON.stringify(entry)).join("\n"));
  return { store, orchestrated, plain };
}

test("plans.report answers each wave's thinking level, orchestrator output and cost, reviews and every task with its state", async () => {
  const { store, orchestrated, plain } = await planWithTwoWaves();
  type Wave = { id: string; thinking: string | null; orchestrator: { output: number; cost: number }; reviews: number; tasks: { key: string; state: string; questions: number }[] };
  const report = (await callAction("plans.report", { plan: store })) as { waves: Wave[] };
  const waveOf = (id: string) => report.waves.find((wave) => wave.id === id);
  expect(waveOf(orchestrated)).toMatchObject({ thinking: "low", orchestrator: { output: ORCHESTRATOR_OUTPUT, cost: ORCHESTRATOR_COST }, reviews: 0, tasks: [{ key: "lone", state: "pending", questions: 0 }] });
  expect(waveOf(plain)).toMatchObject({ thinking: null, orchestrator: { output: 0, cost: 0 } });
});

test("plans.report answers per role the cache share of the first assistant message of each session", async () => {
  const { store, orchestrated } = await planWithTwoWaves();
  const assistant = (usage: object) => ({ type: "message", timestamp: new Date().toISOString(), message: { role: "assistant", content: [{ type: "text", text: "done" }], usage: { output: 1, cost: { total: 0 }, ...usage } } });
  const home = orchestratorHome(orchestrated);
  const orchestratorSession = [assistant({ input: 10, cacheRead: 30, cacheWrite: 10 }), assistant({ input: 90, cacheRead: 0, cacheWrite: 10 })];
  writeFileSync(join(home.dir, `0_${home.sessionId}.jsonl`), orchestratorSession.map((entry) => JSON.stringify(entry)).join("\n"));
  const record = { ...fakeRecord(crypto.randomUUID(), makeRepo(true, "coded")), wave: orchestrated, plan: store };
  await writeTask(record);
  writeSession(record, [TASK_ENTRY, assistant({ input: 20, cacheRead: 60, cacheWrite: 20 })]);
  await appendWaveEvent(orchestrated, { kind: "task", key: "lone", taskId: record.id, sessionId: record.sessionId });
  const { cache } = (await callAction("plans.report", { plan: store })) as { cache: Record<string, number | null> };
  expect(cache).toEqual({ orchestrator: expect.closeTo(0.6), coder: expect.closeTo(0.6), reviewer: null, planner: null, architect: null, scout: null });
});

test("writePlanReport writes a section per wave with its level, tasks and rejections, and nothing for a store without a directory", async () => {
  const { store, orchestrated } = await planWithTwoWaves();
  const rejection = { round: 3, sessionId: null, agent: { tier: "small", model: "test/reviewer", thinking: null }, verdict: "rejected", status: "ok", findings: [{ file: "src/a.ts", severity: "major", text: "x" }], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, wallMs: 1 };
  await appendWaveEvent(orchestrated, { kind: "review", ...rejection } as Parameters<typeof appendWaveEvent>[1]);
  mkdirSync(join(memoryStoreRoot(), store), { recursive: true });
  await writePlanReport(store);
  const document = readFileSync(join(memoryStoreRoot(), store, "run", "report.md"), "utf8");
  const sections = document.split(/^## /m);
  const first = sections.find((section) => section.startsWith("plan/w1")) ?? "";
  expect(sections.some((section) => section.startsWith("plan/w2"))).toBe(true);
  for (const fact of ["low", "lone", "pending", "round 3", "src/a.ts"]) expect(first).toContain(fact);

  const absent = `absent-${crypto.randomUUID()}`;
  await writePlanReport(absent);
  expect(existsSync(join(memoryStoreRoot(), absent))).toBe(false);
});
