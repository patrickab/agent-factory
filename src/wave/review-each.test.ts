/**
 * Review per task over real git repos in a temp dir: the wave's tasks rest `reviewing` in worktrees of their own, the
 * reviewer is the fake `pi` answering with `$FAKE_VERDICT_<key>`, and the task's Pi is the same fake playing the
 * `/factory reviewed` it is handed: approved, it merges; rejected, it changes a file and rests `reviewing` again.
 */
import { describe, expect } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { callAction } from "../core.ts";
import { git, noted, prompts, until } from "../task/core-test-kit.ts";
import { handOverVerdicts, nextReview, type ReviewEachDeps } from "./review-each.ts";
import { readDiffText } from "../task/reviewer.ts";
import { lockTask, taskLockPath, tasksById } from "../task/tasks.ts";
import { unlockFile } from "../base/lock.ts";
import type { WaveFold } from "./wave-record.ts";
import { pokeWave, waveReviewsDir, appendWaveEvent, readWave } from "./wave-store.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { reviewEachDeps } from "./wave-process.ts";
import { runWave } from "./wave-runner.ts";
import { branchFolder, caseDir, eachWave, sessionPath, setState, taskId, useWaveFixture, WAVE } from "./wave-test-kit.ts";
import { type TaskStates } from "./wave-tasks.ts";
import { NO_USAGE } from "../base/util.ts";
import { loadSettings, resolveSettings } from "../base/settings.ts";
import { readRunFacts } from "../base/run-facts.ts";

const test = useWaveFixture();

type Call = { key: string; prompt: string; tools: string; diff: string | null; base: string; start: number; end: number };
const taskCalls = () => noted<Call>("reviewed").filter((call) => call.key !== "wave");
/** The verdicts handed to the tasks, in order. */
const handed = () => prompts().map((prompt) => JSON.parse(prompt.slice("/factory reviewed ".length)) as { round: number; review: { approved: boolean; findings: { severity: string }[] } });
const taskReviews = async () => (await readWave(WAVE())).fold.taskReviews;
/** Runs the next due review to its end, as the runner's background job does; whether it recorded a verdict. */
const reviewNext = async (fold: WaveFold, states: TaskStates, deps: ReviewEachDeps): Promise<boolean> => {
  const review = await nextReview(fold, states, deps);
  return review !== null && (await review());
};

describe("review per task", () => {
  test("approve: the verdict goes to the task, which merges; the reviewer gets the diff only through read_diff", async () => {
    await eachWave(["a"]);
    expect(await runWave(WAVE())).toBe(0);
    expect(handed().map((command) => command.review.approved)).toEqual([true]);
    const [call] = taskCalls();
    expect(readDiffText(call!.diff!)).toContain("+a one");
    expect(call!.prompt).not.toContain("a one");
    // The task's base is in the reviewer's environment.
    expect((await taskReviews()).map((review) => [review.key, review.round, review.verdict, review.base])).toEqual([["a", 1, "approved", call!.base]]);
    // Every task done: the wave then reviews and merges as before.
    expect((await readWave(WAVE())).fold.stage).toBe("merged");
  });

  test("a task's round handed to review leaves one review_wait span of its coder, ending when its reviewer starts", async () => {
    await eachWave(["a"]);
    expect(await runWave(WAVE())).toBe(0);
    const [call] = taskCalls();
    const { spans } = await readRunFacts({ wave: WAVE() });
    const waits = spans.filter((span) => span.kind === "review_wait");
    expect(waits.map((span) => [span.agent, span.startedAt])).toEqual([[`coder:${taskId(1)}`, "2026-01-01T00:00:00.000Z"]]);
    expect(Date.parse(waits[0]!.endedAt)).toBeLessThanOrEqual(call!.start);
  });

  test("a task's review records the reviewer's launch: the repository's reviewer tier, its model, no thinking level", async () => {
    await eachWave(["a"]);
    expect(await runWave(WAVE())).toBe(0);
    const settings = resolveSettings([await loadSettings((await readWave(WAVE())).fold.repo)]);
    const tier = settings.roles.reviewer;
    expect((await taskReviews()).map((review) => review.agent)).toEqual([{ tier, model: settings.models[tier], thinking: null }]);
  });

  test("the supervisor's messages to the task and the test files its gate passed are in its review prompt", async () => {
    await eachWave(["a"]);
    appendFileSync(sessionPath("a"), `${JSON.stringify({ type: "message", message: { role: "user", content: "add a.txt" } })}\n${JSON.stringify({ type: "message", message: { role: "user", content: "also name it loudly" } })}\n`);
    const gate = { round: 1, phase: "gates", argv: ["bun", "scripts/changed-tests.ts"], exitCode: 0, killed: false, durationMs: 4000, outputTail: "ok src/a.test.ts 3.9s" };
    appendFileSync(sessionPath("a"), `${JSON.stringify({ type: "custom", customType: "factory-gate", data: gate })}\n`);
    expect(await runWave(WAVE())).toBe(0);
    expect(taskCalls()[0]!.prompt).toContain("also name it loudly");
    expect(taskCalls()[0]!.prompt).toContain("ok src/a.test.ts");
    expect(taskCalls()[0]!.prompt).not.toContain("### Message 2");
  });

  test("a major finding goes to the task's next round; its second review reads only what changed since", async () => {
    await eachWave(["a"]);
    process.env.FAKE_VERDICT_a = "reject approve";
    const { id, repo, branch } = (await tasksById()).values().next().value!;
    const deps = { ...reviewEachDeps, env: process.env, log: () => {} };
    expect(await reviewNext((await readWave(WAVE())).fold, new Map([["a", "reviewing"]]), deps)).toBe(true);
    expect(await handOverVerdicts((await readWave(WAVE())).fold, new Map([["a", "reviewing"]]), deps)).toBe(true);
    const isFixCommitted = () => git(repo, "ls-tree", "--name-only", branch).split("\n").includes("fix.txt");
    const restsAfterFix = async () => isFixCommitted() && lockTask(id).then(() => unlockFile(taskLockPath(id)).then(() => true), () => false);
    await until(restsAfterFix, 20_000);
    expect(await runWave(WAVE())).toBe(0);
    const [first, second] = handed();
    expect([first!.round, first!.review.findings.map((finding) => finding.severity), second!.review.approved]).toEqual([1, ["major", "minor"], true]);
    const two = readDiffText(taskCalls()[1]!.diff!);
    expect([two.includes("fix.txt"), two.includes("+a one")]).toEqual([true, false]);
    expect((await taskReviews()).map((review) => [review.round, review.verdict])).toEqual([
      [1, "rejected"],
      [2, "approved"],
    ]);
  });

  test("a task round judges the commit on the task's branch, not uncommitted files in its folder", async () => {
    const repo = await eachWave(["a"]);
    const record = (await tasksById()).values().next().value!;
    const { branch } = record;
    writeFileSync(join(branchFolder(record), "loose.txt"), "loose\n");
    const { fold } = await readWave(WAVE());
    expect(await reviewNext(fold, new Map([["a", "reviewing"]]), { ...reviewEachDeps, env: process.env, log: () => {} })).toBe(true);
    const [review] = await taskReviews();
    expect(review!.tree).toBe(git(repo, "rev-parse", `${branch}^{tree}`));
    const diff = readDiffText(taskCalls()[0]!.diff!);
    expect([diff.includes("a.txt"), diff.includes("loose.txt")]).toEqual([true, false]);
  });

  test("a reviewer that changes its folder: put back, the task's own work untouched, its verdict void, the log names the file", async () => {
    await eachWave(["a"]);
    const { repo, branch } = (await tasksById()).values().next().value!;
    // Relative: the reviewer's cwd is its pi-slot.
    process.env.FAKE_REVIEW_WRITE = "edit.txt";
    const logged: string[] = [];
    const { fold } = await readWave(WAVE());
    expect(await reviewNext(fold, new Map([["a", "reviewing"]]), { ...reviewEachDeps, env: process.env, log: (text) => logged.push(text) })).toBe(true);
    expect([git(repo, "ls-tree", "--name-only", branch).includes("edit.txt"), git(repo, "show", `${branch}:a.txt`)]).toEqual([false, "a one"]);
    const [reviewSlot] = (await lookPiSlots()).slots;
    expect(existsSync(join(reviewSlot!.slot.dir, "edit.txt"))).toBe(false);
    expect((await taskReviews()).map((review) => review.verdict)).toEqual(["failed"]);
    expect(logged.some((line) => line.includes("edit.txt") && !line.includes(caseDir))).toBe(true);
  });

  test("two tasks done at once are reviewed one after another", async () => {
    await eachWave(["a", "b"]);
    process.env.FAKE_REVIEW_SLEEP = "300";
    expect(await runWave(WAVE())).toBe(0);
    const [a, b] = taskCalls();
    expect([a!.key, b!.key]).toEqual(["a", "b"]);
    expect(b!.start).toBeGreaterThanOrEqual(a!.end);
  });

  test("a restart mid-review reviews that round again on the resumed session; a recorded verdict not yet applied is only handed over", async () => {
    await eachWave(["a", "b"]);
    // A runner died during a's review: its session holds the read diff, no event says so.
    const dir = waveReviewsDir(WAVE());
    mkdirSync(dir, { recursive: true });
    const lines = [
      { type: "session", version: 3, id: WAVE(), cwd: dir },
      { type: "message", id: "u1", parentId: null, message: { role: "user", content: [{ type: "text", text: "Review task a" }] } },
      { type: "message", id: "a1", parentId: "u1", message: { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "read_diff", arguments: {} }] } },
      { type: "message", id: "r1", parentId: "a1", message: { role: "toolResult", toolCallId: "c1", toolName: "read_diff", content: [{ type: "text", text: "EARLIER-DIFF" }] } },
    ];
    writeFileSync(join(dir, `2026-01-01T00-00-00-000Z_${WAVE()}.jsonl`), lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
    // b's verdict was recorded, its hand-over never happened.
    const b = (await readWave(WAVE())).events.find((event) => event.kind === "task" && event.key === "b") as { taskId: string };
    await appendWaveEvent(WAVE(), { kind: "task_review", key: "b", taskId: b.taskId, round: 1, tree: "t", base: "b", change: "c", contracts: null, sessionId: WAVE(), agent: { tier: "small", model: "test/reviewer", thinking: null }, verdict: "approved", status: "ok", findings: [], usage: NO_USAGE, wallMs: 1 });
    expect(await runWave(WAVE())).toBe(0);
    expect(taskCalls().map((call) => call.key)).toEqual(["a"]);
    expect(handed()).toHaveLength(2);
  });
});

describe("read_diff", () => {
  test("paths keep only those files or directories, the list of every changed path first", () => {
    const patch = "diff --git a/src/x.ts b/src/x.ts\n+x\ndiff --git a/y.ts b/y.ts\n+y\n";
    const json = JSON.stringify({ paths: ["src/x.ts", "y.ts"], patch });
    expect(readDiffText(json)).toContain("+x\ndiff --git a/y.ts");
    const only = readDiffText(json, ["src/"]);
    expect(only).toContain("+x");
    expect(only).not.toContain("+y");
    expect(readDiffText(json, ["z.ts"])).toContain("None of z.ts changed");
  });

  test("a verdict whose hand-overs all fail blocks the wave (infra) once; waves.retry hands the recorded verdict over again", async () => {
    await eachWave(["a"]);
    const taskId = (await tasksById()).values().next().value!.id;
    await appendWaveEvent(WAVE(), { kind: "task_review", key: "a", taskId, round: 1, tree: "t", base: "b", change: "c", contracts: null, sessionId: "s", agent: { tier: "small", model: "test/reviewer", thinking: null }, verdict: "approved", status: "ok", findings: [], usage: NO_USAGE, wallMs: 0 });
    process.env.FAKE_PI_EXIT = "1";
    // A runner that has not released the task's lock: `busy` is no try used up, however often it comes.
    await lockTask(taskId);
    const { fold } = await readWave(WAVE());
    const deps = { ...reviewEachDeps, env: process.env, log: () => {} };
    for (let look = 0; look < 5; look++) expect(await handOverVerdicts(fold, new Map([["a", "reviewing"]]), deps)).toBe(true);
    await unlockFile(taskLockPath(taskId));
    await runWave(WAVE());
    const blocked = (await readWave(WAVE())).fold;
    expect([blocked.stage, blocked.reason]).toEqual(["blocked", "infra"]);
    expect(blocked.detail).toContain("task a");
    expect(blocked.detail).not.toContain(caseDir);
    expect(noted("reviewing")).toEqual([]);
    // The runner starts anew with a working task: the verdict is handed over, not reviewed again.
    delete process.env.FAKE_PI_EXIT;
    await callAction("waves.retry", { id: WAVE() });
    await until(async () => (await readWave(WAVE())).fold.stage === "merged", 20_000);
    expect(handed().map((command) => command.review.approved)).toEqual([true]);
    expect(taskCalls()).toEqual([]);
  }, 40_000);
});

/** The wave's log with task b declared after a. */
async function stackedFold(): Promise<WaveFold> {
  const { fold } = await readWave(WAVE());
  return { ...fold, tasks: fold.tasks.map((task) => (task.key === "b" ? { ...task, after: ["a"] } : task)) };
}
const lastState = (key: string): string | undefined =>
  readFileSync(sessionPath(key), "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter((entry) => entry.customType === "factory-state").at(-1)?.data.state;

describe("a task stacked on one not merged", () => {
  test("its approved verdict is held until its stack merged, then handed over", async () => {
    await eachWave(["a", "b"]);
    const deps = { ...reviewEachDeps, delivered: new Map(), env: process.env, log: () => undefined };
    const unmerged: TaskStates = new Map([["a", "merging"], ["b", "reviewing"]]);
    while (await reviewNext(await stackedFold(), unmerged, deps));
    expect((await taskReviews()).map((review) => [review.key, review.verdict])).toEqual([["b", "approved"]]);
    expect(await handOverVerdicts(await stackedFold(), unmerged, deps)).toBe(false);
    expect([handed(), lastState("b"), deps.delivered.size]).toEqual([[], "reviewing", 0]);

    const merged: TaskStates = new Map([["a", "done"], ["b", "reviewing"]]);
    expect(await handOverVerdicts(await stackedFold(), merged, deps)).toBe(true);
    await until(async () => lastState("b") !== "reviewing", 20_000);
    expect(handed().map((command) => command.review.approved)).toEqual([true]);
    expect(["merging", "done"].includes(lastState("b") ?? "")).toBe(true);
  });

  test("a rejecting verdict goes out at once", async () => {
    await eachWave(["a", "b"]);
    process.env.FAKE_VERDICT_b = "reject";
    const deps = { ...reviewEachDeps, delivered: new Map(), env: process.env, log: () => undefined };
    const states: TaskStates = new Map([["a", "merging"], ["b", "reviewing"]]);
    expect(await reviewNext(await stackedFold(), states, deps)).toBe(true);
    expect(await handOverVerdicts(await stackedFold(), states, deps)).toBe(true);
    await until(async () => handed().length > 0, 20_000);
    expect(handed().map((command) => command.review.approved)).toEqual([false]);
  });

  test("a task behind a held verdict is reviewed and gets its own", async () => {
    await eachWave(["a", "b", "c"]);
    const deps = { ...reviewEachDeps, delivered: new Map(), env: process.env, log: () => undefined };
    const states: TaskStates = new Map([["a", "merging"], ["b", "reviewing"], ["c", "reviewing"]]);
    expect(await reviewNext(await stackedFold(), states, deps)).toBe(true);
    expect(await reviewNext(await stackedFold(), states, deps)).toBe(true);
    expect((await taskReviews()).map((review) => [review.key, review.verdict])).toEqual([["b", "approved"], ["c", "approved"]]);
    expect(await handOverVerdicts(await stackedFold(), states, deps)).toBe(true);
    await until(async () => lastState("c") !== "reviewing", 20_000);
    expect(handed().map((command) => command.review.approved)).toEqual([true]);
    expect(lastState("b")).toBe("reviewing");
  });

  test("its approved verdict is handed over at the next look after its stack merged, while another task's review still runs", async () => {
    await eachWave(["a", "b", "c"]);
    await appendWaveEvent(WAVE(), { kind: "update", key: "b", after: ["a"] });
    setState("a", "merging");
    const b = (await tasksById()).get(taskId(2))!;
    await appendWaveEvent(WAVE(), { kind: "task_review", key: "b", taskId: b.id, round: 1, tree: "t", base: "b", change: "c", contracts: null, sessionId: WAVE(), agent: { tier: "small", model: "test/reviewer", thinking: null }, verdict: "approved", status: "ok", findings: [], usage: NO_USAGE, wallMs: 1 });
    // c's review runs until the gate opens.
    const gate = join(caseDir, "review-gate");
    process.env.FAKE_REVIEW_GATE = gate;
    const running = runWave(WAVE());
    await until(() => noted<string>("reviewing").includes("c"), 20_000);
    expect(handed()).toEqual([]);

    setState("a", "done");
    await pokeWave(WAVE());
    await until(async () => handed().length > 0, 20_000);
    expect([handed().map((command) => command.review.approved), taskCalls()]).toEqual([[true], []]);

    writeFileSync(gate, "");
    await running;
    expect(taskCalls().map((call) => call.key)).toEqual(["c"]);
  }, 40_000);
});

describe("a task on a stack commit", () => {
  test("its review takes the stack commit as base: the diff holds its own file, not the stack's", async () => {
    await eachWave(["a"]);
    const worktree = branchFolder((await tasksById()).values().next().value!);
    const run = (...args: string[]) => execFileSync("git", ["-C", worktree, ...args], { encoding: "utf8" }).trim();
    // The stack lies below the task's own work: rebuild the branch as stack commit, then the task's commit.
    run("reset", "--quiet", "--hard", "HEAD~1");
    writeFileSync(join(worktree, "pred.txt"), "predecessor\n");
    run("add", "pred.txt");
    run("commit", "--quiet", "-m", "factory: stack");
    const stack = run("rev-parse", "HEAD");
    writeFileSync(join(worktree, "a.txt"), "a one\n");
    run("add", "a.txt");
    run("commit", "--quiet", "-m", "chore: the task's work at rest");
    const [header, taskEntry, ...rest] = readFileSync(sessionPath("a"), "utf8").split("\n");
    const stackedEntry = JSON.parse(taskEntry!);
    stackedEntry.data.baseSha = stack;
    writeFileSync(sessionPath("a"), [header, JSON.stringify(stackedEntry), ...rest].join("\n"));

    const { fold } = await readWave(WAVE());
    expect(await reviewNext(fold, new Map([["a", "reviewing"]]), { ...reviewEachDeps, env: process.env, log: () => undefined })).toBe(true);

    expect((await taskReviews()).map((review) => review.base)).toEqual([stack]);
    const diff = readDiffText(taskCalls()[0]!.diff!);
    expect([diff.includes("a.txt"), diff.includes("pred.txt")]).toEqual([true, false]);
  });
});
