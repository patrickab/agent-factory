import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import ts from "typescript";
import { ANSWER_SAMPLES } from "./answer-samples.ts";
import { answerSamples } from "./views/view-fixtures.ts";

const PACKAGE_ROOT = join(import.meta.dir, "..");
const ANSWER_ENTRIES = ["./answers", "./answer-samples"];
const CLOSED_SET = ["src/answer-samples.ts", "src/answers.ts"];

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
