import { describe, expect, test } from "bun:test";
import { checkTaskBody, type StructuredBody, taskMarkdown, testFiles } from "./task-shape.ts";
import { FactoryError } from "./util.ts";

const aTest = (name: string) => ({ file: `src/${name}.test.ts`, interface: `${name}Api`, given: `${name} given`, when: `${name} when`, then: `${name} then` });

const fullBody: StructuredBody = {
  change: "rework the parser",
  contracts: [{ name: "task-shape", fact: "rendering" }, { name: "core" }],
  facts: ["map/task-shape"],
  tests: { acceptance: [aTest("alpha")], unit: [aTest("beta")], integration: [aTest("gamma")] },
};
const structuredTask = { ...fullBody, files: ["src/waves.ts", "src/core.ts"] };

describe("checkTaskBody", () => {
  test.each([
    ["text", { key: "k", title: "t", request: "do x" }, { request: "do x" }],
    ["minimal structured", { key: "k", title: "t", change: "c", tests: {} }, { change: "c", contracts: [], facts: [], tests: { acceptance: [], unit: [], integration: [] } }],
    ["full structured", { key: "k", title: "t", ...fullBody }, fullBody],
  ])("accepts %s", (_name, raw, expected) => {
    expect(checkTaskBody(raw, "tasks[0]")).toEqual(expected);
  });

  const { then: _then, ...testWithoutThen } = aTest("x");
  test.each([
    ["request and change", { request: "r", change: "c", tests: {} }],
    ["neither", {}],
    ["empty change", { change: "", tests: {} }],
    ["change without tests", { change: "c" }],
    ["tests as array", { change: "c", tests: [] }],
    ["kind not an array", { change: "c", tests: { unit: {} } }],
    ["test without then", { change: "c", tests: { unit: [testWithoutThen] } }],
    ["test with empty file", { change: "c", tests: { unit: [{ ...aTest("x"), file: "" }] } }],
    ["contract without name", { change: "c", tests: {}, contracts: [{ fact: "f" }] }],
    ["empty fact path", { change: "c", tests: {}, facts: [""] }],
    ["text with tests", { request: "r", tests: {} }],
  ])("refuses %s", (_name, raw) => {
    let thrown: unknown;
    try {
      checkTaskBody(raw, "tasks[0]");
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(FactoryError);
    expect((thrown as FactoryError).code).toBe("invalid");
  });
});

describe("taskMarkdown", () => {
  test("a text task renders as its request", () => {
    expect(taskMarkdown({ request: "do x\n", files: ["src/a.ts"] })).toBe("do x\n");
  });

  test("a structured task holds every value", () => {
    const text = taskMarkdown(structuredTask);
    const tests = Object.values(fullBody.tests).flat();
    const values = [fullBody.change, "task-shape", "rendering", "core", "map/task-shape", ...structuredTask.files, ...tests.flatMap((t) => Object.values(t))];
    for (const value of values) expect(text).toContain(value);
  });

  const withTests = (tests: StructuredBody["tests"]) => ({ ...structuredTask, tests });
  test.each([
    ["change", { ...structuredTask, change: "other" }],
    ["contract fact", { ...structuredTask, contracts: [{ name: "task-shape", fact: "shape" }, { name: "core" }] }],
    ["map path", { ...structuredTask, facts: ["map/other"] }],
    ["file", { ...structuredTask, files: ["src/waves.ts", "src/other.ts"] }],
    ["test then", withTests({ ...fullBody.tests, unit: [{ ...aTest("beta"), then: "other" }] })],
    ["test kind", withTests({ acceptance: [aTest("alpha"), aTest("beta")], unit: [], integration: [aTest("gamma")] })],
    ["no tests", withTests({ acceptance: [], unit: [], integration: [] })],
  ])("a changed %s changes the text", (_name, changed) => {
    expect(taskMarkdown(changed)).not.toBe(taskMarkdown(structuredTask));
    expect(taskMarkdown(changed)).toBe(taskMarkdown(changed));
  });
});

describe("testFiles", () => {
  const twice: StructuredBody = { ...fullBody, tests: { ...fullBody.tests, integration: [aTest("gamma"), aTest("alpha")] } };
  test.each([
    ["every kind", twice, undefined, ["src/alpha.test.ts", "src/beta.test.ts", "src/gamma.test.ts"]],
    ["acceptance only", twice, ["acceptance"] as const, ["src/alpha.test.ts"]],
    ["a text task", { request: "do x" }, undefined, []],
  ])("%s", (_name, task, kinds, expected) => {
    expect(testFiles(task, kinds)).toEqual(expected);
  });
});
