/**
 * The review and merge stages of the wave runner (`wave-review.ts`), run by `runWave` over real git repos with the fake `pi`
 * reviewer of `wave-test-kit.ts`.
 */
import { describe, expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "./core.ts";
import { expectError, git, noted, until } from "./core-test-kit.ts";
import { liveWaveRunners } from "./wave-poke.ts";
import { runWave } from "./wave-runner.ts";
import { BRANCH, caseDir, commit, getWave, holding, reviewWorktree, timeline, useWaveFixture, WAVE, waveRepo } from "./wave-test-kit.ts";
import { appendWaveEvent, readWave, type WaveView } from "./waves.ts";
import { NO_USAGE } from "./util.ts";

const test = useWaveFixture();

describe("the wave runner", () => {

  /** A commit on the wave's branch, made in a worktree of its own. */
  function waveCommit(repo: string, file: string, text: string, message: string): void {
    const work = join(caseDir, "work-extra");
    git(repo, "worktree", "add", "--quiet", work, BRANCH);
    commit(work, file, text, message);
    git(repo, "worktree", "remove", work);
  }

  /** The wave's two conflict tasks, used up (their `conflict` events only): the next conflict blocks it. */
  async function usedUpConflicts(): Promise<void> {
    for (const key of ["conflict-1", "conflict-2"]) await appendWaveEvent(WAVE(), { kind: "conflict", phase: "review", key, head: "0".repeat(40), onto: "1".repeat(40), files: ["a.txt"] });
  }

  test("a third rebase conflict that changes a line blocks it with reason conflict and deletes nothing", async () => {
    const repo = await waveRepo();
    await usedUpConflicts();
    waveCommit(repo, "a.txt", "wave's a\n", "feat: change a");
    const wave = git(repo, "rev-parse", BRANCH);
    commit(repo, "a.txt", "main's a\n", "main: change a");
    const main = git(repo, "rev-parse", "main");
    await runWave(WAVE());
    const view = await getWave();
    expect([view.stage, view.reason]).toEqual(["blocked", "conflict"]);
    expect([git(repo, "rev-parse", BRANCH), git(repo, "rev-parse", "main")]).toEqual([wave, main]);
    expect(view.reviews).toEqual([]);
    expect([view.tasks.map((task) => task.key), (await readWave(WAVE())).events.filter((event) => event.kind === "conflict").length]).toEqual([["a", "b"], 2]);
  });

  test("merge review: waves.approve only from waiting_approve, then the runner merges", async () => {
    const repo = await waveRepo(undefined, "done", { merge: "review" });
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "reviewing", reason: null });
    await expectError(callAction("waves.approve", { id: WAVE() }), "refused");
    await runWave(WAVE());
    const waiting = await getWave();
    expect([waiting.stage, waiting.actions.includes("waves.approve")]).toEqual(["waiting_approve", true]);
    const approved = ((await callAction("waves.approve", { id: WAVE() })) as { wave: WaveView }).wave;
    expect(approved.stage).toBe("merging");
    await until(async () => (await getWave()).stage === "merged");
    expect(git(repo, "log", "--format=%s", "main")).toBe("feat: add c\nfeat: add b\ninit");
    await expectError(callAction("waves.approve", { id: WAVE() }), "refused");
    expect((await getWave()).stage).toBe("merged");
  }, 30_000);

  test("a failing gate blocks it with reason gates, its output in the gate event; the wave's commits stay", async () => {
    const repo = await waveRepo('gates:\n  - ["sh", "-c", "echo gate broke; exit 1"]\n');
    await runWave(WAVE());
    const wave = await getWave();
    expect([wave.stage, wave.reason, wave.reviews]).toEqual(["blocked", "gates", []]);
    expect(wave.gates).toEqual([{ at: expect.any(String), phase: "review", passed: false, wallMs: expect.any(Number), log: expect.stringContaining("gate broke") }]);
    expect(git(repo, "log", "--format=%s", BRANCH)).toBe("feat: add c\nfeat: add b\ninit");
    expect(git(repo, "log", "--format=%s", "main")).toBe("init");
  });

  test("a gate exiting 75 blocks it with reason infra", async () => {
    await waveRepo('gates:\n  - ["sh", "-c", "exit 75"]\n');
    await runWave(WAVE());
    expect((await getWave()).reason).toBe("infra");
  });

  describe("merge_gates: once per wave, before the reviewer", () => {
    /** `gates` pass; `merge_gates` append a line to the count file and exit `exit`. */
    const config = (count: string, exit = 0) => `gates:\n  - ["true"]\nmerge_gates:\n  - ["sh", "-c", "echo run >> ${count}; exit ${exit}"]\n`;
    const runs = (count: string) => (existsSync(count) ? readFileSync(count, "utf8").split("\n").filter(Boolean).length : 0);

    test("the merge skips them when the target did not move since the review's run", async () => {
      const count = join(caseDir, "merge-gates");
      const repo = await waveRepo(config(count), "done", { merge: "review" });
      await runWave(WAVE());
      expect([(await getWave()).stage, runs(count)]).toEqual(["waiting_approve", 1]);
      // The gate event names the commit the suite passed on; the view does not show it (invariant 11).
      expect((await getWave()).gates).toEqual([{ at: expect.any(String), phase: "review", passed: true, wallMs: expect.any(Number), log: expect.any(String) }]);
      await holding(() => callAction("waves.approve", { id: WAVE() }));
      await runWave(WAVE());
      const wave = await getWave();
      expect([wave.stage, runs(count), wave.gates.map((gate) => gate.phase)]).toEqual(["merged", 1, ["review"]]);
      expect(git(repo, "log", "--format=%s", "main")).toBe("feat: add c\nfeat: add b\ninit");
    }, 30_000);

    test("the merge runs them again when the target moved since", async () => {
      const count = join(caseDir, "merge-gates");
      const repo = await waveRepo(config(count), "done", { merge: "review" });
      await runWave(WAVE());
      expect([(await getWave()).stage, runs(count)]).toEqual(["waiting_approve", 1]);
      commit(repo, "d.txt", "d\n", "main: add d");
      await holding(() => callAction("waves.approve", { id: WAVE() }));
      await runWave(WAVE());
      const wave = await getWave();
      expect([wave.stage, runs(count), wave.gates.map((gate) => [gate.phase, gate.passed])]).toEqual(["merged", 2, [["review", true], ["merge", true]]]);
      expect(git(repo, "log", "--format=%s", "main")).toBe("feat: add c\nfeat: add b\nmain: add d\ninit");
    }, 30_000);
  });

  describe("failed merge_gates of an orchestrated wave go to its orchestrator once", () => {
    const failing = 'gates: []\nmerge_gates:\n  - ["sh", "-c", "echo \'(fail) suite > breaks\'; exit 1"]\n';
    const rulings = async () => (await readWave(WAVE())).events.filter((event) => event.kind === "ruling");

    test("with a goal: one ruling turn naming the failing test and the file of the whole output", async () => {
      await waveRepo(failing, "done", {}, "plan-store", "deliver b and c");
      await runWave(WAVE());
      const turns = noted<{ prompt: string }>("reviewed");
      expect(turns).toHaveLength(1);
      const outputFile = /\S*suite-output\.log/.exec(turns[0].prompt)?.[0] ?? "";
      expect(turns[0].prompt).toContain("Failing tests:\n- suite > breaks");
      expect(readFileSync(outputFile, "utf8")).toContain("(fail) suite > breaks");
      expect((await rulings()).map((event) => event.key)).toEqual([null]);
      const wave = await getWave();
      expect([wave.stage, wave.reason]).toEqual(["blocked", "gates"]);
    }, 30_000);

    test("without a goal: no turn, the supervisor rules", async () => {
      await waveRepo(failing);
      await runWave(WAVE());
      expect(noted("reviewed")).toEqual([]);
      expect(await rulings()).toEqual([]);
      const wave = await getWave();
      expect([wave.stage, wave.reason]).toEqual(["blocked", "gates"]);
    }, 30_000);
  });

  test("a failing after_create hook blocks it (infra) and removes the review worktree it created: waves.retry prepares a fresh one", async () => {
    const mark = join(caseDir, "hook-may-pass");
    const repo = await waveRepo(`hooks:\n  after_create:\n    - ["test", "-e", "${mark}"]\ngates: []\n`);
    await runWave(WAVE());
    const blocked = await getWave();
    expect([blocked.stage, blocked.reason]).toEqual(["blocked", "infra"]);
    expect(existsSync(reviewWorktree(repo))).toBe(false);
    expect(git(repo, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
    // The hook passes now: the retry creates the worktree again, its hook runs, the wave merges.
    writeFileSync(mark, "");
    await callAction("waves.retry", { id: WAVE() });
    await until(async () => (await getWave()).stage === "merged");
    await until(async () => (await liveWaveRunners(WAVE())).length === 0);
    expect(git(repo, "log", "--format=%s", "main")).toBe("feat: add c\nfeat: add b\ninit");
  }, 30_000);

  test("a hook that runs into its limit is on the wave's record: waves.get lists the timeout", async () => {
    process.env.FACTORY_HOOK_TIMEOUT_MS = "200";
    await waveRepo('hooks:\n  after_create:\n    - ["sleep", "5"]\ngates: []\n');
    await runWave(WAVE());
    await until(async () => (await getWave()).timeouts.length > 0);
    const wave = await getWave();
    expect([wave.stage, wave.reason, wave.timeouts.map((timeout) => timeout.ms)]).toEqual(["blocked", "infra", [200]]);
  });

  test("a dirty review worktree blocks it with reason dirty; the file and the worktree stay", async () => {
    const repo = await waveRepo('hooks:\n  after_create:\n    - ["sh", "-c", "echo x > stray.txt"]\ngates: []\n');
    await runWave(WAVE());
    expect([(await getWave()).stage, (await getWave()).reason]).toEqual(["blocked", "dirty"]);
    expect(readFileSync(join(reviewWorktree(repo), "stray.txt"), "utf8")).toBe("x\n");
    expect(git(repo, "log", "--format=%s", "main")).toBe("init");
  });

});

describe("resuming from the log", () => {
  test("an interrupted merging stage merges", async () => {
    const repo = await waveRepo();
    await approvedForMerge();
    expect(await runWave(WAVE())).toBe(0);
    expect((await getWave()).stage).toBe("merged");
    expect(git(repo, "log", "--format=%s", "main")).toBe("feat: add c\nfeat: add b\ninit");
    expect(existsSync(reviewWorktree(repo))).toBe(false);
  });
});

/** The log of a wave whose review approved it: the runner resumes at the merge. */
async function approvedForMerge(): Promise<void> {
  await appendWaveEvent(WAVE(), { kind: "stage", stage: "reviewing", reason: null });
  await appendWaveEvent(WAVE(), { kind: "review", round: 1, sessionId: null, agent: { tier: "small", model: "test/reviewer", thinking: null }, verdict: "approved", status: "ok", findings: [], usage: NO_USAGE, wallMs: 1 });
  await appendWaveEvent(WAVE(), { kind: "stage", stage: "merging", reason: null });
}

describe("the merge takes the review worktree as it is (invariant 2)", () => {
  test("a worktree that holds anything but its commit before the merge blocks it as dirty, named; the file stays, the target unmoved", async () => {
    const repo = await waveRepo();
    git(repo, "worktree", "add", "--quiet", reviewWorktree(repo), BRANCH);
    writeFileSync(join(reviewWorktree(repo), "notes.txt"), "mine\n");
    await approvedForMerge();
    await runWave(WAVE());
    expect([(await getWave()).stage, (await getWave()).reason, (await getWave()).merge]).toEqual(["blocked", "dirty", null]);
    expect((await timeline()).at(-1)?.detail).toContain("notes.txt");
    expect(readFileSync(join(reviewWorktree(repo), "notes.txt"), "utf8")).toBe("mine\n");
    expect(git(repo, "log", "--format=%s", "main")).toBe("init");
  });

  test("a merge gate that rewrites a tracked file blocks it as dirty: the gated tree is not the one that would merge", async () => {
    const repo = await waveRepo('gates: []\nmerge_gates:\n  - ["sh", "-c", "echo changed > b.txt"]\n');
    await approvedForMerge();
    await runWave(WAVE());
    const wave = await getWave();
    expect([wave.stage, wave.reason, wave.merge, wave.gates.map((gate) => [gate.phase, gate.passed])]).toEqual(["blocked", "dirty", null, [["merge", true]]]);
    expect(git(repo, "log", "--format=%s", "main")).toBe("init");
    expect(git(repo, "rev-parse", `refs/heads/${BRANCH}`)).not.toBe(git(repo, "rev-parse", "main"));
  });

  test("what a merge gate leaves untracked is removed: the target gets the wave's commits only, the worktree goes", async () => {
    const repo = await waveRepo('gates: []\nmerge_gates:\n  - ["sh", "-c", "echo x > out.log"]\n');
    await approvedForMerge();
    await runWave(WAVE());
    expect([(await getWave()).stage, (await getWave()).gates.map((gate) => [gate.phase, gate.passed])]).toEqual(["merged", [["merge", true]]]);
    expect(git(repo, "log", "--format=%s", "main")).toBe("feat: add c\nfeat: add b\ninit");
    expect(git(repo, "ls-tree", "-r", "--name-only", "main")).toBe("a.txt\nb.txt\nc.txt\nfactory.yaml");
    // `git worktree remove` (never forced) refuses a worktree with untracked files: it went, so out.log was gone.
    expect(existsSync(reviewWorktree(repo))).toBe(false);
  });

  test("the merge removes the acceptance test files the wave's tasks name; the lasting ones land", async () => {
    const repo = await waveRepo();
    const proof = { file: "proof.test.ts", interface: "i", given: "g", when: "w", then: "t" };
    const tests = { acceptance: [proof], unit: [], integration: [] };
    await appendWaveEvent(WAVE(), { kind: "tasks", tasks: [{ key: "p", title: "feat: Prove", change: "prove", contracts: [], facts: [], tests, after: [], id: crypto.randomUUID() }] });
    git(repo, "worktree", "add", "--quiet", reviewWorktree(repo), BRANCH);
    commit(reviewWorktree(repo), "proof.test.ts", "proof\n", "test: add proof");
    commit(reviewWorktree(repo), "lasting.test.ts", "lasting\n", "test: add lasting");
    await approvedForMerge();
    await runWave(WAVE());
    expect((await getWave()).stage).toBe("merged");
    const tree = git(repo, "ls-tree", "-r", "--name-only", "main").split("\n");
    expect([tree.includes("lasting.test.ts"), tree.includes("proof.test.ts")]).toEqual([true, false]);
  });
});
