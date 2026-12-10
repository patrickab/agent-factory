import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { ANSWER_SAMPLES } from "./answers.ts";
import { answerSamples } from "./view-fixtures.ts";

/** The files `entry` loads at runtime, itself included: type-only imports and re-exports are erased. */
function runtimeImportClosure(entry: string): string[] {
  const transpiler = new Bun.Transpiler({ loader: "ts" });
  const loaded = new Set<string>();
  const visit = (file: string) => {
    if (loaded.has(file)) return;
    loaded.add(file);
    for (const { path } of transpiler.scanImports(readFileSync(file, "utf8"))) visit(path.startsWith(".") ? join(dirname(file), path) : path);
  };
  visit(entry);
  return [...loaded].map((file) => (file.startsWith("/") ? relative(import.meta.dir, file) : file)).sort();
}

describe("agent-factory/answers", () => {
  test("the published samples are what the sample builder produces now (rerun `bun scripts/answer-samples.ts`)", () => {
    expect(ANSWER_SAMPLES).toEqual(JSON.parse(JSON.stringify(answerSamples())));
  });

  test("importing it loads no factory module but the samples", () => {
    expect(runtimeImportClosure(join(import.meta.dir, "answers.ts"))).toEqual(["answer-samples.ts", "answers.ts"]);
  });
});
