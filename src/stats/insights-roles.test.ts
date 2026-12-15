/** The per-role insights sections (`insights-roles.ts`) over two fixture waves: each figure hand-computed, unknown inputs null, orderings kept. */
import { describe, expect, test } from "bun:test";
import type { AgentType, ContextPartKind, SessionFigures, WaveTableRow } from "../answers.ts";
import type { LaunchFact, RunFacts } from "../base/run-facts.ts";
import { fiveNumbers } from "../agents/metrics.ts";
import type { InsightWave } from "./insights.ts";
import { contextOf, overheadOf, parallelismOf, toolInputOf, waitingOf } from "./insights-roles.ts";

const BEGAN = "2025-01-01T10:00:00.000Z";
const ENDED = "2025-01-01T11:00:00.000Z";
const AT = "2025-01-01T12:00:00.000Z";
const HOUR_MS = 3_600_000;

type Figures = { uncached?: number; cacheRead?: number; cacheWrite?: number; output?: number; tools?: Record<string, number>; waitingMs?: number };
type RowFixture = { role: AgentType; id: string; figures: Figures | null; wallMs: number | null; cost: number | null; firstTaskMs?: number };

function row({ role, id, figures, wallMs, cost, firstTaskMs }: RowFixture): WaveTableRow {
  const sessionFigures: SessionFigures | null =
    figures === null
      ? null
      : {
          output: { total: figures.output ?? 0, reasoning: 0, toolArguments: 0, text: 0 },
          input: { total: 0, uncached: figures.uncached ?? 0, cacheRead: figures.cacheRead ?? 0, cacheWrite: figures.cacheWrite ?? 0 },
          tools: Object.fromEntries(Object.entries(figures.tools ?? {}).map(([tool, inTokens]) => [tool, { calls: 1, outTokens: 0, inTokens }])),
          failedCalls: 0,
          turns: 1,
          peakContext: 0,
          waitingMs: figures.waitingMs ?? 0,
        };
  const orchestrator = firstTaskMs === undefined ? {} : { orchestrator: { beforeFirstTask: { output: 0, input: 0, ms: firstTaskMs }, tasksCut: 0, longestChain: 0, relays: { changed: 0, acknowledged: 0 } } };
  return { role, name: `${role} ${id}`, id, tier: null, model: null, figures: sessionFigures, wallMs, cost, ...orchestrator };
}

function wave(id: string, ended: string | null, rows: WaveTableRow[], coders: InsightWave["table"]["flow"]["coders"] = null): InsightWave {
  const table = { wave: id, tag: `tag/${id}`, plan: "", at: AT, rows, byRole: {}, flow: { coders, longestChain: null, idleMs: 0 }, estimated: "" };
  return { id, tag: `tag/${id}`, plan: "", began: BEGAN, ended, table, runs: [], tasks: [], titles: {}, specifications: [] };
}

const NO_CHARS: Record<ContextPartKind, number> = { systemPrompt: 0, brief: 0, map: 0, contracts: 0, other: 0 };

function launch(agent: string, role: AgentType, waveId: string, chars: Partial<Record<ContextPartKind, number>>): LaunchFact {
  return { at: BEGAN, agent, role, wave: waveId, plan: null, model: null, provider: null, chars: { ...NO_CHARS, ...chars }, session: agent, tier: null, thinking: null, release: null, parts: [], prices: null };
}

// Wave A: ended after one hour, covered by the run facts. Wave B: live (runs to AT, two hours), not covered.
const WAVE_A = wave(
  "wave-a",
  ENDED,
  [
    row({ role: "orchestrator", id: "orchestrator:o1", figures: { uncached: 100, cacheRead: 300, cacheWrite: 100, output: 50, tools: { read: 400 }, waitingMs: 600 }, wallMs: 1200, cost: 1, firstTaskMs: 60_000 }),
    row({ role: "coder", id: "coder:c1", figures: { uncached: 200, cacheRead: 600, cacheWrite: 200, output: 500, tools: { read: 300, bash: 900 }, waitingMs: 100 }, wallMs: 1000, cost: 3 }),
    row({ role: "coder", id: "coder:c2", figures: null, wallMs: 2000, cost: null }),
  ],
  { averageRunning: 1.5, peakRunning: 2, averageFree: 0, peakFree: 0 },
);
const WAVE_B = wave("wave-b", null, [
  row({ role: "coder", id: "coder:c3", figures: { uncached: 400, output: 300, tools: { read: 100 }, waitingMs: 500 }, wallMs: 1000, cost: 2 }),
  row({ role: "coder", id: "coder:c4", figures: { waitingMs: 300 }, wallMs: 1000, cost: null }),
  row({ role: "coder", id: "coder:c5", figures: { waitingMs: 200 }, wallMs: 1000, cost: null }),
  row({ role: "scout", id: "scout:s1", figures: {}, wallMs: null, cost: null }),
  row({ role: "orchestrator", id: "orchestrator:o2", figures: null, wallMs: null, cost: null }),
]);
const WAVES = [WAVE_A, WAVE_B];

const FACTS: RunFacts = {
  coveredWaves: ["wave-a", "wave-elsewhere"],
  launches: [
    launch("orchestrator:o1", "orchestrator", "wave-a", { systemPrompt: 600, brief: 200, contracts: 200 }),
    launch("coder:c1", "coder", "wave-a", { systemPrompt: 100, brief: 300 }),
    launch("coder:c2", "coder", "wave-a", { systemPrompt: 100, brief: 300 }),
    launch("orchestrator:o2", "orchestrator", "wave-b", { systemPrompt: 999 }),
    launch("coder:cx", "coder", "wave-elsewhere", { other: 999 }),
  ],
  spans: [],
  gates: [],
  providerEvents: [],
  specInputs: [],
  merges: [],
  waves: [],
  contextChanges: [],
};

describe("insights roles", () => {
  test("contextOf: tokens and medians over rows with figures, launches of covered scope waves only", () => {
    expect(contextOf(WAVES, FACTS)).toEqual({
      orchestrator: {
        tokens: { uncached: 100, cacheRead: 300, output: 50 },
        medianPerAgent: { uncached: 100, cacheRead: 300, output: 50 },
        cacheShare: 300 / 500,
        launch: { launches: 1, chars: { ...NO_CHARS, systemPrompt: 600, brief: 200, contracts: 200 }, share: { systemPrompt: 0.6, brief: 0.2, map: 0, contracts: 0.2, other: 0 } },
      },
      coder: {
        tokens: { uncached: 600, cacheRead: 600, output: 800 },
        medianPerAgent: { uncached: 100, cacheRead: 0, output: 150 },
        cacheShare: 600 / 1400,
        launch: { launches: 2, chars: { ...NO_CHARS, systemPrompt: 200, brief: 600 }, share: { systemPrompt: 0.25, brief: 0.75, map: 0, contracts: 0, other: 0 } },
      },
      scout: { tokens: { uncached: 0, cacheRead: 0, output: 0 }, medianPerAgent: { uncached: 0, cacheRead: 0, output: 0 }, cacheShare: null, launch: null },
    });
  });

  test("toolInputOf: shares of the role's result tokens, most first; a role without tool results is left out", () => {
    expect(toolInputOf(WAVES)).toEqual({
      orchestrator: [{ tool: "read", inTokens: 400, share: 1 }],
      coder: [
        { tool: "bash", inTokens: 900, share: 900 / 1300 },
        { tool: "read", inTokens: 400, share: 400 / 1300 },
      ],
    });
  });

  test("overheadOf: orchestrating roles against every row, unknown first task null", () => {
    expect(overheadOf(WAVES)).toEqual({
      cost: 1,
      costShare: 1 / 6,
      output: 50,
      outputShare: 50 / 850,
      firstTask: { median: 60_000, waves: [{ wave: "wave-a", tag: "tag/wave-a", ms: 60_000 }, { wave: "wave-b", tag: "tag/wave-b", ms: null }] },
    });
    expect(overheadOf([wave("empty", ENDED, [row({ role: "scout", id: "scout:s", figures: null, wallMs: null, cost: null })])])).toEqual({
      cost: null,
      costShare: null,
      output: 0,
      outputShare: null,
      firstTask: { median: null, waves: [{ wave: "empty", tag: "tag/empty", ms: null }] },
    });
  });

  test("parallelismOf: known agent time over wall time, a live wave to `at`, unknown agent time null", () => {
    const unknownTimes = wave("wave-c", ENDED, [row({ role: "coder", id: "coder:c9", figures: null, wallMs: null, cost: null })]);
    const effectiveA = 4200 / HOUR_MS;
    const effectiveB = 3000 / (2 * HOUR_MS);
    expect(parallelismOf([...WAVES, unknownTimes], AT)).toEqual({
      waves: [
        { wave: "wave-a", tag: "tag/wave-a", agentMs: 4200, wallMs: HOUR_MS, effective: effectiveA, codersAverage: 1.5, codersPeak: 2 },
        { wave: "wave-b", tag: "tag/wave-b", agentMs: 3000, wallMs: 2 * HOUR_MS, effective: effectiveB, codersAverage: null, codersPeak: null },
        { wave: "wave-c", tag: "tag/wave-c", agentMs: null, wallMs: HOUR_MS, effective: null, codersAverage: null, codersPeak: null },
      ],
      box: fiveNumbers([effectiveA, effectiveB]),
    });
  });

  test("waitingOf: rows with figures and wall time, top three by share, highest first", () => {
    const top = (id: string, waveId: string, waitingMs: number, share: number) => ({ agent: id, name: `${id.split(":")[0]} ${id}`, wave: waveId, tag: `tag/${waveId}`, waitingMs, share });
    expect(waitingOf(WAVES)).toEqual({
      orchestrator: { waitingMs: 600, wallMs: 1200, share: 0.5, top: [top("orchestrator:o1", "wave-a", 600, 0.5)] },
      coder: {
        waitingMs: 1100,
        wallMs: 4000,
        share: 1100 / 4000,
        top: [top("coder:c3", "wave-b", 500, 0.5), top("coder:c4", "wave-b", 300, 0.3), top("coder:c5", "wave-b", 200, 0.2)],
      },
    });
  });
});
