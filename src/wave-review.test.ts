/**
 * The review and merge stages of the wave runner (`wave-review.ts`), run by `runWave` over real git repos with the fake `pi`
 * reviewer of `wave-test-kit.ts`.
 */
import { describe, expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "./core.ts";
import { git, noted, until } from "./core-test-kit.ts";
import { lookPiSlots } from "./pi-slots.ts";
import { liveWaveRunners } from "./wave-poke.ts";
import { runWave } from "./wave-runner.ts";
import { BRANCH, caseDir, commit, eachWave, getWave, waveHeldSlots, timeline, useWaveFixture, WAVE, waveRepo } from "./wave-test-kit.ts";
import { appendWaveEvent, readWave } from "./waves.ts";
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
      const repo = await waveRepo(config(count));
      await runWave(WAVE());
      const wave = await getWave();
      expect([wave.stage, runs(count), wave.gates.map((gate) => gate.phase)]).toEqual(["merged", 1, ["review"]]);
      expect(git(repo, "log", "--format=%s", "main")).toBe("feat: add c\nfeat: add b\ninit");
    }, 30_000);

    test("the merge runs them again when the target moved since", async () => {
      const count = join(caseDir, "merge-gates");
      // The review's run commits to main: the target moved after it.
      const repoPath = join(caseDir, "repo");
      const moveMain = `[ $(wc -l < ${count}) -gt 1 ] || { echo d > ${repoPath}/d.txt && git -C ${repoPath} add d.txt && git -C ${repoPath} commit --quiet -m "main: add d"; }`;
      const repo = await waveRepo(`gates:\n  - ["true"]\nmerge_gates:\n  - ["sh", "-c", ${JSON.stringify(`echo run >> ${count}; ${moveMain}`)}]\n`);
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

    /** `merge_gates`: one step naming x.test.ts as failing in its trailer, exiting 1 on the base too unless `passesOnBase`. */
    const trailerGate = (passesOnBase: boolean) => {
      const step = `${passesOnBase ? '[ -n "$FACTORY_TESTS" ] && exit 0; ' : ""}echo 'gate-reruns: {"flaky":[],"reran":["x.test.ts"]}'; exit 1`;
      return `gates: []\nmerge_gates:\n  - ["sh", "-c", ${JSON.stringify(step)}]\n`;
    };

    test("all failing files red on the base too: blocked base_red, baseRed on the gate, no ruling turn", async () => {
      await waveRepo(trailerGate(false), "done", {}, "plan-store", "deliver b and c");
      await runWave(WAVE());
      const wave = await getWave();
      expect([wave.stage, wave.reason, wave.gates.at(-1)?.baseRed]).toEqual(["blocked", "base_red", ["x.test.ts"]]);
      expect(noted("reviewed")).toEqual([]);
    }, 30_000);

    test("failing files green on the base: blocked gates, no baseRed, one ruling turn", async () => {
      await waveRepo(trailerGate(true), "done", {}, "plan-store", "deliver b and c");
      await runWave(WAVE());
      const wave = await getWave();
      expect([wave.stage, wave.reason, wave.gates.at(-1)?.baseRed]).toEqual(["blocked", "gates", undefined]);
      expect(noted("reviewed")).toHaveLength(1);
    }, 30_000);

    describe("a ruling turn's orchestration_done is the closing the plan report reads", () => {
      const earlier = { summary: "first", deviations: ["earlier deviation"], owner_changes: [], breaking: [], follow_ups: [] };
      const ruled = { summary: "ruled", deviations: ["ruled deviation"], owner_changes: ["try the fix"], breaking: ["field x removed"], follow_ups: [] };
      const lastClosing = async () => {
        const last = (await readWave(WAVE())).events.findLast((event) => event.kind === "orchestrated");
        return last?.kind === "orchestrated" ? [last.summary, last.deviations, last.owner_changes, last.breaking] : null;
      };

      const cases: [string, string | undefined, (string | string[])[]][] = [
        ["with orchestration_done: its closing", JSON.stringify(ruled), ["ruled", ruled.deviations, ruled.owner_changes, ruled.breaking]],
        ["without it: the earlier closing", undefined, ["first", earlier.deviations, [], []]],
      ];
      for (const [name, orchestration, expected] of cases) {
        test(name, async () => {
          await waveRepo(failing, "done", {}, "plan-store", "deliver b and c");
          await appendWaveEvent(WAVE(), { kind: "orchestrated", goal: "deliver b and c", ...earlier });
          if (orchestration !== undefined) process.env.FAKE_ORCHESTRATION = orchestration;
          await runWave(WAVE());
          expect((await rulings()).map((event) => event.key)).toEqual([null]);
          expect(await lastClosing()).toEqual(expected);
        }, 30_000);
      }
    });
  });

  test("a failing after_create hook blocks it (infra) and leaves no review folder: waves.retry prepares a fresh one", async () => {
    const mark = join(caseDir, "hook-may-pass");
    const repo = await waveRepo(`hooks:\n  after_create:\n    - ["test", "-e", "${mark}"]\ngates: []\n`);
    await runWave(WAVE());
    const blocked = await getWave();
    expect([blocked.stage, blocked.reason]).toEqual(["blocked", "infra"]);
    expect(git(repo, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
    // The hook passes now: the retry prepares a review folder again, its hook runs, the wave merges.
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

  test("a dirty review folder blocks it with reason dirty; the file stays in its slot", async () => {
    const repo = await waveRepo('hooks:\n  after_create:\n    - ["sh", "-c", "echo x > stray.txt"]\ngates: []\n');
    await runWave(WAVE());
    expect([(await getWave()).stage, (await getWave()).reason]).toEqual(["blocked", "dirty"]);
    const [slot] = (await lookPiSlots()).slots;
    expect(readFileSync(join(slot.slot.dir, "stray.txt"), "utf8")).toBe("x\n");
    expect(git(repo, "log", "--format=%s", "main")).toBe("init");
  });

  test("a wave given one task merges with no review event and no fit-pass slot", async () => {
    const repo = await eachWave(["a"], "done");
    waveCommit(repo, "b.txt", "b\n", "feat: add b");
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "reviewing", reason: null });
    await runWave(WAVE());
    const wave = await getWave();
    expect([wave.stage, wave.reviews]).toEqual(["merged", []]);
    expect(git(repo, "log", "--format=%s", "main")).toContain("feat: add b");
    expect((await lookPiSlots()).slots).toHaveLength(1);
  }, 30_000);

});

describe("the review folder is a pi-slot", () => {
  test("the merge runs in the wave's slot on its branch, the fit pass in another slot at its HEAD; none stays held", async () => {
    const seen = join(caseDir, "merge-folder");
    const repo = await waveRepo(`gates: []\nmerge_gates:\n  - ["sh", "-c", "pwd > ${seen}; git symbolic-ref HEAD >> ${seen}"]\n`);
    await appendWaveEvent(WAVE(), { kind: "stage", stage: "reviewing", reason: null });
    await runWave(WAVE());
    const wave = await getWave();
    expect([wave.stage, wave.reviews.at(-1)?.verdict]).toEqual(["merged", "approved"]);
    const [mergeDir, mergeHead] = readFileSync(seen, "utf8").trim().split("\n");
    expect(mergeHead).toBe(`refs/heads/${BRANCH}`);
    const fitSlots = (await lookPiSlots()).slots.filter(({ slot }) => slot.dir !== mergeDir);
    expect(fitSlots).toHaveLength(1);
    const fitDir = fitSlots[0].slot.dir;
    expect([git(fitDir, "rev-parse", "HEAD"), git(fitDir, "rev-parse", "--abbrev-ref", "HEAD")]).toEqual([git(repo, "rev-parse", "main"), "HEAD"]);
    expect(git(repo, "log", "--format=%s", "main")).toBe("feat: add c\nfeat: add b\ninit");
    expect(await waveHeldSlots()).toEqual([]);
  }, 30_000);
});

describe("resuming from the log", () => {
  test("an interrupted merging stage merges", async () => {
    const repo = await waveRepo();
    await approvedForMerge();
    expect(await runWave(WAVE())).toBe(0);
    expect((await getWave()).stage).toBe("merged");
    expect(git(repo, "log", "--format=%s", "main")).toBe("feat: add c\nfeat: add b\ninit");
    expect(await waveHeldSlots()).toEqual([]);
  });
});

/** The log of a wave whose review approved it: the runner resumes at the merge. */
async function approvedForMerge(): Promise<void> {
  await appendWaveEvent(WAVE(), { kind: "stage", stage: "reviewing", reason: null });
  await appendWaveEvent(WAVE(), { kind: "review", round: 1, sessionId: null, agent: { tier: "small", model: "test/reviewer", thinking: null }, verdict: "approved", status: "ok", findings: [], usage: NO_USAGE, wallMs: 1 });
  await appendWaveEvent(WAVE(), { kind: "stage", stage: "merging", reason: null });
}

describe("the merge takes the review folder as it is (invariant 2)", () => {
  test("a merge gate that rewrites a tracked file blocks it as dirty: the gated tree is not the one that would merge", async () => {
    const repo = await waveRepo('gates: []\nmerge_gates:\n  - ["sh", "-c", "echo changed > b.txt"]\n');
    await approvedForMerge();
    await runWave(WAVE());
    const wave = await getWave();
    expect([wave.stage, wave.reason, wave.merge, wave.gates.map((gate) => [gate.phase, gate.passed])]).toEqual(["blocked", "dirty", null, [["merge", true]]]);
    expect(git(repo, "log", "--format=%s", "main")).toBe("init");
    expect(git(repo, "rev-parse", `refs/heads/${BRANCH}`)).not.toBe(git(repo, "rev-parse", "main"));
  });

  test("what a merge gate leaves untracked is removed: the target gets the wave's commits only", async () => {
    const repo = await waveRepo('gates: []\nmerge_gates:\n  - ["sh", "-c", "echo x > out.log"]\n');
    await approvedForMerge();
    await runWave(WAVE());
    expect([(await getWave()).stage, (await getWave()).gates.map((gate) => [gate.phase, gate.passed])]).toEqual(["merged", [["merge", true]]]);
    expect(git(repo, "log", "--format=%s", "main")).toBe("feat: add c\nfeat: add b\ninit");
    expect(git(repo, "ls-tree", "-r", "--name-only", "main")).toBe("a.txt\nb.txt\nc.txt\nfactory.yaml");
  });

  test("the merge removes the acceptance test files the wave's tasks name; the lasting ones land", async () => {
    const repo = await waveRepo();
    const proof = { file: "proof.test.ts", kind: "acceptance" as const, proves: "the task is done" };
    const tests = [proof];
    await appendWaveEvent(WAVE(), { kind: "tasks", tasks: [{ key: "p", title: "feat: Prove", change: "prove", contracts: [], tests, after: [], id: crypto.randomUUID() }] });
    const work = join(caseDir, "work-tests");
    git(repo, "worktree", "add", "--quiet", work, BRANCH);
    commit(work, "proof.test.ts", "proof\n", "test: add proof");
    commit(work, "lasting.test.ts", "lasting\n", "test: add lasting");
    git(repo, "worktree", "remove", work);
    await approvedForMerge();
    await runWave(WAVE());
    expect((await getWave()).stage).toBe("merged");
    const tree = git(repo, "ls-tree", "-r", "--name-only", "main").split("\n");
    expect([tree.includes("lasting.test.ts"), tree.includes("proof.test.ts")]).toEqual([true, false]);
  });
});
