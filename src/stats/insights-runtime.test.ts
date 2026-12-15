import { describe, expect, test } from "bun:test";
import { RUNTIME_PARTS, type RuntimeBreakdown, type RuntimePart } from "../answers.ts";
import type { GateFact, LaunchFact, RunFacts, RuntimeSpan, SpanKind } from "../base/run-facts.ts";
import type { InsightWave } from "./insights.ts";
import { runtimeOf } from "./insights-runtime.ts";

const START_MS = Date.parse("2025-01-01T10:00:00.000Z");
const SECOND_MS = 1000;

/** ISO time `seconds` after the fixture's start. */
function at(seconds: number): string {
  return new Date(START_MS + seconds * SECOND_MS).toISOString();
}

function wave(id: string, plan: string, began: number, ended: number | null): InsightWave {
  const table = { wave: id, tag: `tag/${id}`, plan, at: at(0), rows: [], byRole: {}, flow: { coders: null, longestChain: null, idleMs: 0 }, estimated: "note" };
  return { id, tag: `tag/${id}`, plan, began: at(began), ended: ended === null ? null : at(ended), table, runs: [], tasks: [], titles: {}, specifications: [] };
}

function span(waveId: string, kind: SpanKind, from: number, to: number): RuntimeSpan {
  return { wave: waveId, kind, agent: kind === "landing" ? null : "agent:1", startedAt: at(from), endedAt: at(to) };
}

function gate(kind: GateFact["kind"], waveId: string | null, plan: string | null, [queued, started, ended]: [number, number, number], steps: [string, number][]): GateFact {
  return {
    kind, wave: waveId, plan, task: null, queuedAt: at(queued), startedAt: at(started), endedAt: at(ended),
    steps: steps.map(([name, seconds]) => ({ name, durationMs: seconds * SECOND_MS, exit: 0 })), passed: true, tests: null, flaky: [],
  };
}

function launch(waveId: string, role: LaunchFact["role"], seconds: number): LaunchFact {
  const chars = { systemPrompt: 0, brief: 0, map: 0, contracts: 0, other: 0 };
  return { at: at(seconds), agent: `${role}:1`, role, wave: waveId, plan: "p1", model: null, provider: null, chars, session: "s", tier: null, thinking: null, release: null, parts: [], prices: null };
}

// Wave a (0..100 s): orchestrator 0..30, its first coder launch at 20, coder 25..60, a task gate queued 55 run 65..75,
// a review wait under gates and one under the coder, an answer wait alone 75..80, a slot wait 78..85 (alone from 80),
// a landing 88..95 with a landing gate run 92..98, a slot wait before the wave began.
// Wave b is uncovered. Wave c is live (200 s to the answer's 260 s): one agent span with no worker launch, an answer wait past `at`.
const WAVES = [wave("a", "p1", 0, 100), wave("b", "p1", 100, 150), wave("c", "p2", 200, null)];
const FACTS: RunFacts = {
  coveredWaves: ["a", "c"],
  launches: [launch("a", "orchestrator", 0), launch("a", "coder", 20)],
  spans: [
    span("a", "agent", 0, 30), span("a", "agent", 25, 60), span("a", "review_wait", 62, 70), span("a", "review_wait", 50, 58),
    span("a", "answer_wait", 75, 80), span("a", "slot_wait", 78, 85), span("a", "landing", 88, 95), span("a", "slot_wait", -10, 0),
    span("b", "agent", 100, 150),
    span("c", "agent", 210, 250), span("c", "answer_wait", 250, 270),
  ],
  gates: [
    gate("task", "a", "p1", [55, 65, 75], [["lint", 4], ["test", 6]]),
    gate("landing", "a", "p1", [90, 92, 98], [["test", 5]]),
    gate("task", "b", "p1", [100, 110, 120], [["test", 10]]),
    gate("plan", null, "p1", [300, 301, 303], [["build", 2]]),
    gate("plan", null, "other", [300, 301, 303], [["build", 2]]),
  ],
  providerEvents: [], specInputs: [], merges: [], waves: [], contextChanges: [],
};
const AT = at(260);

/** Seconds per part, every part listed. */
function seconds(parts: Partial<Record<RuntimePart, number>>): Record<RuntimePart, number> {
  return Object.fromEntries(RUNTIME_PARTS.map((part) => [part, parts[part] ?? 0])) as Record<RuntimePart, number>;
}

function partSeconds(breakdown: RuntimeBreakdown): Record<RuntimePart, number> {
  return Object.fromEntries(RUNTIME_PARTS.map((part) => [part, breakdown.parts[part].ms / SECOND_MS])) as Record<RuntimePart, number>;
}

function partsSumMs(breakdown: RuntimeBreakdown): number {
  return RUNTIME_PARTS.reduce((sum, part) => sum + breakdown.parts[part].ms, 0);
}

describe("runtimeOf", () => {
  const runtime = runtimeOf(WAVES, FACTS, AT, "all");
  const [waveA, waveB, waveC] = runtime.waves.map((entry) => entry.breakdown);

  test("each wave's parts follow the precedence and sum to its wall time", () => {
    const cases: [RuntimeBreakdown | null | undefined, number, Record<RuntimePart, number>][] = [
      [waveA, 100, seconds({ orchestrating: 20, agents: 40, gateQueue: 5, gateRun: 13, answerWait: 5, slotWait: 5, landing: 7, unaccounted: 5 })],
      [waveC, 60, seconds({ orchestrating: 40, answerWait: 10, unaccounted: 10 })],
    ];
    for (const [breakdown, wallSeconds, expected] of cases) {
      expect(breakdown?.wallMs).toBe(wallSeconds * SECOND_MS);
      expect(partSeconds(breakdown!)).toEqual(expected);
      expect(partsSumMs(breakdown!)).toBe(breakdown!.wallMs);
    }
    expect(waveA?.parts.agents.share).toBe(0.4);
    expect(waveB).toBeNull();
  });

  test("gate times sum by kind and steps by name, most ms first", () => {
    expect(waveA?.gates).toEqual({ task: { runs: 1, queueMs: 10_000, runMs: 10_000 }, landing: { runs: 1, queueMs: 2000, runMs: 6000 } });
    expect(waveA?.steps).toEqual([{ name: "test", runs: 2, ms: 11_000 }, { name: "lint", runs: 1, ms: 4000 }]);
  });

  test("total sums the covered waves and adds their plans' gates in scope all only", () => {
    const total = runtime.total!;
    expect(total.wallMs).toBe(160 * SECOND_MS);
    expect(partSeconds(total)).toEqual(seconds({ orchestrating: 60, agents: 40, gateQueue: 5, gateRun: 13, answerWait: 15, slotWait: 5, landing: 7, unaccounted: 15 }));
    expect(total.parts.orchestrating.share).toBe(60 / 160);
    expect(total.gates).toEqual({ task: { runs: 1, queueMs: 10_000, runMs: 10_000 }, landing: { runs: 1, queueMs: 2000, runMs: 6000 }, plan: { runs: 1, queueMs: 1000, runMs: 2000 } });
    expect(total.steps.map((step) => step.name)).toEqual(["test", "lint", "build"]);

    const waveScope = runtimeOf([WAVES[0]!], FACTS, AT, "wave");
    expect(waveScope.total?.gates.plan).toBeUndefined();
    expect(runtimeOf([WAVES[1]!], FACTS, AT, "all").total).toBeNull();
  });
});
