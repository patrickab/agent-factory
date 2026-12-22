#!/usr/bin/env bun
/**
 * The test gate (`task_gates`, `merge_gates`): runs the test files repo-map says the change can affect (contract
 * repo-map-affected-tests), one `bun test` process per file, several at once. The change is the list of paths in
 * `$FACTORY_CHANGED` (contract task-gate-env); `--all`, unset variables, repo-map's `all` or a repo-map failure run
 * every test file, an empty answer none. The end-to-end scenarios (`src/scenarios/`) run in neither: they start the
 * real `pi` and take as long as the rest together, so they are the release's check: `bun run promote` runs them, by hand `bun run scenarios`.
 * - Prints the selection line (`factory-tests: <selected>/<total>` or `factory-tests: all <reason>`) before the trailer
 * - Neither FACTORY_BASE nor FACTORY_CHANGED reaches the tests: tests that check a command's environment would see them
 * - A failed file runs once more alone and passes as flaky; every rerun file is named in the gate helper's trailer
 *   (the output's last line), so the helper does not run the whole step again
 * - A failing run prints only each failed file's first error lines: the factory keeps just the output's tail
 *   (`ERROR_TAIL_CHARS`); the full output goes to a log under the OS temp dir, which outlives a proof's worktree
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { affectedTests, type AffectedTests } from "memory-store/repo-map";
import { rerunsTrailer } from "../src/task/gates.ts";
import { CommandRunner } from "../src/base/run.ts";
import { SCENARIOS_DIR } from "../src/release.ts";

const TEST = /\.test\.(ts|tsx|mts|js|mjs)$/;
const isScenario = (path: string): boolean => path.startsWith(`${SCENARIOS_DIR}/`);
const SELECTION_MARK = "factory-tests: ";
const FIRST_ERROR_LINES = 6;
const MAX_ERROR_LINE_CHARS = 200;
/** Where a failure starts in `bun test` output: its error message, or the `(fail)` line of a test that timed out. */
const FAILURE_START = /^(error:|\(fail\))/;
/** What ends a failure: the next test's source excerpt or result, a separator, the summary. */
const FAILURE_END = /^(\d+ \||\(pass\)|-{3,}|\s*\d+ (pass|fail)$)/;

function git(root: string, args: string[]): string[] {
  const result = Bun.spawnSync(["git", ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString().trim()}`);
  return result.stdout.toString().split("\0").filter((path) => path !== "");
}

export function allTests(root: string): string[] {
  return [...git(root, ["ls-files", "-z"]), ...git(root, ["ls-files", "-z", "--others", "--exclude-standard"])].filter((path) => TEST.test(path) && existsSync(join(root, path))).sort();
}

const runEverything = (reason: string): AffectedTests => ({ all: true, reason, tests: [] });

/** repo-map's answer for the paths listed in `$FACTORY_CHANGED`; `all` when the variables are unset or repo-map fails. */
async function selectTests(root: string): Promise<AffectedTests> {
  const changedList = process.env.FACTORY_CHANGED;
  if (changedList === undefined || process.env.FACTORY_BASE === undefined) return runEverything("FACTORY_BASE and FACTORY_CHANGED are unset");
  const changedPaths = readFileSync(changedList, "utf8").split("\n").filter((path) => path !== "");
  try {
    return await affectedTests(root, { changedPaths });
  } catch (error) {
    // The contract's failure case: no answer, so every test runs; never an empty selection.
    return runEverything(`repo-map failed: ${error instanceof Error ? error.message : String(error)}`);
  }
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
  const everyTest = allTests(root).filter((file) => !isScenario(file));
  const selection = process.argv.includes("--all") ? runEverything("--all") : await selectTests(root);
  // Only existing non-scenario tests run, so the selected count never exceeds the total.
  const tests = selection.all ? everyTest : selection.tests.filter((file) => everyTest.includes(file));
  const selectionLine = selection.all
    ? `${SELECTION_MARK}all ${selection.reason.replace(/\s+/g, " ")}`
    : `${SELECTION_MARK}${tests.length}/${everyTest.length}`;
  if (tests.length === 0) {
    console.log("changed-tests: the change affects no test");
    console.log(selectionLine);
    process.exit(0);
  }
  const jobs = jobCount(process.env, navigator.hardwareConcurrency);
  console.log(`changed-tests: ${tests.length} test file(s)${selection.all ? ` (all: ${selection.reason})` : " affected by the change"}, ${jobs} at once`);
  delete process.env.FACTORY_BASE;
  delete process.env.FACTORY_CHANGED;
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
  console.log(selectionLine);
  // The last line: the gate helper reads its trailer there only.
  const trailer = gateMarks(results, flaky);
  if (trailer !== null) console.log(trailer);
  process.exit(failed.length === 0 ? 0 : 1);
}
