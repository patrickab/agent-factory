/** The `insights` failure sections (`insights-errors.ts`): incident counting, counts by kind and provider, tool order, probes. */
import { describe, expect, test } from "bun:test";
import type { ProviderEventKind } from "../answers.ts";
import type { ProviderEvent, RunFacts } from "../base/run-facts.ts";
import { errorsOf, failuresOf, probesOf } from "./insights-errors.ts";
import type { InsightWave } from "./insights.ts";
import type { ToolFailure } from "./tool-failures.ts";

const AT = "2025-01-01T12:00:00.000Z";
const INCIDENT_AT = "2025-01-01T10:05:00.000Z";
const SLOW_AT = "2025-01-01T10:01:00.000Z";

function wave(id: string): InsightWave {
  return { id, tag: `tag/${id}`, plan: "", began: "2025-01-01T10:00:00.000Z", ended: "2025-01-01T11:00:00.000Z", table: { wave: id, tag: `tag/${id}`, plan: "", at: AT, rows: [], byRole: {}, flow: { coders: null, longestChain: null, idleMs: 0 }, estimated: "note" }, runs: [], tasks: [], titles: {}, specifications: [] };
}

function event(kind: ProviderEventKind, at: string, provider: string | null): ProviderEvent {
  return { at, agent: "coder:a", role: "coder", wave: "w1", plan: "p1", model: "m", provider, kind, message: kind, latencyMs: kind === "slow_response" ? 90_000 : null };
}

function facts(coveredWaves: string[]): RunFacts {
  const providerEvents = [event("stop_reason", INCIDENT_AT, "anthropic"), event("rate_limit", INCIDENT_AT, "anthropic"), event("retry", INCIDENT_AT, "anthropic"), event("slow_response", SLOW_AT, null)];
  return { coveredWaves, launches: [], spans: [], gates: [], providerEvents, specInputs: [], merges: [], waves: [], contextChanges: [] };
}

function failure(tool: string, role: string, error = "failed"): ToolFailure {
  return { at: AT, role, agent: "session", tool, action: null, error };
}

describe("errorsOf", () => {
  test("counts one incident per stop_reason or slow_response, rows oldest first", () => {
    const log = errorsOf([wave("w1")], facts(["w1"]), "wave");
    expect(log?.incidents).toBe(2);
    expect(log?.byKind).toEqual({ stop_reason: 1, rate_limit: 1, retry: 1, slow_response: 1 });
    expect(log?.byProvider).toEqual({ anthropic: 1, unknown: 1 });
    expect(log?.rows[0]?.kind).toBe("slow_response");
  });

  test("an uncovered scope gives null", () => {
    expect(errorsOf([wave("w1")], facts([]), "wave")).toBeNull();
  });
});

describe("failuresOf", () => {
  test("counts per tool and role, most first, roles outside AgentType left out", () => {
    const failures = [failure("read", "coder"), failure("bash", "coder"), failure("bash", "reviewer"), failure("bash", "supervisor"), failure("bash", "coder")];
    expect(failuresOf(failures)).toEqual([
      { tool: "bash", failures: 3, byRole: { coder: 2, reviewer: 1 } },
      { tool: "read", failures: 1, byRole: { coder: 1 } },
    ]);
    expect(failuresOf(null)).toBeNull();
  });

  test.each([
    ["grep exit 1 with no output", "bash", "(no output)\n\nCommand exited with code 1", true],
    ["cat of a missing path", "bash", "cat: src/x.ts: No such file or directory\n\n\nCommand exited with code 1", true],
    ["ls of a missing path", "bash", "ls: cannot access 'tests': No such file or directory\n\n\nCommand exited with code 2", true],
    ["read of a missing file", "read", "ENOENT: no such file or directory, access '/repo/x.md'", true],
    ["exit 127", "bash", "/bin/bash: line 1: .venv/bin/ruff: No such file or directory\n\n\nCommand exited with code 127", false],
    ["a refusal", "bash", "Refused by the read-only guard, nothing ran: only read-only git commands", false],
    ["a timeout", "bash", "(no output)\n\nCommand timed out after 120 seconds", false],
  ])("probes leave the failures: %s", (_case, tool, error, isProbe) => {
    const entries = [failure(tool, "coder", error)];
    const counted = { tool, byRole: { coder: 1 } };
    expect(probesOf(entries)).toEqual(isProbe ? [{ ...counted, probes: 1 }] : []);
    expect(failuresOf(entries)).toEqual(isProbe ? [] : [{ ...counted, failures: 1 }]);
  });
});
