import { describe, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { basename, join } from "node:path";
import { caseDir, git, makeRepo, runnerEnded, until, useCoreFixture } from "./core-test-kit.ts";
import { CODER_REQUEST_LINE } from "./prompts.ts";
import { coderFirstMessage, deleteTask, launchTask, stackCommit, taskInboxPath } from "./launch.ts";
import { writeFakeMemoryStore, writeStore } from "./fake-memory-store.ts";
import { runCommand } from "./run.ts";
import { listTasks } from "./tasks.ts";

useCoreFixture();

/** Waits until no runner of a task this test started is alive. */
async function runnersEnded(): Promise<void> {
  for (const record of await listTasks()) await until(() => runnerEnded(record));
}

/** A repo with `factory.yaml` committed as `config` (none: null). */
function repoWith(config: string | null, name = "repo"): string {
  const repo = makeRepo(false, name);
  if (config === null) return repo;
  writeFileSync(join(repo, "factory.yaml"), config);
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "config");
  return repo;
}

describe("launchTask", () => {
  test("a branch on the base commit and the record; the task still targets its branch", async () => {
    const repo = makeRepo();
    git(repo, "checkout", "--quiet", "-b", "feature");
    writeFileSync(join(repo, "f.txt"), "f\n");
    git(repo, "add", "-A");
    git(repo, "commit", "--quiet", "-m", "feature");
    git(repo, "checkout", "--quiet", "main");
    const stack = git(repo, "commit-tree", "feature^{tree}", "-p", "feature", "-m", "factory: stack");

    const record = await launchTask({ repo, target: "feature", title: "Add a Greeting!", request: "say hi", base: stack });

    expect(record.repo).toBe(repo);
    expect(record.branch).toMatch(/^add-a-greeting-[0-9a-f]{8}$/);
    expect(record.branch.endsWith(record.id.slice(0, 8))).toBe(true);
    expect(git(repo, "rev-parse", record.branch)).toBe(stack);
    expect(JSON.parse(record.start.replace("/factory start ", "")).settings.branch).toBe("feature");
    expect(record.sessionDir).toBe(join(caseDir, "agent", "factory", "sessions", `--${record.repo.slice(1).replaceAll("/", "-")}--`));
    expect(record.sessionId).not.toBe("");
    expect([record.tag, record.plan, record.wave]).toEqual([userInfo().username, null, null]);
    expect(await listTasks()).toEqual([record]);
    await runnersEnded();
  });

  test("a target branch without factory.yaml: refused before any branch", async () => {
    const repo = repoWith(null);
    const refusal = launchTask({ repo, target: "main", title: "t", request: "r" });
    await expect(refusal).rejects.toMatchObject({ code: "refused" });
    expect(git(repo, "branch", "--list", "t-*")).toBe("");
  });

  test("a start whose agent cannot run leaves neither the branch nor the record", async () => {
    const repo = makeRepo();
    process.env.FAKE_PI_EXIT = "1";
    await expect(launchTask({ repo, target: "main", title: "Broken", request: "r" })).rejects.toThrow();
    expect(git(repo, "branch", "--list", "broken-*")).toBe("");
    expect(await listTasks()).toEqual([]);
  });
});

describe("stackCommit", () => {
  /** Commits `files` on top of `parent` without moving a ref: the commit and its tree. */
  function commitOn(repo: string, parent: string, files: Record<string, string>): { commit: string; tree: string } {
    git(repo, "checkout", "--quiet", "--detach", parent);
    for (const [file, text] of Object.entries(files)) writeFileSync(join(repo, file), text);
    git(repo, "add", "-A");
    git(repo, "commit", "--quiet", "-m", "change");
    const commit = git(repo, "rev-parse", "HEAD");
    git(repo, "checkout", "--quiet", "main");
    return { commit, tree: git(repo, "rev-parse", `${commit}^{tree}`) };
  }

  type Case = { name: string; build: (repo: string, root: string) => { base: string; tree: string }[]; files: Record<string, string> | null };
  const cases: Case[] = [
    {
      name: "a moved branch, changes on other files",
      build: (repo, root) => {
        const changes = [commitOn(repo, root, { "b.txt": "b\n" }), commitOn(repo, root, { "c.txt": "c\n" })];
        git(repo, "reset", "--quiet", "--hard", commitOn(repo, root, { "a.txt": "moved\n" }).commit);
        return changes.map((change) => ({ base: root, tree: change.tree }));
      },
      files: { "a.txt": "moved\n", "b.txt": "b\n", "c.txt": "c\n" },
    },
    {
      name: "a chain",
      build: (repo, root) => {
        const first = commitOn(repo, root, { "b.txt": "b\n" });
        const second = commitOn(repo, first.commit, { "c.txt": "c\n" });
        return [{ base: root, tree: first.tree }, { base: first.commit, tree: second.tree }];
      },
      files: { "a.txt": "a\n", "b.txt": "b\n", "c.txt": "c\n" },
    },
    {
      name: "two changes of one line",
      build: (repo, root) => [commitOn(repo, root, { "a.txt": "one\n" }), commitOn(repo, root, { "a.txt": "two\n" })].map((change) => ({ base: root, tree: change.tree })),
      files: null,
    },
    {
      name: "a change of a line the tip changed",
      build: (repo, root) => {
        const change = commitOn(repo, root, { "a.txt": "mine\n" });
        git(repo, "reset", "--quiet", "--hard", commitOn(repo, root, { "a.txt": "tip\n" }).commit);
        return [{ base: root, tree: change.tree }];
      },
      files: null,
    },
  ];

  for (const { name, build, files } of cases) {
    test(`on a real repository: ${name}`, async () => {
      const repo = makeRepo(false);
      const changes = build(repo, git(repo, "rev-list", "--max-parents=0", "HEAD"));
      const refsBefore = git(repo, "for-each-ref");
      const tip = git(repo, "rev-parse", "main");

      const stack = await stackCommit(runCommand, repo, "main", changes);

      expect(git(repo, "for-each-ref")).toBe(refsBefore);
      if (files === null) return expect(stack).toBeNull();
      expect(git(repo, "rev-list", "--parents", "-n", "1", stack!)).toBe(`${stack} ${tip}`);
      const held = Object.fromEntries(git(repo, "ls-tree", "--name-only", stack!).split("\n").map((file) => [file, git(repo, "show", `${stack}:${file}`) + "\n"]));
      expect(held).toEqual(files);
    });
  }
});

describe("deleteTask", () => {
  test("removes the task's own branch through git, never another", async () => {
    const repo = makeRepo();
    git(repo, "branch", "--quiet", "precious");
    const record = await launchTask({ repo, target: "main", title: "Switch", request: "r" });
    await runnersEnded();
    writeFileSync(taskInboxPath(record.id), `${JSON.stringify({ text: "hi" })}\n`);
    writeFileSync(`${taskInboxPath(record.id)}.read`, "0\n");
    await deleteTask(record);
    expect(existsSync(taskInboxPath(record.id))).toBe(false);
    expect(existsSync(`${taskInboxPath(record.id)}.read`)).toBe(false);
    expect(git(repo, "branch", "--list", "precious")).toBe("precious");
    expect(git(repo, "branch", "--list", record.branch)).toBe("");
    expect(await listTasks()).toEqual([]);
  });
});

describe("coderFirstMessage", () => {
  const TASK_END = `## Your task\n\nREQUEST\n\n${CODER_REQUEST_LINE}`;

  test("holds the listing of every map file and the named files whole, before the contracts and the task", async () => {
    const bin = join(caseDir, "store-bin");
    writeFakeMemoryStore(bin);
    Object.assign(process.env, { PATH: `${bin}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = makeRepo();
    const head = git(repo, "rev-parse", "HEAD");
    writeStore(join(caseDir, "stores"), basename(repo), {
      memories: { "map/area/a": [`A-CURRENT\n(explored at ${head})`], "map/area/b": [`B-CURRENT\n(explored at ${head})`] },
      docs: {},
      dirs: ["map"],
      descriptions: { "map/area/a": "A", "map/area/b": "B" },
    });
    const payload = { request: "REQUEST", title: "t", settings: {} as never, agents: {} as never, prefix: "CONTRACTS", facts: ["map/area/a"] };

    const message = await coderFirstMessage(payload, repo);
    expect(message).toContain("- map/area/b — B · 1 facts");
    expect(message).toContain("A-CURRENT");
    expect(message).not.toContain("B-CURRENT");
    expect(message.indexOf("A-CURRENT")).toBeLessThan(message.indexOf("\n\nCONTRACTS\n\n## Your task"));
    expect(message.endsWith(TASK_END)).toBe(true);
  });
});
