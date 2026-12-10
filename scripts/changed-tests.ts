#!/usr/bin/env bun
/**
 * The test gate (`task_gates`, `merge_gates`): runs the test files a change reaches, one `bun test` process per file,
 * several at once. The change starts at `$FACTORY_BASE`, else at the merge base with the default branch; `--all`, or
 * no base, runs every test file. The end-to-end scenarios (`src/scenarios/`) run in neither: they start the real `pi`
 * and take as long as the rest together, so they are the release's check (`bun run promote`); `--scenarios` runs them. `$FACTORY_TESTS` (space-separated files) runs exactly those that exist: the factory's
 * check whether a failure is the base's.
 * - Reached: a changed test, the test next to a changed source, every test that imports a changed file (transitively)
 * - A failed file runs once more alone and passes as flaky; every rerun file is named in the gate helper's trailer
 *   (the output's last line), so the helper does not run the whole step again
 * - A failing run prints only each failed file's first error lines: the factory keeps just the output's tail
 *   (`ERROR_TAIL_CHARS`); the full output goes to a log under the OS temp dir, which outlives a proof's worktree
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { rerunsTrailer } from "../src/task/gates.ts";
import { CommandRunner } from "../src/base/run.ts";
import { SCENARIOS_DIR } from "../src/release.ts";

const SOURCE = /\.(ts|tsx|mts|js|mjs)$/;
const TEST = /\.test\.(ts|tsx|mts|js|mjs)$/;
const isScenario = (path: string): boolean => path.startsWith(`${SCENARIOS_DIR}/`);
const FIRST_ERROR_LINES = 6;
const MAX_ERROR_LINE_CHARS = 200;
/** Where a failure starts in `bun test` output: its error message, or the `(fail)` line of a test that timed out. */
const FAILURE_START = /^(error:|\(fail\))/;
/** What ends a failure: the next test's source excerpt or result, a separator, the summary. */
const FAILURE_END = /^(\d+ \||\(pass\)|-{3,}|\s*\d+ (pass|fail)$)/;
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g;

/** The repo-relative paths `content` (the file at `path`) imports relatively, resolved against `exists`. */
export function relativeImports(path: string, content: string, exists: (path: string) => boolean): string[] {
  const found: string[] = [];
  for (const match of content.matchAll(IMPORT)) {
    const raw = normalize(join(dirname(path), match[1]));
    const candidates = SOURCE.test(raw) ? [raw] : [`${raw}.ts`, `${raw}.tsx`, join(raw, "index.ts"), raw];
    // A file the change deleted still names its importers: the first candidate stands for it.
    found.push(candidates.find(exists) ?? candidates[0]);
  }
  return found;
}

/**
 * The test files `changed` reaches among `sources` (repo-relative path -> content, every source file of the tree),
 * sorted. Only tests that exist in `sources` are returned.
 */
export function reachedTests(changed: string[], sources: Map<string, string>): string[] {
  const exists = (path: string) => sources.has(path);
  const importers = new Map<string, string[]>();
  for (const [path, content] of sources) {
    for (const target of relativeImports(path, content, exists)) {
      const list = importers.get(target) ?? [];
      list.push(path);
      importers.set(target, list);
    }
  }
  const reached = new Set<string>();
  const queue = [...changed.map(normalize)];
  while (queue.length > 0) {
    const path = queue.pop()!;
    if (reached.has(path)) continue;
    reached.add(path);
    queue.push(...(importers.get(path) ?? []));
  }
  const tests = new Set<string>();
  for (const path of reached) {
    if (TEST.test(path)) tests.add(path);
    else if (SOURCE.test(path)) tests.add(path.replace(SOURCE, ".test.$1"));
  }
  return [...tests].filter(exists).sort();
}

function git(root: string, args: string[]): string[] {
  const result = Bun.spawnSync(["git", ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString().trim()}`);
  return result.stdout.toString().split("\0").filter((path) => path !== "");
}

/** The test files the change since `base` reaches in the checkout at `root`. A rename counts as both its paths. */
export function changedTests(root: string, base: string): string[] {
  const untracked = git(root, ["ls-files", "-z", "--others", "--exclude-standard"]);
  const changed = [...git(root, ["diff", "--name-only", "--no-renames", "-z", base]), ...untracked];
  const sources = new Map<string, string>();
  for (const path of [...git(root, ["ls-files", "-z"]), ...untracked]) {
    if (SOURCE.test(path) && existsSync(join(root, path))) sources.set(path, readFileSync(join(root, path), "utf8"));
  }
  return reachedTests(changed, sources);
}

/** The commit a merge gate's change starts from: the merge base with the default branch (origin's HEAD, `main`, `master`), null when none resolves. */
export function defaultBase(root: string): string | null {
  for (const ref of ["origin/HEAD", "main", "master"]) {
    const result = Bun.spawnSync(["git", "merge-base", "HEAD", ref], { cwd: root, stdout: "pipe", stderr: "pipe" });
    if (result.exitCode === 0) return result.stdout.toString().trim();
  }
  return null;
}

export function allTests(root: string): string[] {
  return [...git(root, ["ls-files", "-z"]), ...git(root, ["ls-files", "-z", "--others", "--exclude-standard"])].filter((path) => TEST.test(path) && existsSync(join(root, path))).sort();
}

/** How many test files run at once: `FACTORY_TEST_JOBS`, else every core (a single test slot by default on small machines, the files run under `nice`). */
export function jobCount(env: Record<string, string | undefined>, cores: number): number {
  const asked = Number(env.FACTORY_TEST_JOBS);
  return Number.isInteger(asked) && asked > 0 ? asked : cores;
}

/** `leftProcess`: a process the file's run left behind still held its output when the run exited. */
export interface FileResult { file: string; passed: boolean; output: string; seconds: number; leftProcess: boolean }

/**
 * Runs `files`, one `bun test` process per file, `jobs` at once and at low priority, the larger files first.
 * A file that fails is run once more alone after the others: passing then, it passes and is named flaky (a test that
 * only fails beside others is a timing problem, not a broken change).
 * A file's run ends when its `bun test` exits, not when a process it left behind lets go of the output.
 */
export async function runFiles(root: string, files: string[], jobs: number): Promise<{ results: FileResult[]; flaky: string[] }> {
  const size = (file: string) => readFileSync(join(root, file)).length;
  const queue = [...files].sort((a, b) => size(b) - size(a));
  const runner = new CommandRunner();
  const stop = () => { runner.cancel(); process.exit(130); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  const runOne = async (file: string): Promise<FileResult> => {
    const run = await runner.run(["nice", "-n", "10", "bun", "test", `./${file}`], { cwd: root });
    return { file, passed: run.exitCode === 0, output: run.output, seconds: run.durationMs / 1000, leftProcess: run.pipesLeftOpen === true };
  };
  const results: FileResult[] = [];
  const worker = async () => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) results.push(await runOne(file));
  };
  await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, worker));
  const flaky: string[] = [];
  for (const failed of results.filter((result) => !result.passed)) {
    const again = await runOne(failed.file);
    if (!again.passed) continue;
    flaky.push(failed.file);
    Object.assign(failed, again);
  }
  process.off("SIGINT", stop);
  process.off("SIGTERM", stop);
  return { results: results.sort((a, b) => a.file.localeCompare(b.file)), flaky };
}

/** The first failure's opening lines in one file's `bun test` output, blank lines dropped; from the output's start when no failure is marked. */
export function firstErrorLines(output: string): string[] {
  const lines = output.split("\n").map((line) => line.trimEnd());
  const start = Math.max(0, lines.findIndex((line) => FAILURE_START.test(line)));
  const failure: string[] = [];
  for (const line of lines.slice(start)) {
    if (failure.length === FIRST_ERROR_LINES || (failure.length > 0 && FAILURE_END.test(line))) break;
    if (line !== "") failure.push(line.slice(0, MAX_ERROR_LINE_CHARS));
  }
  return failure;
}

/** The gate helper's trailer (`innerReruns`): the files that passed only alone (`flaky`) and those that failed alone too (`reran`); null when none reran. */
export function gateMarks(results: readonly FileResult[], flaky: readonly string[]): string | null {
  return rerunsTrailer(flaky, results.filter((result) => !result.passed).map((result) => result.file));
}

if (import.meta.main) {
  const root = git(process.cwd(), ["rev-parse", "--show-toplevel"])[0].trim();
  const everything = process.argv.includes("--all");
  const base = everything ? null : process.env.FACTORY_BASE || defaultBase(root);
  // No base (no default branch to compare with): everything runs, the safe side.
  const named = process.env.FACTORY_TESTS?.split(" ").filter((file) => file !== "" && existsSync(join(root, file)));
  const everydayTests = () => (base ? changedTests(root, base) : allTests(root)).filter((file) => !isScenario(file));
  const tests = named ?? (process.argv.includes("--scenarios") ? allTests(root).filter(isScenario) : everydayTests());
  if (tests.length === 0) {
    console.log(`changed-tests: the change since ${base?.slice(0, 12)} reaches no test`);
    process.exit(0);
  }
  const jobs = jobCount(process.env, navigator.hardwareConcurrency);
  console.log(`changed-tests: ${tests.length} test file(s)${base ? ` reached since ${base.slice(0, 12)}` : " (all)"}, ${jobs} at once`);
  // The tests run without FACTORY_BASE: it is this gate's input, and tests that check a command's environment would see it.
  delete process.env.FACTORY_BASE;
  delete process.env.FACTORY_TESTS;
  const started = Date.now();
  const { results, flaky } = await runFiles(root, tests, jobs);
  const failed = results.filter((result) => !result.passed);
  if (failed.length > 0) {
    const log = join(tmpdir(), `changed-tests-${Date.now()}-${process.pid}.log`);
    writeFileSync(log, failed.map((result) => `== ${result.file}: failed\n${result.output.trimEnd()}\n`).join("\n"));
    for (const result of failed) console.log(`\n== ${result.file}: failed\n${firstErrorLines(result.output).join("\n")}`);
    console.log(`\nchanged-tests: full output of the failed files: ${log}`);
  } else {
    for (const result of results) console.log(`ok ${result.file} ${result.seconds.toFixed(1)}s${flaky.includes(result.file) ? " (flaky: failed beside the others, passed alone)" : ""}`);
  }
  console.log(`changed-tests: ${results.length - failed.length} passed, ${failed.length} failed in ${((Date.now() - started) / 1000).toFixed(0)}s${failed.length > 0 ? `: ${failed.map((result) => result.file).join(" ")}` : ""}`);
  const leaking = results.filter((result) => result.leftProcess).map((result) => result.file);
  if (leaking.length > 0) console.log(`changed-tests: left a process holding the output: ${leaking.join(" ")}`);
  // The last line: the gate helper reads its trailer there only.
  const trailer = gateMarks(results, flaky);
  if (trailer !== null) console.log(trailer);
  process.exit(failed.length === 0 ? 0 : 1);
}
