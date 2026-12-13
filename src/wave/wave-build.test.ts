/**
 * The building stage of the wave runner (`wave-build.ts`), run by `runWave` over real git repos with the fake `pi` of
 * `wave-test-kit.ts`.
 */
import { describe, expect } from "bun:test";
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { NO_USAGE } from "../base/util.ts";
import { join } from "node:path";
import { callAction } from "../core.ts";
import { git, noted, until } from "../task/core-test-kit.ts";
import { liveWaveRunners, pokeWave, wavePokePath, appendWaveEvent, createWave, readWave } from "./wave-store.ts";
import { runWave } from "./wave-runner.ts";
import { startQueuedWave } from "./wave-queue.ts";
import { BRANCH, caseDir, commit, expectLandedAsOne, getWave, holding, sessionPath, setState, taskRecord, TAG, timeline, useWaveFixture, WAVE, waveRepo } from "./wave-test-kit.ts";
import { writeStore } from "../base/store-test-kit.ts";
import type { WaveView } from "../answers.ts";

const test = useWaveFixture();

type WaitResult = { waves: WaveView[]; attention: string[]; timedOut: boolean };
const waitWave = async (timeoutMs: number) => (await callAction("tasks.wait", { wave: WAVE(), timeoutMs })) as WaitResult;

describe("the wave runner", () => {

  test("all tasks cancelled: the wave ends cancelled without a review", async () => {
    await waveRepo(undefined, "cancelled");
    await runWave(WAVE());
    expect([(await getWave()).stage, (await getWave()).reviews]).toEqual(["cancelled", []]);
  });

});

describe("a coder's handoff", () => {
  /** Appends the coder's report `text` to the session of the wave's task `key`. */
  const report = (key: string, text: string) => {
    const message = { type: "message", timestamp: "2026-01-01T00:00:00.000Z", message: { role: "assistant", content: [{ type: "text", text }], stopReason: "stop" } };
    appendFileSync(sessionPath(key), `${JSON.stringify(message)}\n`);
  };
  const relayTurns = async () => (await readWave(WAVE())).events.filter((event) => event.kind === "orchestrator_launch" && event.turn === "relaying").length;
  const toldHandoffs = async () => (await readWave(WAVE())).events.flatMap((event) => (event.kind === "told" ? (event.handoffs ?? []) : []));

  const cases: [name: string, reports: Record<string, string>, told: string][] = [
    ["empty or absent: one relay turn tells each task as (no handoff)", { a: "Done.\n**Handoff:**\n", b: "Done, nothing more." }, "(no handoff)"],
    ["non-empty: one relay turn", { a: "Done.\nHandoff: b needs x" }, "b needs x"],
  ];
  for (const [name, reports, told] of cases) {
    test(name, async () => {
      await waveRepo(undefined, "done", {}, "plan-store", "deliver b and c");
      for (const [key, text] of Object.entries(reports)) report(key, text);
      await runWave(WAVE());
      const taskKeys = (await getWave()).tasks.map((task) => task.key);
      const relayPrompt = noted<{ prompt: string }>("reviewed").find((turn) => turn.prompt.includes("while it builds"))?.prompt;
      expect([await relayTurns(), (await getWave()).stage]).toEqual([1, "merged"]);
      expect(relayPrompt).toContain(told);
      expect((await toldHandoffs()).toSorted()).toEqual(taskKeys.toSorted());
    }, 30_000);
  }
});

describe("an orchestrator turn running in the background", () => {
  test("tasks start and verdicts go out while a relay turn runs; the wave reviews only after it ended", async () => {
    const repo = await waveRepo(undefined, "done", {}, "plan-store", "deliver b and c");
    // a's handoff is untold: a relay turn, held until the gate opens.
    const message = { type: "message", timestamp: "2026-01-01T00:00:00.000Z", message: { role: "assistant", content: [{ type: "text", text: "Done.\nHandoff: b needs x" }], stopReason: "stop" } };
    appendFileSync(sessionPath("a"), `${JSON.stringify(message)}\n`);
    const gate = join(caseDir, "turn-gate");
    Object.assign(process.env, { FAKE_REVIEW_GATE: gate, FAKE_PI_START_END: "done" });
    // b rests reviewing with its approval recorded; c may start.
    const b = taskRecord(repo, "b", 2);
    git(repo, "branch", b.branch, BRANCH);
    setState("b", "reviewing");
    await appendWaveEvent(WAVE(), { kind: "task_review", key: "b", taskId: b.id, round: 1, tree: "t", base: "b", change: "c", contracts: null, sessionId: WAVE(), agent: { tier: "small", model: "test/reviewer", thinking: null }, verdict: "approved", status: "ok", findings: [], usage: NO_USAGE, wallMs: 1 });
    await appendWaveEvent(WAVE(), { kind: "tasks", tasks: [{ key: "c", title: "feat: Task c", request: "do c", after: [], id: crypto.randomUUID() }] });

    const running = runWave(WAVE());
    const statesOf = async () => (await getWave()).tasks.map((task) => task.state);
    const isRelayHeld = () => noted<string>("reviewing").includes("wave");
    await until(async () => isRelayHeld() && (await statesOf()).every((state) => state === "done"), 20_000);
    expect([noted("reviewed"), (await getWave()).stage]).toEqual([[], "building"]);

    const released = new Date().toISOString();
    writeFileSync(gate, "");
    await running;
    const reviewing = (await timeline()).find((event) => event.kind === "stage" && event.stage === "reviewing");
    expect([(await getWave()).stage, (reviewing?.at ?? "") >= released]).toEqual(["merged", true]);
  }, 40_000);
});

describe("a wave stacked on a wave not merged", () => {
  /**
   * The wave started on the stack commit of a predecessor at `merging` whose branch changes p.txt to `reviewed`,
   * then its own commits (b.txt, c.txt) on top; its tasks rest in `state`. Answers the repo, the predecessor and the stack commit.
   */
  async function stackedWave(state: string): Promise<{ repo: string; predecessor: string; stack: string }> {
    const repo = await waveRepo(undefined, state);
    git(repo, "branch", "--force", BRANCH, "main");
    const predecessor = crypto.randomUUID();
    const base = git(repo, "rev-parse", "main");
    git(repo, "checkout", "--quiet", "-b", "main-factory-p0");
    commit(repo, "p.txt", "reviewed\n", "feat: p");
    git(repo, "checkout", "--quiet", "main");
    await createWave({ id: predecessor, repo, tag: "factory/p0", plan: null, title: "feat: wave p0", request: "r", branch: "main-factory-p0", target: "main", base, origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(predecessor, { kind: "stage", stage: "merging", reason: null });
    await appendWaveEvent(WAVE(), { kind: "update", after: [predecessor] });
    expect(await startQueuedWave(WAVE())).toBe(true);
    const stack = git(repo, "rev-parse", BRANCH);
    const work = join(caseDir, "work-stacked");
    git(repo, "worktree", "add", "--quiet", work, BRANCH);
    commit(work, "b.txt", "b\n", "feat: add b");
    commit(work, "c.txt", "c\n", "feat: add c");
    git(repo, "worktree", "remove", work);
    return { repo, predecessor, stack };
  }

  const heldDetail = async () => (await timeline()).find((event) => event.kind === "stage" && event.stage === "building" && event.detail !== undefined);

  test("it reviews only after its predecessor landed, then lands only its own commits onto the landed change", async () => {
    const { repo, predecessor, stack } = await stackedWave("done");
    const running = runWave(WAVE());
    await until(async () => (await heldDetail()) !== undefined, 20_000);
    expect((await timeline()).some((event) => event.stage === "reviewing")).toBe(false);
    expect((await getWave()).stage).toBe("building");
    const landed = commit(repo, "p.txt", "landed\n", "feat: p landed");
    await appendWaveEvent(predecessor, { kind: "stage", stage: "merged", reason: null });
    await pokeWave(WAVE());
    await running;
    expect((await getWave()).stage).toBe("merged");
    expectLandedAsOne(repo, "feat: p landed\ninit");
    expect(git(repo, "rev-list", "main").split("\n")).not.toContain(stack);
    expect(git(repo, "show", "main:p.txt")).toBe("landed");
    expect(git(repo, "diff", "--name-only", landed, "main").split("\n")).toEqual(["b.txt", "c.txt"]);
  }, 40_000);

  test("a rejected predecessor keeps it building; a cancelled one cancels it and its unfinished task", async () => {
    const { repo, predecessor } = await stackedWave("done");
    const b = taskRecord(repo, "b", 2);
    git(repo, "branch", b.branch, BRANCH);
    await appendWaveEvent(predecessor, { kind: "stage", stage: "blocked", reason: "rejected" });
    const running = runWave(WAVE());
    await until(async () => (await heldDetail()) !== undefined, 20_000);
    expect((await getWave()).stage).toBe("building");
    setState("b", "running");
    await callAction("waves.cancel", { id: predecessor });
    await running;
    const wave = await getWave();
    expect([wave.stage, wave.detail === null]).toEqual(["cancelled", false]);
    expect(wave.tasks.find((task) => task.key === "b")?.state).toBe("cancelled");
  }, 40_000);
});

describe("a wave never waits silently (invariant 8)", () => {
  test("tasks that can never start: the runner rests, the wave builds with attention and says why once; waves.add drops them", async () => {
    await waveRepo();
    // a was cancelled after b finished; c waits for a and can never start.
    setState("a", "cancelled");
    await appendWaveEvent(WAVE(), { kind: "tasks", tasks: [{ key: "c", title: "feat: Add d", request: "add d", after: ["a"], id: crypto.randomUUID() }] });
    expect(await runWave(WAVE())).toBe(0);
    const wave = await getWave();
    expect([wave.stage, wave.running, wave.interrupted, wave.tasks.map((task) => task.state)]).toEqual(["building", false, false, ["cancelled", "done", "pending"]]);
    const said = (await timeline()).filter((event) => event.kind === "stage");
    expect(said).toEqual([{ at: expect.any(String), kind: "stage", stage: "building", reason: null, detail: expect.any(String) }]);
    const waited = await waitWave(10_000);
    expect([waited.timedOut, waited.attention, waited.waves[0].stage]).toEqual([false, [WAVE()], "building"]);
    // A second look says nothing new.
    await runWave(WAVE());
    expect((await timeline()).filter((event) => event.kind === "stage")).toHaveLength(1);
    // The supervisor adds a task: c leaves the wave (cancelled), the new one is pending.
    const added = await holding(async () => ((await callAction("waves.add", { id: WAVE(), tasks: [{ key: "c2", title: "feat: Add d again", request: "add d", after: ["b"] }] })) as { wave: WaveView }).wave);
    expect([added.stage, added.tasks.map((task) => [task.key, task.state]), added.counts]).toEqual([
      "building",
      [["a", "cancelled"], ["b", "done"], ["c", "cancelled"], ["c2", "pending"]],
      { total: 2, done: 1 },
    ]);
    expect((await timeline()).at(-1)).toMatchObject({ kind: "tasks", dropped: ["c"] });
  }, 30_000);

  test("a task that fails to launch blocks the wave (infra, the error in its stage event), the one launched beside it stays; waves.retry builds again", async () => {
    // The after_create hook fails in a pi-slot at the branch of a task titled "Fail ..." only.
    const repo = await waveRepo('hooks:\n  after_create:\n    - ["sh", "-c", "case $(git rev-parse --abbrev-ref HEAD) in fail-*) exit 1;; esac"]\ngates:\n  - ["true"]\n');
    const task = (key: string, title: string) => ({ key, title, request: title, after: ["a"], id: crypto.randomUUID() });
    await appendWaveEvent(WAVE(), { kind: "tasks", tasks: [task("c", "Fail c"), task("d", "Add d")] });
    expect(await runWave(WAVE())).toBe(0);
    const wave = await getWave();
    expect([wave.stage, wave.reason, wave.running, wave.tasks.map((task) => task.state)]).toEqual(["blocked", "infra", false, ["done", "done", "pending", expect.any(String)]]);
    expect(wave.tasks.map((task) => task.taskId !== null)).toEqual([true, true, false, true]);
    const last = (await timeline()).at(-1);
    expect(last).toMatchObject({ kind: "stage", stage: "blocked", reason: "infra", detail: expect.any(String) });
    expect(JSON.stringify(last)).not.toContain(repo);
    const waited = await waitWave(10_000);
    expect([waited.timedOut, waited.attention]).toEqual([false, [WAVE()]]);
    // A retry with a task not started builds again (not a review).
    const retried = await holding(async () => ((await callAction("waves.retry", { id: WAVE() })) as { wave: WaveView }).wave);
    expect(retried.stage).toBe("building");
  }, 30_000);
});

describe("a task stacked on a cancelled one", () => {
  const notes = async () => (await timeline()).filter((event) => event.kind === "note");
  const stateOf = async (key: string) => (await getWave()).tasks.find((task) => task.key === key)?.state;
  /** a rests in `aState`, b after a rests `reviewing` in its own worktree (where its session runs). */
  const stackedWave = async (aState: string) => {
    const repo = await waveRepo(undefined, "reviewing");
    const b = taskRecord(repo, "b", 2);
    git(repo, "branch", b.branch, BRANCH);
    setState("a", aState);
  };

  test("is cancelled with one note to the supervisor", async () => {
    await stackedWave("cancelled");
    await runWave(WAVE());
    const wave = await getWave();
    expect(await stateOf("b")).toBe("cancelled");
    const bId = wave.tasks.find((task) => task.key === "b")?.id;
    expect((await notes()).map((event) => event.taskId)).toEqual([bId]);
    await runWave(WAVE());
    expect(await notes()).toHaveLength(1);
  });

  test("on a blocked one keeps its state and raises no note", async () => {
    await stackedWave("blocked");
    // Held until aborted: the reviewer's prompt waits for a gate that never opens.
    process.env.FAKE_PI_GATE = join(caseDir, "never");
    expect(await pokeWave(WAVE())).toBe(true);
    // The step reached the review: it passed where stranded tasks are stopped.
    await until(() => noted<{ type: string }>("rpc").some((command) => command.type === "prompt"));
    const [pid] = await liveWaveRunners(WAVE());
    process.kill(pid, "SIGTERM");
    await until(async () => (await liveWaveRunners(WAVE())).length === 0);
    expect(await stateOf("b")).toBe("reviewing");
    expect(await notes()).toEqual([]);
  }, 30_000);
});

describe("an orchestrator that adds no task", () => {
  /** A started wave of a plan with a goal and no task, its orchestrator closing every turn with `summary` and no task. */
  async function goalWave(summary: string): Promise<void> {
    const repo = join(caseDir, "repo");
    git(caseDir, "init", "--quiet", "-b", "main", repo);
    commit(repo, "a.txt", "a\n", "init");
    git(repo, "branch", BRANCH);
    const base = git(repo, "rev-parse", "main");
    const stores = join(caseDir, "stores");
    writeStore(stores, "plan-goal", { memories: {}, docs: {} });
    Object.assign(process.env, { MEMORY_STORE_ROOT: stores, FAKE_ORCHESTRATION: summary });
    await createWave({ id: WAVE(), repo, tag: TAG, plan: "plan-goal", title: "feat: w", request: "r", goal: "GOAL", branch: BRANCH, target: "main", base, origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(WAVE(), { kind: "start", base });
  }

  const turns = async () => (await timeline()).filter((event) => event.kind === "orchestrated").length;
  const questions = async () => (await readWave(WAVE())).events.flatMap((event) => (event.kind === "note" && event.by === "orchestrator" && event.taskId === null ? [event.text] : []));

  test("waits orchestrating on the factory's question from its closing, takes no turn until waves.message, then its next turn", async () => {
    await goalWave("NOTHING-TO-PLAN");
    await runWave(WAVE());
    const waiting = await getWave();
    expect([waiting.stage, waiting.interrupted, waiting.tasks, await turns(), await questions()]).toEqual(["orchestrating", false, [], 1, ["NOTHING-TO-PLAN"]]);
    // Its question open: another look takes no turn.
    await runWave(WAVE());
    expect(await turns()).toBe(1);
    await holding(() => callAction("waves.message", { id: WAVE(), text: "ANSWER" }));
    expect(existsSync(wavePokePath(WAVE()))).toBe(true);
    await runWave(WAVE());
    const answered = await getWave();
    expect([answered.stage, answered.interrupted, await turns(), await questions()]).toEqual(["orchestrating", false, 2, ["NOTHING-TO-PLAN", "NOTHING-TO-PLAN"]]);
  }, 30_000);
});
