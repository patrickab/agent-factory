import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readToolFailures } from "../stats/tool-failures.ts";
import { readPromptText, readRunFacts, recordRunFact, storeText, type RunFactInput } from "./run-facts.ts";

let agentDir: string;
let savedAgentDir: string | undefined;

beforeEach(() => {
  savedAgentDir = process.env.PI_CODING_AGENT_DIR;
  agentDir = mkdtempSync(join(tmpdir(), "run-facts-"));
  process.env.PI_CODING_AGENT_DIR = agentDir;
});

afterEach(() => {
  process.env.PI_CODING_AGENT_DIR = savedAgentDir;
  rmSync(agentDir, { recursive: true, force: true });
});

const WAVE = "wave-a";
const OTHER_WAVE = "wave-b";
const PLAN = "plan-a";
const SESSION = "session-1";

const launch = (at: string, wave: string, session: string, parts: { name: string; kind: "systemPrompt" | "brief" | "map"; text: string }[]): RunFactInput => ({
  fact: "launch", at, agent: `coder:${session}`, role: "coder", wave, plan: PLAN, model: "m", provider: "p", session, tier: "big", thinking: "high", release: "abc", parts,
});

const waveFacts = (wave: string): RunFactInput[] => [
  { fact: "wave", at: "2026-01-01T00:00:00Z", wave, plan: PLAN, repo: "/repo", base: "main", factoryYaml: null },
  { fact: "span", wave, kind: "agent", agent: "coder:x", startedAt: "2026-01-01T00:01:00Z", endedAt: "2026-01-01T00:02:00Z" },
  { fact: "gate", kind: "task", wave, plan: PLAN, task: "t", queuedAt: "2026-01-01T00:01:00Z", startedAt: "2026-01-01T00:01:01Z", endedAt: "2026-01-01T00:01:09Z", steps: [{ name: "types", durationMs: 8000, exit: 0 }], passed: true, tests: { run: 3, failed: 0 }, flaky: [] },
  { fact: "provider_event", at: "2026-01-01T00:01:30Z", agent: "coder:x", role: "coder", wave, plan: PLAN, model: "m", provider: "p", kind: "rate_limit", message: "429", latencyMs: null },
  { fact: "merge", at: "2026-01-01T00:03:00Z", wave, plan: PLAN, task: "t", taskId: "id", commit: "c0ffee", files: [{ path: "a.ts", added: 1, removed: null }] },
];

test("each fact comes back by its wave and with all, the plan's spec inputs with its wave", async () => {
  const specInputs: RunFactInput = { fact: "spec_inputs", plan: PLAN, at: "2026-01-01T00:00:00Z", repo: { sourceFiles: 2, sourceChars: 10, map: { unexplored: 1, stale: 0, check: 0, current: 1 } }, specifications: [{ id: "s1", requirements: 2, textChars: 40, estimate: null }] };
  const facts = [...waveFacts(WAVE), ...waveFacts(OTHER_WAVE), specInputs, launch("2026-01-01T00:00:10Z", WAVE, SESSION, [])];
  for (const fact of facts) await recordRunFact(fact);
  await recordRunFact({ fact: "context_change", at: "2026-01-01T00:05:00Z", session: SESSION, tool: "prune", beforeTokens: 100, afterTokens: 40 });

  const byWave = await readRunFacts({ wave: WAVE });
  expect(byWave.coveredWaves).toEqual([WAVE]);
  for (const list of [byWave.spans, byWave.gates, byWave.providerEvents, byWave.merges, byWave.waves, byWave.launches]) {
    expect(list.map((fact) => fact.wave)).toEqual([WAVE]);
  }
  expect(byWave.specInputs.map((inputs) => inputs.plan)).toEqual([PLAN]);
  expect(byWave.contextChanges.map((change) => change.session)).toEqual([SESSION]);

  const all = await readRunFacts("all");
  expect(all.coveredWaves.sort()).toEqual([WAVE, OTHER_WAVE]);
  expect([all.spans, all.gates, all.providerEvents, all.merges, all.waves].map((list) => list.length)).toEqual([2, 2, 2, 2, 2]);
  expect([all.launches, all.specInputs, all.contextChanges].map((list) => list.length)).toEqual([1, 1, 1]);
});

test("spec inputs of a plan id with a slash come back with all and with its wave", async () => {
  const slashPlan = "repo/plan-a";
  await recordRunFact({ fact: "wave", at: "2026-01-01T00:00:00Z", wave: WAVE, plan: slashPlan, repo: "/repo", base: "main", factoryYaml: null });
  await recordRunFact({ fact: "spec_inputs", plan: slashPlan, at: "2026-01-01T00:00:00Z", repo: { sourceFiles: 1, sourceChars: 1, map: { unexplored: 0, stale: 0, check: 0, current: 1 } }, specifications: [] });

  expect((await readRunFacts("all")).specInputs.map((inputs) => inputs.plan)).toEqual([slashPlan]);
  expect((await readRunFacts({ wave: WAVE })).specInputs.map((inputs) => inputs.plan)).toEqual([slashPlan]);
});

test("an empty store answers empty lists", async () => {
  const empty = { coveredWaves: [], launches: [], spans: [], gates: [], providerEvents: [], specInputs: [], merges: [], waves: [], contextChanges: [] };
  expect(await readRunFacts("all")).toEqual(empty);
  expect(await readRunFacts({ wave: WAVE })).toEqual(empty);
});

test("launch parts and prices join the latest launch of their session, chars summed per kind", async () => {
  await recordRunFact(launch("2026-01-01T00:00:00Z", WAVE, SESSION, [{ name: "role", kind: "systemPrompt", text: "aaaa" }]));
  await recordRunFact(launch("2026-01-01T01:00:00Z", WAVE, SESSION, [{ name: "role", kind: "systemPrompt", text: "bb" }, { name: "brief", kind: "brief", text: "ccc" }]));
  await recordRunFact({ fact: "launch_parts", session: SESSION, at: "2026-01-01T01:00:05Z", parts: [{ name: "first", kind: "brief", text: "ddddd" }, { name: "map", kind: "map", text: "e" }] });
  const prices = { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 };
  await recordRunFact({ fact: "prices", session: SESSION, at: "2026-01-01T01:00:06Z", prices });

  const [first, latest] = (await readRunFacts({ wave: WAVE })).launches;
  expect(first.prices).toBeNull();
  expect(first.chars).toEqual({ systemPrompt: 4, brief: 0, map: 0, contracts: 0, other: 0 });
  expect(latest.prices).toEqual(prices);
  expect(latest.parts.map((part) => part.name)).toEqual(["role", "brief", "first", "map"]);
  expect(latest.chars).toEqual({ systemPrompt: 2, brief: 8, map: 1, contracts: 0, other: 0 });
  expect(await readPromptText(latest.parts[2].hash)).toBe("ddddd");
});

test("a text stored twice is stored once and readable by its hash", async () => {
  const hash = await storeText("factory: yaml");
  expect(await storeText("factory: yaml")).toBe(hash);
  expect(readdirSync(join(agentDir, "factory", "run-facts", "texts"))).toEqual([hash]);
  expect(await readPromptText(hash)).toBe("factory: yaml");
  expect(await readPromptText("0".repeat(64))).toBeNull();
});

test("a write that cannot be stored does not throw and is a tool failure of the factory", async () => {
  mkdirSync(join(agentDir, "factory"), { recursive: true });
  writeFileSync(join(agentDir, "factory", "run-facts"), "not a folder");
  await recordRunFact(waveFacts(WAVE)[1]);
  const failures = await readToolFailures(null);
  expect(failures.map((failure) => [failure.role, failure.tool, failure.action])).toEqual([["factory", "run-facts", "span"]]);
});
