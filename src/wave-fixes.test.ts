/** The tasks a wave's review and merge add (`wave-fixes.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { caseTests, getWave, git, makeRepo, recordById, taskOf, useCoreFixture, waveId } from "./core-test-kit.ts";
import { startWaveTasks } from "./wave-start.ts";
import { conflictTask } from "./wave-fixes.ts";
import { appendWaveEvent, createWave, readWave } from "./waves.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
  test("the conflict task of a wave on a stack commit merges from the stack commit: the predecessor's landed form stays", async () => {
    const repo = makeRepo();
    const commit = (file: string, content: string, subject: string) => {
      writeFileSync(join(repo, file), content);
      git(repo, "add", "-A");
      git(repo, "commit", "--quiet", "-m", subject);
      return git(repo, "rev-parse", "HEAD");
    };
    git(repo, "checkout", "--quiet", "-b", "main-factory-w9");
    const stack = commit("f.txt", "reviewed\n", "factory: stack");
    commit("g.txt", "wave\n", "feat: the wave's g");
    git(repo, "checkout", "--quiet", "main");
    commit("f.txt", "landed\n", "feat: the predecessor's f");
    commit("g.txt", "main\n", "feat: main's g");
    const id = waveId(2, 7);
    await createWave({ id, repo, tag: "factory/w9", plan: null, title: "feat: w", request: "r", branch: "main-factory-w9", target: "main", base: stack, origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(id, { kind: "tasks", tasks: [] });
    const conflict = await conflictTask((await readWave(id)).fold, "review", []);
    if (conflict === null) throw new Error("no conflict task");
    for (const event of conflict.events) await appendWaveEvent(id, event);
    expect(conflict.events[0]).toMatchObject({ kind: "conflict", files: ["g.txt"] });
    expect(await startWaveTasks(id)).toEqual([conflict.key]);
    const record = await recordById(taskOf(await getWave(id), conflict.key).taskId);
    expect(readFileSync(join(record.worktree, "f.txt"), "utf8")).toBe("landed\n");
    expect(readFileSync(join(record.worktree, "g.txt"), "utf8")).toContain("<<<<<<<");
  });
});
