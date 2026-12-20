import { describe, expect, test } from "bun:test";
import { checkTaskBody, TEST_KINDS, type StructuredBody, type TaskTest, type TestKind, taskMarkdown, testFiles } from "./task-shape.ts";
import { FactoryError } from "../base/util.ts";

const aTest = (name: string, kind: TestKind): TaskTest => ({ file: `src/${name}.test.ts`, kind, proves: `${name} proves` });

const fullBody: StructuredBody = {
  change: "rework the parser",
  contracts: [{ name: "task-shape", fact: "rendering" }, { name: "core" }],
  tests: [aTest("alpha", "acceptance"), aTest("beta", "lasting"), aTest("gamma", "lasting")],
};
const structuredTask = { ...fullBody, files: ["src/waves.ts", "src/core.ts"] };

describe("checkTaskBody", () => {
  test.each([
    ["text", { key: "k", title: "t", request: "do x" }, { request: "do x" }],
    ["minimal structured", { key: "k", title: "t", change: "c", tests: [] }, { change: "c", contracts: [], tests: [] }],
    ["full structured", { key: "k", title: "t", ...fullBody }, fullBody],
    ["ui test", { change: "c", tests: [aTest("view", "ui")] }, { change: "c", contracts: [], tests: [aTest("view", "ui")] }],
  ])("accepts %s", (_name, raw, expected) => {
    expect(checkTaskBody(raw, "tasks[0]")).toEqual(expected);
  });

  const { proves: _proves, ...testWithoutProves } = aTest("x", "lasting");
  test.each([
    ["request and change", { request: "r", change: "c", tests: [] }],
    ["neither", {}],
    ["empty change", { change: "", tests: [] }],
    ["change without tests", { change: "c" }],
    ["old-shape tests by kind", { change: "c", tests: { unit: [aTest("x", "lasting")] } }],
    ["test without proves", { change: "c", tests: [testWithoutProves] }],
    ["unknown kind", { change: "c", tests: [{ ...aTest("x", "lasting"), kind: "unit" }] }],
    ["test with empty file", { change: "c", tests: [{ ...aTest("x", "lasting"), file: "" }] }],
    ["contract without name", { change: "c", tests: [], contracts: [{ fact: "f" }] }],
    ["text with tests", { request: "r", tests: [] }],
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
    const values = [fullBody.change, "task-shape", "rendering", "core", ...structuredTask.files, ...fullBody.tests.flatMap((t) => Object.values(t))];
    for (const value of values) expect(text).toContain(value);
  });

  const withTests = (tests: StructuredBody["tests"]) => ({ ...structuredTask, tests });
  test.each([
    ["change", { ...structuredTask, change: "other" }],
    ["contract fact", { ...structuredTask, contracts: [{ name: "task-shape", fact: "shape" }, { name: "core" }] }],
    ["file", { ...structuredTask, files: ["src/waves.ts", "src/other.ts"] }],
    ["test proves", withTests([fullBody.tests[0]!, { ...aTest("beta", "lasting"), proves: "other" }, fullBody.tests[2]!])],
    ["test kind", withTests([fullBody.tests[0]!, aTest("beta", "acceptance"), fullBody.tests[2]!])],
    ["no tests", withTests([])],
  ])("a changed %s changes the text", (_name, changed) => {
    expect(taskMarkdown(changed)).not.toBe(taskMarkdown(structuredTask));
    expect(taskMarkdown(changed)).toBe(taskMarkdown(changed));
  });

  test("an empty test list shows none", () => {
    expect(taskMarkdown(withTests([]))).toContain("### Tests\nnone");
  });
});

describe("testFiles", () => {
  const twice: StructuredBody = { ...fullBody, tests: [...fullBody.tests, aTest("alpha", "acceptance")] };
  test.each([
    ["every kind", twice, undefined, ["src/alpha.test.ts", "src/beta.test.ts", "src/gamma.test.ts"]],
    ["acceptance only", twice, ["acceptance"] as const, ["src/alpha.test.ts"]],
    ["a ui test by default", { ...fullBody, tests: [aTest("view", "ui")] }, undefined, []],
    ["a ui test asked for", { ...fullBody, tests: [aTest("view", "ui"), aTest("beta", "lasting")] }, TEST_KINDS, ["src/beta.test.ts"]],
    ["a text task", { request: "do x" }, undefined, []],
  ])("%s", (_name, task, kinds, expected) => {
    expect(testFiles(task, kinds)).toEqual(expected);
  });
});
