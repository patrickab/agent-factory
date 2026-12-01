import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { basename, join } from "node:path";
import { caseDir, git, makeRepo, runnerEnded, scratch, testPath, until, useCoreFixture } from "./core-test-kit.ts";
import { CODER_REQUEST_LINE } from "./prompts.ts";
import { coderFirstMessage, deleteTask, launchTask, stackCommit, taskInboxPath, unmergedWork } from "./launch.ts";
import { writeFakeMemoryStore, writeStore } from "./fake-memory-store.ts";
import { runCommand } from "./run.ts";
import { saveSettings } from "./settings.ts";
import { listTasks } from "./tasks.ts";

useCoreFixture();

/** Waits until no runner of a task this test started is alive. */
async function runnersEnded(): Promise<void> {
  for (const record of await listTasks()) await until(() => runnerEnded(record));
}

/**
 * A fake `agent-worktree`, first on PATH, that puts worktrees under `<scratch>/fake-worktrees`, never under
 * `~/git/worktrees`. `remove` deletes the branch checked out, as the real one does.
 */
function withAgentWorktree(clonesPackages = false): void {
  const bin = join(caseDir, "aw-bin");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "agent-worktree"),
    `#!/bin/sh
set -e
root="${join(scratch, "fake-worktrees")}"
case "$1" in
  create)
    name="$2"; base="$4"
    [ "$5" = "--background" ] || { echo "missing --background" >&2; exit 2; }
    mkdir -p "$root"
    git worktree add --quiet -b "$name" "$root/$name" "$base" >&2
    ${clonesPackages ? 'echo node_modules > "$(git -C "$root/$name" rev-parse --absolute-git-dir)/agent-worktree.packages"' : ""}
    echo "setting up"
    echo "$root/$name"
    ;;
  remove)
    branch="$(git -C "$2" symbolic-ref --short HEAD)"
    git worktree remove --force "$2" >&2
    git branch -D "$branch" >&2
    echo "$2"
    ;;
esac
`,
  );
  chmodSync(join(bin, "agent-worktree"), 0o755);
  process.env.PATH = `${bin}:${testPath}`;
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
  test("agent-worktree on PATH: a worktree on a new branch from its target, and the record", async () => {
    withAgentWorktree();
    const repo = makeRepo();
    git(repo, "checkout", "--quiet", "-b", "feature");
    writeFileSync(join(repo, "f.txt"), "f\n");
    git(repo, "add", "-A");
    git(repo, "commit", "--quiet", "-m", "feature");
    git(repo, "checkout", "--quiet", "main");

    const record = await launchTask({ repo, target: "feature", title: "Add a Greeting!", request: "say hi" });

    expect(record.repo).toBe(repo);
    expect(record.branch).toMatch(/^add-a-greeting-[0-9a-f]{8}$/);
    expect(record.branch.endsWith(record.id.slice(0, 8))).toBe(true);
    expect(record.worktree).toBe(join(scratch, "fake-worktrees", record.branch));
    expect(git(record.worktree, "rev-parse", "--abbrev-ref", "HEAD")).toBe(record.branch);
    expect(git(record.worktree, "rev-parse", "HEAD")).toBe(git(repo, "rev-parse", "feature"));
    expect(record.sessionDir).toBe(join(caseDir, "agent", "factory", "sessions", `--${record.repo.slice(1).replaceAll("/", "-")}--`));
    expect(record.sessionId).not.toBe("");
    expect([record.tag, record.plan, record.wave]).toEqual([userInfo().username, null, null]);
    expect(await listTasks()).toEqual([record]);
  });

  test("a base commit: the worktree starts on it, the task still targets its branch", async () => {
    const repo = makeRepo();
    const stack = git(repo, "commit-tree", "main^{tree}", "-p", "main", "-m", "factory: stack");

    const record = await launchTask({ repo, target: "main", title: "Stacked", request: "r", base: stack });

    expect(git(repo, "rev-parse", record.branch)).toBe(stack);
    expect(git(record.worktree, "rev-parse", "HEAD")).toBe(stack);
    expect(JSON.parse(record.start.replace("/factory start ", "")).settings.branch).toBe("main");
  });

  test("a target branch without factory.yaml: refused before any worktree", async () => {
    const repo = repoWith(null);
    const refusal = launchTask({ repo, target: "main", title: "t", request: "r" });
    await expect(refusal).rejects.toMatchObject({ code: "refused" });
    expect(git(repo, "worktree", "list").split("\n")).toHaveLength(1);
  });

  test("hooks.after_create of one repository run one launch at a time; another repository is not held", async () => {
    const spans = join(caseDir, "spans");
    const hook = (tag: string) => `hooks:\n  after_create:\n    - ["sh", "-c", "echo ${tag} start $(date +%s%N) >> ${spans}; sleep 0.4; echo ${tag} end $(date +%s%N) >> ${spans}"]\n`;
    const [a, b] = [repoWith(hook("a")), repoWith(hook("b"), "other")];
    await Promise.all([a, a, b].map((repo, i) => launchTask({ repo, target: "main", title: `T${i}`, request: "r" })));
    const lines = readFileSync(spans, "utf8").trim().split("\n").map((line) => line.split(" "));
    const times = (tag: string, kind: string) => lines.filter((l) => l[0] === tag && l[1] === kind).map((l) => BigInt(l[2]!)).sort((x, y) => (x < y ? -1 : 1));
    const [starts, ends] = [times("a", "start"), times("a", "end")];
    expect(starts[1]! >= ends[0]!).toBe(true);
    expect(times("b", "start")[0]! < ends[0]!).toBe(true);
    await runnersEnded();
  });

  test("hooks.after_create runs unless agent-worktree marked the cloned packages as matching", async () => {
    for (const clonesPackages of [false, true]) {
      withAgentWorktree(clonesPackages);
      const repo = repoWith('hooks:\n  after_create:\n    - ["touch", "installed"]\n', `repo-${clonesPackages}`);
      const record = await launchTask({ repo, target: "main", title: "T", request: "r" });
      expect(existsSync(join(record.worktree, "installed"))).toBe(!clonesPackages);
      rmSync(join(caseDir, "aw-bin"), { recursive: true });
    }
    await runnersEnded();
  });

  for (const [label, usesAgentWorktree] of [
    ["git worktree add", false],
    ["agent-worktree", true],
  ] as const) {
    test(`a failing hooks.after_create removes the worktree, the branch and the record (${label})`, async () => {
      if (usesAgentWorktree) withAgentWorktree();
      const repo = repoWith('hooks:\n  after_create:\n    - ["sh", "-c", "echo boom >&2; exit 3"]\n');
      await expect(launchTask({ repo, target: "main", title: "Broken", request: "r" })).rejects.toThrow();
      expect(git(repo, "worktree", "list").split("\n")).toHaveLength(1);
      expect(git(repo, "branch", "--list", "broken-*")).toBe("");
      for (const root of [join(caseDir, "worktrees", "repo"), join(scratch, "fake-worktrees")]) {
        const left = existsSync(root) ? readdirSync(root).filter((name) => name.startsWith("broken-")) : [];
        expect(left).toEqual([]);
      }
      expect(await listTasks()).toEqual([]);
    });
  }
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
  test("removes the task's own branch through git, never the branch checked out in its worktree", async () => {
    withAgentWorktree();
    const repo = makeRepo();
    git(repo, "branch", "--quiet", "precious");
    const record = await launchTask({ repo, target: "main", title: "Switch", request: "r" });
    git(record.worktree, "checkout", "--quiet", "precious");
    await runnersEnded();
    writeFileSync(taskInboxPath(record.id), `${JSON.stringify({ text: "hi" })}\n`);
    writeFileSync(`${taskInboxPath(record.id)}.read`, "0\n");
    await deleteTask(record);
    expect(existsSync(taskInboxPath(record.id))).toBe(false);
    expect(existsSync(`${taskInboxPath(record.id)}.read`)).toBe(false);
    expect(git(repo, "branch", "--list", "precious")).toBe("precious");
    expect(git(repo, "branch", "--list", record.branch)).toBe("");
    expect(existsSync(record.worktree)).toBe(false);
    expect(await listTasks()).toEqual([]);
  });
});

describe("unmergedWork", () => {

  test("an untracked file makes the worktree dirty even with status.showUntrackedFiles=no", async () => {
    const repo = makeRepo();
    const worktree = join(caseDir, "u-wt");
    git(repo, "worktree", "add", "--quiet", "-b", "u", worktree);
    git(repo, "config", "status.showUntrackedFiles", "no");
    writeFileSync(join(worktree, "forgotten.txt"), "work\n");
    const record = { id: "i", repo, worktree, branch: "u", title: "u", sessionId: "test-session-s", sessionDir: caseDir, createdAt: "x", tag: "t", plan: null, wave: null, origin: null, start: "" };
    expect(await unmergedWork(record, "main")).toEqual({ commits: 0, dirty: true });
  });
});

describe("coderFirstMessage", () => {
  const TASK_END = `## Your task\n\nREQUEST\n\n${CODER_REQUEST_LINE}`;

  test("puts the rendered map between contracts and task, over the limit the named files whole", async () => {
    const bin = join(caseDir, "store-bin");
    writeFakeMemoryStore(bin);
    Object.assign(process.env, { PATH: `${bin}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const repo = makeRepo();
    const head = git(repo, "rev-parse", "HEAD");
    const unknownCommit = "0123456789abcdef0123456789abcdef01234567";
    writeStore(join(caseDir, "stores"), basename(repo), {
      memories: { "map/area/x": [`X-CURRENT\n(explored at ${head})`], "map/area/y": [`Y-STALE\n(explored at ${unknownCommit})`] },
      docs: {},
      dirs: ["map"],
      descriptions: { "map/area/x": "X", "map/area/y": "Y" },
    });
    const payload = { request: "REQUEST", title: "t", settings: {} as never, agents: {} as never, prefix: "CONTRACTS", facts: ["map/area/y"] };

    const rendered = await coderFirstMessage(payload, repo);
    expect(rendered.startsWith("## The repository's map")).toBe(true);
    expect(rendered).toContain("\n\nCONTRACTS\n\n## Your task");
    expect(rendered).toContain("X-CURRENT");
    expect(rendered).not.toContain("Y-STALE");
    expect(rendered.endsWith(TASK_END)).toBe(true);

    await saveSettings(repo, { maxMapChars: 1 });
    const overLimit = await coderFirstMessage(payload, repo);
    expect(overLimit.startsWith("## The repository's map\n\nThe map is over its size limit")).toBe(true);
    expect(overLimit).toContain("- map/area/x — X · 1 facts");
    expect(overLimit).toContain("\n\nCONTRACTS\n\n## Your task");
    expect(overLimit).toContain("### map/area/y");
    expect(overLimit).toContain("[stale");
    expect(overLimit).toContain("Y-STALE");
    expect(overLimit).not.toContain("X-CURRENT");
    expect(overLimit.endsWith(TASK_END)).toBe(true);

    expect((await coderFirstMessage({ request: "REQUEST", title: "t", settings: {} as never, agents: {} as never }, repo)).endsWith(TASK_END)).toBe(true);
  });

  test("puts the module map first for a fast task when the file exists, else the map part", async () => {
    const bin = join(caseDir, "store-bin");
    writeFakeMemoryStore(bin);
    Object.assign(process.env, { PATH: `${bin}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const withModuleMap = makeRepo(true, "with-module-map");
    const withoutModuleMap = makeRepo(true, "without-module-map");
    for (const repo of [withModuleMap, withoutModuleMap]) {
      const head = git(repo, "rev-parse", "HEAD");
      writeStore(join(caseDir, "stores"), basename(repo), { memories: { "map/area/x": [`X-CURRENT\n(explored at ${head})`] }, docs: {}, dirs: ["map"], descriptions: { "map/area/x": "X" } });
    }
    mkdirSync(join(withModuleMap, ".docs"));
    writeFileSync(join(withModuleMap, ".docs", "module-map.md"), "MODULE-MAP");
    const fast = { request: "REQUEST", title: "t", settings: { lane: "fast" } as never, agents: {} as never };
    const standard = { request: "REQUEST", title: "t", settings: {} as never, agents: {} as never };
    const cases = [
      { payload: fast, repo: withModuleMap, start: "## The module map\n\nMODULE-MAP", absent: "X-CURRENT" },
      { payload: fast, repo: withoutModuleMap, start: "## The repository's map", absent: "MODULE-MAP" },
      { payload: standard, repo: withModuleMap, start: "## The repository's map", absent: "MODULE-MAP" },
    ];
    for (const { payload, repo, start, absent } of cases) {
      const message = await coderFirstMessage(payload, repo);
      expect(message.startsWith(start)).toBe(true);
      expect(message).not.toContain(absent);
      expect(message.endsWith(TASK_END)).toBe(true);
    }
  });
});
