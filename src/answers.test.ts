/**
 * The published answers' contract: the samples are current, their committed shapes (`answer-shapes.json`) only lose
 * or retype a path with a raised version (contract `answer-version`), and the entries stay a closed, self-typed set.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import ts from "typescript";
import { ANSWER_SAMPLES } from "./answer-samples.ts";
import { answerSamples, regeneratedShapes, sampleShapes, type AnswerShapes } from "./views/view-fixtures.ts";

const PACKAGE_ROOT = join(import.meta.dir, "..");
const ANSWER_ENTRIES = ["./answers", "./answer-samples"];
const CLOSED_SET = ["src/answer-samples.ts", "src/answers.ts"];
const SHAPES_PATH = join(import.meta.dir, "answer-shapes.json");

const entryFiles = (): string[] => {
  const { exports } = JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as { exports: Record<string, string> };
  return ANSWER_ENTRIES.map((entry) => join(PACKAGE_ROOT, exports[entry]!));
};

/** Every module the entries reach, type imports included: package-relative paths, bare specifiers as written. */
function importClosure(entries: string[]): string[] {
  const reached = new Set<string>();
  const visit = (module: string) => {
    if (reached.has(module)) return;
    reached.add(module);
    if (!module.startsWith("/")) return;
    for (const { fileName } of ts.preProcessFile(readFileSync(module, "utf8"), true, true).importedFiles) visit(fileName.startsWith(".") ? join(dirname(module), fileName) : fileName);
  };
  entries.forEach(visit);
  return [...reached].map((module) => (module.startsWith("/") ? relative(PACKAGE_ROOT, module) : module)).sort();
}

describe("agent-factory/answers", () => {
  test("the published samples are what the sample builder produces now (rerun `bun scripts/answer-samples.ts`)", () => {
    expect(ANSWER_SAMPLES).toEqual(JSON.parse(JSON.stringify(answerSamples())));
  });

  test("the committed shapes are the published samples' shapes and versions (a removed or retyped path needs its version raised)", () => {
    const committed = JSON.parse(readFileSync(SHAPES_PATH, "utf8")) as AnswerShapes;
    expect(committed).toEqual(sampleShapes(ANSWER_SAMPLES));
  });

  const shapes = (version: number, paths: Record<string, string>): AnswerShapes => ({ "plans.get": { version, paths } });
  const COMMITTED = shapes(1, { plan: "string", stage: "string" });
  test.each([
    ["an added path is added", shapes(1, { plan: "string", stage: "string", unknown: "array" }), shapes(1, { plan: "string", stage: "string", unknown: "array" })],
    ["a removed path stays at the same version", shapes(1, { plan: "string" }), COMMITTED],
    ["a retyped path keeps its committed types at the same version", shapes(1, { plan: "string", stage: "null|string" }), COMMITTED],
    ["a raised version replaces the entry", shapes(2, { plan: "string" }), shapes(2, { plan: "string" })],
  ])("regenerating: %s", (_, fresh, expected) => {
    expect(regeneratedShapes(COMMITTED, fresh)).toEqual(expected);
  });

  test("regenerating refuses a lowered version", () => {
    expect(() => regeneratedShapes(shapes(2, {}), shapes(1, {}))).toThrow();
  });

  test("its entries reach no module outside the closed set", () => {
    expect(importClosure(entryFiles())).toEqual(CLOSED_SET);
  });

  test("its entries type-check alone, without Bun, node or Pi types", () => {
    const program = ts.createProgram(entryFiles(), {
      strict: true,
      noEmit: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowImportingTsExtensions: true,
      types: [],
    });
    const errors = ts.getPreEmitDiagnostics(program).map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
    expect(errors).toEqual([]);
  });
});
