import { describe, expect, test } from "bun:test";
import { byType, cost, perTask, sessionUsage, sumKnown, taskCount, unknownRuns, type PlanTasks } from "./metrics.ts";
import type { AgentRun } from "../answers.ts";
import { NO_USAGE } from "../base/util.ts";

const rawUsage = { input: 10, output: 2, cacheRead: 30, cacheWrite: 4, cost: { total: 0.5 } };
const callUsage = { input: 10, output: 2, cacheRead: 30, cacheWrite: 4, cost: 0.5 };

describe("sessionUsage", () => {
  test.each([
    ["an assistant message counts", [{ type: "message", message: { role: "assistant", content: [], usage: rawUsage } }], callUsage],
    ["a cache_warm usage entry counts", [{ type: "usage", kind: "cache_warm", provider: "p", model: "m", usage: rawUsage }], callUsage],
    ["a review handed to the session is no call of its own", [{ type: "custom", customType: "factory-review", data: { round: 1, wallMs: 5, usage: callUsage } }], NO_USAGE],
    ["a user message is no call", [{ type: "message", message: { role: "user", content: [], usage: rawUsage } }], NO_USAGE],
    ["an empty session has zero usage", [], NO_USAGE],
    [
      "calls add up",
      [
        { type: "message", message: { role: "assistant", content: [], usage: rawUsage } },
        { type: "usage", kind: "cache_warm", usage: rawUsage },
      ],
      { input: 20, output: 4, cacheRead: 60, cacheWrite: 8, cost: 1 },
    ],
  ])("%s", (_case, entries, expected) => {
    expect(sessionUsage(entries)).toEqual(expected);
  });
});

const usage = (cost: number) => ({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost });
const run = (id: string, type: AgentRun["type"], cost: number | null, time: number | null): AgentRun => ({
  id,
  type,
  origin: "session",
  plan: null,
  wave: "w1",
  task: null,
  started: "2025-01-02T10:00:00.000Z",
  time,
  usage: cost === null ? null : usage(cost),
  firstTurn: null,
  active: false,
});

describe("runs", () => {
  test.each([
    ["cost sums the known costs", [run("coder:a", "coder", 1, 10), run("scout:b", "scout", 0.5, 5)], 1.5, []],
    ["an unknown run is listed, never summed as 0", [run("coder:a", "coder", 1, 10), run("coder:b", "coder", null, null)], 1, ["coder:b"]],
    ["every run unknown: null", [run("coder:a", "coder", null, null)], null, ["coder:a"]],
  ])("%s", (_case, runs, expected, unknownIds) => {
    expect(cost(runs)).toBe(expected);
    expect(unknownRuns(runs).map((unknown) => unknown.id)).toEqual(unknownIds);
    const typeCosts = Object.values(byType(runs)).map((total) => total!.cost);
    expect(sumKnown(typeCosts)).toBe(expected);
  });

  test("byType counts each type and sums its known times", () => {
    const runs = [run("coder:a", "coder", 1, 10), run("coder:b", "coder", null, null), run("scout:c", "scout", 0.5, 5)];
    expect(byType(runs)).toEqual({ coder: { count: 2, cost: 1, time: 10 }, scout: { count: 1, cost: 0.5, time: 5 } });
  });

  test("taskCount leaves cancelled tasks out of total", () => {
    const states = ["done", "cancelled", "running", "pending", "done"] as const;
    expect(taskCount(states.map((state) => ({ state })))).toEqual({ done: 2, total: 4 });
  });
});

describe("perTask", () => {
  // Plan k: k done tasks of $1 and 2 min each; the plan costs $3k and lasts 10 min.
  const plan = (k: number, over: Partial<PlanTasks> = {}): PlanTasks => ({ done: { count: k, cost: k, time: k * 120_000 }, cost: 3 * k, time: 600_000, ...over });

  test.each([
    ["the newest n plans over their done tasks", [plan(1), plan(3), plan(100)], { kind: "plans", n: 2 } as const, { plans: 2, tasks: 4, cost: 1, allInCost: 3, time: 120_000, throughput: 300_000 }],
    ["every plan given", [plan(1), plan(3)], { kind: "all" } as const, { plans: 2, tasks: 4, cost: 1, allInCost: 3, time: 120_000, throughput: 300_000 }],
    ["no done task: null", [plan(0)], { kind: "all" } as const, { plans: 1, tasks: 0, cost: null, allInCost: null, time: null, throughput: null }],
    ["an unknown member makes its figure null, never a mean over fewer tasks", [plan(1), plan(3, { done: { count: 3, cost: null, time: 360_000 } })], { kind: "all" } as const, { plans: 2, tasks: 4, cost: null, allInCost: 3, time: 120_000, throughput: 300_000 }],
  ])("%s", (_case, plans, window, expected) => {
    expect(perTask(plans, window)).toEqual({ window, ...expected });
  });
});
