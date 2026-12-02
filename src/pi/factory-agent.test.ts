import { afterEach, expect, test } from "bun:test";
import type { ExtensionAPI, ToolLoadout } from "@earendil-works/pi-coding-agent";
import { assignAgentValues } from "../core-test-kit.ts";
import { AGENT_ROLE_ENV, visibleTools } from "../role-settings.ts";
import factoryAgent from "./factory-agent.ts";

const LOADED = ["read", "grep", "bash", "edit", "hashline_edit", "read_diff", "submit_verdict", "symbol_search", "lens_diagnostics", "pi_lens_activate_tools"];

/** A stand-in of pi's ExtensionAPI: records tools, handlers and the active set. */
function fakePi() {
  const tools = new Map<string, any>(LOADED.map((name) => [name, { name }]));
  const handlers = new Map<string, ((event: any) => any)[]>();
  const state = { active: [] as string[] };
  const pi = {
    registerTool: (tool: any) => tools.set(tool.name, tool),
    on: (event: string, handler: (event: any) => any) => handlers.set(event, [...(handlers.get(event) ?? []), handler]),
    getAllTools: () => [...tools.values()].map((tool) => ({ name: tool.name })),
    setActiveTools: (names: string[]) => { state.active = names; },
    registerMessageRenderer: () => {},
    registerCommand: () => {},
    registerShortcut: () => {},
    appendEntry: () => {},
    sendMessage: () => {},
    sendUserMessage: () => {},
    setModel: async () => true,
  };
  const fire = async (event: string, payload: any) => Promise.all((handlers.get(event) ?? []).map((handler) => handler(payload)));
  return { pi: pi as unknown as ExtensionAPI, tools, state, fire };
}

let unassign = () => {};
afterEach(() => unassign());

test("a task reviewer sees only its tools: the rest is hidden and refused", async () => {
  unassign = assignAgentValues({ [AGENT_ROLE_ENV]: "task-reviewer" });
  const { pi, tools, state, fire } = fakePi();
  await factoryAgent(pi);
  const visible = visibleTools("task-reviewer", LOADED);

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

test("without a role the extension loads, and a run or a tool call throws", async () => {
  const { pi, fire } = fakePi();
  await factoryAgent(pi);
  await expect(fire("before_agent_start", {})).rejects.toThrow(AGENT_ROLE_ENV);
  await expect(fire("tool_call", { toolName: "read", input: {} })).rejects.toThrow(AGENT_ROLE_ENV);
});
