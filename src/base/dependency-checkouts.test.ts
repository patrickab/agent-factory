import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linkDependencies, removePlanCheckouts } from "./dependency-checkouts.ts";

let root: string;
let previousAgentDir: string | undefined;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "dependency-checkouts-")));
  previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = join(root, "agent");
});

afterEach(() => {
  process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  spawnSync("chmod", ["-R", "u+w", root]);
  rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/** A repository named `name` with one commit per content: the shas, oldest first. */
function makeRepo(name: string, ...contents: string[]): { repo: string; commits: string[] } {
  const repo = join(root, name);
  git(root, "init", "--quiet", "-b", "main", repo);
  const commits = contents.map((content) => {
    writeFileSync(join(repo, "file.txt"), content);
    git(repo, "add", "-A");
    git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "-m", content);
    return git(repo, "rev-parse", "HEAD");
  });
  return { repo, commits };
}

const isWritable = (path: string): boolean => {
  try {
    accessSync(path, constants.W_OK);
    return true;
  } catch {
    return false;
  }
};

test("linked dependencies are shared read-only checkouts at their commit, invisible to git, replaced by a relink, removed with their plan", async () => {
  const library = makeRepo("library", "v1", "v2");
  const tool = makeRepo("tool", "t1");
  const app = makeRepo("app", "a1");
  const appWorktree = join(root, "app-slot");
  git(app.repo, "worktree", "add", "--quiet", "--detach", appWorktree);
  const libraryV1 = { repo: library.repo, commit: library.commits[0]! };

  await linkDependencies(app.repo, "plan-1", [libraryV1]);
  await linkDependencies(appWorktree, "plan-1", [libraryV1]);

  const link = join(appWorktree, ".deps", "library");
  expect(git(link, "rev-parse", "HEAD")).toBe(libraryV1.commit);
  expect(realpathSync(link)).toBe(realpathSync(join(app.repo, ".deps", "library")));
  expect(isWritable(link) || isWritable(join(link, "file.txt"))).toBe(false);
  expect(git(appWorktree, "status", "--porcelain")).toBe("");
  expect(git(app.repo, "status", "--porcelain")).toBe("");

  await linkDependencies(appWorktree, "plan-1", [{ repo: tool.repo, commit: tool.commits[0]! }]);
  expect(readdirSync(join(appWorktree, ".deps"))).toEqual(["tool"]);
  await linkDependencies(appWorktree, "plan-1", []);
  expect(existsSync(join(appWorktree, ".deps"))).toBe(false);

  const sharedCheckout = realpathSync(join(app.repo, ".deps", "library"));
  await removePlanCheckouts("plan-1");
  expect(existsSync(sharedCheckout)).toBe(false);
  expect(git(library.repo, "worktree", "list", "--porcelain")).not.toContain(sharedCheckout);
  expect(git(tool.repo, "worktree", "list", "--porcelain").split("\n").filter((line) => line.startsWith("worktree "))).toHaveLength(1);
});

test("two removals of one plan at once both resolve and leave no checkout", async () => {
  const library = makeRepo("library", "v1");
  const app = makeRepo("app", "a1");
  await linkDependencies(app.repo, "plan-1", [{ repo: library.repo, commit: library.commits[0]! }]);
  const sharedCheckout = realpathSync(join(app.repo, ".deps", "library"));

  await Promise.all([removePlanCheckouts("plan-1"), removePlanCheckouts("plan-1")]);
  expect(existsSync(sharedCheckout)).toBe(false);
});

test("a shared checkout removed by hand is made again at the same commit", async () => {
  const library = makeRepo("library", "v1");
  const app = makeRepo("app", "a1");
  const dependency = { repo: library.repo, commit: library.commits[0]! };
  await linkDependencies(app.repo, "plan-1", [dependency]);
  const sharedCheckout = realpathSync(join(app.repo, ".deps", "library"));
  spawnSync("chmod", ["-R", "u+w", sharedCheckout]);
  rmSync(sharedCheckout, { recursive: true, force: true });

  await linkDependencies(app.repo, "plan-1", [dependency]);

  expect(git(join(app.repo, ".deps", "library"), "rev-parse", "HEAD")).toBe(dependency.commit);
});
