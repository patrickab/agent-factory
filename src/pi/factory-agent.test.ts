import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ToolLoadout } from "@earendil-works/pi-coding-agent";
import { assignAgentValues } from "../task/core-test-kit.ts";
import { ORCHESTRATOR_PLAN_ENV } from "../wave/orchestrator.ts";
import { writeTask } from "../task/tasks.ts";
import { readToolFailures } from "../stats/tool-failures.ts";
import { readRunFacts, recordRunFact } from "../base/run-facts.ts";
import { AGENT_ROLE_ENV, visibleTools } from "../agents/agent-roles.ts";
import factoryAgent from "./factory-agent.ts";

const LOADED = ["read", "grep", "bash", "edit", "hashline_edit", "read_diff", "submit_verdict", "symbol_search", "lens_diagnostics", "pi_lens_activate_tools"];

/** A stand-in of pi's ExtensionAPI: records tools, handlers and the active set. */
function fakePi() {
  const tools = new Map<string, any>(LOADED.map((name) => [name, { name }]));
  const handlers = new Map<string, ((event: any, ctx?: any) => any)[]>();
  const state = { active: [] as string[] };
  const pi = {
    registerTool: (tool: any) => tools.set(tool.name, tool),
    on: (event: string, handler: (event: any, ctx?: any) => any) => handlers.set(event, [...(handlers.get(event) ?? []), handler]),
    getAllTools: () => [...tools.values()].map((tool) => ({ name: tool.name })),
    setActiveTools: (names: string[]) => { state.active = names; },
    registerMessageRenderer: () => {},
    registerEntryRenderer: () => {},
    registerCommand: () => {},
    registerShortcut: () => {},
    appendEntry: () => {},
    sendMessage: () => {},
    sendUserMessage: () => {},
    setModel: async () => true,
  };
  const fire = async (event: string, payload: any, ctx?: any) => Promise.all((handlers.get(event) ?? []).map((handler) => (handler as (event: any, ctx?: any) => any)(payload, ctx)));
  return { pi: pi as unknown as ExtensionAPI, tools, state, fire };
}

let unassign = () => {};
afterEach(() => unassign());

test("a scout sees only its tools: the rest is hidden and refused", async () => {
  unassign = assignAgentValues({ [AGENT_ROLE_ENV]: "scout" });
  const { pi, tools, state, fire } = fakePi();
  await factoryAgent(pi);
  const visible = visibleTools("scout", [...tools.keys()]);

  await fire("before_agent_start", { systemPromptOptions: {} });
  expect(new Set(state.active)).toEqual(new Set([...visible, "factory_visibility"]));

  const declared = [...state.active, "hashline_edit", "pi_lens_activate_tools"].map((name) => ({ name }));
  const changes = tools.get("factory_visibility").prepareLoadout({ declared } as unknown as ToolLoadout);
  expect(changes.hiddenDeclarations).toEqual(expect.arrayContaining(["hashline_edit", "pi_lens_activate_tools", "factory_visibility"]));
  expect(changes.hiddenDeclarations.filter((name: string) => visible.includes(name))).toEqual([]);

  const [hashlineResult] = await fire("tool_call", { toolName: "hashline_edit", input: {} });
  const readResults = await fire("tool_call", { toolName: "read", input: {} });
  expect(hashlineResult?.block).toBe(true);
  expect(readResults.some((result) => result?.block)).toBe(false);
});

test("a read without offset or limit gets offset 1; a ranged read stays as given", async () => {
  unassign = assignAgentValues({ [AGENT_ROLE_ENV]: "scout" });
  const { pi, fire } = fakePi();
  await factoryAgent(pi);
  const inputs: Record<string, number>[] = [{}, { offset: 5 }, { limit: 10 }];
  for (const input of inputs) await fire("tool_call", { toolName: "read", input });
  expect(inputs).toEqual([{ offset: 1 }, { offset: 5 }, { limit: 10 }]);
});

test("without a role the extension loads, and a run or a tool call throws", async () => {
  const { pi, fire } = fakePi();
  await factoryAgent(pi);
  await expect(fire("before_agent_start", {})).rejects.toThrow(AGENT_ROLE_ENV);
  await expect(fire("tool_call", { toolName: "read", input: {} })).rejects.toThrow(AGENT_ROLE_ENV);
});

const STORE = "plan-store";
const ERROR = "unknown action";

/** A memory-store root holding the plan store and a factory home, both under a temp dir; returns the undo. */
function useStores(): () => void {
  const saved = { root: process.env.MEMORY_STORE_ROOT, agent: process.env.PI_CODING_AGENT_DIR };
  const dir = mkdtempSync(join(tmpdir(), "factory-tool-failures-"));
  process.env.MEMORY_STORE_ROOT = join(dir, "memory");
  process.env.PI_CODING_AGENT_DIR = join(dir, "agent");
  mkdirSync(join(dir, "memory", STORE), { recursive: true });
  return () => {
    for (const [key, value] of [["MEMORY_STORE_ROOT", saved.root], ["PI_CODING_AGENT_DIR", saved.agent]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  };
}

const sessionCtx = (sessionId: string) => ({ sessionManager: { getSessionId: () => sessionId } });
const errorResult = { content: [{ type: "text", text: ERROR }] };

const attributions: { role: string; values: Record<string, string>; sessionId: string }[] = [
  { role: "orchestrator", values: { [ORCHESTRATOR_PLAN_ENV]: STORE }, sessionId: "orchestrator-session" },
  { role: "coder", values: {}, sessionId: "coder-session" },
];

for (const { role, values, sessionId } of attributions) {
  test(`a failed tool call of the ${role} lands in its plan's failure log`, async () => {
    const undoStores = useStores();
    const undoValues = assignAgentValues({ [AGENT_ROLE_ENV]: role, ...values });
    unassign = () => { undoValues(); undoStores(); };
    await writeTask({
      id: "abc10000-0000-4000-8000-000000000001",
      repo: "/repo",
      branch: "b",
      title: "feat: t",
      sessionId: "coder-session",
      sessionDir: "/sessions",
      createdAt: "2026-01-01T00:00:00.000Z",
      tag: "t",
      plan: STORE,
      wave: null,
      origin: null,
      start: "",
    });
    const { pi, fire } = fakePi();
    await factoryAgent(pi);
    const ctx = sessionCtx(sessionId);

    await fire("tool_execution_start", { toolCallId: "c1", toolName: "factory", args: { action: "waves.get" } }, ctx);
    await fire("tool_execution_end", { toolCallId: "c1", toolName: "factory", result: errorResult, isError: true }, ctx);
    await fire("tool_execution_start", { toolCallId: "c2", toolName: "factory", args: { action: "waves.list" } }, ctx);
    await fire("tool_execution_end", { toolCallId: "c2", toolName: "factory", result: { content: [] }, isError: false }, ctx);

    const failures = await readToolFailures(STORE);
    expect(failures.map(({ at: _at, ...failure }) => failure)).toEqual([{ role, agent: sessionId, tool: "factory", action: "waves.get", error: ERROR }]);
  });
}

test("a factory agent's session records its model's prices once and a prune's context sizes before and after", async () => {
  const undoStores = useStores();
  const undoValues = assignAgentValues({ [AGENT_ROLE_ENV]: "coder" });
  unassign = () => { undoValues(); undoStores(); };
  const session = "coder-session";
  await recordRunFact({
    fact: "launch", at: "2026-01-01T00:00:00.000Z", agent: "coder:abc", role: "coder", wave: null, plan: null, model: "m", provider: "p",
    session, tier: null, thinking: null, release: null, parts: [],
  });
  const { pi, fire } = fakePi();
  await factoryAgent(pi);
  const prices = { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 };
  const context = { tokens: 0 };
  const ctx = {
    ...sessionCtx(session),
    model: { provider: "p", id: "m", cost: prices },
    getContextUsage: () => ({ tokens: context.tokens, contextWindow: 200_000, percent: null }),
  };
  const response = (totalTokens: number) => ({ message: { role: "assistant", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens } } });

  await fire("message_end", response(1000), ctx);
  context.tokens = 1000;
  await fire("tool_execution_end", { toolCallId: "c1", toolName: "context_prune", result: { details: { ok: true } }, isError: false }, ctx);
  // Repriced model of the same id: the session's prices stay as first recorded
  ctx.model.cost = { ...prices, input: 99 };
  await fire("message_end", response(400), ctx);

  const facts = await readRunFacts("all");
  expect(facts.launches.map((launch) => launch.prices)).toEqual([prices]);
  expect(facts.contextChanges.map(({ at: _at, ...change }) => change)).toEqual([{ session, tool: "context_prune", beforeTokens: 1000, afterTokens: 400 }]);
});

test("a reviewer without a plan records its failure in the factory home", async () => {
  const undoStores = useStores();
  const undoValues = assignAgentValues({ [AGENT_ROLE_ENV]: "reviewer" });
  unassign = () => { undoValues(); undoStores(); };
  const { pi, fire } = fakePi();
  await factoryAgent(pi);
  const ctx = sessionCtx("reviewer-session");

  await fire("tool_execution_start", { toolCallId: "c1", toolName: "nope", args: {} }, ctx);
  await fire("tool_execution_end", { toolCallId: "c1", toolName: "nope", result: errorResult, isError: true }, ctx);

  const failures = await readToolFailures(null);
  expect(failures.map(({ at: _at, ...failure }) => failure)).toEqual([{ role: "reviewer", agent: "reviewer-session", tool: "nope", action: null, error: ERROR }]);
  expect(await readToolFailures(STORE)).toEqual([]);
});
