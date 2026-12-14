/** The wave as clients see it: lookWave (`wave-views.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "../core.ts";
import { caseTests, fakeRecord, makeRepo, taskId, TASK_AGENTS, TASK_ENTRY, useCoreFixture, waveId, writeSession } from "../task/core-test-kit.ts";
import { orchestratorHome } from "./orchestrator.ts";
import { lookWave } from "./wave-views.ts";
import { sessionAgents } from "../views/tree-input.ts";
import { recordScoutState, scoutDir, writeScoutDeclaration } from "../agents/scouts.ts";
import type { AgentCaller } from "../agents/agent-runs.ts";
import { saveSettings } from "../base/settings.ts";
import { writeTask } from "../task/tasks.ts";
import { waveReviewsDir, appendWaveEvent, createWave } from "./wave-store.ts";
import { seedAgentRecord, seedOrchestratorRecord, writeScoutSession } from "./wave-test-kit.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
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
    const review = { round: 1, at: at(3), sessionId: id, agent: { tier: "small" as const, model: "test/reviewer", thinking: null }, verdict: "approved" as const, status: "ok", findings: [], usage: usage(100, 0, 2), wallMs: 1000 };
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
    await seedOrchestratorRecord(id);
    await seedAgentRecord(`reviewer:${id}`, "reviewer", { kind: "wave", id }, { dir: waveReviewsDir(id), id });
    const scout = async (caller: AgentCaller, createdAt: string, cost: number) => {
      const scoutId = crypto.randomUUID();
      const dir = scoutDir(caller, scoutId);
      await writeScoutDeclaration(dir, { id: scoutId, caller, repo, cwd: repo, concern: "c", questions: [], mapStore: "map", plan: null, writes: ["map/a/b"], length: "normal", commit: "c", agent: { tier: "small", model: "test/scout", thinking: null }, createdAt });
      await writeScoutSession(dir, caller, usage(1, 0, cost));
      await recordScoutState(dir, "done");
    };
    await scout({ kind: "wave", id }, at(4), 0.1);
    await scout({ kind: "task", id: record.id }, at(5), 0.25);

    const building = await lookWave(id);
    expect(building.agents.map((agent) => [agent.type, agent.tag, agent.agent?.tier ?? null, agent.usage?.cost, agent.active])).toEqual([
      ["orchestrator", "plan/w3", null, 0.5, false],
      ["coder", "plan/w3", TASK_AGENTS.coder.tier, 1, false],
      ["reviewer", "plan/w3", "small", 2, false],
      ["scout", "plan/w3", "small", 0.1, false],
      ["scout", "plan/w3", "small", 0.25, false],
    ]);
    expect(building.agents.map((agent) => [agent.type, agent.sessionIds])).toEqual([
      ["orchestrator", [orchestrator.sessionId]],
      ["coder", [record.sessionId]],
      ["reviewer", [id]],
      ["scout", ["scout"]],
      ["scout", ["scout"]],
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

  test("lookWave(id).agents and sessionAgents(origin) answer each agent's recorded launch, never the tier the current settings name", async () => {
    const repo = makeRepo();
    await saveSettings(repo, { roles: { coder: ["small", "big"], orchestrator: "huge", reviewer: "big", scout: "small" } });
    const id = waveId(7, 4);
    const at = (second: number) => `2026-01-01T00:00:0${second}.000Z`;
    const assistant = (timestamp: string) => ({ type: "message", timestamp, message: { role: "assistant", content: [{ type: "text", text: "ok" }], usage: { input: 1, output: 1, cost: { total: 0.1 } } } });
    await createWave({ id, repo, tag: "plan/w4", plan: "plan-store", goal: "GOAL", title: "feat: w", request: "r", branch: "main-plan-w4", target: "main", base: "abc", origin: null, createdAt: at(0), overrides: {} });
    const orchestratorLaunch = { tier: "big" as const, model: "x/o", thinking: "low" as const };
    await appendWaveEvent(id, { kind: "orchestrator_launch", agent: orchestratorLaunch });
    const orchestrator = orchestratorHome(id);
    mkdirSync(orchestrator.dir, { recursive: true });
    const orchestratorTurn = [{ type: "message", timestamp: at(1), message: { role: "user", content: [{ type: "text", text: "A wave needs orchestrating" }] } }, assistant(at(1))];
    writeFileSync(join(orchestrator.dir, `0_${orchestrator.sessionId}.jsonl`), orchestratorTurn.map((entry) => JSON.stringify(entry)).join("\n"));
    const record = { ...fakeRecord(taskId(1), repo), wave: id, createdAt: at(2) };
    await writeTask(record);
    await appendWaveEvent(id, { kind: "tasks", tasks: [{ key: "t", title: record.title, request: "r", after: [], id: record.id }] });
    await appendWaveEvent(id, { kind: "task", key: "t", taskId: record.id, sessionId: record.sessionId });
    const reviewerLaunch = { tier: "small" as const, model: "x/r", thinking: null };
    const review = { round: 1, at: at(3), sessionId: id, agent: reviewerLaunch, verdict: "approved" as const, status: "ok", findings: [], usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0.1 }, wallMs: 1000 };
    await appendWaveEvent(id, { kind: "task_review", ...review, key: "t", taskId: record.id, tree: "tree", base: "abc", change: "change", contracts: null });
    mkdirSync(waveReviewsDir(id), { recursive: true });
    writeFileSync(join(waveReviewsDir(id), `0_${id}.jsonl`), `${JSON.stringify(assistant(at(3)))}\n`);
    await seedOrchestratorRecord(id);
    await seedAgentRecord(`reviewer:${id}`, "reviewer", { kind: "wave", id }, { dir: waveReviewsDir(id), id });
    const coderLaunch = { tier: "small" as const, model: "x/c", thinking: "high" as const };
    writeSession(record, [{ ...TASK_ENTRY, data: { ...TASK_ENTRY.data, agents: { ...TASK_AGENTS, coder: coderLaunch } } }, assistant(at(2))]);
    const scoutLaunch = { tier: "mini" as const, model: "x/s", thinking: null };
    const scoutId = crypto.randomUUID();
    await writeScoutDeclaration(scoutDir({ kind: "wave", id }, scoutId), { id: scoutId, caller: { kind: "wave", id }, repo, cwd: repo, concern: "c", questions: [], mapStore: "map", plan: null, writes: ["map/a/b"], length: "normal", commit: "c", agent: scoutLaunch, createdAt: at(4) });
    const sessionTask = { ...fakeRecord(taskId(2), repo), origin: "session-launch", createdAt: at(5) };
    await writeTask(sessionTask);
    const fastCoder = { tier: "small" as const, model: "x/f", thinking: null };
    const fastSettings = { ...TASK_ENTRY.data.settings, lane: "fast" };
    writeSession(sessionTask, [{ ...TASK_ENTRY, data: { ...TASK_ENTRY.data, settings: fastSettings, agents: { ...TASK_AGENTS, coder: fastCoder } } }]);

    const { agents } = await lookWave(id);
    const agentOf = (type: string) => agents.find((agent) => agent.type === type)?.agent;
    expect([agentOf("orchestrator"), agentOf("reviewer"), agentOf("coder"), agentOf("scout")]).toEqual([orchestratorLaunch, reviewerLaunch, coderLaunch, scoutLaunch]);
    const sessionRows = await sessionAgents("session-launch");
    expect(sessionRows.map((row) => [row.type, row.agent])).toEqual([["coder", fastCoder]]);
  });
});
