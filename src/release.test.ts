import { afterAll, beforeEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { git, GIT_ENV, restoreEnv } from "./task/core-test-kit.ts";
import { promote, rollback, status } from "./release.ts";

const scratch = mkdtempSync(join(tmpdir(), "factory-release-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const savedEnv = { ...process.env };
afterAll(() => restoreEnv(savedEnv));

let caseDir = "";
let repo = "";
let counter = 0;

const releases = () => join(caseDir, "agent", "factory", "releases");
const currentCommit = () => readlinkSync(join(releases(), "current"));
const previousCommit = () => readlinkSync(join(releases(), "previous"));
/** Promotes with a check that passes: the test repo has no CLI of its own. */
const PASSING = { sound: async () => {}, readsLiveState: async () => {} };
const publish = (path: string, commit: string) => promote(path, commit, PASSING);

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

test("Promote builds the commit's tree with its dependencies and points current at it", async () => {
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

test("a release whose scenarios fail runs no one-time script and is never current", async () => {
  const first = initialCommit();
  await publish(repo, first);
  const second = commit({ "scripts/migrate-example.ts": "export {};\n" });
  const unsound = { ...PASSING, sound: async () => { throw new Error("a scenario failed"); } };
  const failure = await promote(repo, second, unsound).then(() => null, (error: Error) => error.message);
  expect(failure).toContain("a scenario failed");
  expect(failure).not.toContain("scripts/migrate-example.ts");
  expect(currentCommit()).toBe(first);
});

test("a release that fails its check is built, never current, and the error names the one-time scripts that ran", async () => {
  const first = initialCommit();
  await publish(repo, first);
  const second = commit({ "scripts/migrate-example.ts": "export {};\n" });
  const unreadable = { ...PASSING, readsLiveState: async () => { throw new Error("cannot read the state"); } };
  const failure = await promote(repo, second, unreadable).then(() => null, (error: Error) => error.message);
  expect(failure).toContain("cannot read the state");
  expect(failure).toContain(`current stays ${first}`);
  expect(failure).toContain("scripts/migrate-example.ts");
  expect(currentCommit()).toBe(first);
  expect(existsSync(join(releases(), second))).toBe(true);
});

test("a promotion keeps the release it left as previous, and rollback swaps the two", async () => {
  const first = initialCommit();
  await publish(repo, first);
  const second = commit({ "scripts/migrate-example.ts": "export {};\n" });
  await publish(repo, second);
  expect(previousCommit()).toBe(first);
  const answer = await rollback(repo);
  expect(currentCommit()).toBe(first);
  expect(previousCommit()).toBe(second);
  expect(answer).toContain("scripts/migrate-example.ts");
});

test("rollback without a previous release is refused", async () => {
  await publish(repo, initialCommit());
  expect(await rollback(repo).then(() => null, (error: Error) => error.message)).toContain("no previous release");
});

test("a promotion removes a release older than previous once it is 30 days old, an open session's younger one stays", async () => {
  const first = initialCommit();
  await publish(repo, first);
  const second = commit({ "app.txt": "second\n" });
  await publish(repo, second);
  const third = commit({ "app.txt": "third\n" });
  await publish(repo, third);
  expect(existsSync(join(releases(), first))).toBe(true);
  const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
  utimesSync(join(releases(), first), old, old);
  const fourth = commit({ "app.txt": "fourth\n" });
  await publish(repo, fourth);
  expect(existsSync(join(releases(), first))).toBe(false);
  expect(existsSync(join(releases(), second))).toBe(true);
});

test("status names the current release and the commits waiting for a promotion", async () => {
  const first = initialCommit();
  await publish(repo, first);
  commit({ "app.txt": "second\n" });
  const answer = await status(repo);
  expect(answer).toContain(`current: ${first}`);
  expect(answer).toContain("waiting: 1 commits");
});
