/** `plans.report` and the plan's document `run/report.md` (`plan-report.ts`), over the fixture of `core-test-kit.ts`. */
import { expect, setSystemTime } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { callAction } from "../core.ts";
import { approvedPlanStore, caseDir, caseTests, fakeRecord, makeRepo, TASK_AGENTS, TASK_ENTRY, useCoreFixture, writeSession } from "../task/core-test-kit.ts";
import { cardText } from "../views/cards.ts";
import { decisionsFactText } from "../wave/contracts.ts";
import { waveContractName, writePlanContract } from "../wave/contracts.ts";
import { planCard, writePlanReport } from "./plan-report.ts";
import { appendPoints } from "../plan/plan-points.ts";
import { storeFeedback, storePlanRecord } from "../plan/feedback.ts";
import { appendPlanEvent } from "../plan/plan-state.ts";
import type { AgentLaunch } from "../answers.ts";
import { orchestratorHome } from "../wave/orchestrator.ts";
import { seedOrchestratorRecord } from "../wave/wave-test-kit.ts";
import { memoryStoreRoot } from "../base/store.ts";
import { writeTask } from "../task/tasks.ts";
import { recordToolFailures } from "./tool-failures.ts";
import { readMapReport, recordMapUse, type MapReport, type MapUse } from "./map-use.ts";
import { appendWaveEvent, createWave } from "../wave/wave-store.ts";
import { appendArchitectEvent } from "../plan/architect.ts";
import { scoutDir, writeScoutDeclaration } from "../agents/scouts.ts";

useCoreFixture();

const test = caseTests();
const ORCHESTRATOR_OUTPUT = 4321;
const ORCHESTRATOR_COST = 0.75;

/** A plan with an orchestrated wave (level low, one pending task, one orchestrator turn) and a wave without a goal. */
async function planWithTwoWaves(): Promise<{ repo: string; store: string; orchestrated: string; plain: string; lone: string }> {
  mkdirSync(join(caseDir, "stores"));
  Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores") });
  const repo = makeRepo();
  await callAction("repos.add", {}, { cwd: repo });
  const { plan: store } = (await approvedPlanStore(repo)).plan;
  const declare = async (n: number, extra: Record<string, unknown>) => {
    const id = crypto.randomUUID();
    await createWave({ id, repo, tag: `plan/w${n}`, plan: store, title: "feat: w", request: "r", branch: `main-plan-w${n}`, target: "main", base: "abc", origin: null, createdAt: new Date().toISOString(), overrides: {}, ...extra });
    return id;
  };
  const orchestrated = await declare(1, { goal: "GOAL", thinking: "low" });
  const plain = await declare(2, {});
  const lone = crypto.randomUUID();
  await appendWaveEvent(orchestrated, { kind: "tasks", tasks: [{ key: "lone", title: "feat: Lone", request: "r", after: [], id: lone }] });
  const timestamp = new Date().toISOString();
  const session = [
    { type: "message", timestamp, message: { role: "user", content: [{ type: "text", text: "orchestrate" }] } },
    { type: "message", timestamp, message: { role: "assistant", content: [{ type: "text", text: "done" }], usage: { input: 1, output: ORCHESTRATOR_OUTPUT, cost: { total: ORCHESTRATOR_COST } } } },
  ];
  const home = orchestratorHome(orchestrated);
  mkdirSync(home.dir, { recursive: true });
  writeFileSync(join(home.dir, `0_${home.sessionId}.jsonl`), session.map((entry) => JSON.stringify(entry)).join("\n"));
  await seedOrchestratorRecord(orchestrated);
  return { repo, store, orchestrated, plain, lone };
}

test("plans.report answers each wave's orchestrator output and cost, reviews and every task with its state", async () => {
  const { store, orchestrated, plain } = await planWithTwoWaves();
  type Wave = { id: string; orchestrator: { output: number | null; cost: number | null }; reviews: number; tasks: { key: string; state: string; questions: number }[] };
  const report = (await callAction("plans.report", { plan: store })) as { waves: Wave[] };
  const waveOf = (id: string) => report.waves.find((wave) => wave.id === id);
  expect(waveOf(orchestrated)).toMatchObject({ orchestrator: { output: ORCHESTRATOR_OUTPUT, cost: ORCHESTRATOR_COST }, reviews: 0, tasks: [{ key: "lone", state: "pending", questions: 0 }] });
  expect(waveOf(plain)).toMatchObject({ orchestrator: { output: null, cost: null } });
});

test("plans.report answers the distinct recorded launches of orchestrator, reviewer and architect, the scouts and the tasks' agents", async () => {
  const { store, orchestrated, lone } = await planWithTwoWaves();
  const launch = (tier: string, model: string, thinking: string | null) => ({ tier, model, thinking }) as AgentLaunch;
  const [huge, big] = [launch("huge", "m1", "high"), launch("big", "m2", "medium")];
  for (const agent of [huge, huge, big]) await appendWaveEvent(orchestrated, { kind: "orchestrator_launch", agent });
  const [firstReviewer, secondReviewer] = [launch("small", "r1", null), launch("big", "r2", null)];
  const review = (agent: AgentLaunch, round: number) => ({ round, sessionId: null, agent, verdict: "approved", status: "ok", findings: [], usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }, wallMs: 1 });
  const taskReview = { key: "lone", taskId: crypto.randomUUID(), tree: "t", base: "b", change: "c", contracts: null };
  await appendWaveEvent(orchestrated, { kind: "task_review", ...review(firstReviewer, 1), ...taskReview } as Parameters<typeof appendWaveEvent>[1]);
  await appendWaveEvent(orchestrated, { kind: "review", ...review(secondReviewer, 1) } as Parameters<typeof appendWaveEvent>[1]);
  const record = { ...fakeRecord(lone, makeRepo(true, "coded")), wave: orchestrated, plan: store };
  await writeTask(record);
  writeSession(record, [TASK_ENTRY]);
  await appendWaveEvent(orchestrated, { kind: "task", key: "lone", taskId: record.id, sessionId: record.sessionId });
  const scoutAgent = launch("mini", "m3", null);
  const scoutId = crypto.randomUUID();
  const caller = { kind: "wave" as const, id: orchestrated };
  await writeScoutDeclaration(scoutDir(caller, scoutId), { id: scoutId, caller, repo: caseDir, cwd: caseDir, concern: "CONCERN", questions: [], mapStore: "s", plan: store, writes: ["map/a/b"], length: "normal", commit: "abc", agent: scoutAgent, createdAt: new Date().toISOString() });
  for (const id of ["t1", "t2"]) await appendArchitectEvent(store, { kind: "launch", id, agent: huge });
  type Wave = { id: string; orchestrator: { launches: AgentLaunch[] }; reviewer: { launches: AgentLaunch[] }; scouts: unknown[]; tasks: { agents: unknown }[] };
  const report = (await callAction("plans.report", { plan: store })) as { waves: Wave[]; architect: { launches: AgentLaunch[] } };
  const wave = report.waves.find((candidate) => candidate.id === orchestrated)!;
  expect(wave.orchestrator.launches).toEqual([huge, big]);
  expect(wave.reviewer.launches).toEqual([firstReviewer, secondReviewer]);
  expect(wave.scouts).toEqual([{ id: scoutId, concern: "CONCERN", agent: scoutAgent }]);
  expect(wave.tasks[0]!.agents).toEqual(TASK_AGENTS);
  expect(report.architect.launches).toEqual([huge]);
  expect(report.waves.some((candidate) => "thinking" in candidate)).toBe(false);
});

test("plans.report answers per role the cache share of the first assistant message of each session", async () => {
  const { store, orchestrated, lone } = await planWithTwoWaves();
  const assistant = (usage: object) => ({ type: "message", timestamp: new Date().toISOString(), message: { role: "assistant", content: [{ type: "text", text: "done" }], usage: { output: 1, cost: { total: 0 }, ...usage } } });
  const home = orchestratorHome(orchestrated);
  const orchestratorSession = [assistant({ input: 10, cacheRead: 30, cacheWrite: 10 }), assistant({ input: 90, cacheRead: 0, cacheWrite: 10 })];
  writeFileSync(join(home.dir, `0_${home.sessionId}.jsonl`), orchestratorSession.map((entry) => JSON.stringify(entry)).join("\n"));
  const record = { ...fakeRecord(lone, makeRepo(true, "coded")), wave: orchestrated, plan: store };
  await writeTask(record);
  writeSession(record, [TASK_ENTRY, assistant({ input: 20, cacheRead: 60, cacheWrite: 20 })]);
  await appendWaveEvent(orchestrated, { kind: "task", key: "lone", taskId: record.id, sessionId: record.sessionId });
  const { cache } = (await callAction("plans.report", { plan: store })) as { cache: Record<string, number | null> };
  expect(cache).toEqual({ orchestrator: expect.closeTo(0.6), coder: expect.closeTo(0.6), reviewer: null, architect: null, scout: null });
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

test("plans.report and run/report.md carry the plan's stage from its plan log: open, landed with its commit, landing failed with its reason", async () => {
  const { store } = await planWithTwoWaves();
  const commit = "0123456789abcdef";
  const minorsWave = crypto.randomUUID();
  const cases: { event: Parameters<typeof appendPlanEvent>[1] | null; stage: string; text: string }[] = [
    { event: null, stage: "open", text: "stage: open" },
    { event: { kind: "landed", target: "main", commit }, stage: "landed", text: `stage: landed ${commit.slice(0, 8)} on main` },
    { event: { kind: "landing_failed", reason: "REASON" }, stage: "landing_failed", text: "stage: landing failed: REASON" },
  ];
  await appendPlanEvent(store, { kind: "minors_declared", wave: minorsWave });
  for (const { event, stage, text } of cases) {
    if (event !== null) await appendPlanEvent(store, event);
    const report = (await callAction("plans.report", { plan: store })) as { stage: string; minorsWaves: string[] };
    expect([report.stage, report.minorsWaves]).toEqual([stage, [minorsWave]]);
    await writePlanReport(store);
    const document = readFileSync(join(memoryStoreRoot(), store, "run", "report.md"), "utf8");
    expect(document).toContain(text);
    expect(document).toContain(minorsWave.slice(0, 8));
  }
});

test("plans.report and run/report.md answer the plan's map use: log counts, cited pages and orchestrator reads before its first task; no map without a map-use line", async () => {
  const { store, orchestrated } = await planWithTwoWaves();
  mkdirSync(join(memoryStoreRoot(), store), { recursive: true });
  expect("map" in ((await callAction("plans.report", { plan: store })) as object)).toBe(false);
  expect(await readMapReport(store)).toBeNull();

  const page = (kind: "delivered" | "read", directory: string, overview: "current" | "stale" | "none"): MapUse => ({ kind, role: "coder", session: "s", directory, overview });
  const write = (outcome: "confirm" | "replace" | "refused"): MapUse => ({ kind: "write", role: "coder", session: "s", author: "t", directory: "src", outcome });
  // The root's path plus `/` is in every decision naming a directory: it must never count as cited.
  const uses = [page("delivered", "", "current"), page("delivered", "src", "current"), page("delivered", "src/pi", "stale"), page("delivered", "scripts", "none"), page("read", "docs", "stale"), write("confirm"), write("replace"), write("replace"), write("refused")];
  await recordMapUse(store, uses);
  const decisionsFact = { op: "add", path: "decisions", description: "d", text: decisionsFactText([{ decision: "keep docs/ apart", reason: "why" }]) };
  await writePlanContract(store, waveContractName("plan/w1"), decisionsFact);
  const home = orchestratorHome(orchestrated);
  const read = (path: string) => ({ type: "toolCall", name: "read", arguments: { path } });
  const calls = [read(join(home.dir, "brief.md")), read("src/a.ts"), read("src/b.ts"), { type: "toolCall", name: "factory", arguments: { action: "waves.add", tasks: [{ key: "k", title: "t" }] } }, read("src/c.ts")];
  const timestamp = new Date().toISOString();
  const session = [
    { type: "message", timestamp, message: { role: "user", content: [{ type: "text", text: "orchestrate" }] } },
    { type: "message", timestamp, message: { role: "assistant", content: calls, usage: { input: 1, output: 1, cost: { total: 0 } } } },
  ];
  writeFileSync(join(home.dir, `0_${home.sessionId}.jsonl`), session.map((entry) => JSON.stringify(entry)).join("\n"));

  const { map } = (await callAction("plans.report", { plan: store })) as { map: unknown };
  expect(map).toEqual({ pagesDelivered: 3, pagesCurrent: 2, confirms: 1, replacements: 2, refusedWrites: 1, pagesCited: 1, orchestratorReadsBeforeFirstTask: [{ wave: "plan/w1", reads: 2 }] });
  await writePlanReport(store);
  expect(await readMapReport(store)).toEqual(map as MapReport);
  expect(readFileSync(join(memoryStoreRoot(), store, "run", "report.md"), "utf8")).toContain("## Map");
});

test("planCard builds the cards-plan shape: landing, a specification per specification of the plan with its tasks' commits and squashed landing, minors and non-empty summary sections, naming no wave", async () => {
  mkdirSync(join(caseDir, "stores"));
  Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores") });
  const repo = makeRepo();
  await callAction("repos.add", {}, { cwd: repo });
  const { plan: { plan: store }, specificationIds: [served] } = await approvedPlanStore(repo, [{ title: "feat: quiet landing", requirements: ["REQ"] }]);
  const declare = async (tag: string, createdAt: string) => {
    const id = crypto.randomUUID();
    await createWave({ id, repo, tag, plan: store, specifications: [served!], title: "feat: quiet notices", request: "r", branch: `main-${tag.replace("/", "-")}`, target: "main", base: "abc", origin: null, createdAt, overrides: {} });
    return id;
  };
  const merged = await declare("plan/merged", "2026-01-01T00:00:00.000Z");
  const cancelled = await declare("plan/cancelled", "2026-01-01T00:00:01.000Z");
  const head = () => execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  const mergedFrom = head();
  mkdirSync(join(repo, "scripts"));
  writeFileSync(join(repo, "scripts", "migrate-x.ts"), "\n");
  execFileSync("git", ["add", "-A"], { cwd: repo });
  execFileSync("git", ["commit", "--quiet", "-m", "chore: land the plan"], { cwd: repo });
  const landing = head();
  const record = { ...fakeRecord(crypto.randomUUID(), repo), wave: merged, plan: store };
  await writeTask(record);
  const taskCommit = "fedcba9876543210";
  writeSession(record, [TASK_ENTRY, { type: "custom", customType: "factory-merge", timestamp: "2026-01-01T00:00:01.000Z", data: { ok: true, commit: taskCommit, error: null, depsSynced: false } }]);
  const tasks = [
    { key: "notify", title: "feat(notify): one card", request: "r", after: [], id: record.id },
    { key: "later", title: "fix: never started", request: "r", after: [], id: crypto.randomUUID() },
  ];
  await appendWaveEvent(merged, { kind: "tasks", tasks });
  await appendWaveEvent(merged, { kind: "task", key: "notify", taskId: record.id, sessionId: record.sessionId });
  const closing = (value: string) => ({ kind: "orchestrated", summary: "s", goal: "g", deviations: [`DEVIATION-${value}`], owner_changes: [`OWNER-${value}`], breaking: [], follow_ups: [`FOLLOW-${value}`] }) as Parameters<typeof appendWaveEvent>[1];
  await appendWaveEvent(merged, closing("OLD"));
  await appendWaveEvent(merged, closing("NEW"));
  await appendWaveEvent(merged, { kind: "merge", from: mergedFrom, to: landing, ref: "refs/factory/x", commits: 2, subjects: ["feat(notify): one card"] } as Parameters<typeof appendWaveEvent>[1]);
  await appendWaveEvent(merged, { kind: "stage", stage: "merged", reason: null });
  await appendWaveEvent(cancelled, { kind: "stage", stage: "cancelled", reason: null });
  for (const what of ["slow", "slower"]) await storeFeedback(store, { kind: "runtime", what, cost: null, suggestion: null, task: null, wave: merged, role: "coder" });
  const brainstormPlan = (await storePlanRecord(store))!;
  await brainstormPlan.brainstorm.logs.decision.add({ title: "BRAINSTORM-DECISION", text: "why", from: [brainstormPlan.record.id] }, "orchestrator");
  const decisionsFact = (decisions: string[]) => ({ op: "add", path: "decisions", description: "d", text: decisionsFactText(decisions.map((decision) => ({ decision, reason: "why" }))) });
  const restated = Array.from({ length: 12 }, (_, index) => `MERGED-${index + 1}`);
  await writePlanContract(store, waveContractName("plan/merged"), decisionsFact(restated.slice(0, 3)));
  await writePlanContract(store, waveContractName("plan/merged"), decisionsFact(restated));
  await writePlanContract(store, waveContractName("plan/cancelled"), decisionsFact(["MERGED-2", "CANCELLED-A"]));
  const point = (id: string, kind: "risk" | "minor", state: "open" | "closed", file: string | null) => ({ id, kind, state, text: `text-${id}`, file, line: file === null ? null : 7, waveId: merged, wave: "plan/merged", task: null, why: null });
  await appendPoints(store, [point("p1", "risk", "open", "src/a.ts"), point("p2", "minor", "closed", null), point("p3", "minor", "open", null)]);

  await appendPlanEvent(store, { kind: "landed", target: "main", commit: landing });
  const built = await planCard(store);

  expect(built).toMatchObject({ kind: "plan", landing: { sha: landing.slice(0, 8), subject: "chore: land the plan", target: "main" }, minors: { fixed: 1, open: 1 } });
  expect(built.specifications).toEqual([
    {
      id: served,
      title: "feat: quiet landing",
      cost: 0,
      repo: basename(repo),
      tasks: [
        { key: "notify", title: "feat(notify): one card", state: "interrupted", commit: { sha: taskCommit.slice(0, 8), subject: "feat(notify): one card" } },
        { key: "later", title: "fix: never started", state: "pending" },
      ],
      landed: [{ sha: landing.slice(0, 8), subject: "feat: quiet notices" }],
    },
  ]);
  const decisions = built.summary!.find((section) => section.title === "decisions")!.items;
  expect(decisions.slice(0, 10)).toEqual(restated.slice(0, 10));
  expect(decisions).toHaveLength(11);
  expect(decisions[10]).toBe("3 more");
  expect(built.summary).toEqual([
    { title: "deviations", items: ["DEVIATION-NEW"] },
    { title: "owner changes", items: ["OWNER-NEW"] },
    { title: "migrations", items: ["run once at deploy: bun scripts/migrate-x.ts"] },
    { title: "follow-ups", items: ["FOLLOW-NEW"] },
    { title: "decisions", items: decisions },
    { title: "frictions", items: ["feedback: runtime 2"] },
    { title: "open points", items: ["risk: text-p1 (src/a.ts:7)", "minor: text-p3"] },
  ]);
  const text = cardText(built);
  for (const absent of ["plan/merged", "plan/cancelled", merged.slice(0, 8), cancelled.slice(0, 8), record.id.slice(0, 8)]) expect(text).not.toContain(absent);
});

test("planCard puts merged waves serving no specification into one specification and leaves out what a quiet plan has nothing for", async () => {
  const { repo, store, plain } = await planWithTwoWaves();
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  await appendWaveEvent(plain, { kind: "merge", from: head, to: head, subjects: [] } as Parameters<typeof appendWaveEvent>[1]);
  await expect(planCard(store)).rejects.toMatchObject({ code: "refused" });
  await appendPlanEvent(store, { kind: "landed", target: "main", commit: head });
  const built = await planCard(store);
  expect(built.specifications).toEqual([{ id: "other", title: "waves serving no specification", repo: basename(repo) }]);
  expect([built.minors, built.summary]).toEqual([undefined, undefined]);
});
