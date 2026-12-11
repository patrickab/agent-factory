/** The tasks namespace (`actions-tasks.ts`) and `TaskView` (`task-views.ts`), over the fixture of `core-test-kit.ts`; `tasks.wait` over waves: `actions-waves.test.ts`. */
import { describe, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { markBrainstormSession, openBrainstorm } from "../plan/brainstorm.ts";
import { callAction } from "../core.ts";
import { summarize, type TaskView, type TimelineEntry } from "../task/task-views.ts";
import { caseDir, expectError, failure, fakeRecord, git, ID_1, ID_2, makeRepo, RUN, noted, prompts, recordOf, restingTask, runnerEnded, runnerHolding, startTask, stateOf, until, TASK_ENTRY, useCoreFixture, writeSession } from "../task/core-test-kit.ts";
import { stopRunners, taskInboxPath } from "../task/launch.ts";
import { lastFactoryState, takeInboxLine } from "../task/session-inbox.ts";
import { listTasks, lockTask, taskLockPath, taskLogPath, writeTask, type TaskRecord } from "../task/tasks.ts";
import { unlockFile } from "../base/lock.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { liveWaveRunners, waveLockPath, appendWaveEvent, createWave, readWave } from "../wave/wave-store.ts";
import { startableKeys } from "../wave/wave-tasks.ts";
import type { AgentLaunch, WaveView } from "../answers.ts";
import { factoryHome, saveSettings } from "../base/settings.ts";
import { rebuild, SNAPSHOT_VERSION, type StartPayload, type TaskAgents } from "../task/state.ts";
import { runRound, type PipelineSteps } from "../task/pipeline.ts";
import { parseFactoryConfig } from "../base/config.ts";

useCoreFixture();

/** Commits `file` on `branch` through a folder of its own, removed after: the branch is checked out nowhere else. */
function commitOnBranch(repo: string, branch: string, file: string, text: string): void {
  const work = join(caseDir, `work-${branch}`);
  git(repo, "worktree", "add", "--quiet", work, branch);
  writeFileSync(join(work, file), text);
  git(work, "add", "-A");
  git(work, "commit", "--quiet", "-m", file);
  git(repo, "worktree", "remove", work);
}

/** The cwd in the header of the task's session file. */
const sessionCwd = (record: TaskRecord): string => {
  const name = readdirSync(record.sessionDir).find((file) => file.endsWith(`_${record.sessionId}.jsonl`))!;
  return (JSON.parse(readFileSync(join(record.sessionDir, name), "utf8").split("\n")[0]!) as { cwd: string }).cwd;
};

describe("task reads", () => {
  const sessionEntries = [
    { type: "custom", customType: "factory-task", timestamp: "t1", data: { mainBranch: "main", settings: { branch: "main", maxRounds: 2 } } },
    { type: "message", timestamp: "t2", message: { role: "user", content: "add b.txt" } },
    { type: "custom", customType: "factory-round", timestamp: "t3", data: { round: 1, trigger: "start" } },
    {
      type: "message",
      timestamp: "t4",
      message: { role: "assistant", content: [{ type: "thinking", thinking: "x" }, { type: "text", text: "done" }], usage: { input: 10, output: 5, cacheRead: 3000, cacheWrite: 20, cost: { total: 0.5 } } },
    },
    { type: "message", timestamp: "t5", message: { role: "assistant", content: [{ type: "toolCall" }], usage: { input: 1, output: 1, cacheRead: 500, cost: { total: 0.25 } } } },
    { type: "custom", customType: "factory-merge-intent", timestamp: "t7", data: { commit: "c", before: "b" } },
    { type: "custom_message", customType: "factory-feedback", content: "fix", timestamp: "t8" },
    { type: "message", timestamp: "t9", message: { role: "user", content: [{ type: "text", text: "/factory retry" }] } },
    { type: "custom", customType: "factory-state", timestamp: "t10", data: { state: "blocked", round: 1, reason: "gates" } },
  ];

  test("tasks.get: state and usage from the session file", async () => {
    const record = fakeRecord(ID_1, "/r");
    await writeTask(record);
    writeSession(record, sessionEntries);
    expect(await callAction("tasks.get", { id: "abc1" })).toMatchObject({
      id: ID_1,
      state: "blocked",
      reason: "gates",
      usage: { input: 11, output: 6, cacheRead: 3500, cacheWrite: 20, cost: 0.75 },
      actions: ["tasks.retry", "tasks.cancel", "tasks.remove", "tasks.message"],
    });
  });

  test("tasks.get: the recorded agents, and per round the coder", async () => {
    const record = fakeRecord(ID_1, "/r");
    await writeTask(record);
    const coder: AgentLaunch = { tier: "small", model: "a/b", thinking: "low" };
    const agents: TaskAgents = { coder };
    writeSession(record, [
      { ...TASK_ENTRY, data: { ...TASK_ENTRY.data, agents } },
      { type: "custom", customType: "factory-round", timestamp: "t2", data: { round: 1, trigger: "start" } },
      { type: "custom", customType: "factory-round", timestamp: "t4", data: { round: 2, trigger: "review" } },
    ]);
    const view = (await callAction("tasks.get", { id: ID_1 })) as TaskView;
    expect(view.agents).toEqual(agents);
    expect(view.rounds).toEqual([
      { round: 1, trigger: "start", coder },
      { round: 2, trigger: "review", coder },
    ]);
  });
  test("tasks.get of a finished task: a cached summary of another snapshot version (or none) is rebuilt and rewritten", async () => {
    const done = { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:01.000Z", data: { state: "cancelled", round: 1, reason: "stop" } };
    for (const [id, version] of [[ID_1, undefined], [ID_2, SNAPSHOT_VERSION - 1]] as const) {
      const record = fakeRecord(id, "/r");
      await writeTask(record);
      const path = writeSession(record, [sessionEntries[0], done]);
      const cachePath = join(factoryHome(), "cache", "sessions", `${basename(path)}.json`);
      const { size, mtimeMs } = statSync(path);
      mkdirSync(dirname(cachePath), { recursive: true });
      writeFileSync(cachePath, JSON.stringify({ version, size, mtimeMs, snapshot: { state: "done" }, usage: null, lastMessage: null }));
      expect(await callAction("tasks.get", { id })).toMatchObject({ id, state: "cancelled" });
      expect(JSON.parse(readFileSync(cachePath, "utf8"))).toMatchObject({ version: SNAPSHOT_VERSION, snapshot: { state: "cancelled" } });
    }
  });

  test("tasks.timeline reads from since on; a torn last line is read once it is whole", async () => {
    const record = fakeRecord(ID_1, "/r");
    await writeTask(record);
    const path = writeSession(record, sessionEntries);
    const timeline = (since: number) => callAction("tasks.timeline", { id: ID_1, since }) as Promise<{ entries: TimelineEntry[]; next: number }>;
    const first = await timeline(0);
    expect([first.entries.at(-1)?.kind, first.next]).toEqual(["state", readFileSync(path).length]);
    const merge = { type: "custom", customType: "factory-merge", timestamp: "t11", data: { ok: true, commit: "c", error: null, depsSynced: false } };
    const torn = JSON.stringify({ ...merge, timestamp: "t12" });
    appendFileSync(path, `${JSON.stringify(merge)}\n${torn.slice(0, 10)}`);
    const second = await timeline(first.next);
    expect(second.entries).toEqual([{ at: "t11", kind: "merge", data: merge.data }]);
    appendFileSync(path, `${torn.slice(10)}\n`);
    expect(await timeline(second.next)).toEqual({ entries: [{ at: "t12", kind: "merge", data: merge.data }], next: readFileSync(path).length });
  });
});

describe("task actions", () => {
  test("tasks.start refusals: no title, not a repo, no factory.yaml, detached HEAD, bad overrides", async () => {
    const repo = makeRepo(false);
    await expectError(callAction("tasks.start", { title: " ", request: "r" }, { cwd: repo }), "invalid");
    await expectError(callAction("tasks.start", { title: "feat: t", request: "r" }, { cwd: caseDir }), "not_found");
    await expectError(callAction("tasks.start", { title: "feat: t", request: "r" }, { cwd: repo }), "refused");
    const detached = makeRepo(true, "detached");
    git(detached, "checkout", "--quiet", "--detach");
    await expectError(callAction("tasks.start", { title: "feat: t", request: "r" }, { cwd: detached }), "refused");
    await expectError(callAction("tasks.start", { title: "feat: t", request: "r", overrides: { maxRounds: 21 } }, { cwd: repo }), "invalid");
    expect(await listTasks()).toEqual([]);
  });

  test("tasks.start whose pi exits before it answers fails and leaves no record or branch", async () => {
    process.env.FAKE_PI_EXIT = "1";
    const repo = makeRepo();
    await expectError(callAction("tasks.start", { title: "feat: Add b", request: "add b.txt" }, { cwd: repo }), "failed");
    expect(await listTasks()).toEqual([]);
    expect(git(repo, "branch", "--list", "add-b-*")).toBe("");
  });

  test("tasks.start stores a known role on the task record and refuses an unknown one", async () => {
    const repo = makeRepo();
    await expectError(callAction("tasks.start", { title: "feat: Add c", request: "add c.txt", role: "writer" }, { cwd: repo }), "invalid");
    expect(await listTasks()).toEqual([]);
    const started = (await callAction("tasks.start", { title: "feat: Add b", request: "add b.txt", role: "documenter" }, { cwd: repo })) as TaskView;
    const record = await recordOf(started);
    expect(record.role).toBe("documenter");
    await until(() => runnerEnded(record));
  });

  test("tasks.start accepts from ids of the brainstorm the session has open, even of another repository", async () => {
    const brainstormRepo = makeRepo(true, "brainstorm-repo");
    const taskRepo = makeRepo(true, "task-repo");
    const idea = await (await openBrainstorm(brainstormRepo)).logs.idea.add({ title: "i", text: "t", priority: 1 }, "user");
    const start = (origin: string) => callAction("tasks.start", { title: "feat: Add b", request: "add b.txt", from: [idea.id] }, { cwd: taskRepo, origin });
    await expectError(start("session-other"), "invalid");
    await markBrainstormSession("session-1", brainstormRepo);
    const task = (await start("session-1")) as TaskView;
    expect((await recordOf(task)).from).toEqual([idea.id]);
  });

  test("tasks.start records the brainstorm ids named in from and refuses unknown ones", async () => {
    const repo = makeRepo();
    const brainstorm = await openBrainstorm(repo);
    const idea = await brainstorm.logs.idea.add({ title: "i", text: "t", priority: 1 }, "user");
    const decision = await brainstorm.logs.decision.add({ title: "d", text: "t" }, "user");
    await expectError(callAction("tasks.start", { title: "feat: Add d", request: "add d.txt", from: ["nope"] }, { cwd: repo }), "invalid");
    expect(await listTasks()).toEqual([]);
    const named = (await callAction("tasks.start", { title: "feat: Add b", request: "add b.txt", from: [idea.id, decision.id] }, { cwd: repo })) as TaskView;
    const namedRecord = await recordOf(named);
    expect(namedRecord.from).toEqual([idea.id, decision.id]);
    expect(((await callAction("tasks.get", { id: named.id })) as TaskView).from).toEqual([idea.id, decision.id]);
    const plain = (await callAction("tasks.start", { title: "feat: Add c", request: "add c.txt" }, { cwd: repo })) as TaskView;
    expect(await recordOf(plain)).not.toHaveProperty("from");
    expect(plain).not.toHaveProperty("from");
    await until(() => runnerEnded(namedRecord));
    await until(async () => runnerEnded(await recordOf(plain)));
  });

  test("tasks.start records its settings and refuses unknown tiers and thinking levels", async () => {
    const repo = makeRepo();
    await saveSettings(repo, { models: { small: "a/b", big: "c/d" } });
    for (const invalid of [{ tier: "tiny" }, { thinking: "max" }]) {
      await expectError(callAction("tasks.start", { title: "feat: Add c", request: "add c.txt", ...invalid }, { cwd: repo }), "invalid");
    }
    expect(await listTasks()).toEqual([]);
    const params = { title: "feat: Add b", request: "add b.txt", tier: "small", thinking: "low" };
    const started = (await callAction("tasks.start", params, { cwd: repo })) as TaskView;
    const record = await recordOf(started);
    const payload = JSON.parse(record.start.slice("/factory start ".length)) as StartPayload;
    expect(payload.settings).not.toHaveProperty("models");
    expect(payload.settings).not.toHaveProperty("thinking");
    expect(payload.agents.coder).toEqual({ tier: "small", model: "a/b", thinking: "low" });
    await until(() => runnerEnded(record));
  });

  test("tasks.start runs its task in the fast lane: no reviewer, no round gates, a passed round goes to merging", async () => {
    const repo = makeRepo();
    const started = (await callAction("tasks.start", { title: "feat: Add b", request: "add b.txt" }, { cwd: repo })) as TaskView;
    const record = await recordOf(started);
    const payload = JSON.parse(record.start.slice("/factory start ".length)) as StartPayload;
    expect(payload.settings).toEqual({ branch: "main", maxRounds: 2, lane: "fast" });
    expect(Object.keys(payload.agents)).toEqual(["coder"]);
    expect(started.contextHandles.reviewer).toBeNull();
    await until(() => runnerEnded(record));

    // The round's pipeline on the recorded task, its git and Pi steps passing; a gate that ran would fail the round.
    const sessionEntries = [
      { type: "custom", customType: "factory-task", data: { ...payload, branch: record.branch, mainBranch: "main", baseSha: "base" } },
      { type: "custom", customType: "factory-round", data: { round: 1, trigger: "start" } },
      { type: "custom", customType: "factory-state", data: { state: "running", round: 1, reason: "start" } },
    ];
    const snapshot = rebuild(sessionEntries)!;
    const failingGate = async () => ({ exitCode: 1, killed: false, timedOut: false, durationMs: 1, stdout: "", stdoutTruncated: false, output: "red" });
    const steps: PipelineSteps = {
      status: () => undefined,
      cancelled: () => false,
      pendingMessages: () => false,
      config: () => parseFactoryConfig({ gates: [["false"]] }),
      checkout: { root: repo, exec: failingGate, cleanup: failingGate },
      diff: async () => ({ base: "base", tree: "tree", paths: ["b.txt"], patch: "+b" }),
      merge: () => Promise.reject(new Error("a round never merges")),
      openRebase: async () => null,
      askCommitMessage: () => false,
      inWave: async () => record.wave !== null,
      testFiles: async () => [],
      mapGaps: async () => ({ headerless: [], staleOverviews: [] }),
    };
    const { entries } = await runRound(snapshot, steps);
    expect(entries.at(-1)).toMatchObject({ customType: "factory-state", data: { state: "merging", reason: "passed" } });
  });

  test("start returns once the runner is spawned; get, approve, then remove", async () => {
    const repo = makeRepo();
    const started = (await callAction("tasks.start", { title: "feat: Add b", request: "add b.txt", repo: "." }, { cwd: repo })) as TaskView;
    expect(started.repo).toBe(repo);
    const record = await recordOf(started);
    await until(async () => (await stateOf(record)) === "waiting_approve");
    await until(() => runnerEnded(record));
    const view = (await callAction("tasks.get", { id: record.id.slice(0, 6) })) as TaskView;
    expect([view.state, view.round, view.reason, view.running]).toEqual(["waiting_approve", 1, "passed", false]);
    expect(view.actions).toEqual(["tasks.approve", "tasks.cancel", "tasks.remove", "tasks.message"]);
    await expectError(callAction("tasks.retry", { id: record.id }), "refused");

    await callAction("tasks.approve", { id: record.id });
    await until(async () => (await stateOf(record)) === "done");
    await until(() => runnerEnded(record));

    expect(await callAction("tasks.remove", { id: record.id })).toEqual({ removed: record.id, dropped: null });
    expect(git(repo, "branch", "--list", record.branch)).toBe("");
    expect(existsSync(taskLogPath(record.id))).toBe(false);
    expect(await listTasks()).toEqual([]);
  }, 30_000);

  test("busy: an action while another process holds the task lock", async () => {
    const repo = makeRepo();
    const record = await restingTask(repo, "waiting_approve");
    await lockTask(record.id);
    try {
      await expectError(callAction("tasks.approve", { id: record.id }), "busy");
    } finally {
      await unlockFile(taskLockPath(record.id));
    }
  }, 30_000);

  test("tasks.diff: patch and per-file counts of the branch", async () => {
    const repo = makeRepo();
    const record = await restingTask(repo, "waiting_approve");
    commitOnBranch(repo, record.branch, "a.txt", "a\nmore\n");
    const diff = (await callAction("tasks.diff", { id: record.id })) as { diff: string; files: object[] };
    expect(diff.files).toEqual([
      { path: "a.txt", added: 1, removed: 0 },
    ]);
    expect(diff.diff).toContain("+more");
  }, 30_000);

  test("retry from blocked sends /factory retry, the runner ends with the task blocked again", async () => {
    const repo = makeRepo();
    const record = await restingTask(repo, "blocked");
    await expectError(callAction("tasks.approve", { id: record.id }), "refused");
    const view = (await callAction("tasks.retry", { id: record.id })) as TaskView;
    expect(view.id).toBe(record.id);
    await until(() => prompts().includes("/factory retry"));
    await until(async () => (await lastFactoryState(record.sessionDir, record.sessionId))?.reason === "gates");
    await until(() => runnerEnded(record));
  }, 30_000);

  test("cancel of a running task stops its runner first; remove refuses while it runs", async () => {
    process.env.FAKE_PI_HOLD = "1";
    const repo = makeRepo();
    const record = await startTask(repo);
    await until(async () => (await stateOf(record)) === "running");
    const running = (await callAction("tasks.get", { id: record.id })) as TaskView;
    expect([running.running, running.actions]).toEqual([true, ["tasks.cancel", "tasks.message"]]);
    const refusal = await failure(callAction("tasks.remove", { id: record.id, force: true }));
    expect([refusal.code, refusal.detail]).toEqual(["refused", undefined]);
    await callAction("tasks.cancel", { id: record.id });
    await until(async () => (await stateOf(record)) === "cancelled");
    await until(() => runnerEnded(record));
    await expectError(callAction("tasks.cancel", { id: record.id }), "refused");
  }, 30_000);

  test("with one pi-slot a start waits its turn, shown on the task; a cancelled waiting one frees nothing", async () => {
    process.env.FACTORY_PI_SLOTS = "1";
    process.env.FAKE_PI_HOLD = "1";
    const repo = makeRepo();
    const first = await startTask(repo, "feat: Add b");
    await until(async () => (await stateOf(first)) === "running");
    const second = await startTask(repo, "feat: Add c");
    const third = await startTask(repo, "feat: Add d");
    const waits = async (record: TaskRecord) => ((await callAction("tasks.get", { id: record.id })) as TaskView).waitingForSlot;
    expect([await waits(first), await waits(second), await waits(third)]).toEqual([undefined, "pi-slot", "pi-slot"]);
    await callAction("tasks.cancel", { id: second.id });
    expect([await stateOf(first), await waits(third), await stateOf(third)]).toEqual(["running", "pi-slot", undefined]);
    await callAction("tasks.cancel", { id: first.id });
    await until(async () => (await stateOf(third)) === "running");
    expect(await waits(third)).toBeUndefined();
  }, 30_000);

  test("two tasks of a repository one after the other run in the same pi-slot, free after, each branch holding its work", async () => {
    process.env.FAKE_PI_SCRIPT = JSON.stringify(["task", "running:start", "answer", "run", "fix", "waiting_approve:passed", "settle"]);
    const repo = makeRepo();
    const first = await startTask(repo, "feat: Add b");
    await until(async () => (await stateOf(first)) === "waiting_approve" && (await runnerEnded(first)));
    const second = await startTask(repo, "feat: Add c");
    await until(async () => (await stateOf(second)) === "waiting_approve" && (await runnerEnded(second)));
    const { slots } = await lookPiSlots();
    expect(slots.map(({ slot, owner }) => [slot.repo, owner])).toEqual([[repo, null]]);
    expect([readlinkSync(sessionCwd(first)), readlinkSync(sessionCwd(second))]).toEqual([slots[0]!.slot.dir, slots[0]!.slot.dir]);
    for (const record of [first, second]) expect(git(repo, "show", `refs/heads/${record.branch}:fix.txt`)).toBe("fixed in round 1");
  }, 30_000);

  test("remove refuses unmerged commits unless force, and says it dropped them", async () => {
    const repo = makeRepo();
    const record = await restingTask(repo, "waiting_approve");
    commitOnBranch(repo, record.branch, "b.txt", "b\n");
    const refusal = await failure(callAction("tasks.remove", { id: record.id }));
    expect([refusal.code, refusal.detail]).toEqual(["refused", { force: true }]);
    const removed = (await callAction("tasks.remove", { id: record.id, force: true })) as { removed: string; dropped: string | null };
    expect([removed.removed, removed.dropped === null]).toEqual([record.id, false]);
    expect(git(repo, "branch", "--list", record.branch)).toBe("");
  }, 30_000);

  test("a running task whose runner is gone is interrupted; retry runs it", async () => {
    process.env.FAKE_PI_HOLD = "1";
    const repo = makeRepo();
    const record = await startTask(repo);
    await until(async () => (await stateOf(record)) === "running");
    await stopRunners(record);
    const view = (await callAction("tasks.get", { id: record.id })) as TaskView;
    expect([view.state, view.running, view.interrupted]).toEqual(["running", false, true]);
    expect(view.actions).toEqual(["tasks.retry", "tasks.cancel", "tasks.remove", "tasks.message"]);
    delete process.env.FAKE_PI_HOLD;
    await callAction("tasks.retry", { id: record.id });
    await until(() => prompts().includes("/factory retry"));
    await until(async () => (await lastFactoryState(record.sessionDir, record.sessionId))?.reason === "gates");
    await until(() => runnerEnded(record));
  }, 30_000);

  test("a task without a session and without a runner is interrupted; retry starts it", async () => {
    const repo = makeRepo();
    const record = await restingTask(repo, "waiting_approve");
    // As if its Pi had died before it answered: no session at all.
    rmSync(record.sessionDir, { recursive: true });
    const view = (await callAction("tasks.get", { id: record.id })) as TaskView;
    expect([view.state, view.interrupted, view.actions.includes("tasks.retry")]).toEqual([null, true, true]);
    await callAction("tasks.retry", { id: record.id });
    await until(async () => (await stateOf(record)) === "waiting_approve");
    expect(prompts().filter((line) => line === record.start)).toHaveLength(2);
  }, 30_000);
});

describe("tasks.message", () => {
  test("a resting task gets the message through a new runner", async () => {
    const repo = makeRepo();
    const record = await restingTask(repo, "blocked");
    const view = (await callAction("tasks.message", { id: record.id, text: "please fix it" })) as TaskView;
    expect(view.id).toBe(record.id);
    await until(() => prompts().includes("please fix it"));
    expect(existsSync(taskInboxPath(record.id))).toBe(false);
  }, 30_000);

  test("a message sent as the runner ends, after its last look at the inbox: the coder gets it once, a final task refuses it", async () => {
    for (const final of [false, true]) {
      const record = await restingTask(makeRepo(true, `repo-${final}`), "blocked");
      const end = join(caseDir, `runner-end-${final}`);
      // A runner that closed Pi's stdin: it holds the task lock and ends without reading the inbox again.
      const runner = await runnerHolding(taskLockPath(record.id), record.sessionId, { ...process.env, FAKE_RUNNER_END: end });
      await until(async () => !(await runnerEnded(record)));
      const sent = callAction("tasks.message", { id: record.id, text: "late note" });
      const outcome = sent.then(() => undefined, (error: unknown) => error);
      await until(() => existsSync(taskInboxPath(record.id)));
      // The task ends `cancelled` while the line waits.
      if (final) writeSession(record, [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state: "cancelled", round: 1, reason: "cancelled" } }]);
      writeFileSync(end, "");
      await runner.exited;
      const error = await outcome;
      if (final) {
        expect((error as { code: string }).code).toBe("refused");
        expect(await takeInboxLine(taskInboxPath(record.id))).toBeUndefined();
        expect(await runnerEnded(record)).toBe(true);
        continue;
      }
      expect(error).toBeUndefined();
      await until(() => prompts().includes("late note"));
      expect(prompts().filter((prompt) => prompt === "late note")).toHaveLength(1);
      // Marked sent: no runner sends it again.
      expect(Number(readFileSync(`${taskInboxPath(record.id)}.read`, "utf8"))).toBe(readFileSync(taskInboxPath(record.id)).length);
    }
  }, 30_000);

  test("a running task's live runner gets an inbox line; no state and merging are refused", async () => {
    await writeTask(fakeRecord(ID_1, "/r"));
    await expectError(callAction("tasks.message", { id: ID_1, text: "hi" }), "refused");
    process.env.FAKE_PI_HOLD = "1";
    const repo = makeRepo();
    const record = await startTask(repo);
    await until(async () => (await stateOf(record)) === "running");
    const view = (await callAction("tasks.message", { id: record.id, text: "also do c" })) as TaskView;
    expect(view.running).toBe(true);
    expect(readFileSync(taskInboxPath(record.id), "utf8")).toBe('{"text":"also do c"}\n');
    expect(prompts()).not.toContain("also do c");

    const merging = fakeRecord(ID_2, "/r");
    await writeTask(merging);
    writeSession(merging, [TASK_ENTRY, { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state: "merging", round: 1, reason: "approved" } }]);
    await expectError(callAction("tasks.message", { id: ID_2, text: "hi" }), "refused");
  }, 30_000);
});

describe("runner environment", () => {

  test("env: the runners an action starts get the caller's environment, not the host's", async () => {
    const repo = makeRepo();
    process.env.FAKE_PI_START_END = "blocked";
    const env = { ...(process.env as Record<string, string>) };
    process.env.FACTORY_TEST_SECRET = "leak";
    const record = await recordOf((await callAction("tasks.start", { title: "feat: t", request: "r" }, { cwd: repo, env })) as TaskView);
    await until(async () => (await stateOf(record)) === "blocked");
    await until(() => runnerEnded(record));
    await callAction("tasks.message", { id: record.id, text: "more" }, { env });
    await until(() => noted("env").length === 2);
    expect(noted<{ secret?: string }>("env").map((seen) => seen.secret)).toEqual([undefined, undefined]);
  }, 30_000);

});

describe("waiting_answer", () => {
  test("TaskView: the open question, actions message and cancel; timeline kind question; remove refused; tasks.wait needs attention", async () => {
    const record = fakeRecord(ID_1, "/r");
    await writeTask(record);
    const asked = [
      { type: "custom", customType: "factory-task", timestamp: "t0", data: { mainBranch: "main" } },
      { type: "custom", customType: "factory-question", timestamp: "t2", data: { text: "Which table?" } },
      { type: "custom", customType: "factory-state", timestamp: "t3", data: { state: "waiting_answer", round: 1, reason: "question" } },
    ];
    const path = writeSession(record, asked);
    const view = (await callAction("tasks.get", { id: ID_1 })) as TaskView;
    expect([view.state, view.question, view.running, view.interrupted, view.actions]).toEqual(["waiting_answer", "Which table?", false, false, ["tasks.cancel", "tasks.message"]]);
    const timeline = (await callAction("tasks.timeline", { id: ID_1 })) as { entries: TimelineEntry[] };
    expect(timeline.entries[1]).toEqual({ at: "t2", kind: "question", data: { text: "Which table?" } });
    await expectError(callAction("tasks.remove", { id: ID_1, force: true }), "refused");
    expect(await callAction("tasks.wait", { ids: [ID_1] })).toMatchObject({ attention: [ID_1], timedOut: false });

    appendFileSync(path, `${JSON.stringify({ type: "custom", customType: "factory-state", timestamp: "t4", data: { state: "blocked", round: 1, reason: "gates" } })}\n`);
    const answered = (await callAction("tasks.get", { id: ID_1 })) as TaskView;
    expect([answered.state, answered.question]).toEqual(["blocked", null]);
  });
});

describe("turn end", () => {
  const assistantEnd = { type: "message", timestamp: "t1", message: { role: "assistant", content: [], stopReason: "stop" } };
  test.each([
    ["plain end", [assistantEnd]],
    ["end then compaction", [assistantEnd, { type: "compaction", timestamp: "t2" }]],
    ["end then custom entry", [assistantEnd, { type: "custom", customType: "factory-timeout", timestamp: "t2" }]],
  ])("%s", (_name, entries) => {
    expect(summarize(entries).turnEnded).toBe("t1");
  });
});

describe("tasks.cancel of a wave's pending task", () => {
  const taskSpec = (key: string, after: string[], index: number, n: number) => ({ key, title: `feat: Task ${key}`, request: `do ${key}`, after, id: `8${n}${index}00000-${RUN}-4000-8000-000000000000` });

  /** A wave written directly, its tasks pending, a live stand-in of its runner holding it, so the poke starts nothing. */
  async function pendingWave(n: number): Promise<{ id: string; idOf: (key: string) => string; end: () => Promise<void> }> {
    const id = `60000000-${RUN}-4000-8000-00000000000${n}`;
    await createWave({ id, repo: makeRepo(true, `repo-${n}`), tag: `plan/w${n}`, plan: null, title: "feat: Wave", request: "review it", branch: `main-plan-w${n}`, target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    const tasks = [taskSpec("a", [], 0, n), taskSpec("b", ["a"], 1, n), taskSpec("c", ["a", "d"], 2, n), taskSpec("d", [], 3, n)];
    await appendWaveEvent(id, { kind: "tasks", tasks });
    const runnerEnd = join(caseDir, `runner-end-${n}`);
    const child = await runnerHolding(waveLockPath(id), id, { ...process.env, FAKE_RUNNER_END: runnerEnd });
    await until(async () => (await liveWaveRunners(id)).length === 1);
    const end = async () => {
      writeFileSync(runnerEnd, "");
      await child.exited;
    };
    return { id, idOf: (key) => tasks.find((task) => task.key === key)!.id, end };
  }

  test("drops it and removes its key from the after of the tasks that named it", async () => {
    const { id, idOf, end } = await pendingWave(1);
    try {
      const answer = (await callAction("tasks.cancel", { id: idOf("a").slice(0, 8) })) as { key: string; wave: WaveView };
      expect(answer.key).toBe("a");
      const { wave } = (await callAction("waves.get", { id })) as { wave: WaveView };
      expect(wave.tasks.map((task) => [task.key, task.state, task.after])).toEqual([
        ["a", "cancelled", []],
        ["b", "pending", []],
        ["c", "pending", ["d"]],
        ["d", "pending", []],
      ]);
      expect(startableKeys((await readWave(id)).fold, new Map())).toEqual(["b", "d"]);
      await expectError(callAction("tasks.cancel", { id: idOf("a") }), "refused");
    } finally {
      await end();
    }
  });

  test.each(["merged", "cancelled"] as const)("refused with nothing written in a %s wave", async (stage) => {
    const { id, idOf, end } = await pendingWave(stage === "merged" ? 2 : 3);
    try {
      await appendWaveEvent(id, { kind: "stage", stage, reason: null });
      const eventsBefore = (await readWave(id)).events.length;
      await expectError(callAction("tasks.cancel", { id: idOf("a") }), "refused");
      expect((await readWave(id)).events.length).toBe(eventsBefore);
    } finally {
      await end();
    }
  });
});

describe("a wave's task named by wave and key", () => {
  /** A blocked task as task `a` of a building wave, a live stand-in of the wave's runner holding it so a poke starts nothing. */
  async function blockedWaveTask(n: number): Promise<{ wave: string; record: TaskRecord; end: () => Promise<void> }> {
    const repo = makeRepo(true, `repo-key-${n}`);
    const blocked = await restingTask(repo, "blocked");
    const wave = `61000000-${RUN}-4000-8000-00000000000${n}`;
    await createWave({ id: wave, repo, tag: `plan/k${n}`, plan: null, title: "feat: Wave", request: "review it", branch: `main-plan-k${n}`, target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
    await appendWaveEvent(wave, { kind: "tasks", tasks: [{ key: "a", title: "feat: Task a", request: "do a", after: [], id: blocked.id }] });
    await appendWaveEvent(wave, { kind: "task", key: "a", taskId: blocked.id, sessionId: blocked.sessionId });
    const record = { ...blocked, wave };
    await writeTask(record);
    const runnerEnd = join(caseDir, `wave-runner-end-${n}`);
    const child = await runnerHolding(waveLockPath(wave), wave, { ...process.env, FAKE_RUNNER_END: runnerEnd });
    await until(async () => (await liveWaveRunners(wave)).length === 1);
    const end = async () => {
      writeFileSync(runnerEnd, "");
      await child.exited;
    };
    return { wave, record, end };
  }

  /** A wave's task rests for its wave's review with its runner alive: stopped, it leaves no process behind. */
  async function stopTask(record: TaskRecord): Promise<void> {
    await stopRunners(record);
    await until(() => runnerEnded(record));
  }

  test("tasks.retry with a message retries the blocked task and its coder gets the message", async () => {
    const { wave, record, end } = await blockedWaveTask(1);
    try {
      const view = (await callAction("tasks.retry", { wave, key: "a", message: "try the other way" })) as TaskView;
      expect(view.id).toBe(record.id);
      await until(() => prompts().includes("/factory retry") && prompts().includes("try the other way"));
    } finally {
      await stopTask(record);
      await end();
    }
  }, 30_000);

  test("tasks.message reaches the task", async () => {
    const { wave, record, end } = await blockedWaveTask(2);
    try {
      const view = (await callAction("tasks.message", { wave, key: "a", text: "please fix it" })) as TaskView;
      expect(view.id).toBe(record.id);
      await until(() => prompts().includes("please fix it"));
    } finally {
      await stopTask(record);
      await end();
    }
  }, 30_000);

  test.each([
    ["tasks.retry", { id: ID_1, wave: ID_2, key: "a" }],
    ["tasks.retry", {}],
    ["tasks.retry", { wave: ID_2 }],
    ["tasks.message", { id: ID_1, wave: ID_2, key: "a", text: "t" }],
    ["tasks.message", { text: "t" }],
  ] as const)("%s %j is invalid", async (name, params) => {
    await expectError(callAction(name, params), "invalid");
  });
});

describe("tasks.wait", () => {
  const stateEntry = (state: string) => ({ type: "custom", customType: "factory-state", timestamp: "t", data: { state, round: 1, reason: "r" } });

  /** Its marker ends the runner of a starting task `id` (`waitTask`). */
  const runnerEnd = (id: string) => join(caseDir, `end-${id}`);

  /** A task tagged `tag`: resting in `state`, or without one starting (no session file, a live runner). */
  async function waitTask(id: string, tag: string, state?: string): Promise<TaskRecord> {
    const record = { ...fakeRecord(id, "/r"), tag };
    await writeTask(record);
    if (state !== undefined) writeSession(record, [TASK_ENTRY, stateEntry(state)]);
    else await runnerHolding(taskLockPath(id), record.sessionId, { ...process.env, FAKE_RUNNER_END: runnerEnd(id) });
    return record;
  }

  type WaitResult = { tasks: TaskView[]; waves: WaveView[]; attention: string[]; timedOut: boolean };
  const wait = async (params: object) => (await callAction("tasks.wait", params)) as WaitResult;

  test("returns at once when every watched task rests; done needs no attention", async () => {
    await waitTask(ID_1, "w", "done");
    await waitTask(ID_2, "w", "cancelled");
    // At once: no timeoutMs, a wait that did not end would outlast the test.
    const result = await wait({ ids: [ID_1, ID_2.slice(0, 6)] });
    expect([result.tasks.map((view) => view.id), result.attention, result.timedOut]).toEqual([[ID_1, ID_2], [ID_2], false]);
    const done = await wait({ ids: [ID_1] });
    expect([done.attention, done.timedOut]).toEqual([[], false]);
  });

  test("returns when one task blocks while another has not finished", async () => {
    await waitTask(ID_1, "w");
    const blocking = await waitTask(ID_2, "w");
    const waiting = wait({ tag: "w" });
    writeSession(blocking, [TASK_ENTRY, stateEntry("blocked")]);
    writeFileSync(runnerEnd(ID_2), "");
    const result = await waiting;
    expect(result.attention).toEqual([ID_2]);
    expect(result.timedOut).toBe(false);
    expect(result.tasks.map((view) => [view.id, view.state])).toEqual([
      [ID_1, null],
      [ID_2, "blocked"],
    ]);
  });

  test("times out after timeoutMs while a task has not rested; no watched task answers at once", async () => {
    await waitTask(ID_1, "w");
    const result = await wait({ ids: [ID_1], timeoutMs: 1_000 });
    expect([result.tasks.map((view) => view.id), result.attention, result.timedOut]).toEqual([[ID_1], [], true]);
    expect(await wait({ tag: "nobody" })).toEqual({ tasks: [], waves: [], attention: [], timedOut: false });
  });

  test("an abort ends the wait", async () => {
    await waitTask(ID_1, "w");
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 200);
    await expectError(callAction("tasks.wait", { ids: [ID_1] }, { signal: controller.signal }), "failed");
  });

  test("an interrupted task (a running state, no runner) rests and needs attention", async () => {
    await waitTask(ID_1, "w", "running");
    const result = await wait({ ids: [ID_1] });
    expect([result.attention, result.timedOut, result.tasks[0].interrupted]).toEqual([[ID_1], false, true]);
  });
});
