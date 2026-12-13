/** Tests of the test gate (scripts/changed-tests.ts): which files a change selects through repo-map, how they run, what a failing run prints. */
import { afterAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { RERUNS_MARK } from "../src/task/gates.ts";
import { allTests, runFiles } from "./changed-tests.ts";

describe("the gate selects what repo-map answers for $FACTORY_CHANGED", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-changed-tests-")));
  const changedList = join(mkdtempSync(join(tmpdir(), "factory-changed-list-")), "changed");
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(dirname(changedList), { recursive: true, force: true });
  });
  const script = join(import.meta.dir, "changed-tests.ts");
  /** A test file that logs its run, and whether it saw a factory gate variable, to `ran.log`. */
  const loggingTest = (file: string, body: string) =>
    `import { expect, test } from "bun:test";\nimport { appendFileSync } from "node:fs";\n${body}\n` +
    `test("logs", () => { appendFileSync("ran.log", "${file}" + ("FACTORY_BASE" in process.env || "FACTORY_CHANGED" in process.env ? " saw a gate variable" : "") + "\\n"); });\n`;
  const TREE: Record<string, string> = {
    ".gitignore": "ran.log\n",
    "README.md": "# fixture\n",
    "src/a.ts": "export const a = 1;\n",
    "src/a.test.ts": loggingTest("src/a.test.ts", 'import { a } from "./a.ts";'),
    "src/bad.ts": "export const bad = 1;\n",
    "src/bad.test.ts": loggingTest("src/bad.test.ts", 'import { bad } from "./bad.ts";\ntest("fails", () => expect(bad).toBe(2));'),
    "src/other.test.ts": loggingTest("src/other.test.ts", ""),
  };
  const gitIn = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });
  for (const [path, text] of Object.entries(TREE)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  gitIn("init", "--quiet");
  gitIn("add", "-A");
  gitIn("-c", "user.name=Factory Test", "-c", "user.email=factory@test.invalid", "commit", "--quiet", "-m", "x");
  writeFileSync(join(root, "src/untracked.ts"), "export const u = 1;\n");
  const base = gitIn("rev-parse", "HEAD").toString().trim();

  test.each([
    { name: "an affected test", changed: ["src/a.ts"], ran: ["src/a.test.ts"], selection: "factory-tests: 1/3", exitCode: 0 },
    { name: "an empty answer", changed: ["README.md"], ran: [], selection: "factory-tests: 0/3", exitCode: 0 },
    { name: "a failing affected test", changed: ["src/bad.ts"], ran: ["src/bad.test.ts"], selection: "factory-tests: 1/3", exitCode: 1 },
    { name: "repo-map answers all", changed: ["src/untracked.ts"], ran: ["src/a.test.ts", "src/bad.test.ts", "src/other.test.ts"], selection: "factory-tests: all ", exitCode: 1 },
    { name: "the variables unset", changed: null, ran: ["src/a.test.ts", "src/bad.test.ts", "src/other.test.ts"], selection: "factory-tests: all ", exitCode: 1 },
  ])("$name", ({ changed, ran, selection, exitCode }) => {
    rmSync(join(root, "ran.log"), { force: true });
    const env: Record<string, string | undefined> = { ...process.env, FACTORY_BASE: undefined, FACTORY_CHANGED: undefined };
    if (changed !== null) {
      writeFileSync(changedList, changed.map((path) => `${path}\n`).join(""));
      Object.assign(env, { FACTORY_BASE: base, FACTORY_CHANGED: changedList });
    }
    const run = Bun.spawnSync(["bun", script], { cwd: root, env, stdout: "pipe", stderr: "pipe" });
    const lines = run.stdout.toString().trimEnd().split("\n");
    const ranLog = existsSync(join(root, "ran.log")) ? readFileSync(join(root, "ran.log"), "utf8") : "";
    // A failing file runs twice: once beside the others, once alone.
    const ranFiles = [...new Set(ranLog.split("\n").filter((line) => line !== ""))].sort();
    expect(ranFiles).toEqual([...ran]);
    expect(run.exitCode).toBe(exitCode);
    const selectionLines = lines.filter((line) => line.startsWith("factory-tests: "));
    expect(selectionLines).toHaveLength(1);
    expect(selectionLines[0].startsWith(selection)).toBe(true);
    const hasTrailer = lines.at(-1)!.startsWith(RERUNS_MARK);
    expect(hasTrailer).toBe(exitCode !== 0);
    expect(lines.at(hasTrailer ? -2 : -1)).toBe(selectionLines[0]);
  }, 60_000);
});

test("allTests: every test file of the checkout, tracked or new; not an ignored or a deleted one", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-all-tests-")));
  try {
    const gitIn = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });
    gitIn("init", "--quiet");
    for (const path of [".gitignore", "a.test.ts", "src/b.test.ts", "src/b.ts", "gone.test.ts"]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), path === ".gitignore" ? "ignored.test.ts\n" : "");
    }
    gitIn("add", "-A");
    gitIn("-c", "user.name=Factory Test", "-c", "user.email=factory@test.invalid", "commit", "--quiet", "-m", "x");
    rmSync(join(root, "gone.test.ts"));
    for (const path of ["new.test.ts", "ignored.test.ts"]) writeFileSync(join(root, path), "");
    expect(allTests(root)).toEqual(["a.test.ts", "new.test.ts", "src/b.test.ts"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("running the reached files", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "changed-tests-run-")));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" }).toString().trim();
  git("init", "-q", "-b", "main");
  write("ok.test.ts", 'import { expect, test } from "bun:test";\ntest("ok", () => expect(1).toBe(1));\n');
  write("bad.test.ts", 'import { expect, test } from "bun:test";\ntest("bad", () => expect(1).toBe(2));\n');
  // Fails on its first run only: the marker file it leaves makes the second one pass.
  write("once.test.ts", 'import { expect, test } from "bun:test";\nimport { existsSync, writeFileSync } from "node:fs";\ntest("once", () => { const seen = existsSync("seen"); writeFileSync("seen", ""); expect(seen).toBe(true); });\n');
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "base");

  test("a failing file fails with its output, a file that passes alone on its second run is flaky", async () => {
    const { results, flaky } = await runFiles(root, ["ok.test.ts", "bad.test.ts", "once.test.ts"], 2);
    expect(results.map((result) => [result.file, result.passed])).toEqual([["bad.test.ts", false], ["ok.test.ts", true], ["once.test.ts", true]]);
    expect(results[0].output).toContain("bad");
    expect(flaky).toEqual(["once.test.ts"]);
  });

  test("a file that leaves a process holding its output ends when bun test exits and is named", async () => {
    write("leak.test.ts", 'import { test } from "bun:test";\nimport { writeFileSync } from "node:fs";\ntest("leak", () => { const sleep = Bun.spawn(["sleep", "30"], { stdout: "inherit", stderr: "inherit" }); sleep.unref(); writeFileSync("sleep.pid", String(sleep.pid)); });\n');
    const [result] = (await runFiles(root, ["leak.test.ts"], 1)).results;
    process.kill(Number(readFileSync(join(root, "sleep.pid"), "utf8")), "SIGKILL");
    expect(result).toMatchObject({ passed: true, leftProcess: true });
    expect(result.seconds).toBeLessThan(10);
  });
});
