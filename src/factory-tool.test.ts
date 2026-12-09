import { expect, test } from "bun:test";
import { ACTIONS, type ActionName } from "./core.ts";
import type { ToolRole } from "./context-launcher.ts";
import { agentActions, callFactoryTool, factoryToolParameters, hasView, offeredActions } from "./factory-tool.ts";
import { FactoryError } from "./util.ts";
import { PARAM_DESCRIPTIONS } from "./feature.ts";

test.each([
  { actions: ["tasks.get", "waves.get"] as ActionName[], key: "id", expected: { type: "string", description: PARAM_DESCRIPTIONS.id } },
])("factoryToolParameters($actions) holds one schema per key", ({ actions, key, expected }) => {
  const { properties } = factoryToolParameters(actions);
  const declaredKeys = new Set(actions.flatMap((action) => Object.keys(ACTIONS[action].params.properties)));
  expect(new Set(Object.keys(properties))).toEqual(new Set(["action", ...declaredKeys]));
  expect(properties.action.enum).toEqual(actions);
  expect(properties[key]).toEqual(expected);
});

test.each([
  ["coder", "tasks.start"],
  ["coder", "plans.report"],
  ["reviewer", "tasks.list"],
] as [ToolRole, string][])("callFactoryTool refuses %s calling %s", async (role, action) => {
  const call = callFactoryTool({ action }, role, {});
  await expect(call).rejects.toBeInstanceOf(FactoryError);
  await expect(call).rejects.toMatchObject({ code: "invalid" });
});

test("callFactoryTool with role supervisor refuses settings.set and helps with it", async () => {
  const call = callFactoryTool({ action: "settings.set" }, "supervisor", {});
  await expect(call).rejects.toMatchObject({ code: "invalid" });
  const { text } = await callFactoryTool({ action: "help", about: "settings.set" }, "supervisor", {});
  expect(text).toContain("settings.set");
});

test("agentActions(\"supervisor\") all have a view and hold every action the factory calls as supervisor", () => {
  const offered = agentActions("supervisor");
  expect(offered.filter((name) => !hasView(name))).toEqual([]);
  expect(offered).toEqual(expect.arrayContaining(["waves.add", "tasks.update", "tasks.retry", "tasks.message", "plans.get", "plans.finish", "scouts.start"]));
});

test("offeredActions(\"supervisor\") leaves out the repair actions, which stay callable", async () => {
  const offered = offeredActions("supervisor");
  expect(offered.filter((name) => ACTIONS[name].repair === true)).toEqual([]);
  expect(offered).toEqual(expect.arrayContaining(["waves.list", "waves.get", "plans.get", "plans.report", "contracts.apply"]));
  expect(offered).not.toContain("plans.finish");
  const call = callFactoryTool({ action: "plans.finish", plan: "/no/such/plan" }, "supervisor", {});
  await expect(call).rejects.toMatchObject({ code: "not_found" });
});
