import { describe, expect, test } from "bun:test";
import { coldResumes, type SessionRole } from "./cold-resumes.ts";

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
    expect(coldResumes(entries, "coder").map((resume) => resume.entry)).toEqual(cold);
  });

  test("an orchestrator idle 10 minutes that lost its cache is a cold resume", () => {
    const entries = [header, request("a1", 1, { cacheWrite: 1000 }), user("u2", 10), request("a2", 11, { cacheWrite: 1000 })];
    expect(coldResumes(entries, "orchestrator").map((resume) => resume.entry)).toEqual(["a2"]);
  });

  test("computes the numbers of a cold resume", () => {
    const entries = [header, request("a1", 1, { cacheRead: 400, cacheWrite: 600 }), user("u2", 10), request("a2", 11, { input: 50, cacheRead: 200, cacheWrite: 900 })];
    const [resume] = coldResumes(entries, "coder");
    const uncachedRate = (50 * 3e-6 + 900 * 3.75e-6) / 950;
    expect(resume).toMatchObject({ at: time(11), model: "p/m", idleMs: 9 * MINUTE, cachedBefore: 1000, rewritten: 900 });
    expect(resume!.cost).toBeCloseTo(50 * 3e-6 + 200 * 0.3e-6 + 900 * 3.75e-6, 12);
    expect(resume!.extraCost).toBeCloseTo(800 * (uncachedRate - 0.3e-6), 12);
  });

  const causes: [string, SessionRole, Record<string, unknown>[], string][] = [
    ["tool_wait", "coder", [toolResult("t", 10)], "tool_wait"],
    ["factory-state retry", "coder", [{ type: "custom", customType: "factory-state", id: "f", timestamp: time(9), data: { reason: "retry" } }, user("u2", 10)], "retry"],
    ["orchestrator question", "orchestrator", [user("u2", 70, "The coder of task t1 (abc) of wave w/1 asks, and waits for your answer:\n\nWhy?\n\nAnswer from the code.")], "question"],
    ["wave reviewer", "reviewer", [user("u2", 10)], "next_review"],
  ];
  test.each(causes)("cause %s", (_name, role, between, cause) => {
    const entries = [header, request("a1", 1, { cacheWrite: 1000 }), ...between, request("a2", 71, { cacheWrite: 1000 })];
    expect(coldResumes(entries, role).map((resume) => resume.cause)).toEqual([cause]);
  });
});
