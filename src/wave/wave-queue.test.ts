/** Waves that wait for waves (`wave-queue.ts`): queued, started on the target or a stack, never starting, and their branches, over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "../core.ts";
import { caseDir, caseTests, expectError, getWave, git, recordById, registeredRepo, spec, startWave, taskEntry, taskOf, until, useCoreFixture, waveId } from "../task/core-test-kit.ts";
import { liveWaveRunners, pokeWave, appendWaveEvent, createWave, readWave } from "./wave-store.ts";
import type { WaveReason, WaveView } from "../answers.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
  describe("a wave that waits for waves (after)", () => {
    const WAVE_N = (n: number) => waveId(5, n);

    /** A wave written directly on `repo` with its branch holding one commit (`<n>.txt`), resting `stage`. */
    async function predecessor(repo: string, tag: string, n: number, reason: WaveReason = "rejected"): Promise<string> {
      const id = WAVE_N(n);
      const branch = `main-${tag.replaceAll("/", "-")}`;
      const base = git(repo, "rev-parse", "main");
      git(repo, "checkout", "--quiet", "-b", branch);
      writeFileSync(join(repo, `${n}.txt`), `${n}\n`);
      git(repo, "add", "-A");
      git(repo, "commit", "--quiet", "-m", `feat: ${n}`);
      git(repo, "checkout", "--quiet", "main");
      await createWave({ id, repo, tag, plan: null, title: `feat: wave ${tag}`, request: "r", branch, target: "main", base, origin: null, createdAt: `2026-01-0${n}T00:00:00.000Z`, overrides: {} });
      await appendWaveEvent(id, { kind: "stage", stage: "blocked", reason });
      return id;
    }

    /** The predecessor reaches main and is merged; the poke runs its runner, which pokes the queued waves after it. */
    async function merge(repo: string, id: string): Promise<void> {
      const { declaration } = await readWave(id);
      git(repo, "merge", "--quiet", "--no-edit", declaration.branch);
      await appendWaveEvent(id, { kind: "stage", stage: "merged", reason: null });
      await pokeWave(id);
      await until(async () => (await liveWaveRunners(id)).length === 0, 40_000);
    }

    const restsQueued = async (id: string) => {
      await until(async () => (await liveWaveRunners(id)).length === 0, 40_000);
      return getWave(id);
    };

    test("queued until its one predecessor merged, then its branch moves to the target's tip with that code and its tasks start", async () => {
      const repo = await registeredRepo();
      const p1 = await predecessor(repo, "factory/p1", 1);
      const queued = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      expect(queued).toMatchObject({ stage: "queued", branch: "main-factory-w3", after: [p1], detail: null });
      expect((await readWave(queued.id)).declaration.after).toEqual([p1]);
      const waiting = await restsQueued(queued.id);
      expect([waiting.stage, waiting.interrupted, waiting.actions]).toEqual(["queued", false, ["waves.add", "waves.cancel", "waves.remove"]]);
      expect(taskOf(waiting, "a").taskId).toBeNull();
      // The predecessor: not removable while a queued wave waits for it.
      expect((await getWave(p1)).actions).not.toContain("waves.remove");
      await expectError(callAction("waves.remove", { id: p1 }), "refused");
      await merge(repo, p1);
      await until(async () => taskOf(await getWave(queued.id), "a").taskId !== null, 40_000);
      const started = await getWave(queued.id);
      const main = git(repo, "rev-parse", "main");
      const file = await readWave(queued.id);
      expect([started.stage, started.branch, file.fold.base]).toEqual(["building", "main-factory-w3", main]);
      expect(git(repo, "rev-parse", "refs/heads/main-factory-w3")).toBe(main);
      expect(git(repo, "show", "main-factory-w3:1.txt")).toBe("1");
      const record = await recordById(taskOf(started, "a").taskId);
      expect(git(repo, "show", `${record.branch}:1.txt`)).toBe("1");
    }, 40_000);

    test("it starts on a stack commit of a predecessor at reviewing; stackedOn names it until it merged", async () => {
      const repo = await registeredRepo();
      const p1 = await predecessor(repo, "factory/p1", 1);
      await appendWaveEvent(p1, { kind: "stage", stage: "reviewing", reason: null });
      const declared = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      await until(async () => taskOf(await getWave(declared.id), "a").taskId !== null, 40_000);
      const tip = git(repo, "rev-parse", "refs/heads/main-factory-w3");
      expect(git(repo, "rev-list", "--parents", "-n", "1", tip).split(" ").slice(1)).toEqual([git(repo, "rev-parse", "main")]);
      expect(git(repo, "show", `${tip}:1.txt`)).toBe("1");
      expect((await readWave(declared.id)).fold.base).toBe(tip);
      expect((await getWave(declared.id)).stackedOn).toEqual([p1]);
      const record = await recordById(taskOf(await getWave(declared.id), "a").taskId);
      expect(git(repo, "show", `${record.branch}:1.txt`)).toBe("1");
      await expectError(callAction("waves.remove", { id: p1 }), "refused");
      await appendWaveEvent(p1, { kind: "stage", stage: "building", reason: null });
      expect((await getWave(declared.id)).stackedOn).toEqual([p1]);
      await merge(repo, p1);
      expect((await getWave(declared.id)).stackedOn).toEqual([]);
    }, 40_000);

    test("a stack that conflicts with the target rests silently until the predecessor merged, then it starts on the target's tip", async () => {
      const repo = await registeredRepo();
      const p1 = await predecessor(repo, "factory/p1", 1);
      writeFileSync(join(repo, "1.txt"), "main\n");
      git(repo, "add", "-A");
      git(repo, "commit", "--quiet", "-m", "feat: main's 1");
      await appendWaveEvent(p1, { kind: "stage", stage: "merging", reason: null });
      const declared = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      const declaredEvents = (await readWave(declared.id)).events.length;
      const waiting = await restsQueued(declared.id);
      expect([waiting.stage, waiting.attention, waiting.stuck]).toEqual(["queued", false, false]);
      expect((await readWave(declared.id)).events.length).toBe(declaredEvents);
      git(repo, "merge", "--quiet", "--no-edit", "-X", "theirs", "main-factory-p1");
      await appendWaveEvent(p1, { kind: "stage", stage: "merged", reason: null });
      await pokeWave(p1);
      await until(async () => (await getWave(declared.id)).stage !== "queued", 40_000);
      const started = await getWave(declared.id);
      expect([(await readWave(declared.id)).fold.base, started.stackedOn]).toEqual([git(repo, "rev-parse", "main"), []]);
    }, 40_000);

    test("a rejected predecessor keeps it queued (waves.add takes tasks and keeps it so); a cancelled one: it can never start", async () => {
      const repo = await registeredRepo();
      const p1 = await predecessor(repo, "factory/p1", 1);
      const queued = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      await restsQueued(queued.id);
      const added = ((await callAction("waves.add", { id: queued.id, tasks: [spec("b", ["a"])] })) as { wave: WaveView }).wave;
      expect([added.stage, added.tasks.map((task) => task.key)]).toEqual(["queued", ["a", "b"]]);
      const still = await restsQueued(queued.id);
      expect([still.stage, still.detail, still.tasks.every((task) => task.taskId === null)]).toEqual(["queued", null, true]);
      expect((await callAction("tasks.wait", { wave: queued.id, timeoutMs: 1000 })) as { attention: string[] }).toMatchObject({ attention: [] });
      await callAction("waves.cancel", { id: p1 });
      const never = await getWave(queued.id);
      expect([never.stage, never.detail === null]).toEqual(["queued", false]);
      // Recorded once: a poke of the queued wave records nothing more.
      const recorded = (await readWave(queued.id)).events.length;
      await pokeWave(queued.id);
      await restsQueued(queued.id);
      expect((await readWave(queued.id)).events).toHaveLength(recorded);
      expect(((await callAction("tasks.wait", { wave: queued.id })) as { attention: string[] }).attention).toEqual([queued.id]);
      // A cancelled wave is no name for a new one; the queued one is cancelled and removed (its branch too), then the named one.
      await expectError(startWave(repo, [spec("x")], { tag: "factory/w4", after: [p1] }), "invalid");
      await expectError(callAction("waves.remove", { id: p1 }), "refused");
      expect((await callAction("waves.cancel", { id: queued.id })) as { wave: WaveView }).toMatchObject({ wave: { stage: "cancelled" } });
      expect(await callAction("waves.remove", { id: queued.id })).toEqual({ removed: queued.id });
      expect(git(repo, "branch", "--list", "main-factory-w3")).toBe("");
      expect(await callAction("waves.remove", { id: p1 })).toEqual({ removed: p1 });
    }, 40_000);

    test("waves.remove of a wave that never started keeps its branch when it holds commits the target lacks", async () => {
      const repo = await registeredRepo();
      await predecessor(repo, "factory/p1", 1);
      const queued = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      git(repo, "worktree", "add", "--quiet", join(caseDir, "w3"), "main-factory-w3");
      writeFileSync(join(caseDir, "w3", "mine.txt"), "mine\n");
      git(join(caseDir, "w3"), "add", "-A");
      git(join(caseDir, "w3"), "commit", "--quiet", "-m", "mine");
      git(repo, "worktree", "remove", join(caseDir, "w3"));
      const tip = git(repo, "rev-parse", "main-factory-w3");
      await callAction("waves.cancel", { id: queued.id });
      expect(await callAction("waves.remove", { id: queued.id })).toEqual({ removed: queued.id });
      expect(git(repo, "rev-parse", "main-factory-w3")).toBe(tip);
    });

    const listedWaves = async (repo: string) => ((await callAction("waves.list", {}, { cwd: repo })) as { waves: WaveView[] }).waves;

    test("waves.start under a cancelled wave's tag frees its empty branch; waves.remove of the cancelled wave keeps the new wave's branch", async () => {
      const repo = await registeredRepo();
      await predecessor(repo, "factory/p1", 1);
      const cancelled = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      await callAction("waves.cancel", { id: cancelled.id });
      const again = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      expect(again.id).not.toBe(cancelled.id);
      expect(git(repo, "rev-parse", "main-factory-w3")).toBe(git(repo, "rev-parse", "main"));
      expect((await listedWaves(repo)).map((wave) => wave.id)).toEqual(expect.arrayContaining([cancelled.id, again.id]));
      await callAction("waves.remove", { id: cancelled.id });
      expect(git(repo, "rev-parse", "main-factory-w3")).toBe(git(repo, "rev-parse", "main"));
    });

    test("waves.start under a cancelled wave's tag keeps the commits of its branch under a renamed branch", async () => {
      const repo = await registeredRepo();
      await predecessor(repo, "factory/p1", 1);
      const cancelled = await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      git(repo, "worktree", "add", "--quiet", join(caseDir, "w3"), "main-factory-w3");
      writeFileSync(join(caseDir, "w3", "mine.txt"), "mine\n");
      git(join(caseDir, "w3"), "add", "-A");
      git(join(caseDir, "w3"), "commit", "--quiet", "-m", "mine");
      git(repo, "worktree", "remove", join(caseDir, "w3"));
      const work = git(repo, "rev-parse", "main-factory-w3");
      await callAction("waves.cancel", { id: cancelled.id });
      await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      expect(git(repo, "rev-parse", "main-factory-w3")).toBe(git(repo, "rev-parse", "main"));
      expect(git(repo, "rev-parse", `main-factory-w3-${cancelled.id.slice(0, 8)}`)).toBe(work);
    });

    test("waves.start under the tag of an open wave is refused", async () => {
      const repo = await registeredRepo();
      await predecessor(repo, "factory/p1", 1);
      await startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] });
      await expectError(startWave(repo, [spec("a")], { tag: "factory/w3", after: ["factory/p1"] }), "refused");
      expect((await listedWaves(repo)).filter((wave) => wave.tag === "factory/w3")).toHaveLength(1);
    });

    test("queued with every named wave merged and no runner (one died before it poked): interrupted, attention in tasks.wait, waves.retry starts it", async () => {
      const repo = await registeredRepo();
      const p1 = await predecessor(repo, "factory/p1", 1);
      const id = WAVE_N(9);
      git(repo, "branch", "main-factory-w3");
      await createWave({ id, repo, tag: "factory/w3", plan: null, title: "feat: w3", request: "r", branch: "main-factory-w3", target: "main", base: git(repo, "rev-parse", "main"), after: [p1], origin: null, createdAt: "2026-01-09T00:00:00.000Z", overrides: {} });
      await appendWaveEvent(id, { kind: "tasks", tasks: [taskEntry("a")] });
      git(repo, "merge", "--quiet", "--no-edit", "main-factory-p1");
      await appendWaveEvent(p1, { kind: "stage", stage: "merged", reason: null });
      const stalled = await getWave(id);
      expect([stalled.stage, stalled.interrupted, stalled.actions.includes("waves.retry")]).toEqual(["queued", true, true]);
      expect(((await callAction("tasks.wait", { wave: id })) as { attention: string[]; timedOut: boolean })).toMatchObject({ attention: [id], timedOut: false });
      await callAction("waves.retry", { id });
      await until(async () => taskOf(await getWave(id), "a").taskId !== null);
      expect(git(repo, "show", "main-factory-w3:1.txt")).toBe("1");
    });

  });
});
