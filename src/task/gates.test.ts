import { afterEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { failingTests, rerunsTrailer, runGates, type GateTree } from "./gates.ts";
import { type CommandResult, runCommand } from "../base/run.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function result(exitCode: number | null, output = "", over: Partial<CommandResult> = {}): CommandResult {
  return { exitCode, killed: false, timedOut: false, durationMs: 5, stdout: "", stdoutTruncated: false, output, ...over };
}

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
  return { runs, root: "/tree", exec, cleanup: async () => result(0), gatesQueue: [], stop: () => false, ...over };
}

describe("failingTests", () => {
  test("reads bun, jest, go and pytest failures, without timings or repeats; nothing it can read: no names", () => {
    const output = ["(pass) a > ok [1ms]", "(fail) a > b [12.50ms]", "  ✕ adds (3 ms)", "--- FAIL: TestX (0.01s)", "FAILED tests/t.py::test_y - boom", "(fail) a > b [1ms]"].join("\n");
    expect(failingTests(output)).toEqual(["a > b", "adds", "TestX", "tests/t.py::test_y"]);
    expect(failingTests("Error: something broke\n")).toEqual([]);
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

  /** A repo on branch `task`, one commit past `main`: the task's base is main's commit. */
  function repo(): { root: string; base: string } {
    const root = mkdtempSync(join(tmpdir(), "factory-gates-"));
    dirs.push(root);
    gitIn(root, "init", "--quiet", "--initial-branch=main");
    gitIn(root, "config", "user.email", "t@t");
    gitIn(root, "config", "user.name", "t");
    writeFileSync(join(root, "a.txt"), "a\n");
    gitIn(root, "add", ".");
    gitIn(root, "commit", "--quiet", "-m", "base");
    const base = gitIn(root, "rev-parse", "HEAD");
    gitIn(root, "checkout", "--quiet", "-b", "task");
    writeFileSync(join(root, "b.txt"), "b\n");
    gitIn(root, "add", ".");
    gitIn(root, "commit", "--quiet", "-m", "change");
    return { root, base };
  }

  function realTree(root: string, base: string, over: Partial<GateTree> = {}): GateTree {
    return { root, exec: runCommand, cleanup: runCommand, gatesQueue: [], base: { task: { mainBranch: "main", baseSha: base }, afterCreate: [] }, stop: () => false, ...over };
  }

  /** Names `files` failing in its trailer; on the base (`FACTORY_TESTS` set) only `redOnBase` fail. */
  const step = (files: string[], redOnBase: string[]) => [
    "sh",
    "-c",
    `if [ -n "$FACTORY_TESTS" ]; then reran='${JSON.stringify(redOnBase)}'; else reran='${JSON.stringify(files)}'; fi; echo "gate-reruns: {\\"flaky\\":[],\\"reran\\":$reran}"; exit 1`,
  ];

  test.each([
    ["every failing file red on the base too: base_red", ["x.test.ts"], ["x.test.ts"], { verdict: "base_red", baseRed: ["x.test.ts"] }],
    ["some red on the base: failed with those", ["x.test.ts", "y.test.ts"], ["x.test.ts"], { verdict: "failed", baseRed: ["x.test.ts"] }],
    ["none red on the base: failed", ["x.test.ts"], [], { verdict: "failed", baseRed: [] }],
  ] as const)("%s", async (_name, files, redOnBase, expected) => {
    const { root, base } = repo();
    const run = await runGates([step([...files], [...redOnBase])], realTree(root, base));
    const actual: object = { verdict: run.verdict, baseRed: run.baseRed };
    expect(actual).toEqual(expected);
    // The base worktree is gone.
    expect(gitIn(root, "worktree", "list").split("\n")).toHaveLength(1);
  });

  test("clean removes the gates' untracked output, also of a failing step", async () => {
    const { root, base } = repo();
    const run = await runGates([["sh", "-c", "touch out.txt; exit 3"]], realTree(root, base, { clean: true }));
    expect(run.verdict).toBe("failed");
    expect(existsSync(join(root, "out.txt"))).toBe(false);
    expect(existsSync(join(root, "b.txt"))).toBe(true);
  });
});
