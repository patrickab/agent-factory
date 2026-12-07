import { expect, test } from "bun:test";
import { ACTIONS, type ActionName } from "./core.ts";
import type { ToolRole } from "./context-launcher.ts";
import { callFactoryTool, factoryToolParameters } from "./factory-tool.ts";
import { FactoryError } from "./util.ts";
import { PARAM_DESCRIPTIONS } from "./feature.ts";

const shapeOf = (action: ActionName, key: string) => {
  const { description: _description, ...shape } = ACTIONS[action].params.properties[key];
  return shape;
};

test.each([
  { actions: ["tasks.get", "waves.get"] as ActionName[], key: "id", expected: { type: "string", description: PARAM_DESCRIPTIONS.id } },
  {
    actions: ["waves.start", "plans.write"] as ActionName[],
    key: "goals",
    expected: { anyOf: [shapeOf("waves.start", "goals"), shapeOf("plans.write", "goals")], description: PARAM_DESCRIPTIONS.goals },
  },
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
