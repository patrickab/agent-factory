import { afterAll, beforeEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { git, GIT_ENV, restoreEnv } from "./core-test-kit.ts";
import { publish } from "./release.ts";

const scratch = mkdtempSync(join(tmpdir(), "factory-release-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const savedEnv = { ...process.env };
afterAll(() => restoreEnv(savedEnv));

let caseDir = "";
let repo = "";
let counter = 0;

const releases = () => join(caseDir, "agent", "factory", "releases");
const currentCommit = () => readlinkSync(join(releases(), "current"));

/** Writes `files` into the repo and commits them; returns the commit. */
function commit(files: Record<string, string>): string {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "change");
  return git(repo, "rev-parse", "HEAD");
}

/** A repo whose package depends on a local package, with its lockfile: installs without the network. */
function initialCommit(): string {
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, ".gitignore"), "node_modules\n");
  mkdirSync(join(repo, "dep"));
  writeFileSync(join(repo, "dep", "package.json"), JSON.stringify({ name: "dep", version: "1.0.0" }));
  writeFileSync(join(repo, "package.json"), JSON.stringify({ name: "app", dependencies: { dep: "file:./dep" } }));
  execFileSync("bun", ["install"], { cwd: repo, stdio: "ignore" });
  return commit({ "app.txt": "first\n" });
}

beforeEach(() => {
  counter += 1;
  caseDir = join(scratch, `case-${counter}`);
  repo = join(caseDir, "repo");
  mkdirSync(repo, { recursive: true });
  Object.assign(process.env, { PI_CODING_AGENT_DIR: join(caseDir, "agent"), ...GIT_ENV });
});

test("Publish builds the commit's tree with its dependencies and points current at it", async () => {
  const first = initialCommit();
  await publish(repo, first);
  const release = join(releases(), first);
  expect(currentCommit()).toBe(first);
  expect(readFileSync(join(release, "app.txt"), "utf8")).toBe("first\n");
  expect(existsSync(join(release, "node_modules", "dep", "package.json"))).toBe(true);
  expect(existsSync(join(release, ".git"))).toBe(false);
});

test("current moves to a descendant and never back to an ancestor, whose release is still built", async () => {
  const first = initialCommit();
  const second = commit({ "app.txt": "second\n" });
  await publish(repo, second);
  await publish(repo, first);
  expect(currentCommit()).toBe(second);
  expect(existsSync(join(releases(), first, "app.txt"))).toBe(true);
  const third = commit({ "app.txt": "third\n" });
  await publish(repo, third);
  expect(currentCommit()).toBe(third);
});

test("a failing build leaves current and no release of the commit, and its error names the commit and step", async () => {
  const first = initialCommit();
  await publish(repo, first);
  const unlocked = commit({ "package.json": JSON.stringify({ name: "app", dependencies: { dep: "file:./dep", other: "file:./dep" } }) });
  const failure = await publish(repo, unlocked).then(() => null, (error: Error) => error.message);
  expect(failure).toContain(unlocked);
  expect(failure).toContain("bun install");
  expect(currentCommit()).toBe(first);
  expect(existsSync(join(releases(), unlocked))).toBe(false);
});

test("a one-time script the range adds runs once, from the new release, before the switch", async () => {
  const first = initialCommit();
  await publish(repo, first);
  const runLog = join(caseDir, "script-runs.log");
  const script = `import { appendFileSync, readlinkSync } from "node:fs";
appendFileSync(${JSON.stringify(runLog)}, process.cwd() + " " + readlinkSync(${JSON.stringify(join(releases(), "current"))}) + "\\n");
`;
  const second = commit({ "scripts/migrate-example.ts": script });
  await publish(repo, second);
  const third = commit({ "app.txt": "third\n" });
  await publish(repo, third);
  expect(currentCommit()).toBe(third);
  expect(readFileSync(runLog, "utf8")).toBe(`${join(releases(), second)} ${first}\n`);
});
