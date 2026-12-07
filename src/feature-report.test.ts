/** `plans.report` and the plan's document `run/report.md` (`feature-report.ts`), over the fixture of `core-test-kit.ts`. */
import { expect, setSystemTime } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "./core.ts";
import { caseDir, caseTests, fakeRecord, makeRepo, TASK_AGENTS, TASK_ENTRY, useCoreFixture, writeSession } from "./core-test-kit.ts";
import { writePlanReport } from "./feature-report.ts";
import type { AgentLaunch } from "./state.ts";
import { orchestratorHome } from "./orchestrator.ts";
import { memoryStoreRoot } from "./store.ts";
import { writeTask } from "./tasks.ts";
import { recordToolFailures } from "./tool-failures.ts";
import { appendWaveEvent, createWave } from "./waves.ts";
import { appendPlannerEvent } from "./planner.ts";
import { scoutDir, writeScoutDeclaration } from "./scouts.ts";

useCoreFixture();

const test = caseTests();
const ORCHESTRATOR_OUTPUT = 4321;
const ORCHESTRATOR_COST = 0.75;

/** A plan with an orchestrated wave (level low, one pending task, one orchestrator turn) and a wave without a goal. */
async function planWithTwoWaves(): Promise<{ store: string; orchestrated: string; plain: string }> {
  mkdirSync(join(caseDir, "stores"));
  Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores") });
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

test("plans.report answers each wave's orchestrator output and cost, reviews and every task with its state", async () => {
  const { store, orchestrated, plain } = await planWithTwoWaves();
  type Wave = { id: string; orchestrator: { output: number; cost: number }; reviews: number; tasks: { key: string; state: string; questions: number }[] };
  const report = (await callAction("plans.report", { plan: store })) as { waves: Wave[] };
  const waveOf = (id: string) => report.waves.find((wave) => wave.id === id);
  expect(waveOf(orchestrated)).toMatchObject({ orchestrator: { output: ORCHESTRATOR_OUTPUT, cost: ORCHESTRATOR_COST }, reviews: 0, tasks: [{ key: "lone", state: "pending", questions: 0 }] });
  expect(waveOf(plain)).toMatchObject({ orchestrator: { output: 0, cost: 0 } });
});

test("plans.report answers the distinct recorded launches of orchestrator, reviewer and planner, the scouts and the tasks' agents", async () => {
  const { store, orchestrated } = await planWithTwoWaves();
  const launch = (tier: string, model: string, thinking: string | null) => ({ tier, model, thinking }) as AgentLaunch;
  const [huge, big] = [launch("huge", "m1", "high"), launch("big", "m2", "medium")];
  for (const agent of [huge, huge, big]) await appendWaveEvent(orchestrated, { kind: "orchestrator_launch", agent });
  const [firstReviewer, secondReviewer] = [launch("small", "r1", null), launch("big", "r2", null)];
  const review = (agent: AgentLaunch, round: number) => ({ round, sessionId: null, agent, verdict: "approved", status: "ok", findings: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, wallMs: 1 });
  const taskReview = { key: "lone", taskId: crypto.randomUUID(), tree: "t", base: "b", change: "c", contracts: null };
  await appendWaveEvent(orchestrated, { kind: "task_review", ...review(firstReviewer, 1), ...taskReview } as Parameters<typeof appendWaveEvent>[1]);
  await appendWaveEvent(orchestrated, { kind: "review", ...review(secondReviewer, 1) } as Parameters<typeof appendWaveEvent>[1]);
  const record = { ...fakeRecord(crypto.randomUUID(), makeRepo(true, "coded")), wave: orchestrated, plan: store };
  await writeTask(record);
  writeSession(record, [TASK_ENTRY]);
  await appendWaveEvent(orchestrated, { kind: "task", key: "lone", taskId: record.id, sessionId: record.sessionId });
  const scoutAgent = launch("mini", "m3", null);
  const scoutId = crypto.randomUUID();
  const caller = { kind: "wave" as const, id: orchestrated };
  await writeScoutDeclaration(scoutDir(caller, scoutId), { id: scoutId, caller, repo: caseDir, cwd: caseDir, concern: "CONCERN", questions: [], store: "s", plan: store, writes: ["map/a/b"], commit: "abc", agent: scoutAgent, createdAt: new Date().toISOString() });
  for (const id of ["t1", "t2"]) await appendPlannerEvent(store, { kind: "launch", id, agent: huge });
  type Wave = { id: string; orchestrator: { launches: AgentLaunch[] }; reviewer: { launches: AgentLaunch[] }; scouts: unknown[]; tasks: { agents: unknown }[] };
  const report = (await callAction("plans.report", { plan: store })) as { waves: Wave[]; planner: { launches: AgentLaunch[] } };
  const wave = report.waves.find((candidate) => candidate.id === orchestrated)!;
  expect(wave.orchestrator.launches).toEqual([huge, big]);
  expect(wave.reviewer.launches).toEqual([firstReviewer, secondReviewer]);
  expect(wave.scouts).toEqual([{ id: scoutId, concern: "CONCERN", agent: scoutAgent }]);
  expect(wave.tasks[0]!.agents).toEqual(TASK_AGENTS);
  expect(report.planner.launches).toEqual([huge]);
  expect(report.waves.some((candidate) => "thinking" in candidate)).toBe(false);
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

test("writePlanReport writes a section per wave with its orchestrator's launches, tasks and rejections, and nothing for a store without a directory", async () => {
  const { store, orchestrated } = await planWithTwoWaves();
  const rejection = { round: 3, sessionId: null, agent: { tier: "small", model: "test/reviewer", thinking: null }, verdict: "rejected", status: "ok", findings: [{ file: "src/a.ts", severity: "major", text: "x" }], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, wallMs: 1 };
  await appendWaveEvent(orchestrated, { kind: "orchestrator_launch", agent: { tier: "big", model: "test/low", thinking: "low" } });
  await appendWaveEvent(orchestrated, { kind: "review", ...rejection } as Parameters<typeof appendWaveEvent>[1]);
  mkdirSync(join(memoryStoreRoot(), store), { recursive: true });
  await writePlanReport(store);
  const document = readFileSync(join(memoryStoreRoot(), store, "run", "report.md"), "utf8");
  const sections = document.split(/^## /m);
  const first = sections.find((section) => section.startsWith("plan/w1")) ?? "";
  expect(sections.some((section) => section.startsWith("plan/w2"))).toBe(true);
  for (const fact of ["big test/low thinking low", "lone", "pending", "round 3", "src/a.ts"]) expect(first).toContain(fact);

  const absent = `absent-${crypto.randomUUID()}`;
  await writePlanReport(absent);
  expect(existsSync(join(memoryStoreRoot(), absent))).toBe(false);
});

test("writePlanReport records each cold resume once and plans.report and run/report.md answer them per role", async () => {
  const { store, orchestrated } = await planWithTwoWaves();
  const idleMs = 61 * 60_000; // beyond the orchestrator's one-hour cache lifetime
  const start = Date.now() - 2 * idleMs;
  const at = (offsetMs: number) => new Date(start + offsetMs).toISOString();
  const user = (offsetMs: number) => ({ type: "message", id: `u${offsetMs}`, timestamp: at(offsetMs), message: { role: "user", content: [{ type: "text", text: "orchestrate" }] } });
  const request = (offsetMs: number) => ({
    type: "message",
    id: `a${offsetMs}`,
    timestamp: at(offsetMs),
    message: { role: "assistant", provider: "test", model: "m", content: [{ type: "text", text: "done" }], usage: { input: 10, output: 1, cacheRead: 0, cacheWrite: 1000, cost: { input: 0.01, cacheWrite: 1, cacheRead: 0, total: 1.01 } } },
  });
  const session = [{ type: "session", id: "orchestrator-session", timestamp: at(0) }, user(0), request(1), user(idleMs), request(idleMs + 1)];
  const home = orchestratorHome(orchestrated);
  writeFileSync(join(home.dir, `0_${home.sessionId}.jsonl`), session.map((entry) => JSON.stringify(entry)).join("\n"));
  mkdirSync(join(memoryStoreRoot(), store), { recursive: true });

  await writePlanReport(store);
  await writePlanReport(store);

  const lines = readFileSync(join(memoryStoreRoot(), store, "run", "cold-resumes.jsonl"), "utf8").split("\n").filter((line) => line.includes(`a${idleMs + 1}`));
  expect(lines).toHaveLength(1);
  expect(JSON.parse(lines[0]).data).toMatchObject({ role: "orchestrator", wave: "plan/w1" });
  const { coldResumes } = (await callAction("plans.report", { plan: store })) as { coldResumes: unknown[] };
  expect(coldResumes).toEqual([{ role: "orchestrator", count: 1, extraCost: 1 }]);
  expect(readFileSync(join(memoryStoreRoot(), store, "run", "report.md"), "utf8")).toContain("cold resumes: orchestrator 1");
});

test("plans.report and run/report.md answer per role the plan's tool failures and the supervisor's while its waves ran", async () => {
  const { store, orchestrated, plain } = await planWithTwoWaves();
  mkdirSync(join(memoryStoreRoot(), store), { recursive: true });
  type Handler = (event: object, ctx: object) => Promise<void> | void;
  const handlers = new Map<string, Handler>();
  let attribution: { role: string; plan: string | null } = { role: "coder", plan: store };
  recordToolFailures({ on: (event: string, handler: Handler) => handlers.set(event, handler) } as unknown as ExtensionAPI, async () => attribution);
  const fail = async (role: string, plan: string | null, error: string) => {
    attribution = { role, plan };
    const toolCallId = crypto.randomUUID();
    const ctx = { sessionManager: { getSessionId: () => `session-${error}` } };
    await handlers.get("tool_execution_start")!({ toolCallId, toolName: "factory", args: { action: "waves.get" } }, ctx);
    await handlers.get("tool_execution_end")!({ toolCallId, toolName: "factory", result: { content: [{ type: "text", text: `${error}\ndetail` }] }, isError: true }, ctx);
  };
  const at = (minute: number) => setSystemTime(new Date(Date.UTC(2030, 0, 1, 0, minute)));
  try {
    at(0);
    await fail("supervisor", null, "BEFORE");
    at(1);
    for (const id of [orchestrated, plain]) await appendWaveEvent(id, { kind: "start", base: "abc" });
    at(2);
    await fail("coder", store, "CODER-A");
    await fail("orchestrator", store, "ORCH");
    await fail("coder", store, "CODER-B");
    await fail("supervisor", null, "INSIDE");
    at(3);
    for (const id of [orchestrated, plain]) await appendWaveEvent(id, { kind: "stage", stage: "merged", reason: null });
  } finally {
    setSystemTime();
  }
  type Summary = { role: string; count: number; failures: { error: string }[] }[];
  const { toolFailures } = (await callAction("plans.report", { plan: store })) as { toolFailures: Summary };
  expect(toolFailures.map(({ role, count }) => [role, count])).toEqual([["coder", 2], ["orchestrator", 1], ["supervisor", 1]]);
  expect(toolFailures.flatMap((entry) => entry.failures.map((failure) => failure.error.split("\n")[0]))).toEqual(["CODER-A", "CODER-B", "ORCH", "INSIDE"]);

  await writePlanReport(store);
  const document = readFileSync(join(memoryStoreRoot(), store, "run", "report.md"), "utf8");
  for (const error of ["CODER-A", "CODER-B", "ORCH", "INSIDE"]) expect(document).toContain(error);
  expect(document).not.toContain("BEFORE");
});
