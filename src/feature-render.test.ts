import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { RENDER_COMMIT_SUBJECT, renderDocs, renderFailuresOf } from "./feature-render.ts";
import { runCommand } from "./run.ts";
import { writeStore } from "./store-test-kit.ts";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "factory-render-test-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

let caseDir = "";
let storesRoot = "";
beforeEach(() => {
  caseDir = mkdtempSync(join(scratch, "case-"));
  storesRoot = join(caseDir, "stores");
  process.env.MEMORY_STORE_ROOT = storesRoot;
});

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

/** A repository with `files` committed in one commit. */
function repository(files: Record<string, string>): string {
  const root = join(caseDir, "repo");
  mkdirSync(root);
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "Test");
  git(root, "config", "user.email", "test@example.com");
  for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "init");
  return root;
}

function seedMap(root: string): void {
  const fact = `src.ts holds the answer (src.ts:1)\n(explored at ${git(root, "rev-parse", "HEAD")})`;
  writeStore(storesRoot, basename(root), { memories: { "map/area/subject": [fact] }, docs: {}, descriptions: { "map/area/subject": "The subject" } });
}

const failure = { origin: "session-1", branch: "main" };

describe("renderDocs", () => {
  test("commits the rendered map once, then finds nothing to render", async () => {
    const root = repository({ "src.ts": "export const answer = 42;\n", ".repomapignore": ".docs/\n" });
    seedMap(root);
    const before = git(root, "rev-parse", "HEAD");

    expect(await renderDocs(runCommand, root, failure)).toBe(true);
    expect(git(root, "rev-parse", "HEAD~1")).toBe(before);
    expect(git(root, "log", "-1", "--format=%s")).toBe(RENDER_COMMIT_SUBJECT);
    expect(git(root, "show", "--name-only", "--format=", "HEAD").split("\n").sort()).toEqual([".docs/map/area/subject.md", ".docs/module-map.md"]);
    expect(git(root, "status", "--porcelain")).toBe("");

    const rendered = git(root, "rev-parse", "HEAD");
    expect(await renderDocs(runCommand, root, failure)).toBe(false);
    expect(git(root, "rev-parse", "HEAD")).toBe(rendered);
    expect(git(root, "status", "--porcelain")).toBe("");
  });

  test.each([
    { name: "no memory store", docsFile: false, failures: 0 },
    { name: "a .docs file blocks the render", docsFile: true, failures: 1 },
  ])("$name: returns false, leaves the worktree as it was", async ({ docsFile, failures }) => {
    const root = repository(docsFile ? { "src.ts": "x\n", ".docs": "not a folder\n" } : { "src.ts": "x\n" });
    if (docsFile) seedMap(root);
    const before = git(root, "rev-parse", "HEAD");

    expect(await renderDocs(runCommand, root, failure)).toBe(false);
    expect(git(root, "rev-parse", "HEAD")).toBe(before);
    expect(git(root, "status", "--porcelain")).toBe("");
    const recorded = await renderFailuresOf("session-1");
    expect(recorded).toHaveLength(failures);
    for (const record of recorded) {
      expect(record.branch).toBe("main");
      expect(record.error).not.toBe("");
    }
  });
});
