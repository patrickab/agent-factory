/**
 * A `squash` wave lands as one commit (`wave-review.ts` `merge`, `merge.ts` `squashCommit`), over real git repos in a
 * temp dir: the wave's tasks are records whose sessions say `done`, their work commits on the wave's branch, the
 * reviewer a fake `pi` on PATH that approves.
 */
import { describe, expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "./core.ts";
import { wavePath } from "./wave-poke.ts";
import { git } from "./core-test-kit.ts";
import { runWave } from "./wave-runner.ts";
import { waveCommitsRef } from "./wave-review.ts";
import { writeTask } from "./tasks.ts";
import { BRANCH, caseDir, commit, getWave, holding, reviewWorktree, setState, TAG, taskRecord, useWaveFixture, WAVE, waveRepo } from "./wave-test-kit.ts";
import { appendWaveEvent, readWave } from "./waves.ts";

const test = useWaveFixture();

function gitOk(cwd: string, ...args: string[]): boolean {
  try {
    git(cwd, ...args);
    return true;
  } catch {
    return false;
  }
}

const REF = () => waveCommitsRef({ id: WAVE(), tag: TAG });
const kinds = async () => (await readWave(WAVE())).events.map((event) => ("stage" in event ? event.stage : event.kind));
const branchExists = (repo: string) => gitOk(repo, "rev-parse", "--verify", "--quiet", `refs/heads/${BRANCH}`);

/** Cuts the wave's log back to before its `merge` event: as if its runner died after the target moved. */
function forgetLanding(): void {
  const lines = readFileSync(wavePath(WAVE()), "utf8").split("\n").filter(Boolean);
  const at = lines.findIndex((line) => (JSON.parse(line) as { data?: { kind?: string } }).data?.kind === "merge");
  expect(at).toBeGreaterThan(0);
  writeFileSync(wavePath(WAVE()), `${lines.slice(0, at).join("\n")}\n`);
}

/** What a landed squash wave of `subjects` on `from` must look like: one commit, the ref, no branch, one merge event. */
async function expectLanded(repo: string, from: string, subjects: string[], landing: { files?: number; config?: boolean } = {}): Promise<void> {
  const wave = await getWave();
  expect(wave.stage).toBe("merged");
  const main = git(repo, "rev-parse", "main");
  expect(git(repo, "rev-parse", "main^")).toBe(from);
  expect(git(repo, "log", "--reverse", "--format=%s", `${from}..${REF()}`)).toBe(subjects.join("\n"));
  expect(git(repo, "rev-parse", "main^{tree}")).toBe(git(repo, "rev-parse", `${REF()}^{tree}`));
  expect(branchExists(repo)).toBe(false);
  expect(existsSync(reviewWorktree(repo))).toBe(false);
  expect(wave.merge).toEqual({ at: expect.any(String), from, to: main, ref: REF(), commits: subjects.length, subjects, ...landing });
  expect((await kinds()).filter((kind) => kind === "merge")).toHaveLength(1);
}

describe("a squash wave", () => {
  test("a rerun after the move, the branch still there: no second commit, the branch deleted, one merge event", async () => {
    const repo = await waveRepo(undefined, "done", { squash: true });
    const init = git(repo, "rev-parse", "main");
    expect(await runWave(WAVE())).toBe(0);
    const landed = git(repo, "rev-parse", "main");
    forgetLanding();
    git(repo, "branch", BRANCH, REF());
    expect(await runWave(WAVE())).toBe(0);
    expect(git(repo, "rev-parse", "main")).toBe(landed);
    await expectLanded(repo, init, ["feat: add b", "feat: add c"]);
  });

  test("a rerun after the branch was deleted: the landing is recognised from git, one merge event", async () => {
    const repo = await waveRepo(undefined, "done", { squash: true });
    const init = git(repo, "rev-parse", "main");
    expect(await runWave(WAVE())).toBe(0);
    const landed = git(repo, "rev-parse", "main");
    forgetLanding();
    expect(await runWave(WAVE())).toBe(0);
    expect(git(repo, "rev-parse", "main")).toBe(landed);
    await expectLanded(repo, init, ["feat: add b", "feat: add c"]);
  });

  test("the target moved between the merge gates and the move: rebased again, then one commit on the new tip", async () => {
    // The gate commits to main on its 2nd and 3rd run: after the review's run and after the merge's first.
    const count = join(caseDir, "gate-runs");
    const repoPath = join(caseDir, "repo");
    const gate = `echo run >> ${count}; n=$(wc -l < ${count}); if [ $n -ge 2 ] && [ $n -le 3 ]; then echo $n > ${repoPath}/m$n.txt && git -C ${repoPath} add m$n.txt && git -C ${repoPath} commit --quiet -m "main: m$n"; fi`;
    const repo = await waveRepo(`gates:\n  - ["true"]\nmerge_gates:\n  - ["sh", "-c", ${JSON.stringify(gate)}]\n`, "done", { squash: true, merge: "review" });
    await runWave(WAVE());
    expect((await getWave()).stage).toBe("waiting_approve");
    commit(repo, "d.txt", "d\n", "main: add d");
    // Held: the approve's poke starts no runner of its own.
    await holding(() => callAction("waves.approve", { id: WAVE() }));
    expect(await runWave(WAVE())).toBe(0);
    const runs = readFileSync(count, "utf8").split("\n").filter(Boolean).length;
    // The review's run, then the merge's three: two found the target moved after them.
    expect(runs).toBe(4);
    expect(git(repo, "log", "--format=%s", "main")).toBe("feat: Wave one\nmain: m3\nmain: m2\nmain: add d\ninit");
    await expectLanded(repo, git(repo, "rev-parse", "main^"), ["feat: add b", "feat: add c"], { files: 2, config: false });
  }, 30_000);

  test("a conflict task resolved the rebase: one commit with the wave's title, the ref keeps every task commit", async () => {
    const repo = await waveRepo(undefined, "done", { squash: true });
    const head = git(repo, "rev-parse", BRANCH);
    const onto = commit(repo, "b.txt", "main's b\n", "main: add b");
    // What the conflict task leaves: the branch on the target's tip with one commit of the whole resolved change.
    const work = join(caseDir, "resolve");
    git(repo, "worktree", "add", "--quiet", "--detach", work, onto);
    writeFileSync(join(work, "c.txt"), "c\n");
    const resolved = commit(work, "b.txt", "b\n", "fix: resolve the conflict");
    git(repo, "worktree", "remove", work);
    git(repo, "update-ref", `refs/heads/${BRANCH}`, resolved);
    await appendWaveEvent(WAVE(), { kind: "conflict", phase: "merge", key: "conflict-1", head, onto, files: ["b.txt"] });
    await appendWaveEvent(WAVE(), { kind: "tasks", tasks: [{ key: "conflict-1", title: "fix: resolve", request: "resolve", after: [], id: crypto.randomUUID() }] });
    const record = taskRecord(repo, "conflict-1", 3);
    await writeTask(record);
    setState("conflict-1", "done");
    await appendWaveEvent(WAVE(), { kind: "task", key: "conflict-1", taskId: record.id, sessionId: record.sessionId });

    expect(await runWave(WAVE())).toBe(0);

    expect(git(repo, "log", "-1", "--format=%s", "main")).toBe("feat: Wave one");
    expect(git(repo, "rev-parse", "main^")).toBe(onto);
    expect(git(repo, "log", "--no-merges", "--format=%s", `${onto}..${REF()}`).split("\n").sort()).toEqual(["feat: add b", "feat: add c", "fix: resolve the conflict"]);
    expect((await getWave()).merge?.subjects).toHaveLength(3);
  });

  test("squash off: the task commits land as they are, the branch stays, no ref, the merge event as before", async () => {
    const repo = await waveRepo();
    const init = git(repo, "rev-parse", "main");
    expect(await runWave(WAVE())).toBe(0);
    const wave = await getWave();
    expect(git(repo, "log", "--format=%s", "main")).toBe("feat: add c\nfeat: add b\ninit");
    expect(git(repo, "rev-parse", BRANCH)).toBe(git(repo, "rev-parse", "main"));
    expect(git(repo, "for-each-ref", "refs/factory/waves")).toBe("");
    expect(wave.merge).toEqual({ at: expect.any(String), from: init, to: git(repo, "rev-parse", "main"), subjects: ["feat: add b", "feat: add c"], files: 2, config: false });
  });
});
