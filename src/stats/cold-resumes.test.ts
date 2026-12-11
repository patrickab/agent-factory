import { describe, expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentRole } from "../agents/agent-roles.ts";
import { recordAgentLaunch, type AgentCaller } from "../agents/agent-runs.ts";
import { coldResumes, readColdResumes, recordColdResumes } from "./cold-resumes.ts";
import { caseDir, useCoreFixture } from "../task/core-test-kit.ts";
import type { OrchestratorTurn, WaveEvent, WaveFile } from "../wave/wave-record.ts";

useCoreFixture();

const MINUTE = 60_000;
const T0 = Date.parse("2025-01-01T00:00:00Z");
const time = (minutes: number) => new Date(T0 + minutes * MINUTE).toISOString();

type Tokens = { input?: number; cacheRead?: number; cacheWrite?: number; model?: string; cached?: boolean };

/** An assistant request; input costs 3e-6/token, cache write 3.75e-6, cache read 0.3e-6. */
function request(id: string, minutes: number, { input = 100, cacheRead = 0, cacheWrite = 0, model = "m", cached = true }: Tokens = {}) {
  const usage = cached
    ? { input, output: 10, cacheRead, cacheWrite, cost: { input: input * 3e-6, cacheRead: cacheRead * 0.3e-6, cacheWrite: cacheWrite * 3.75e-6, total: input * 3e-6 + cacheRead * 0.3e-6 + cacheWrite * 3.75e-6 } }
    : { input, output: 10, cost: { input: input * 3e-6, total: input * 3e-6 } };
  return { type: "message", id, timestamp: time(minutes), message: { role: "assistant", provider: "p", model, usage } };
}
const user = (id: string, minutes: number, text = "go") => ({ type: "message", id, timestamp: time(minutes), message: { role: "user", content: text } });
const toolResult = (id: string, minutes: number) => ({ type: "message", id, timestamp: time(minutes), message: { role: "toolResult", content: "ok" } });
const header = { type: "session", id: "s1", timestamp: time(0) };

describe("coldResumes", () => {
  const warm = request("a1", 1, { cacheWrite: 1000 });
  const cases: [string, Record<string, unknown>[], string[]][] = [
    ["first request after a long gap", [header, user("u1", 20), request("a1", 21, { cacheWrite: 1000 })], []],
    ["long gap, cache fell", [header, warm, user("u2", 10), request("a2", 11, { cacheWrite: 1000 })], ["a2"]],
    ["long gap, cache held", [header, warm, user("u2", 10), request("a2", 11, { cacheRead: 1000 })], []],
    ["short gap, cache fell", [header, warm, user("u2", 3), request("a2", 4, { cacheWrite: 1000 })], []],
    ["provider without cache fields", [header, request("a1", 1, { cached: false }), user("u2", 10), request("a2", 11, { cached: false })], []],
    ["cache_warm inside the gap", [header, warm, { type: "usage", id: "w", kind: "cache_warm", timestamp: time(5), provider: "p", model: "m", usage: { cacheRead: 1000 } }, user("u2", 9), request("a2", 9.5, { cacheWrite: 1000 })], []],
    ["different model", [header, warm, user("u2", 10), request("a2", 11, { cacheWrite: 1000, model: "other" })], []],
    ["compaction between", [header, warm, { type: "compaction", id: "c", timestamp: time(8) }, user("u2", 10), request("a2", 11, { cacheWrite: 1000 })], []],
  ];
  test.each(cases)("%s", (_name, entries, cold) => {
    expect(coldResumes(entries, "coder", []).map((resume) => resume.entry)).toEqual(cold);
  });

  test("an orchestrator idle 10 minutes that lost its cache is a cold resume", () => {
    const entries = [header, request("a1", 1, { cacheWrite: 1000 }), user("u2", 10), request("a2", 11, { cacheWrite: 1000 })];
    expect(coldResumes(entries, "orchestrator", []).map((resume) => resume.entry)).toEqual(["a2"]);
  });

  test("computes the numbers of a cold resume", () => {
    const entries = [header, request("a1", 1, { cacheRead: 400, cacheWrite: 600 }), user("u2", 10), request("a2", 11, { input: 50, cacheRead: 200, cacheWrite: 900 })];
    const [resume] = coldResumes(entries, "coder", []);
    const uncachedRate = (50 * 3e-6 + 900 * 3.75e-6) / 950;
    expect(resume).toMatchObject({ at: time(11), model: "p/m", idleMs: 9 * MINUTE, cachedBefore: 1000, rewritten: 900 });
    expect(resume!.cost).toBeCloseTo(50 * 3e-6 + 200 * 0.3e-6 + 900 * 3.75e-6, 12);
    expect(resume!.extraCost).toBeCloseTo(800 * (uncachedRate - 0.3e-6), 12);
  });

  const causes: [string, AgentRole, Record<string, unknown>[], string][] = [
    ["tool_wait", "coder", [toolResult("t", 10)], "tool_wait"],
    ["factory-state retry", "coder", [{ type: "custom", customType: "factory-state", id: "f", timestamp: time(9), data: { reason: "retry" } }, user("u2", 10)], "retry"],
    ["wave reviewer", "reviewer", [user("u2", 10)], "next_review"],
  ];
  test.each(causes)("cause %s", (_name, role, between, cause) => {
    const entries = [header, request("a1", 1, { cacheWrite: 1000 }), ...between, request("a2", 71, { cacheWrite: 1000 })];
    expect(coldResumes(entries, role, []).map((resume) => resume.cause)).toEqual([cause]);
  });

  /** An orchestrator launch at `minutes`, recording `turn` (absent: a launch before turns were recorded). */
  const launchAt = (minutes: number, turn?: OrchestratorTurn): WaveEvent => ({ at: time(minutes), kind: "orchestrator_launch", agent: { tier: "big", model: "p/m", thinking: "medium" }, ...(turn === undefined ? {} : { turn }) });
  const question = { task: "t1", question: "Why?" };
  const orchestratorCauses: [string, WaveEvent[], string][] = [
    ["question", [launchAt(0, "orchestrating"), launchAt(69, question)], "question"],
    ["relay", [launchAt(69, "relaying")], "relay"],
    ["ruling", [launchAt(69, "ruling")], "ruling"],
    ["the launch the request falls under, not a later one", [launchAt(69, "orchestrating"), launchAt(80, question)], "orchestrating"],
    ["a launch without a turn", [launchAt(0, "relaying"), launchAt(69)], "other"],
    ["no launch", [], "other"],
  ];
  test.each(orchestratorCauses)("orchestrator cause: %s", (_name, launches, cause) => {
    const entries = [header, request("a1", 1, { cacheWrite: 1000 }), user("u2", 70), request("a2", 71, { cacheWrite: 1000 })];
    expect(coldResumes(entries, "orchestrator", launches).map((resume) => resume.cause)).toEqual([cause]);
  });
});

test("recordColdResumes records the cold resumes of every session the plan's agent records name, each with its record's role", async () => {
  const store = "repo/plan";
  const wave = { kind: "wave", id: "wave-1" } as const;
  const task = { kind: "task", id: "task-1" } as const;
  const planWave = { events: [], fold: { id: "wave-1", tag: "plan/w1", tasks: [{ id: "task-1", key: "t1", started: true }] } } as unknown as WaveFile;
  const coldSession = (sessionId: string) => [{ ...header, id: sessionId }, request("a1", 1, { cacheWrite: 1000 }), user("u2", 10), request("a2", 11, { cacheWrite: 1000 })];
  const launch = async (handle: string, role: AgentRole, caller: AgentCaller, sessionId: string) => {
    const session = { dir: join(caseDir, "sessions", sessionId), id: sessionId };
    await mkdir(session.dir, { recursive: true });
    await writeFile(join(session.dir, `0_${sessionId}.jsonl`), coldSession(sessionId).map((entry) => JSON.stringify(entry)).join("\n"));
    await recordAgentLaunch({ handle, role, caller, session, at: time(0) });
  };
  await launch(`architect:${store}`, "architect", { kind: "plan", id: store }, "architect");
  await launch("scout:plan-scout", "scout", { kind: "plan", id: store }, "plan-scout");
  await launch("orchestrator:wave-1", "orchestrator", wave, "orchestrator");
  await launch("reviewer:wave-1", "reviewer", wave, "reviewer");
  await launch("coder:task-1", "coder", task, "coder");
  await launch("scout:task-scout", "scout", task, "task-scout");

  await recordColdResumes(store, [planWave]);

  const recorded = (await readColdResumes(store)).map(({ sessionId, role, wave, task }) => ({ sessionId, role, wave, task }));
  expect(recorded).toEqual(
    expect.arrayContaining([
      { sessionId: "architect", role: "architect", wave: "", task: "" },
      { sessionId: "plan-scout", role: "scout", wave: "", task: "" },
      { sessionId: "orchestrator", role: "orchestrator", wave: "plan/w1", task: "" },
      { sessionId: "reviewer", role: "reviewer", wave: "plan/w1", task: "" },
      { sessionId: "coder", role: "coder", wave: "plan/w1", task: "t1" },
      { sessionId: "task-scout", role: "scout", wave: "plan/w1", task: "t1" },
    ]),
  );
  expect(recorded).toHaveLength(6);
});
