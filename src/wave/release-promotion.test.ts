import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { callAction } from "../core.ts";
import { caseDir, failure, fakeRecord, git, runnerHolding, until, useCoreFixture } from "../task/core-test-kit.ts";
import { taskLockPath, writeTask } from "../task/tasks.ts";
import type { Promotion, ReleaseStatus } from "./release-promotion.ts";

useCoreFixture();

const PROMOTION_TIMEOUT_MS = 120_000;
const scenario = (passes: boolean) => `import { expect, test } from "bun:test";\ntest("scenario", () => expect(${passes}).toBe(true));\n`;

const releases = () => join(caseDir, "agent", "factory", "releases");
const currentRelease = () => readlinkSync(join(releases(), "current"));
const status = async (repo: string) => (await callAction("release.status", { repo })) as ReleaseStatus;
const promote = async (repo: string) => (await callAction("release.promote", { repo })) as Promotion;

/** Commits `files` on the repo's master; answers the commit. */
function commit(repo: string, files: Record<string, string>, subject: string): string {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", subject);
  return git(repo, "rev-parse", "HEAD");
}

/** A stand-in of the factory's repository: release.ts finds src/release.ts, a CLI that reads any state, and one scenario. */
function factoryRepo(isScenarioPassing = true): string {
  const repo = join(caseDir, "factory");
  mkdirSync(repo);
  git(repo, "init", "--quiet", "-b", "master");
  commit(repo, { "package.json": JSON.stringify({ name: "factory" }), "src/release.ts": "", "src/cli.ts": "", "src/scenarios/a.test.ts": scenario(isScenarioPassing) }, "init");
  return repo;
}

/** Points the `current` release at `commit` without building it: status reads only the link. */
function makeCurrent(commit: string): void {
  mkdirSync(releases(), { recursive: true });
  symlinkSync(commit, join(releases(), "current"));
}

async function promotionEnded(repo: string): Promise<Promotion> {
  await until(async () => !(await status(repo)).promoting, PROMOTION_TIMEOUT_MS);
  const { lastPromotion } = await status(repo);
  if (lastPromotion === null) throw new Error("no promotion recorded");
  return lastPromotion;
}

test("status: master's head is current, then one commit ahead of it", async () => {
  const repo = factoryRepo();
  makeCurrent(git(repo, "rev-parse", "HEAD"));
  expect(await status(repo)).toMatchObject({ behind: false, ahead: 0, commits: [], canPromote: false, promoting: false, lastPromotion: null });
  const head = commit(repo, { "a.txt": "a\n" }, "feat: a");
  expect(await status(repo)).toMatchObject({ master: head, behind: true, ahead: 1, commits: ["feat: a"], running: { tasks: 0, waves: 0 }, canPromote: true });
});

test("promote is refused when the release is master's head", async () => {
  const repo = factoryRepo();
  makeCurrent(git(repo, "rev-parse", "HEAD"));
  expect((await failure(promote(repo))).code).toBe("refused");
});

test("promote is refused while a task runs", async () => {
  const repo = factoryRepo();
  const id = "00000000-0000-0000-0000-000000000001";
  const record = fakeRecord(id, repo);
  await writeTask(record);
  const runner = await runnerHolding(taskLockPath(id), record.sessionId, { ...process.env, FAKE_RUNNER_END: join(caseDir, "runner-end") });
  try {
    expect(await status(repo)).toMatchObject({ behind: true, running: { tasks: 1, waves: 0 }, canPromote: false });
    expect((await failure(promote(repo))).code).toBe("refused");
  } finally {
    writeFileSync(join(caseDir, "runner-end"), "");
    await runner.exited;
  }
});

test("a promotion runs in the background, a second one is refused, and master's head becomes current", async () => {
  const repo = factoryRepo();
  const head = git(repo, "rev-parse", "HEAD");
  const started = await promote(repo);
  expect(started).toMatchObject({ from: null, to: head, state: "running" });
  expect((await failure(promote(repo))).code).toBe("refused");
  expect(await promotionEnded(repo)).toMatchObject({ state: "ok", to: head });
  expect(currentRelease()).toBe(head);
}, PROMOTION_TIMEOUT_MS);

test("a failing scenario fails the promotion with its log and leaves the current release", async () => {
  const repo = factoryRepo();
  const first = git(repo, "rev-parse", "HEAD");
  makeCurrent(first);
  commit(repo, { "src/scenarios/a.test.ts": scenario(false) }, "feat: break a scenario");
  await promote(repo);
  const ended = await promotionEnded(repo);
  expect(ended.state).toBe("failed");
  expect(existsSync(ended.log)).toBe(true);
  expect(currentRelease()).toBe(first);
}, PROMOTION_TIMEOUT_MS);
