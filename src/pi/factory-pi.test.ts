/** One warm factory pi serves any role: the factory entry loaded into a stand-in pi, its assignment file rewritten per agent. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { FACTORY_TOOLS, visibleTools, type AgentRole } from "../agents/agent-roles.ts";
import { useCoreFixture } from "../task/core-test-kit.ts";
import { ASSIGNMENT_ENV } from "./agent-values.ts";
import factoryAgent from "./factory-agent.ts";
import { agentActions, factoryToolDescription, offeredActions } from "../actions/factory-tool.ts";

useCoreFixture();

const PI_TOOLS = ["read", "grep", "find", "ls", "bash", "edit"];

let home: string;
let assignmentFile: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "factory-pi-"));
  assignmentFile = join(home, "assignment.json");
  process.env[ASSIGNMENT_ENV] = assignmentFile;
});
afterEach(() => {
  delete process.env[ASSIGNMENT_ENV];
  rmSync(home, { recursive: true, force: true });
});

function assign(role: AgentRole, values: Record<string, string>, systemPrompt = `prompt of the ${role}`): void {
  writeFileSync(assignmentFile, JSON.stringify({ role, systemPrompt, values: { ...values, FACTORY_AGENT_ROLE: role }, startedAt: Date.now() }));
}

/** A stand-in pi: counts registrations per name (at load and later), runs handlers, keeps the active set. */
async function loadedPi() {
  const tools = new Map<string, any>(PI_TOOLS.map((name) => [name, { name }]));
  const registrations = new Map<string, number>();
  const handlers = new Map<string, ((event: any, ctx: any) => any)[]>();
  const state = { active: [] as string[] };
  const noop = () => {};
  const pi = {
    registerTool: (tool: any) => {
      tools.set(tool.name, tool);
      registrations.set(tool.name, (registrations.get(tool.name) ?? 0) + 1);
    },
    on: (event: string, handler: (event: any, ctx: any) => any) => handlers.set(event, [...(handlers.get(event) ?? []), handler]),
    getAllTools: () => [...tools.values()],
    setActiveTools: (names: string[]) => (state.active = names),
    registerCommand: noop,
    registerMessageRenderer: noop,
    registerEntryRenderer: noop,
    registerShortcut: noop,
  };
  await factoryAgent(pi as unknown as ExtensionAPI);
  const ctx = { cwd: home, mode: "rpc", sessionManager: { getBranch: () => [], getSessionId: () => "session", getEntries: () => [] }, ui: { setWidget: noop, setStatus: noop } };
  const fire = async (event: string, payload: any) => {
    const results = [];
    for (const handler of handlers.get(event) ?? []) results.push(await handler(payload, ctx));
    return results;
  };
  const call = (name: string, params: unknown) => tools.get(name).execute("call", params, undefined, undefined, ctx);
  return { tools, registrations, state, fire, call };
}

test("loads without an assignment, registers each tool name once and exactly the factory tools of every role", async () => {
  const { tools, registrations, fire } = await loadedPi();
  const atLoad = new Map(registrations);
  expect([...atLoad.values()].every((count) => count === 1)).toBe(true);

  assign("orchestrator", { FACTORY_ORCHESTRATOR_PLAN: "plan", FACTORY_ORCHESTRATOR_WAVE: "wave", FACTORY_ORCHESTRATOR_WORKTREE: home });
  await fire("session_start", { reason: "startup" });
  const registeredAgain = [...registrations].filter(([name, count]) => count > (atLoad.get(name) ?? 0)).map(([name]) => name);
  expect(registeredAgain.every((name) => atLoad.has(name))).toBe(true);

  const factoryNames = [...tools.keys()].filter((name) => !PI_TOOLS.includes(name)).sort();
  expect(factoryNames).toEqual([...FACTORY_TOOLS].filter((name) => name !== "brainstorm").sort());
});

test("a tool acts with the values of the assignment current at each call", async () => {
  const { call } = await loadedPi();
  const feedback = { kind: "context", what: "read much" };

  assign("orchestrator", { FACTORY_ORCHESTRATOR_PLAN: "plan-a", FACTORY_ORCHESTRATOR_WAVE: "wave-a", FACTORY_ORCHESTRATOR_WORKTREE: home });
  const first = await call("feedback", feedback);
  expect(first.details).toMatchObject({ wave: "wave-a", task: null, role: "orchestrator" });

  assign("reviewer", { FACTORY_REVIEW_WAVE: "wave-b", FACTORY_REVIEW_TASK: "task-b" });
  const second = await call("feedback", feedback);
  expect(second.details).toMatchObject({ wave: "wave-b", task: "task-b", role: "reviewer" });
});

test("before_agent_start puts the assignment's prompt in pi's addendum and activates the current role's tools", async () => {
  const { tools, state, fire } = await loadedPi();
  const loaded = () => [...tools.keys()].filter((name) => name !== "factory_visibility");
  const start = async () => {
    const event = { messageType: "user", systemPromptOptions: { appendSystemPrompt: "", sections: {}, selectedTools: [] } };
    await fire("before_agent_start", event);
    return event.systemPromptOptions;
  };

  assign("orchestrator", { FACTORY_ORCHESTRATOR_PLAN: "plan", FACTORY_ORCHESTRATOR_WAVE: "wave", FACTORY_ORCHESTRATOR_WORKTREE: home }, "S");
  expect((await start()).appendSystemPrompt).toBe("S");
  expect(new Set(state.active)).toEqual(new Set([...visibleTools("orchestrator", loaded()), "factory_visibility"]));
  expect(state.active).toContain("orchestration_done");

  assign("coder", { FACTORY_TASK_SESSION: "1" }, "C");
  expect((await start()).appendSystemPrompt).toBe("C");
  expect(new Set(state.active)).toEqual(new Set([...visibleTools("coder", loaded()), "factory_visibility"]));
  expect(state.active).not.toContain("orchestration_done");
});

test("the factory tool offers the supervisor's actions at load and the coder's after a coder's session start", async () => {
  const { tools, fire } = await loadedPi();
  expect(tools.get("factory").parameters.properties.action.enum).toEqual(offeredActions("supervisor"));

  assign("coder", { FACTORY_TASK_SESSION: "1" });
  await fire("session_start", { reason: "startup" });
  const factory = tools.get("factory");
  expect(factory.parameters.properties.action.enum).toEqual(agentActions("coder"));
  expect(factory.description).toBe(factoryToolDescription(agentActions("coder")));
});
