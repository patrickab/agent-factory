import { describe, expect, test } from "bun:test";
import { type FlowTask, waveFlow } from "./wave-flow.ts";

describe("waveFlow", () => {
  test("coders, the longest chain and idle time over hand-built spans", () => {
    const tasks: FlowTask[] = [
      {
        key: "a",
        after: [],
        declaredAt: 0,
        states: [
          { state: "running", from: 10, to: 40 },
          { state: "gates", from: 40, to: 50 },
          { state: "done", from: 50, to: 100 },
        ],
      },
      {
        key: "b",
        after: ["a"],
        declaredAt: 0,
        states: [
          { state: "running", from: 60, to: 80 },
          { state: "merging", from: 80, to: 90 },
          { state: "done", from: 90, to: 100 },
        ],
      },
      {
        key: "d",
        after: [],
        declaredAt: 0,
        states: [
          { state: "running", from: 20, to: 30 },
          { state: "cancelled", from: 30, to: 100 },
        ],
      },
      { key: "never-free", after: ["d"], declaredAt: 0, states: [] },
    ];
    const agentSpans = [
      { from: 0, to: 5 },
      { from: 10, to: 40 },
      { from: 20, to: 30 },
      { from: 60, to: 80 },
      { from: 100, to: 110 },
      { from: 115, to: 130 },
    ];

    const flow = waveFlow({ tasks, agentSpans, wave: { from: 0, to: 120 }, building: { from: 0, to: 100 } });

    expect(flow.coders).toEqual({ averageRunning: 0.6, peakRunning: 2, averageFree: 1.2, peakFree: 2 });
    expect(flow.longestChain).toEqual({
      keys: ["a", "b"],
      ms: 90,
      codingMs: 50,
      notCodingMs: { unstarted: 20, gates: 10, merging: 10 },
    });
    expect(flow.idleMs).toBe(50);
  });

  test("no started task leaves coders and chain unknown and the whole wave idle", () => {
    const tasks: FlowTask[] = [{ key: "a", after: [], declaredAt: 0, states: [] }];

    const flow = waveFlow({ tasks, agentSpans: [], wave: { from: 0, to: 30 }, building: { from: 0, to: 30 } });

    expect(flow).toEqual({ coders: null, longestChain: null, idleMs: 30 });
  });
});
