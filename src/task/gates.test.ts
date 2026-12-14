import { afterEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { failingTests, rerunsTrailer, runGates, testSelection, type GateRecord, type GateTree } from "./gates.ts";
import { readRunFacts } from "../base/run-facts.ts";
import { type CommandResult, runCommand } from "../base/run.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function result(exitCode: number | null, output = "", over: Partial<CommandResult> = {}): CommandResult {
  return { exitCode, killed: false, timedOut: false, durationMs: 5, stdout: "", stdoutTruncated: false, output, ...over };
}

/** A gate run of no wave: its fact lands outside every wave's facts. */
const NO_RECORD: GateRecord = { kind: "task", wave: null, plan: null, task: null };

/** A tree whose steps answer `results[argv[0]]` in turn, the runs of each counted in `runs`. */
function fakeTree(results: Record<string, CommandResult[]>, over: Partial<GateTree> = {}): GateTree & { runs: Record<string, number> } {
  const runs: Record<string, number> = {};
  const exec = async (argv: string[]) => {
    const name = argv[0];
    const count = runs[name] ?? 0;
    runs[name] = count + 1;
    const answers = results[name];
    return answers[Math.min(count, answers.length - 1)];
  };
  return { runs, root: "/tree", exec, cleanup: async () => result(0), recordAs: NO_RECORD, gatesQueue: [], stop: () => false, ...over };
}

describe("failingTests", () => {
  test("reads bun, jest, go and pytest failures, without timings or repeats; nothing it can read: no names", () => {
    const output = ["(pass) a > ok [1ms]", "(fail) a > b [12.50ms]", "  ✕ adds (3 ms)", "--- FAIL: TestX (0.01s)", "FAILED tests/t.py::test_y - boom", "(fail) a > b [1ms]"].join("\n");
    expect(failingTests(output)).toEqual(["a > b", "adds", "TestX", "tests/t.py::test_y"]);
    expect(failingTests("Error: something broke\n")).toEqual([]);
  });
});

describe("the gate fact", () => {
  test("a gate run leaves one fact: its kind, each step's time and exit, the tests its outputs count, the flaky names", async () => {
    const wave = crypto.randomUUID();
    const bunSummary = " 11 pass\n 1 fail\nRan 12 tests across 3 files. [1.20s]\n";
    const tree = fakeTree(
      {
        types: [result(0, "ok")],
        unit: [result(1, "(fail) slow > under load [9ms]\n"), result(0, " 12 pass\n 0 fail\nRan 12 tests across 3 files.\n")],
        suite: [result(1, `${bunSummary}`), result(2, "Tests: 2 failed, 8 passed, 10 total\n")],
      },
      { recordAs: { kind: "landing", wave, plan: "plan-a", task: null } },
    );
    await runGates([["types"], ["unit"], ["suite"], ["never"]], tree);
    const { gates } = await readRunFacts({ wave });
    expect(gates).toHaveLength(1);
    const [fact] = gates;
    expect(fact).toMatchObject({
      kind: "landing",
      wave,
      plan: "plan-a",
      task: null,
      steps: [
        { name: "types", durationMs: 5, exit: 0 },
        { name: "unit", durationMs: 10, exit: 0 },
        { name: "suite", durationMs: 10, exit: 2 },
      ],
      passed: false,
      tests: { run: 22, failed: 2 },
      flaky: ["slow > under load"],
    });
    expect(fact.queuedAt <= fact.startedAt && fact.startedAt <= fact.endedAt).toBe(true);
  });
});

describe("testSelection", () => {
  test.each([
    ["a count line", "ok\nfactory-tests: 12/103\ndone", { selected: 12, total: 103 }],
    ["an all line keeps its reason", "factory-tests: all bun.lock changed", { all: "bun.lock changed" }],
    ["the last of several wins", "factory-tests: all first\nfactory-tests: 3/9\r\nfactory-tests: 4/9 extra", { selected: 3, total: 9 }],
    ["malformed lines are ignored", "factory-tests: 3\nfactory-tests: all \nfactory-tests:  1/2\nfactory-tests: -1/2\nFactory-tests: 1/2", null],
    ["mid-line text is ignored", "run factory-tests: 1/2\n  factory-tests: 1/2", null],
    ["selected above total is ignored", "factory-tests: 1/5\nfactory-tests: 6/5", { selected: 1, total: 5 }],
    ["no line", "all good", null],
  ] as const)("%s", (_name, output, expected) => {
    expect(testSelection(output)).toEqual(expected);
  });
});

describe("runGates", () => {
  const reranItself = `(fail) x\n${rerunsTrailer([], ["src/b.test.ts"])}\n`;
  test.each([
    ["passes once", [result(0)], { verdict: "passed", runs: 1, exitCode: 0, flaky: undefined }],
    ["fails then passes: flaky with the failing test names", [result(1, "(fail) slow > under load [9ms]\n"), result(0, "all good")], { verdict: "flaky", runs: 2, exitCode: 0, flaky: ["slow > under load"] }],
    ["passes with a flaky trailer: once, flaky with the marked names", [result(0, `ok\n${rerunsTrailer(["src/a.test.ts"], [])}\n`)], { verdict: "flaky", runs: 1, exitCode: 0, flaky: ["src/a.test.ts"] }],
    ["fails twice", [result(1, "first"), result(2, "second")], { verdict: "failed", runs: 2, exitCode: 2, flaky: undefined }],
    ["exits 75: infra, no rerun", [result(75), result(0)], { verdict: "infra", runs: 1, exitCode: 75, flaky: undefined }],
    ["killed: no rerun", [result(null, "", { killed: true }), result(0)], { verdict: "failed", runs: 1, exitCode: null, flaky: undefined }],
    ["timed out: no rerun", [result(null, "", { killed: true, timedOut: true }), result(0)], { verdict: "failed", runs: 1, exitCode: null, flaky: undefined }],
    ["reran its own failures: not run again", [result(1, reranItself), result(0)], { verdict: "failed", runs: 1, exitCode: 1, flaky: undefined }],
  ] as const)("a step that %s", async (_name, answers, expected) => {
    const tree = fakeTree({ t: [...answers] });
    const run = await runGates([["t"]], tree);
    const actual: object = { verdict: run.verdict, runs: tree.runs.t, exitCode: run.steps[0].exitCode, flaky: run.steps[0].flaky };
    expect(actual).toEqual(expected);
    expect(run.failing === null).toBe(expected.verdict === "passed" || expected.verdict === "flaky");
  });

  test("a rerun step takes the time of both runs; the failing step carries its whole last output", async () => {
    const long = "x".repeat(10_000);
    const run = await runGates([["t"]], fakeTree({ t: [result(1), result(1, long)] }));
    expect(run.steps[0].durationMs).toBe(10);
    expect(run.failing?.output).toBe(long);
    expect(run.failing!.outputTail.length).toBeLessThan(long.length);
  });

  test("a task gate step keeps the selection of its whole output, the verdict stays the exit code's and the trailer keeps its meaning", async () => {
    const output = `factory-tests: 2/7\n${"x".repeat(10_000)}\n${rerunsTrailer(["src/a.test.ts"], [])}\n`;
    const taskRun = await runGates([["t"]], fakeTree({ t: [result(1, output)] }, { base: async () => "base" }));
    expect({ verdict: taskRun.verdict, selection: taskRun.steps[0].selection }).toEqual({ verdict: "failed", selection: { selected: 2, total: 7 } });
    const flakyRun = await runGates([["t"]], fakeTree({ t: [result(0, output)] }, { base: async () => "base" }));
    expect({ verdict: flakyRun.verdict, flaky: flakyRun.steps[0].flaky }).toEqual({ verdict: "flaky", flaky: ["src/a.test.ts"] });
    const mergeGatesRun = await runGates([["t"]], fakeTree({ t: [result(0, output)] }));
    expect(mergeGatesRun.steps[0].selection).toBeUndefined();
  });

  test("no rerun when stop says so", async () => {
    const tree = fakeTree({ t: [result(1), result(0)] }, { stop: () => true });
    expect((await runGates([["t"]], tree)).verdict).toBe("failed");
    expect(tree.runs.t).toBe(1);
  });

  test("stops at the first failing step", async () => {
    const tree = fakeTree({ a: [result(0)], b: [result(2, "boom")], c: [result(0)] });
    const run = await runGates([["a"], ["b"], ["c"]], tree);
    expect(run.steps.map((step) => step.argv[0])).toEqual(["a", "b"]);
    expect(run.failing?.argv).toEqual(["b"]);
    expect(tree.runs.c).toBeUndefined();
  });

  test("an empty root is a caller error", async () => {
    await expect(runGates([["t"]], fakeTree({ t: [result(0)] }, { root: "" }))).rejects.toThrow();
  });
});

describe("runGates on a real tree", () => {
  const gitIn = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

  /** A repo with `b.txt` committed. */
  function repo(): string {
    const root = mkdtempSync(join(tmpdir(), "factory-gates-"));
    dirs.push(root);
    gitIn(root, "init", "--quiet", "--initial-branch=main");
    gitIn(root, "config", "user.email", "t@t");
    gitIn(root, "config", "user.name", "t");
    writeFileSync(join(root, "b.txt"), "b\n");
    gitIn(root, "add", ".");
    gitIn(root, "commit", "--quiet", "-m", "base");
    return root;
  }

  function realTree(root: string, over: Partial<GateTree> = {}): GateTree {
    return { root, exec: runCommand, cleanup: runCommand, recordAs: NO_RECORD, gatesQueue: [], stop: () => false, ...over };
  }

  test("clean removes the gates' untracked output, also of a failing step", async () => {
    const root = repo();
    const run = await runGates([["sh", "-c", "touch out.txt; exit 3"]], realTree(root, { clean: true }));
    expect(run.verdict).toBe("failed");
    expect(existsSync(join(root, "out.txt"))).toBe(false);
    expect(existsSync(join(root, "b.txt"))).toBe(true);
  });

  /** Runs one step that copies its `FACTORY_BASE` and `FACTORY_CHANGED` (path and content) to a file outside `root`. */
  async function stepEnv(root: string, over: Partial<GateTree>) {
    const out = mkdtempSync(join(tmpdir(), "factory-gates-env-"));
    dirs.push(out);
    const script = `echo "\${FACTORY_BASE-unset}" > ${out}/base; echo "\${FACTORY_CHANGED-unset}" > ${out}/path; cp "\${FACTORY_CHANGED:-/dev/null}" ${out}/changed`;
    const run = await runGates([["sh", "-c", script]], realTree(root, over));
    const read = (name: string) => readFileSync(join(out, name), "utf8");
    return { verdict: run.verdict, base: read("base").trim(), path: read("path").trim(), changed: read("changed") };
  }

  test("a task gate step gets its base and the sorted file of every path that differs from it, outside the worktree", async () => {
    const root = repo();
    for (const name of ["committed", "staged", "unstaged", "deleted", "renamed"]) writeFileSync(join(root, `${name}.txt`), `${name}\n`);
    writeFileSync(join(root, ".gitignore"), "ignored.txt\n");
    gitIn(root, "add", ".");
    gitIn(root, "commit", "--quiet", "-m", "files");
    const base = gitIn(root, "rev-parse", "HEAD");
    writeFileSync(join(root, "committed.txt"), "changed\n");
    gitIn(root, "commit", "--quiet", "-am", "change");
    writeFileSync(join(root, "staged.txt"), "changed\n");
    gitIn(root, "add", "staged.txt");
    writeFileSync(join(root, "unstaged.txt"), "changed\n");
    unlinkSync(join(root, "deleted.txt"));
    renameSync(join(root, "renamed.txt"), join(root, "moved.txt"));
    mkdirSync(join(root, "dir"));
    writeFileSync(join(root, "dir", "untracked.txt"), "new\n");
    writeFileSync(join(root, "ignored.txt"), "ignored\n");

    const env = await stepEnv(root, { base: async () => "HEAD~1" });
    expect(env.verdict).toBe("passed");
    expect(env.base).toBe(base);
    expect(env.changed).toBe(["committed.txt", "deleted.txt", "dir/untracked.txt", "moved.txt", "renamed.txt", "staged.txt", "unstaged.txt", ""].join("\n"));
    expect(env.path.startsWith(root)).toBe(false);
    expect(existsSync(env.path)).toBe(false);
  });

  test.each([
    ["an unresolvable base", { base: async () => "0".repeat(40) }],
    ["no base", {}],
  ])("%s: the step runs and passes without FACTORY_BASE and FACTORY_CHANGED", async (_name, over) => {
    expect(await stepEnv(repo(), over)).toEqual({ verdict: "passed", base: "unset", path: "unset", changed: "" });
  });
});
