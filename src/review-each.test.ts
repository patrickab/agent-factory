/**
 * Review per task over real git repos in a temp dir: the wave's tasks rest `reviewing` in worktrees of their own, the
 * reviewer is the fake `pi` answering with `$FAKE_VERDICT_<key>`, and the task's Pi is the same fake playing the
 * `/factory reviewed` it is handed: approved, it merges; rejected, it changes a file and rests `reviewing` again.
 */
import { describe, expect } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { callAction } from "./core.ts";
import { git, noted, prompts, until } from "./core-test-kit.ts";
import { reviewNext } from "./review-each.ts";
import { readDiffText } from "./review.ts";
import { lockTask, taskLockPath, tasksById } from "./tasks.ts";
import { unlockFile } from "./lock.ts";
import { waveReviewsDir } from "./wave-poke.ts";
import { reviewEachDeps } from "./wave-process.ts";
import { runWave } from "./wave-runner.ts";
import { caseDir, eachWave, sessionPath, TAG, useWaveFixture, WAVE } from "./wave-test-kit.ts";
import { appendWaveEvent, readWave, type WaveFold } from "./waves.ts";
import { type TaskStates } from "./wave-tasks.ts";
import { NO_USAGE } from "./util.ts";
import { basename } from "node:path";
import { writeFakeMemoryStore, writeStore } from "./fake-memory-store.ts";
import { writePlanFile } from "./plan-file.ts";
import { writeExecutionPlan } from "./execution-plan.ts";
import { loadSettings, resolveSettings } from "./settings.ts";

const test = useWaveFixture();

type Call = { key: string; prompt: string; tools: string; diff: string | null; base: string; start: number; end: number };
const taskCalls = () => noted<Call>("reviewed").filter((call) => call.key !== "wave");
/** The verdicts handed to the tasks, in order. */
const handed = () => prompts().map((prompt) => JSON.parse(prompt.slice("/factory reviewed ".length)) as { round: number; review: { approved: boolean; findings: { severity: string }[] } });
const taskReviews = async () => (await readWave(WAVE())).fold.taskReviews;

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

  test("the wave reviewer's system prompt holds the files its execution-plan entry reads", async () => {
    writeFakeMemoryStore(join(caseDir, "bin"));
    mkdirSync(join(caseDir, "stores"), { recursive: true });
    Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores") });
    const store = `plan-${crypto.randomUUID()}`;
    await writePlanFile(store, [{ id: "g1", title: "G", requirements: ["r"] }]);
    const entry = { tag: TAG, title: "feat: w", goals: ["g1"], scope: "s", after: [], reading: ["map/area/listed"], tasks: [], orchestrated: true };
    await writeExecutionPlan(store, [entry], "planner", false);
    const repo = await eachWave(["a"], "reviewing", store);
    const explored = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
    writeStore(join(caseDir, "stores"), basename(repo), { memories: { "map/area/listed": [`READ-FACT at a.txt:1\n(explored at ${explored})`] }, docs: {}, dirs: ["map"] });
    expect(await runWave(WAVE())).toBe(0);
    const promptFiles = noted<string[]>("argv").filter((args) => args.includes("--append-system-prompt")).map((args) => args[args.indexOf("--append-system-prompt") + 1]!)
      .filter((value) => existsSync(value));
    expect(promptFiles.map((file) => readFileSync(file, "utf8")).some((text) => text.includes("READ-FACT"))).toBe(true);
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
    const { id, worktree } = (await tasksById()).values().next().value!;
    const { fold } = await readWave(WAVE());
    expect(await reviewNext(fold, new Map([["a", "reviewing"]]), { ...reviewEachDeps, env: process.env, log: () => {} })).toBe(true);
    const restsAfterFix = async () => existsSync(join(worktree, "fix.txt")) && lockTask(id).then(() => unlockFile(taskLockPath(id)).then(() => true), () => false);
    await until(restsAfterFix, 20_000);
    // Stands for the runner's commit of the task's work at rest (task-branch contract).
    git(worktree, "add", "-A");
    git(worktree, "commit", "--quiet", "-m", "chore: the task's work at rest");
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
    const { worktree, branch } = (await tasksById()).values().next().value!;
    writeFileSync(join(worktree, "loose.txt"), "loose\n");
    const { fold } = await readWave(WAVE());
    expect(await reviewNext(fold, new Map([["a", "reviewing"]]), { ...reviewEachDeps, env: process.env, log: () => {} })).toBe(true);
    const [review] = await taskReviews();
    expect(review!.tree).toBe(git(repo, "rev-parse", `${branch}^{tree}`));
    const diff = readDiffText(taskCalls()[0]!.diff!);
    expect([diff.includes("a.txt"), diff.includes("loose.txt")]).toEqual([true, false]);
  });

  test("a reviewer that changes the worktree: put back with the task's own work, its verdict void, the log names the file", async () => {
    await eachWave(["a"]);
    const { worktree } = (await tasksById()).values().next().value!;
    process.env.FAKE_REVIEW_WRITE = join(worktree, "edit.txt");
    const logged: string[] = [];
    const { fold } = await readWave(WAVE());
    expect(await reviewNext(fold, new Map([["a", "reviewing"]]), { ...reviewEachDeps, env: process.env, log: (text) => logged.push(text) })).toBe(true);
    expect([existsSync(join(worktree, "edit.txt")), readFileSync(join(worktree, "a.txt"), "utf8")]).toEqual([false, "a one\n"]);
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
    for (let look = 0; look < 5; look++) expect(await reviewNext(fold, new Map([["a", "reviewing"]]), deps)).toBe(true);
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
    while ((await reviewNext(await stackedFold(), unmerged, deps)) !== false);
    expect((await taskReviews()).map((review) => [review.key, review.verdict])).toEqual([["b", "approved"]]);
    expect([handed(), lastState("b"), deps.delivered.size]).toEqual([[], "reviewing", 0]);

    const merged: TaskStates = new Map([["a", "done"], ["b", "reviewing"]]);
    expect(await reviewNext(await stackedFold(), merged, deps)).toBe(true);
    await until(async () => lastState("b") !== "reviewing", 20_000);
    expect(handed().map((command) => command.review.approved)).toEqual([true]);
    expect(["merging", "done"].includes(lastState("b") ?? "")).toBe(true);
  });

  test("a rejecting verdict goes out at once", async () => {
    await eachWave(["a", "b"]);
    process.env.FAKE_VERDICT_b = "reject";
    const deps = { ...reviewEachDeps, delivered: new Map(), env: process.env, log: () => undefined };
    expect(await reviewNext(await stackedFold(), new Map([["a", "merging"], ["b", "reviewing"]]), deps)).toBe(true);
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
    await until(async () => lastState("c") !== "reviewing", 20_000);
    expect(handed().map((command) => command.review.approved)).toEqual([true]);
    expect(lastState("b")).toBe("reviewing");
  });
});

describe("a task on a stack commit", () => {
  test("its review takes the stack commit as base: the diff holds its own file, not the stack's", async () => {
    await eachWave(["a"]);
    const { worktree } = (await tasksById()).values().next().value!;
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
    const [taskEntry, ...rest] = readFileSync(sessionPath("a"), "utf8").split("\n");
    const stackedEntry = JSON.parse(taskEntry!);
    stackedEntry.data.baseSha = stack;
    writeFileSync(sessionPath("a"), [JSON.stringify(stackedEntry), ...rest].join("\n"));

    const { fold } = await readWave(WAVE());
    expect(await reviewNext(fold, new Map([["a", "reviewing"]]), { ...reviewEachDeps, env: process.env, log: () => undefined })).toBe(true);

    expect((await taskReviews()).map((review) => review.base)).toEqual([stack]);
    const diff = readDiffText(taskCalls()[0]!.diff!);
    expect([diff.includes("a.txt"), diff.includes("pred.txt")]).toEqual([true, false]);
  });
});
