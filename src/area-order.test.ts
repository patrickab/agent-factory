// The area order (contract area-order), its one home: a module imports only modules of its own tier or a lower one.
// - Reads sources as text, so type-only imports count too (Bun's transpiler drops them)
// - Counted: static `import … from`, side-effect `import "…"`, `export … from`, dynamic `import("…")` of a relative path
// - Not checked: tests, test kits, test-preload, scenarios; scripts/ lies outside src/
// - Entry points (tier 9): every `src/*.ts` but `answers.ts`, and the runner entries, which no module may import
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

const SRC = import.meta.dirname;
const ENTRY_TIER = 9;
/** `answers.ts` imports nothing, so it sits below every tier and every tier may import it. */
const ANSWERS_TIER = -1;
const AREA_TIERS: Record<string, number> = {
  base: 0,
  pool: 1,
  agents: 2,
  task: 3,
  wave: 4,
  plan: 5,
  workspace: 6,
  stats: 7,
  views: 7,
  notify: 7,
  actions: 8,
  pi: 9,
};
/** Loads Pi extensions by computed path: the one dynamic import outside tests. */
const EXTENSION_LOADER = "pi/factory-agent.ts";

const STATIC_IMPORT = /(?:^|[\n;])\s*(?:import|export)\s+(?:[^'";]*?\sfrom\s+)?["'](\.{1,2}\/[^"']+)["']/g;
const DYNAMIC_IMPORT = /\bimport\(\s*([^)]*?)\s*\)/g;
const RELATIVE_LITERAL = /^["'`]\.{1,2}\//;
const PACKAGE_LITERAL = /^["'`][^.][^"'`]*["'`]$/;

type Import = { importer: string; imported: string };

const isExempt = (file: string): boolean =>
  /\.test\.ts$|-test-kit\.ts$/.test(file) || file === "test-preload.ts" || file.startsWith("scenarios/");

const isRunnerEntry = (file: string): boolean => file === "task/runner.ts" || file.endsWith("-runner.ts");

/** The tier of a module, its path relative to src/. */
function tierOf(file: string): number {
  if (file === "answers.ts") return ANSWERS_TIER;
  if (!file.includes("/") || isRunnerEntry(file)) return ENTRY_TIER;
  const tier = AREA_TIERS[file.split("/")[0]];
  if (tier === undefined) throw new Error(`${file}: its directory has no tier in the area order`);
  return tier;
}

/** The checked modules under src/, relative to it. */
const checkedModules = (): string[] =>
  [...new Bun.Glob("**/*.ts").scanSync(SRC)].filter((file) => !isExempt(file)).sort();

/** Every counted relative import of a module, resolved relative to src/. */
function importsOf(file: string): Import[] {
  const source = readFileSync(resolve(SRC, file), "utf8");
  const staticPaths = [...source.matchAll(STATIC_IMPORT)].map((match) => match[1]);
  const dynamicPaths = [...source.matchAll(DYNAMIC_IMPORT)]
    .map((match) => match[1])
    .filter((argument) => RELATIVE_LITERAL.test(argument))
    .map((argument) => argument.slice(1, -1));
  return [...staticPaths, ...dynamicPaths].map((path) => ({
    importer: file,
    imported: relative(SRC, resolve(SRC, dirname(file), path)),
  }));
}

/** Why an import breaks the order, or null when it keeps it. */
function violation({ importer, imported }: Import): string | null {
  if (isRunnerEntry(imported)) return `${importer} imports ${imported}: no module imports a runner entry`;
  const importerTier = tierOf(importer);
  const importedTier = tierOf(imported);
  if (importedTier <= importerTier) return null;
  return `${importer} (tier ${importerTier}) imports ${imported} (tier ${importedTier})`;
}

/** The dynamic imports of a module that are not a package name in a string literal. */
const unprovenDynamicImports = (file: string): string[] =>
  [...readFileSync(resolve(SRC, file), "utf8").matchAll(DYNAMIC_IMPORT)]
    .map((match) => match[1])
    .filter((argument) => !PACKAGE_LITERAL.test(argument))
    .map((argument) => `${file}: import(${argument})`);

test("every module under src/ imports only its own tier or a lower one", () => {
  const violations = checkedModules().flatMap(importsOf).map(violation).filter((found) => found !== null);
  expect(violations).toEqual([]);
});

test("a violation names the importing file and the imported path", () => {
  const cases: [Import, string | null][] = [
    [{ importer: "base/util.ts", imported: "wave/wave-record.ts" }, "base/util.ts (tier 0) imports wave/wave-record.ts (tier 4)"],
    [{ importer: "answers.ts", imported: "base/util.ts" }, "answers.ts (tier -1) imports base/util.ts (tier 0)"],
    [{ importer: "core.ts", imported: "task/runner.ts" }, "core.ts imports task/runner.ts: no module imports a runner entry"],
    [{ importer: "stats/plan-report.ts", imported: "views/cards.ts" }, null],
    [{ importer: "wave/wave-runner.ts", imported: "pi/tool.ts" }, null],
  ];
  for (const [found, expected] of cases) expect(violation(found)).toBe(expected);
});

test("the scan counts type-only, re-exported and dynamic relative imports", () => {
  const sample = [
    'import type { A } from "../wave/a.ts";',
    'export { B } from "./b.ts";',
    'import {\n  C,\n} from "../task/c.ts";',
    'const d = await import("../plan/d.ts");',
  ].join("\n");
  const paths = [...sample.matchAll(STATIC_IMPORT)].map((match) => match[1]);
  const dynamic = [...sample.matchAll(DYNAMIC_IMPORT)].map((match) => match[1]);
  expect(paths).toEqual(["../wave/a.ts", "./b.ts", "../task/c.ts"]);
  expect(dynamic).toEqual(['"../plan/d.ts"']);
});

test("no dynamic import of a relative path outside tests and the extension loader", () => {
  const dynamic = checkedModules()
    .filter((file) => file !== EXTENSION_LOADER)
    .flatMap(unprovenDynamicImports);
  expect(dynamic).toEqual([]);
});
