/**
 * Integration tests of the side-effect modules (`run.ts`, `git.ts`, `merge.ts`) against throwaway git repos in a temp
 * dir. Every git call names its repo with `-C`, the user's global git config is left out.
 */
import { afterAll, describe, expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readNote, repoStoreName, writeNote } from "memory-store/repo-map";
import { DEFAULT_PROTECTED, type FactoryConfig } from "../base/config.ts";
import { abortLeftoverRebase, snapshotTree, taskBase, taskGit, treeDiff } from "../base/git.ts";
import { STACK_SUBJECT } from "./launch.ts";
import { CHECKOUT_RESET_EXIT, commitRestingWork, MERGE_ATTEMPTS, mergeTask, moveBranch, rebaseWorktree, squashCommit, type MergeInput, type MergeOutcome } from "./merge.ts";
import { pool, type Pool } from "../pool/pool.ts";
import { readRunFacts } from "../base/run-facts.ts";
import { caseSerial, caseTests, restoreEnv, TASK_AGENTS, until } from "./core-test-kit.ts";
import { CommandRunner, type Exec } from "../base/run.ts";
import { slotPool, withSlot } from "../pool/test-slots.ts";
import type { MergeData, Settings } from "../answers.ts";
import type { Task } from "./state.ts";

const savedEnv = { ...process.env };
process.env.GIT_CONFIG_GLOBAL = "/dev/null";
process.env.GIT_CONFIG_SYSTEM = "/dev/null";
afterAll(() => restoreEnv(savedEnv));

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "factory-merge-test-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const runner = new CommandRunner();
const settings: Settings = { branch: "main", maxRounds: 3 };
const noGates: FactoryConfig = { hooks: { after_create: [], after_merge: [], after_land: [] }, gates: [], merge_gates: [], task_gates: [], protected: DEFAULT_PROTECTED, push: true, render_map: true, gates_at_task_merge: true };
/** `noGates` whose round and merge gates are both `gates`, as a `factory.yaml` without `merge_gates` reads. */
const gated = (gates: string[][], rest: Partial<FactoryConfig> = {}): FactoryConfig => ({ ...noGates, gates, merge_gates: gates, ...rest });

/** The `factory-merge` data of a merge that merged or failed; throws for a conflict or a failed gate. */
function mergeData(outcome: MergeOutcome): MergeData {
  if (outcome.result.kind !== "merged" && outcome.result.kind !== "failed") throw new Error(`the merge ended ${outcome.result.kind}, no merge data`);
  return outcome.result.merge;
}

function gitIn(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** The running test's repo: a fresh one on `main` with one commit holding `README.md` and `factory.yaml`. */
const repo = (): string => join(scratch, `repo-${caseSerial()}`);
const test = caseTests(() => {
  mkdirSync(repo());
  gitIn(repo(), "init", "--quiet", "--initial-branch", "main");
  gitIn(repo(), "config", "user.name", "Factory Test");
  gitIn(repo(), "config", "user.email", "factory@test.invalid");
  writeFileSync(join(repo(), "README.md"), "readme\n");
  writeFileSync(join(repo(), "factory.yaml"), "gates: []\n");
  gitIn(repo(), "add", "-A");
  gitIn(repo(), "commit", "--quiet", "-m", "base");
});

/** A linked worktree of `repo` on a new branch, as a task gets one. */
function addWorktree(branch: string): string {
  const path = join(scratch, `wt-${caseSerial()}-${branch}`);
  gitIn(repo(), "worktree", "add", "--quiet", "-b", branch, path);
  return path;
}

async function taskIn(root: string, title = "Task title"): Promise<Task> {
  return { title, request: "do it", settings, agents: TASK_AGENTS, ...(await taskGit(runner.run, root, "main")) };
}

/** The running test's merge queue, read through the pool's surface. */
const mergeQueue = (): Pool<string> => pool<string>({ dir: join(repo(), ".git", "factory-merge-pool"), size: 1, pollMs: 10 });

function input(root: string, task: Task, config: FactoryConfig, round = 1): MergeInput {
  return { recordAs: { kind: "merge", wave: null, plan: null, task: null, taskId: null }, exec: runner.run, cleanup: runner.cleanup, root, round, task, config, intent: () => undefined };
}

describe("taskGit and the task's diff", () => {
  test("refuses the main checkout and a directory that is not the root of a checkout", async () => {
    await expect(taskGit(runner.run, repo(), "main")).rejects.toThrow();
    mkdirSync(join(repo(), "sub"));
    await expect(taskGit(runner.run, join(repo(), "sub"), "main")).rejects.toThrow();
    await expect(taskGit(runner.run, scratch, "main")).rejects.toThrow();
  });

  test("the diff holds tracked changes and untracked files, and leaves the index alone", async () => {
    const worktree = addWorktree("task-d");
    const task = await taskIn(worktree);
    writeFileSync(join(worktree, "README.md"), "readme changed\n");
    writeFileSync(join(worktree, "new.txt"), "brand new\n");
    const diff = await treeDiff(runner.run, worktree, await taskBase(runner.run, worktree, task), await snapshotTree(runner.run, worktree));
    expect(diff.base).toBe(task.baseSha);
    expect(diff.paths.sort()).toEqual(["README.md", "new.txt"]);
    expect(diff.patch).toContain("+readme changed");
    expect(diff.patch).toContain("+brand new");
    expect(gitIn(worktree, "status", "--porcelain")).toBe("M README.md\n?? new.txt");
  });

  test("the snapshot holds a same-size edit made within the index's timestamp (racily clean)", async () => {
    const worktree = addWorktree("task-r");
    gitIn(worktree, "config", "core.trustctime", "false");
    const file = join(worktree, "README.md");
    const index = gitIn(worktree, "rev-parse", "--path-format=absolute", "--git-path", "index");
    // The index and its entry stamped the same past second, as when an edit follows the checkout within that second.
    const past = new Date("2020-01-01T00:00:00Z");
    utimesSync(file, past, past);
    gitIn(worktree, "update-index", "--refresh");
    writeFileSync(file, "README\n");
    utimesSync(file, past, past);
    utimesSync(index, past, past);
    const tree = await snapshotTree(runner.run, worktree);
    expect(gitIn(worktree, "show", `${tree}:README.md`)).toBe("README");
  });

  test("abortLeftoverRebase puts a worktree a killed process left mid-rebase back on its branch", async () => {
    const worktree = addWorktree("task-m");
    writeFileSync(join(repo(), "README.md"), "main version\n");
    gitIn(repo(), "commit", "--quiet", "-am", "main edit");
    writeFileSync(join(worktree, "README.md"), "task version\n");
    gitIn(worktree, "commit", "--quiet", "-am", "task edit");
    const tip = gitIn(worktree, "rev-parse", "HEAD");
    expect(() => gitIn(worktree, "rebase", "--quiet", "main")).toThrow();
    await abortLeftoverRebase(runner.cleanup, worktree);
    expect(gitIn(worktree, "symbolic-ref", "--short", "HEAD")).toBe("task-m");
    expect(gitIn(worktree, "rev-parse", "HEAD")).toBe(tip);
    expect(existsSync(join(gitIn(worktree, "rev-parse", "--absolute-git-dir"), "rebase-merge"))).toBe(false);
  });
});

describe("commitRestingWork", () => {
  test("commits a stopped task's work but its protected paths; leaves a checkout that is not ready alone", async () => {
    writeFileSync(join(repo(), "factory.yaml"), "gates: []\nprotected: [secret.txt]\n");
    writeFileSync(join(repo(), "secret.txt"), "secret\n");
    gitIn(repo(), "add", "-A");
    gitIn(repo(), "commit", "--quiet", "-m", "protect secret.txt");
    const cases = {
      changed: (worktree: string) => {
        writeFileSync(join(worktree, "README.md"), "readme changed\n");
        writeFileSync(join(worktree, "new.txt"), "brand new\n");
        writeFileSync(join(worktree, "secret.txt"), "changed secret\n");
      },
      unchanged: () => undefined,
      rebasing: (worktree: string) => {
        writeFileSync(join(repo(), "README.md"), "main version\n");
        gitIn(repo(), "commit", "--quiet", "-am", "main edit");
        writeFileSync(join(worktree, "README.md"), "task version\n");
        gitIn(worktree, "commit", "--quiet", "-am", "task edit");
        expect(() => gitIn(worktree, "rebase", "--quiet", "main")).toThrow();
      },
      detached: (worktree: string) => {
        writeFileSync(join(worktree, "README.md"), "readme changed\n");
        gitIn(worktree, "checkout", "--quiet", "--detach");
      },
    };
    for (const [branch, prepare] of Object.entries(cases)) {
      const worktree = addWorktree(branch);
      const task = await taskIn(worktree);
      prepare(worktree);
      const before = gitIn(repo(), "rev-parse", `refs/heads/${branch}`);
      const reason = await commitRestingWork(runner.run, worktree, task);
      const after = gitIn(repo(), "rev-parse", `refs/heads/${branch}`);
      if (branch === "changed") {
        expect([reason, gitIn(repo(), "rev-list", "--count", `${before}..${after}`)]).toEqual([null, "1"]);
        expect(gitIn(repo(), "show", `${after}:new.txt`)).toBe("brand new");
        expect(gitIn(repo(), "show", `${after}:README.md`)).toBe("readme changed");
        expect(gitIn(worktree, "status", "--porcelain")).toBe("M secret.txt");
      } else if (branch === "unchanged") {
        expect([reason, after]).toEqual([null, before]);
      } else {
        expect(reason, branch).not.toBeNull();
        expect(after, branch).toBe(before);
      }
    }
  });
});

describe("mergeTask", () => {
  test("commits with the title, rebases onto main, runs the gates again and fast-forwards the primary", async () => {
    const worktree = addWorktree("task-c");
    const task = await taskIn(worktree, "Add feature");
    writeFileSync(join(repo(), "other.txt"), "someone else\n");
    gitIn(repo(), "add", "-A");
    gitIn(repo(), "commit", "--quiet", "-m", "other task");
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    const config = gated([["test", "-f", "other.txt"], ["test", "-f", "feature.txt"]], { hooks: { after_create: [], after_merge: [["touch", "synced"]], after_land: [] } });

    const outcome = await mergeTask(input(worktree, task, config, 2));

    expect(mergeData(outcome)).toEqual({ ok: true, commit: gitIn(repo(), "rev-parse", "HEAD"), error: null, depsSynced: false, files: 1, config: false });
    expect(outcome.gates.map((gate) => [gate.round, gate.phase, gate.argv.join(" "), gate.exitCode])).toEqual([
      [2, "merge_gates", "test -f other.txt", 0],
      [2, "merge_gates", "test -f feature.txt", 0],
    ]);
    expect(gitIn(repo(), "log", "--format=%s")).toBe("Add feature\nother task\nbase");
    expect(readFileSync(join(repo(), "feature.txt"), "utf8")).toBe("feature\n");
    expect(existsSync(join(repo(), ".git", "factory-merge.lock"))).toBe(true);
    expect(existsSync(join(repo(), "synced"))).toBe(false);
  });

  test("a change holding a merge's conflict markers never lands; a lone setext underline is no conflict", async () => {
    const worktree = addWorktree("task-markers");
    const task = await taskIn(worktree);
    const before = gitIn(repo(), "rev-parse", "main");
    writeFileSync(join(worktree, "README.md"), ["<<<<<<< ours", "task", "=======", "main", ">>>>>>> theirs", ""].join("\n"));
    writeFileSync(join(worktree, "title.md"), "Title\n=======\n");

    const { result } = await mergeTask(input(worktree, task, noGates));

    expect(result).toEqual({ kind: "conflict_markers", files: ["README.md"] });
    expect(gitIn(repo(), "rev-parse", "main")).toBe(before);
  });

  test("a merged task leaves one merge fact: the landed commit and the lines added and removed per file, null for a binary file", async () => {
    const worktree = addWorktree("task-facts");
    const task = await taskIn(worktree, "Change files");
    writeFileSync(join(worktree, "README.md"), "new readme\nsecond line\n");
    writeFileSync(join(worktree, "blob.bin"), Buffer.from([0, 1, 2, 0, 255]));
    const wave = crypto.randomUUID();
    const recordAs = { kind: "merge" as const, wave, plan: "plan-a", task: "key-a", taskId: "task-id-a" };

    mergeData(await mergeTask({ ...input(worktree, task, noGates), recordAs }));

    const { merges } = await readRunFacts({ wave });
    expect(merges).toHaveLength(1);
    const [fact] = merges;
    expect(fact).toMatchObject({ wave, plan: "plan-a", task: "key-a", taskId: "task-id-a", commit: gitIn(repo(), "rev-parse", "HEAD") });
    expect(fact.files).toHaveLength(2);
    expect(fact.files).toEqual(
      expect.arrayContaining([
        { path: "README.md", added: 2, removed: 1 },
        { path: "blob.bin", added: null, removed: null },
      ]),
    );
  });

  // The user's uncommitted change to `lines.txt` in the primary checkout, the task's change to it (or none).
  const lines = "1\n2\n3\n4\n5\n";
  for (const [name, task, user, after] of [
    ["does not overlap", null, "1\n2\n3\n4\nuser\n", "1\n2\n3\n4\nuser\n"],
    ["overlaps and applies after the merge", "task\n2\n3\n4\n5\n", "1\n2\n3\n4\nuser\n", "task\n2\n3\n4\nuser\n"],
  ] as const) {
    test(`an uncommitted change in the target's checkout that ${name}: merged, the change kept`, async () => {
      writeFileSync(join(repo(), "lines.txt"), lines);
      gitIn(repo(), "add", "-A");
      gitIn(repo(), "commit", "--quiet", "-m", "lines");
      const worktree = addWorktree("task-u");
      writeFileSync(join(worktree, "feature.txt"), "feature\n");
      if (task !== null) writeFileSync(join(worktree, "lines.txt"), task);
      writeFileSync(join(repo(), "lines.txt"), user);

      const outcome = await mergeTask(input(worktree, await taskIn(worktree), noGates));

      expect(mergeData(outcome)).toMatchObject({ ok: true, commit: gitIn(repo(), "rev-parse", "HEAD") });
      expect(readFileSync(join(repo(), "feature.txt"), "utf8")).toBe("feature\n");
      expect(readFileSync(join(repo(), "lines.txt"), "utf8")).toBe(after);
      expect(gitIn(repo(), "stash", "list")).toBe("");
    });
  }

  test("a move into a checkout whose uncommitted changes conflict resets it: nothing moved, the changes kept, no stash", async () => {
    writeFileSync(join(repo(), "lines.txt"), lines);
    gitIn(repo(), "add", "-A");
    gitIn(repo(), "commit", "--quiet", "-m", "lines");
    const before = gitIn(repo(), "rev-parse", "HEAD");
    const worktree = addWorktree("task-x");
    const task = await taskIn(worktree);
    writeFileSync(join(worktree, "lines.txt"), "task\n2\n3\n4\n5\n");
    gitIn(worktree, "commit", "--quiet", "-am", "task");
    const landing = gitIn(worktree, "rev-parse", "HEAD");
    writeFileSync(join(repo(), "lines.txt"), "user\n2\n3\n4\n5\n");
    gitIn(repo(), "add", "lines.txt");
    writeFileSync(join(repo(), "README.md"), "unstaged\n");

    const moved = await moveBranch({ exec: runner.run, cleanup: runner.cleanup, cwd: repo(), branch: "main", commit: landing, before, name: landing });

    expect(moved.exitCode).toBe(CHECKOUT_RESET_EXIT);
    expect(moved.stdout).toBe("lines.txt\0");
    for (const named of ["main", repo(), before, "lines.txt"]) expect(moved.output).toContain(named);
    expect(gitIn(repo(), "rev-parse", "HEAD", "main")).toBe(`${before}\n${before}`);
    expect(gitIn(repo(), "status", "--porcelain")).toBe("M README.md\nM  lines.txt");
    expect(readFileSync(join(repo(), "lines.txt"), "utf8")).toBe("user\n2\n3\n4\n5\n");
    expect(gitIn(repo(), "stash", "list")).toBe("");

    const outcome = await mergeTask(input(worktree, task, noGates));

    expect(mergeData(outcome)).toMatchObject({ ok: false, commit: null });
    expect(mergeData(outcome).error).toContain(before);
    expect(gitIn(repo(), "rev-parse", "main")).toBe(before);
    expect(gitIn(repo(), "stash", "list")).toBe("");
  });

  test("a squash of one commit lands as that commit, its ref on it", async () => {
    const worktree = addWorktree("wave-s");
    const task = await taskIn(worktree);
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    gitIn(worktree, "add", "-A");
    gitIn(worktree, "commit", "--quiet", "-m", "feat: add feature");
    const tip = gitIn(worktree, "rev-parse", "HEAD");
    const ref = "refs/factory/waves/one";
    const outcome = await mergeTask({ ...input(worktree, task, noGates), asIs: true, squash: { ref, message: () => "squashed", replaced: [] } });
    expect(mergeData(outcome).ok).toBe(true);
    expect([gitIn(repo(), "rev-parse", "main"), gitIn(repo(), "rev-parse", ref)]).toEqual([tip, tip]);
  });

  /** A central branch whose merge of the moved `main` resolved a conflict on README.md, and its task. */
  async function centralWithResolvedMerge(): Promise<{ worktree: string; task: Task; tip: string }> {
    const worktree = addWorktree("central");
    const task = await taskIn(worktree);
    writeFileSync(join(worktree, "README.md"), "central version\n");
    gitIn(worktree, "commit", "--quiet", "-am", "feat: central edit");
    writeFileSync(join(repo(), "README.md"), "main version\n");
    gitIn(repo(), "commit", "--quiet", "-am", "main edit");
    expect(() => gitIn(worktree, "merge", "--quiet", "main")).toThrow();
    writeFileSync(join(worktree, "README.md"), "resolved\n");
    gitIn(worktree, "commit", "--quiet", "-am", "Merge main into central");
    return { worktree, task, tip: gitIn(worktree, "rev-parse", "HEAD") };
  }

  test("a branch holding a merge of its target lands by fast-forward, the merge kept", async () => {
    const { worktree, task, tip } = await centralWithResolvedMerge();
    const outcome = await mergeTask({ ...input(worktree, task, noGates), asIs: true });
    expect(mergeData(outcome).ok).toBe(true);
    expect(gitIn(repo(), "rev-parse", "main")).toBe(tip);
  });

  test("a branch with merges behind its target gets the target merged in, its resolution kept", async () => {
    const { worktree, task, tip } = await centralWithResolvedMerge();
    writeFileSync(join(repo(), "other.txt"), "other\n");
    gitIn(repo(), "add", "-A");
    gitIn(repo(), "commit", "--quiet", "-m", "main moves on");
    const moved = gitIn(repo(), "rev-parse", "main");
    const outcome = await mergeTask({ ...input(worktree, task, noGates), asIs: true });
    expect(mergeData(outcome).ok).toBe(true);
    expect(gitIn(repo(), "rev-list", "--parents", "-n", "1", "main").split(" ").slice(1)).toEqual([tip, moved]);
    expect(gitIn(repo(), "show", "main:README.md")).toBe("resolved");
  });

  test("a plan landing behind its target keeps every commit of its branch reachable from the target", async () => {
    const worktree = addWorktree("central-k");
    const task = await taskIn(worktree);
    for (const file of ["a.txt", "b.txt"]) {
      writeFileSync(join(worktree, file), `${file}\n`);
      gitIn(worktree, "add", "-A");
      gitIn(worktree, "commit", "--quiet", "-m", `feat: ${file}`);
    }
    const branchCommits = gitIn(worktree, "rev-list", "main..HEAD").split("\n");
    writeFileSync(join(repo(), "other.txt"), "other\n");
    gitIn(repo(), "add", "-A");
    gitIn(repo(), "commit", "--quiet", "-m", "main moves on");

    const outcome = await mergeTask({ ...input(worktree, task, noGates), asIs: true, keepCommits: true, renderFailed: () => undefined });

    expect(mergeData(outcome).ok).toBe(true);
    const reachable = gitIn(repo(), "rev-list", "main").split("\n");
    expect(branchCommits.filter((commit) => !reachable.includes(commit))).toEqual([]);
  });

  test("squashCommit lists the task commits of a replaced tip, never its stack commit", async () => {
    const onto = gitIn(repo(), "rev-parse", "main");
    const commit = (file: string, subject: string) => {
      writeFileSync(join(repo(), file), `${file}\n`);
      gitIn(repo(), "add", "-A");
      gitIn(repo(), "commit", "--quiet", "-m", subject);
    };
    gitIn(repo(), "checkout", "--quiet", "--detach", "main");
    commit("stack.txt", `${STACK_SUBJECT} of 1 reviewed changes`);
    commit("a.txt", "feat: a");
    commit("b.txt", "feat: b");
    const replaced = gitIn(repo(), "rev-parse", "HEAD");
    gitIn(repo(), "reset", "--quiet", "--hard", onto);
    commit("c.txt", "fix: resolve the conflict");
    const head = gitIn(repo(), "rev-parse", "HEAD");
    gitIn(repo(), "checkout", "--quiet", "main");

    let subjects: string[] = [];
    const message = (listed: string[]) => ((subjects = listed), "squashed");
    const commitSha = await squashCommit(runner.run, repo(), head, onto, { ref: "refs/factory/waves/stack", message, replaced: [replaced] });
    expect([...subjects].sort()).toEqual(["feat: a", "feat: b", "fix: resolve the conflict"]);
    expect(gitIn(repo(), "rev-parse", `${commitSha}^{tree}`)).toBe(gitIn(repo(), "rev-parse", `${head}^{tree}`));
  });

  test("a merge removes the named acceptance tests the branch added, nothing else", async () => {
    writeFileSync(join(repo(), "kept.txt"), "before\n");
    gitIn(repo(), "add", "-A");
    gitIn(repo(), "commit", "--quiet", "-m", "chore: add kept");
    const worktree = addWorktree("wave-a");
    const task = await taskIn(worktree);
    mkdirSync(join(worktree, "checks"));
    writeFileSync(join(worktree, "checks/proof.ts"), "proof\n");
    writeFileSync(join(worktree, "test_acceptance_other.py"), "stays\n");
    writeFileSync(join(worktree, "kept.txt"), "after\n");
    gitIn(worktree, "add", "-A");
    gitIn(worktree, "commit", "--quiet", "-m", "feat: add feature");

    const acceptanceTests = ["checks/proof.ts", "kept.txt", "never/written.ts"];
    const outcome = await mergeTask({ ...input(worktree, task, noGates), asIs: true, acceptanceTests });

    expect(mergeData(outcome).ok).toBe(true);
    const tree = gitIn(repo(), "ls-tree", "-r", "--name-only", "main").split("\n");
    expect([tree.includes("kept.txt"), tree.includes("test_acceptance_other.py"), tree.includes("checks/proof.ts")]).toEqual([true, true, false]);
  });

  test("the merge gates run on the tree that lands, without the acceptance tests", async () => {
    const worktree = addWorktree("wave-a");
    const task = await taskIn(worktree);
    writeFileSync(join(worktree, "proof.ts"), "proof\n");
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    gitIn(worktree, "add", "-A");
    gitIn(worktree, "commit", "--quiet", "-m", "feat: add feature");
    const gateTree = join(worktree, "..", "gate-tree");
    const gate = ["sh", "-c", `test ! -e proof.ts && git rev-parse 'HEAD^{tree}' > ${gateTree}`];
    const config = { ...noGates, merge_gates: [gate] };

    const outcome = await mergeTask({ ...input(worktree, task, config), asIs: true, acceptanceTests: ["proof.ts"] });

    expect(mergeData(outcome).ok).toBe(true);
    expect(readFileSync(gateTree, "utf8").trim()).toBe(gitIn(repo(), "rev-parse", "main^{tree}"));
  });

  test("a merge that changes a lockfile runs after_merge in the primary checkout", async () => {
    const worktree = addWorktree("task-d");
    const task = await taskIn(worktree);
    mkdirSync(join(worktree, "pi-host"));
    writeFileSync(join(worktree, "pi-host", "bun.lock"), "lock\n");
    const config: FactoryConfig = { ...noGates, hooks: { after_create: [], after_merge: [["touch", "synced"]], after_land: [] } };

    const outcome = await mergeTask(input(worktree, task, config, 1));

    expect(mergeData(outcome)).toMatchObject({ ok: true, depsSynced: true, error: null });
    expect(outcome.gates).toMatchObject([{ round: 1, phase: "after_merge", argv: ["touch", "synced"], exitCode: 0 }]);
    expect(existsSync(join(repo(), "synced"))).toBe(true);
    expect(existsSync(join(worktree, "synced"))).toBe(false);
  });

  test("rebases again and merges when the main branch moved during the merge gates", async () => {
    const worktree = addWorktree("task-f2");
    const task = await taskIn(worktree);
    gitIn(repo(), "commit", "--quiet", "--allow-empty", "-m", "earlier");
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    // The merge gate plays a second task that merges while this one's first gates run, once.
    const marker = join(worktree, "..", "raced-once");
    const race = `test -e ${marker} || { touch ${marker}; git -C ${repo()} commit --quiet --allow-empty -m raced; }`;
    const config = gated([["sh", "-c", race]]);

    const outcome = await mergeTask(input(worktree, task, config, 1));

    expect(mergeData(outcome)).toMatchObject({ ok: true, commit: gitIn(repo(), "rev-parse", "main") });
    expect(outcome.gates.map((gate) => gate.phase)).toEqual(["merge_gates", "merge_gates"]);
    expect(gitIn(repo(), "log", "--format=%s")).toBe(`${task.title}\nraced\nearlier\nbase`);
  });

  test("refuses when the main branch keeps moving through every merge attempt: no fast-forward, main untouched", async () => {
    const worktree = addWorktree("task-f");
    const task = await taskIn(worktree);
    gitIn(repo(), "commit", "--quiet", "--allow-empty", "-m", "earlier");
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    // The merge gate plays a second task that merges while this one's gates run, every time.
    const config = gated([["git", "-C", repo(), "commit", "--quiet", "--allow-empty", "-m", "raced"]]);

    const outcome = await mergeTask(input(worktree, task, config, 1));

    expect(outcome.result).toMatchObject({ kind: "failed", movedEveryAttempt: true });
    expect(mergeData(outcome)).toMatchObject({ ok: false, commit: null, depsSynced: false });
    expect(outcome.gates).toHaveLength(MERGE_ATTEMPTS);
    expect(gitIn(repo(), "log", "--format=%s")).toBe(`${"raced\n".repeat(MERGE_ATTEMPTS)}earlier\nbase`);
    expect(existsSync(join(repo(), "feature.txt"))).toBe(false);
  });

  test("a rebased change holding a file with a stale note ends stale_notes naming it, unless the input ignores them; the target does not move", async () => {
    writeFileSync(join(repo(), "noted.ts"), "/** Noted. */\nexport const n = 1;\n");
    gitIn(repo(), "add", "-A");
    gitIn(repo(), "commit", "--quiet", "-m", "noted");
    const store = { store: await repoStoreName(repo()) };
    const { contentHash } = await readNote(repo(), "noted.ts", store);
    await writeNote({ ...store, repositoryDir: repo(), path: "noted.ts", contentHash: contentHash!, author: { role: "coder", id: "t" }, summary: "Noted.", description: "", consumes: [], provides: [] });
    const worktree = addWorktree("task-n");
    const task = await taskIn(worktree);
    gitIn(repo(), "commit", "--quiet", "--allow-empty", "-m", "moved");
    const target = gitIn(repo(), "rev-parse", "main");
    writeFileSync(join(worktree, "noted.ts"), "/** Noted. */\nexport const n = 2;\n");

    const outcome = await mergeTask(input(worktree, task, noGates));

    expect(outcome.result).toEqual({ kind: "stale_notes", files: ["noted.ts"] });
    expect(gitIn(repo(), "rev-parse", "main")).toBe(target);

    const ignoring = await mergeTask({ ...input(worktree, task, noGates), ignoreStaleNotes: true });
    expect(ignoring.result.kind).toBe("merged");
  });

  test("a rebase conflict is aborted and reported with its files, a failing merge gate stops before the merge", async () => {
    const worktree = addWorktree("task-g");
    const task = await taskIn(worktree);
    writeFileSync(join(repo(), "README.md"), "main version\n");
    gitIn(repo(), "commit", "--quiet", "-am", "main edit");
    writeFileSync(join(worktree, "README.md"), "task version\n");

    const conflict = await mergeTask(input(worktree, task, noGates));
    expect(conflict.result).toEqual({ kind: "conflict", files: ["README.md"], stack: null });
    expect(gitIn(worktree, "status", "--porcelain")).toBe("");
    expect(gitIn(worktree, "symbolic-ref", "--short", "HEAD")).toBe("task-g");
    expect(readFileSync(join(worktree, "README.md"), "utf8")).toBe("task version\n");

    const other = addWorktree("task-h");
    gitIn(repo(), "commit", "--quiet", "--allow-empty", "-m", "moved");
    writeFileSync(join(other, "feature.txt"), "feature\n");
    const gateFailed = await mergeTask(input(other, await taskIn(other), gated([["false"]])));
    expect(gateFailed.gates).toHaveLength(1);
    expect(gateFailed.result).toMatchObject({ kind: "gate_failed", run: { verdict: "failed", failing: { argv: ["false"], exitCode: 1 } } });
    // The rebase stays: the coder fixes the change on top of main.
    expect(gitIn(other, "merge-base", "--is-ancestor", "main", "HEAD")).toBe("");
    expect(gitIn(repo(), "log", "--format=%s")).toBe("moved\nmain edit\nbase");
  });

  describe("a rebase git's rerere already resolved", () => {
    /**
     * A branch of two commits that each conflict with main on their own file, and resolutions recorded for both by a
     * rebase of a copy of it (`f-resolution` and `h-resolution` the resolved texts). Answers the branch's worktree.
     */
    function recorded(branch: string, fResolution: string, hResolution: string): string {
      gitIn(repo(), "config", "rerere.enabled", "true");
      gitIn(repo(), "config", "rerere.autoupdate", "true");
      writeFileSync(join(repo(), "f.txt"), "f\nbase\n");
      writeFileSync(join(repo(), "h.txt"), "h\nbase\n");
      gitIn(repo(), "add", "-A");
      gitIn(repo(), "commit", "--quiet", "-m", "f and h");
      const worktree = addWorktree(branch);
      writeFileSync(join(worktree, "f.txt"), "f\ntask\n");
      gitIn(worktree, "commit", "--quiet", "-am", "task f");
      writeFileSync(join(worktree, "h.txt"), "h\ntask\n");
      gitIn(worktree, "commit", "--quiet", "-am", "task h");
      writeFileSync(join(repo(), "f.txt"), "f\nmain\n");
      writeFileSync(join(repo(), "h.txt"), "h\nmain\n");
      gitIn(repo(), "commit", "--quiet", "-am", "main f and h");
      // Recording: a copy of the branch rebased by hand, each conflict resolved.
      gitIn(worktree, "branch", `${branch}-copy`);
      const copy = join(scratch, `wt-${caseSerial()}-${branch}-copy`);
      gitIn(repo(), "worktree", "add", "--quiet", copy, `${branch}-copy`);
      const step = (args: string[]) => execFileSync("git", ["-C", copy, ...args], { stdio: "ignore", env: { ...process.env, GIT_EDITOR: "true" } });
      expect(() => step(["rebase", "main"])).toThrow();
      writeFileSync(join(copy, "f.txt"), fResolution);
      step(["add", "f.txt"]);
      expect(() => step(["rebase", "--continue"])).toThrow();
      writeFileSync(join(copy, "h.txt"), hResolution);
      step(["add", "h.txt"]);
      step(["rebase", "--continue"]);
      return worktree;
    }

    test("is continued over every commit and keeps the recorded resolutions", async () => {
      const worktree = recorded("task-rr", "f\nboth\n", "h\nboth\n");
      const task = await taskIn(worktree);

      expect(await rebaseWorktree(runner.run, runner.cleanup, worktree, task.mainBranch)).toBeNull();

      expect(gitIn(worktree, "log", "--format=%s")).toBe("task h\ntask f\nmain f and h\nf and h\nbase");
      expect(readFileSync(join(worktree, "f.txt"), "utf8")).toBe("f\nboth\n");
      expect(readFileSync(join(worktree, "h.txt"), "utf8")).toBe("h\nboth\n");
      expect(gitIn(worktree, "status", "--porcelain")).toBe("");
      expect(gitIn(worktree, "symbolic-ref", "--short", "HEAD")).toBe("task-rr");
    });

    test("a recorded resolution with a conflict marker is aborted as before", async () => {
      const worktree = recorded("task-rm", "f\nboth\n", "h\nboth\n");
      // git records no resolution that holds a marker: one is put into the recorded resolution of `f.txt` by hand.
      const cache = join(repo(), ".git", "rr-cache");
      const postimages = readdirSync(cache).map((id) => join(cache, id, "postimage")).filter((path) => readFileSync(path, "utf8") === "f\nboth\n");
      expect(postimages).toHaveLength(1);
      writeFileSync(postimages[0]!, "f\n<<<<<<< ours\nboth\n");
      const task = await taskIn(worktree);
      const head = gitIn(worktree, "rev-parse", "HEAD");

      await expect(rebaseWorktree(runner.run, runner.cleanup, worktree, task.mainBranch)).rejects.toThrow();

      expect(gitIn(worktree, "rev-parse", "HEAD")).toBe(head);
      expect(gitIn(worktree, "status", "--porcelain")).toBe("");
    });
  });

  test("a target checked out nowhere is moved by compare-and-swap: no working tree touched, after_merge skipped", async () => {
    const worktree = addWorktree("task-i");
    const task = await taskIn(worktree);
    gitIn(repo(), "commit", "--quiet", "--allow-empty", "-m", "main moved");
    gitIn(repo(), "switch", "--quiet", "-c", "elsewhere");
    writeFileSync(join(worktree, "uv.lock"), "lock\n");
    const config: FactoryConfig = { ...noGates, hooks: { after_create: [], after_merge: [["touch", "hook-ran"]], after_land: [] } };

    const outcome = await mergeTask(input(worktree, task, config));

    expect(mergeData(outcome)).toMatchObject({ ok: true, error: null, depsSynced: false });
    expect(gitIn(repo(), "rev-parse", "main")).toBe(gitIn(worktree, "rev-parse", "HEAD"));
    expect(gitIn(repo(), "log", "--format=%s", "main")).toBe("Task title\nmain moved\nbase");
    expect(gitIn(repo(), "symbolic-ref", "--short", "HEAD")).toBe("elsewhere");
    expect(existsSync(join(repo(), "uv.lock"))).toBe(false);
    expect(existsSync(join(repo(), "hook-ran"))).toBe(false);
    expect(outcome.gates).toEqual([]);
  });

  test("a target checked out in another worktree is fast-forwarded there: its files updated, after_merge skipped", async () => {
    const worktree = addWorktree("task-o");
    const task = await taskIn(worktree);
    gitIn(repo(), "switch", "--quiet", "-c", "elsewhere");
    const other = join(scratch, `wt-${caseSerial()}-main`);
    gitIn(repo(), "worktree", "add", "--quiet", other, "main");
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    writeFileSync(join(worktree, "uv.lock"), "lock\n");
    const config: FactoryConfig = { ...noGates, hooks: { after_create: [], after_merge: [["touch", "hook-ran"]], after_land: [] } };

    const outcome = await mergeTask(input(worktree, task, config));

    expect(mergeData(outcome)).toMatchObject({ ok: true, commit: gitIn(worktree, "rev-parse", "HEAD"), error: null, depsSynced: false });
    expect(gitIn(other, "log", "--format=%s")).toBe("Task title\nbase");
    expect(readFileSync(join(other, "feature.txt"), "utf8")).toBe("feature\n");
    expect(gitIn(other, "status", "--porcelain")).toBe("");
    expect(existsSync(join(other, "hook-ran"))).toBe(false);
    expect(existsSync(join(repo(), "feature.txt"))).toBe(false);
    expect(outcome.gates).toEqual([]);
  });

  for (const where of ["primary checkout", "other worktree"] as const) {
    test(`an untracked file in the ${where} holding the target that the merge would overwrite refuses it: nothing moved`, async () => {
      const worktree = addWorktree("task-q");
      const task = await taskIn(worktree);
      let holder = repo();
      if (where === "other worktree") {
        gitIn(repo(), "switch", "--quiet", "-c", "elsewhere");
        holder = join(scratch, `wt-${caseSerial()}-main`);
        gitIn(repo(), "worktree", "add", "--quiet", holder, "main");
      }
      writeFileSync(join(worktree, "new.txt"), "task version\n");
      writeFileSync(join(holder, "new.txt"), "user work\n");

      const outcome = await mergeTask(input(worktree, task, noGates));

      expect(mergeData(outcome)).toMatchObject({ ok: false, commit: null });
      expect(mergeData(outcome).error).toContain("new.txt");
      expect(readFileSync(join(holder, "new.txt"), "utf8")).toBe("user work\n");
      expect(gitIn(repo(), "log", "--format=%s", "main")).toBe("base");
    });
  }
});

describe("mergeTask: what a merge must not get wrong", () => {

  test("a cancel during the rebase still aborts it, and a retry merges from the task branch", async () => {
    const worktree = addWorktree("task-l");
    const task = await taskIn(worktree);
    writeFileSync(join(repo(), "README.md"), "main version\n");
    gitIn(repo(), "commit", "--quiet", "-am", "main edit");
    writeFileSync(join(worktree, "README.md"), "task version\n");
    // The rebase stops on the conflict, and the cancel arrives before the pipeline can clean up.
    const own = new CommandRunner();
    const exec: Exec = async (argv, options) => {
      const result = await own.run(argv, options);
      if (argv[1] === "rebase") own.cancel();
      return result;
    };

    const cancelled = await mergeTask({ ...input(worktree, task, noGates), exec, cleanup: own.cleanup });

    // Nothing merged: the rebase conflicted (or was killed), no matter how the result reports it.
    expect(cancelled.result.kind).not.toBe("merged");
    expect(existsSync(gitIn(worktree, "rev-parse", "--path-format=absolute", "--git-path", "rebase-merge"))).toBe(false);
    expect(gitIn(worktree, "symbolic-ref", "--short", "HEAD")).toBe("task-l");

    // Retry: the coder moves its work onto main and resolves the conflict by hand.
    gitIn(worktree, "reset", "--quiet", "--soft", "main");
    writeFileSync(join(worktree, "README.md"), "main and task version\n");
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    const retried = await mergeTask(input(worktree, task, noGates));
    expect(mergeData(retried)).toMatchObject({ ok: true, commit: gitIn(repo(), "rev-parse", "HEAD") });
    expect(readFileSync(join(repo(), "feature.txt"), "utf8")).toBe("feature\n");
  });

  test("a rebase in progress at merge start fails the merge and keeps the coder's resolution and edits", async () => {
    const worktree = addWorktree("task-r");
    const task = await taskIn(worktree);
    writeFileSync(join(repo(), "README.md"), "main version\n");
    gitIn(repo(), "commit", "--quiet", "-am", "main edit");
    writeFileSync(join(worktree, "README.md"), "task version\n");
    gitIn(worktree, "commit", "--quiet", "-am", "task edit");
    expect(() => gitIn(worktree, "rebase", "--quiet", "main")).toThrow();
    // The coder resolved the conflict and edited another file, but did not continue the rebase.
    writeFileSync(join(worktree, "README.md"), "resolved\n");
    writeFileSync(join(worktree, "factory.yaml"), "gates: [[true]]\n");

    const outcome = await mergeTask(input(worktree, task, noGates));

    expect(mergeData(outcome).error).toBe("a git operation is in progress in the task checkout (rebase-merge)");
    expect(readFileSync(join(worktree, "README.md"), "utf8")).toBe("resolved\n");
    expect(readFileSync(join(worktree, "factory.yaml"), "utf8")).toBe("gates: [[true]]\n");
    expect(gitIn(repo(), "log", "--format=%s", "main")).toBe("main edit\nbase");
  });

  test("protected paths are never committed by the merge; one whose autostash does not apply after the rebase stops it", async () => {
    const worktree = addWorktree("task-pp");
    const protectsFactoryYaml = { ...noGates, protected: ["factory.yaml", ...DEFAULT_PROTECTED] };
    const task = await taskIn(worktree);
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    writeFileSync(join(worktree, "factory.yaml"), "gates: [[task]]\n");
    expect(mergeData(await mergeTask(input(worktree, task, protectsFactoryYaml))).ok).toBe(true);
    expect([gitIn(repo(), "show", "main:feature.txt"), gitIn(repo(), "show", "main:factory.yaml")]).toEqual(["feature", "gates: []"]);

    writeFileSync(join(repo(), "factory.yaml"), "gates: [[main]]\n");
    gitIn(repo(), "commit", "--quiet", "-am", "main gates");
    writeFileSync(join(worktree, "more.txt"), "more\n");
    const stopped = mergeData(await mergeTask(input(worktree, task, protectsFactoryYaml)));
    expect(stopped.ok).toBe(false);
    expect(gitIn(repo(), "log", "-1", "--format=%s", "main")).toBe("main gates");
    // The rebase was undone: the branch at its commit before it, the protected change restored, no stash entry.
    const headBefore = gitIn(worktree, "rev-parse", "HEAD");
    expect(gitIn(worktree, "show", "-s", "--format=%s", "HEAD")).toBe("Task title");
    for (const named of ["task-pp", headBefore, "factory.yaml"]) expect(stopped.error).toContain(named);
    expect(gitIn(worktree, "status", "--porcelain")).toBe("M factory.yaml");
    expect(readFileSync(join(worktree, "factory.yaml"), "utf8")).toBe("gates: [[task]]\n");
    expect(gitIn(worktree, "stash", "list")).toBe("");
  });

  test("a cancel while queued for merge ends the merge: nothing moved, its place in the queue gone", async () => {
    const worktree = addWorktree("task-cq");
    const task = await taskIn(worktree);
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    const queue = mergeQueue();
    const ahead = await queue.holdFree();
    // The first wait for the turn is cancelled.
    const own = new CommandRunner();
    const exec: Exec = async (argv, options) => {
      if (argv[0] === "sleep") own.cancel();
      return own.run(argv, options);
    };
    expect(mergeData(await mergeTask({ ...input(worktree, task, noGates), exec, cleanup: own.cleanup })).ok).toBe(false);
    expect(gitIn(repo(), "log", "--format=%s", "main")).toBe("base");
    expect(await queue.look()).toEqual([]);
    expect(await queue.isHeld(ahead!)).toBe(true);
    await queue.release(ahead!);
  });

  test("a worktree that left the task branch is not merged and not reported as merged", async () => {
    const worktree = addWorktree("task-o");
    const task = await taskIn(worktree);
    gitIn(worktree, "switch", "--quiet", "-c", "fix-x");
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    const onOther = await mergeTask(input(worktree, task, noGates));
    expect(mergeData(onOther)).toMatchObject({ ok: false, commit: null, error: "the task checkout is on fix-x, not on task-o" });
    gitIn(worktree, "switch", "--quiet", "--detach");
    const detached = await mergeTask(input(worktree, task, noGates));
    expect(mergeData(detached).error).toBe("the task checkout is on a detached HEAD, not on task-o");
    expect(gitIn(worktree, "status", "--porcelain")).toBe("?? feature.txt");
    expect(gitIn(repo(), "log", "--format=%s")).toBe("base");
  });
});

describe("merge queue", () => {
  /** The first merge holds the queue's one slot, a merge after it waits in the queue. */
  const isMerging = () => mergeQueue().isHeld(1);
  const waiting = async () => (await mergeQueue().look()).length;
  test("a second merge waits its turn, then rebases onto the first and runs its gates on top of it", async () => {
    const one = addWorktree("queue-one");
    const two = addWorktree("queue-two");
    const [taskOne, taskTwo] = [await taskIn(one, "one"), await taskIn(two, "two")];
    writeFileSync(join(one, "one.txt"), "one\n");
    writeFileSync(join(two, "two.txt"), "two\n");

    // Merge gates apart from the round's run even on an unchanged base: the first holds its turn until the second queues.
    const go = join(scratch, `go-${caseSerial()}`);
    const first = mergeTask(input(one, taskOne, { ...noGates, merge_gates: [["sh", "-c", `while [ ! -f ${go} ]; do sleep 0.05; done`]] }));
    await until(isMerging);
    // Its gate proves the order: it only passes on top of the first merge.
    const second = mergeTask(input(two, taskTwo, gated([["test", "-f", "one.txt"]])));
    await until(async () => (await waiting()) === 1);
    writeFileSync(go, "");

    expect(mergeData(await first)).toMatchObject({ ok: true });
    expect(mergeData(await second)).toMatchObject({ ok: true });
    expect(gitIn(repo(), "log", "--format=%s")).toBe("two\none\nbase");
    expect([await waiting(), await isMerging()]).toEqual([0, false]);
  }, 20_000);

  test("a queued merge that conflicts with the merge ahead of it leaves the queue for the coder", async () => {
    const one = addWorktree("queue-c1");
    const two = addWorktree("queue-c2");
    const [taskOne, taskTwo] = [await taskIn(one, "one"), await taskIn(two, "two")];
    writeFileSync(join(one, "README.md"), "one's version\n");
    writeFileSync(join(two, "README.md"), "two's version\n");

    // Merge gates apart from the round's run even on an unchanged base: the first holds its turn until the second queues.
    const go = join(scratch, `go-${caseSerial()}`);
    const first = mergeTask(input(one, taskOne, { ...noGates, merge_gates: [["sh", "-c", `while [ ! -f ${go} ]; do sleep 0.05; done`]] }));
    await until(isMerging);
    const second = mergeTask(input(two, taskTwo, gated([["true"]])));
    await until(async () => (await waiting()) === 1);
    writeFileSync(go, "");

    expect(mergeData(await first)).toMatchObject({ ok: true });
    const outcome = await second;
    expect(outcome.result).toEqual({ kind: "conflict", files: ["README.md"], stack: null });
    expect(outcome.gates).toEqual([]);
    expect(gitIn(repo(), "log", "--format=%s")).toBe("one\nbase");
    expect([await waiting(), await isMerging()]).toEqual([0, false]);
  });
});

describe("mergeTask's gate queues", () => {
  /** Runs `body` with the machine's queues in a fresh agent dir of one test slot, the test process holding none. */
  async function withOwnQueues(body: () => Promise<void>): Promise<void> {
    const saved = { ...process.env };
    process.env.PI_CODING_AGENT_DIR = join(scratch, `agent-${caseSerial()}`);
    process.env.FACTORY_SLOTS = "1";
    delete process.env.FACTORY_SLOT_HELD;
    try {
      await body();
    } finally {
      restoreEnv(saved);
    }
  }

  /** A task worktree whose target moved since its round, so its merge gates are not skipped. */
  async function movedTask(branch: string): Promise<{ worktree: string; task: Task }> {
    const worktree = addWorktree(branch);
    const task = await taskIn(worktree);
    gitIn(repo(), "commit", "--quiet", "--allow-empty", "-m", "moved");
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    return { worktree, task };
  }

  test("a command of `gates` runs while another holder keeps the only test slot", async () => {
    await withOwnQueues(async () => {
      const { worktree, task } = await movedTask("task-q1");
      const ran = join(scratch, `ran-${caseSerial()}`);
      const typeCheck = ["touch", ran];
      let release = () => {};
      let holding = () => {};
      const held = new Promise<void>((resolve) => (holding = resolve));
      const holder = withSlot(slotPool(), () => false, async () => {
        holding();
        await new Promise<void>((resolve) => (release = resolve));
        return { exitCode: 0, killed: false, timedOut: false, durationMs: 0, stdout: "", stdoutTruncated: false, output: "" };
      });
      await held;

      const outcome = await mergeTask({ ...input(worktree, task, gated([typeCheck])), gates: [typeCheck] });

      expect(mergeData(outcome).ok).toBe(true);
      expect(existsSync(ran)).toBe(true);
      release();
      await holder;
    });
  });

  test("a command of `gates` gets no test slot env, every other command does", async () => {
    await withOwnQueues(async () => {
      const { worktree, task } = await movedTask("task-q2");
      const record = (name: string) => ["sh", "-c", `echo "\${FACTORY_SLOT_HELD:-none}" > ${join(scratch, `${name}-${caseSerial()}`)}`];
      const typeCheck = record("types");
      const suite = record("suite");

      const outcome = await mergeTask({ ...input(worktree, task, gated([typeCheck])), gates: [typeCheck, suite] });

      expect(mergeData(outcome).ok).toBe(true);
      const seen = (name: string) => readFileSync(join(scratch, `${name}-${caseSerial()}`), "utf8").trim();
      expect([seen("types"), seen("suite")]).toEqual(["none", "1"]);
    });
  });
});

/** A commit K on `main`'s tip holding a predecessor's `pred.txt`, not on `main`, and a task worktree created from it. */
function stackedWorktree(branch: string): { worktree: string; stack: string } {
  writeFileSync(join(repo(), "pred.txt"), "one\n");
  gitIn(repo(), "add", "pred.txt");
  const tree = gitIn(repo(), "write-tree");
  gitIn(repo(), "reset", "--quiet");
  rmSync(join(repo(), "pred.txt"));
  const stack = gitIn(repo(), "commit-tree", tree, "-p", "main", "-m", "factory: stack");
  const worktree = join(scratch, `wt-${caseSerial()}-${branch}`);
  gitIn(repo(), "worktree", "add", "--quiet", "-b", branch, worktree, stack);
  return { worktree, stack };
}

/** `main` takes the predecessor's change in its own form: `pred.txt` with one more line. */
function landPredecessor(): void {
  writeFileSync(join(repo(), "pred.txt"), "one\ntwo\n");
  gitIn(repo(), "add", "pred.txt");
  gitIn(repo(), "commit", "--quiet", "-m", "predecessor");
}

describe("a task on a stack commit", () => {
  test("taskBase of src/base/git.ts answers the stack commit only while the branch sits on it off the target", async () => {
    const onTarget = addWorktree("on-target");
    const onTargetTask = await taskIn(onTarget);
    const { worktree: stacked, stack } = stackedWorktree("stacked");
    const stackedTask = { ...(await taskIn(stacked)), baseSha: stack };
    const { worktree: rebased, stack: rebasedStack } = stackedWorktree("rebased");
    const rebasedTask = { ...(await taskIn(rebased)), baseSha: rebasedStack };
    gitIn(rebased, "reset", "--quiet", "--hard", "main");
    const mainTip = gitIn(repo(), "rev-parse", "main");

    const cases: [Task, string, string][] = [
      [onTargetTask, onTarget, mainTip],
      [stackedTask, stacked, stack],
      [rebasedTask, rebased, mainTip],
    ];
    for (const [task, root, expected] of cases) expect(await taskBase(runner.run, root, task)).toBe(expected);
  });

  test("mergeTask lands only the task's own change on the target, off its stack commit", async () => {
    const { worktree, stack } = stackedWorktree("task-s");
    const task = { ...(await taskIn(worktree)), baseSha: stack };
    writeFileSync(join(worktree, "own.txt"), "own\n");
    landPredecessor();
    const formerTip = gitIn(repo(), "rev-parse", "main");

    const outcome = await mergeTask(input(worktree, task, noGates));

    expect(outcome.result.kind).toBe("merged");
    expect(gitIn(repo(), "rev-parse", "main^")).toBe(formerTip);
    expect(gitIn(repo(), "diff", "--name-only", "main^", "main")).toBe("own.txt");
    expect(gitIn(repo(), "merge-base", stack, "main")).not.toBe(stack);
    expect(gitIn(repo(), "show", "main:pred.txt")).toBe("one\ntwo");
  });

  test("a conflict of a stacked task is aborted and leaves it on its stack commit", async () => {
    const { worktree, stack } = stackedWorktree("task-sc");
    const task = { ...(await taskIn(worktree)), baseSha: stack };
    writeFileSync(join(worktree, "pred.txt"), "one\nthree\n");
    landPredecessor();
    const tip = gitIn(repo(), "rev-parse", "main");

    const outcome = await mergeTask(input(worktree, task, noGates));

    expect(outcome.result).toEqual({ kind: "conflict", files: ["pred.txt"], stack });
    expect(existsSync(join(gitIn(worktree, "rev-parse", "--absolute-git-dir"), "rebase-merge"))).toBe(false);
    expect(gitIn(worktree, "merge-base", "--is-ancestor", stack, "HEAD")).toBe("");
    expect(gitIn(repo(), "rev-parse", "main")).toBe(tip);
  });
});

describe("mergeTask: the module map rendered into a landing on the target", () => {
  /** A worktree whose branch holds `app.ts` in a commit of its own author; as a merge: main moved on and merged in. */
  async function landingBranch(isMerge: boolean): Promise<{ worktree: string; task: Task; tip: string }> {
    const worktree = addWorktree("central");
    const task = await taskIn(worktree);
    writeFileSync(join(worktree, "app.ts"), "export const app = 1;\n");
    gitIn(worktree, "add", "app.ts");
    gitIn(worktree, "-c", "user.name=Lander", "-c", "user.email=lander@test.invalid", "commit", "--quiet", "--date=2020-01-02T03:04:05+0100", "-m", "feat: add app\n\nWith a body.");
    if (isMerge) {
      writeFileSync(join(repo(), "other.txt"), "other\n");
      gitIn(repo(), "add", "other.txt");
      gitIn(repo(), "commit", "--quiet", "-m", "main moves on");
      gitIn(worktree, "-c", "user.name=Lander", "-c", "user.email=lander@test.invalid", "merge", "--quiet", "--no-edit", "main");
    }
    return { worktree, task, tip: gitIn(worktree, "rev-parse", "HEAD") };
  }
  const landedFields = (rev: string) => gitIn(repo(), "show", "-s", "--format=%P%n%an%n%ae%n%ad%n%B", rev);
  const landedPaths = (rev: string) => gitIn(repo(), "ls-tree", "-r", "--name-only", rev).split("\n");

  for (const [kind, isMerge] of [
    ["one commit", false],
    ["a merge commit", true],
  ] as const) {
    test(`a landing of ${kind} lands as one commit holding .docs, with its parents, author and message, its gates run once before the render`, async () => {
      const { worktree, task, tip } = await landingBranch(isMerge);
      const gateTree = join(worktree, "..", `gate-tree-${caseSerial()}`);
      const config = { ...noGates, merge_gates: [["sh", "-c", `git rev-parse 'HEAD^{tree}' > ${gateTree}`]] };
      const failures: string[] = [];

      const outcome = await mergeTask({ ...input(worktree, task, config), asIs: true, renderFailed: (reason) => failures.push(reason) });

      const landed = gitIn(repo(), "rev-parse", "main");
      expect(mergeData(outcome)).toMatchObject({ ok: true, commit: landed });
      expect(failures).toEqual([]);
      expect(landed).not.toBe(tip);
      expect(landedFields(landed)).toBe(landedFields(tip));
      expect(landedPaths(landed)).toContain(".docs/module-map.md");
      expect(outcome.gates).toHaveLength(1);
      expect(readFileSync(gateTree, "utf8").trim()).toBe(gitIn(repo(), "rev-parse", `${tip}^{tree}`));
      // The branch is the landed commit, so a plan's landing finds its central tip on the target.
      expect(gitIn(worktree, "rev-parse", "HEAD")).toBe(landed);
      expect(gitIn(worktree, "status", "--porcelain")).toBe("");
    });
  }

  test("a plan landing on an unmoved target keeps its central tip an ancestor of the landed commit holding .docs", async () => {
    const { worktree, task, tip } = await landingBranch(false);

    const outcome = await mergeTask({ ...input(worktree, task, noGates), asIs: true, keepCommits: true, renderFailed: () => undefined });

    const landed = gitIn(repo(), "rev-parse", "main");
    expect(mergeData(outcome)).toMatchObject({ ok: true, commit: landed });
    expect(landed).not.toBe(tip);
    expect(gitIn(repo(), "merge-base", "--is-ancestor", tip, landed)).toBe("");
    expect(landedPaths(landed)).toContain(".docs/module-map.md");
  });

  for (const [name, config, isTargetLanding] of [
    ["render_map: false", { ...noGates, render_map: false }, true],
    ["a merge that is no landing on the target (a wave's or a wave task's)", noGates, false],
  ] as const) {
    test(`${name} lands the commit as it is`, async () => {
      const { worktree, task, tip } = await landingBranch(false);
      const failures: string[] = [];
      const render = isTargetLanding ? { renderFailed: (reason: string) => failures.push(reason) } : {};

      const outcome = await mergeTask({ ...input(worktree, task, config), asIs: true, ...render });

      expect(mergeData(outcome).commit).toBe(tip);
      expect(gitIn(repo(), "rev-parse", "main")).toBe(tip);
      expect(failures).toEqual([]);
    });
  }

  test("a render that changes nothing lands the commit as it is", async () => {
    const first = await landingBranch(false);
    await mergeTask({ ...input(first.worktree, first.task, noGates), asIs: true, renderFailed: () => undefined });
    const worktree = addWorktree("next");
    const task = await taskIn(worktree);
    writeFileSync(join(worktree, "app.ts"), "export const app = 2;\n");
    gitIn(worktree, "commit", "--quiet", "-am", "fix: app");
    const tip = gitIn(worktree, "rev-parse", "HEAD");

    const outcome = await mergeTask({ ...input(worktree, task, noGates), asIs: true, renderFailed: () => undefined });

    expect(mergeData(outcome).commit).toBe(tip);
    expect(gitIn(repo(), "rev-parse", "main")).toBe(tip);
  });

  test("a render that fails lands the commit without it and tells why", async () => {
    const worktree = addWorktree("task-r");
    const task = await taskIn(worktree);
    writeFileSync(join(worktree, "feature.txt"), "feature\n");
    // An uncommitted protected page the render would overwrite: its checkout refuses.
    mkdirSync(join(worktree, ".docs"));
    writeFileSync(join(worktree, ".docs", "module-map.md"), "local\n");
    const config = { ...noGates, protected: [...DEFAULT_PROTECTED, ".docs/**"] };
    const failures: string[] = [];

    const outcome = await mergeTask({ ...input(worktree, task, config), renderFailed: (reason) => failures.push(reason) });

    expect(mergeData(outcome).ok).toBe(true);
    expect(failures).toHaveLength(1);
    expect(landedPaths("main")).not.toContain(".docs/module-map.md");
    expect(gitIn(repo(), "log", "--format=%s", "main")).toBe(`${task.title}\nbase`);
    expect(readFileSync(join(worktree, ".docs", "module-map.md"), "utf8")).toBe("local\n");
  });
});
