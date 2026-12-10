import { describe, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { caseDir, fakeRecord, git, ID_1, ID_2, makeRepo, noted, stateOf, stopPiSlotHosts, TASK_AGENTS, until, useCoreFixture } from "./core-test-kit.ts";
import { readAgentContexts } from "../agents/context-launcher.ts";
import { sendCommand } from "./launch.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { taskLaunch } from "./runner.ts";
import { lockTask, taskLockPath, taskLogPath, writeTask, type TaskRecord } from "./tasks.ts";

useCoreFixture();

const RUNNER = join(import.meta.dir, "runner.ts");

/** The task of this test: its branch off `main` of the case's repo, its record written, its inbox under the case dir. */
async function task(id = ID_1): Promise<TaskRecord & { inbox: string }> {
  const repoPath = join(caseDir, "repo");
  const repo = existsSync(repoPath) ? repoPath : makeRepo();
  const record = fakeRecord(id, repo);
  git(repo, "branch", record.branch, "main");
  await writeTask(record);
  return { ...record, inbox: join(caseDir, `${id}.inbox`) };
}

/** A runner for `message` (default: the task's start), its fake `pi` playing `script` (null: the command's own steps). */
function startRunner(c: TaskRecord & { inbox: string }, script: string[] | null, message = c.start) {
  const env = { ...process.env, FAKE_PI_SCRIPT: script === null ? undefined : JSON.stringify(script) };
  return Bun.spawn(["bun", RUNNER, c.id, c.sessionDir, c.sessionId, c.inbox, "coder", message], { env, stdout: "pipe", stderr: "pipe" });
}

/** A session in which the task rests in `state`, as an earlier command in another folder left it. */
function restingIn(c: TaskRecord, state: string) {
  mkdirSync(c.sessionDir, { recursive: true });
  const header = { type: "session", version: 3, id: c.sessionId, cwd: join(caseDir, "gone") };
  const settings = { branch: "main", merge: "auto", maxRounds: 3, review: false };
  const data = { title: "t", request: "r", settings, agents: TASK_AGENTS, branch: c.branch, mainBranch: "main", baseSha: git(c.repo, "rev-parse", "main") };
  const taskEntry = { type: "custom", customType: "factory-task", timestamp: "2026-01-01T00:00:00.000Z", data };
  const stateEntry = { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state, round: 1, reason: "earlier" } };
  const lines = [header, taskEntry, stateEntry].map((entry) => `${JSON.stringify(entry)}\n`).join("");
  writeFileSync(join(c.sessionDir, `2026-01-01T00-00-00-000Z_${c.sessionId}.jsonl`), lines);
}

const isEverySlotFree = async () => (await lookPiSlots()).slots.every((entry) => entry.owner === null);

describe("runner", () => {
  test("the runner ends only once the task rests after agent_settled; the task's Pi is marked a task session", async () => {
    for (const [n, script, command, resting, end, settles] of [
      // Settled while merging, done later.
      [1, ["task", "answer", "run", "running", "wait", "merging", "settle", "wait", "done", "appended"], null, null, "done", true],
      // Rests blocked, settled later.
      [2, ["task", "answer", "run", "running", "wait", "blocked", "appended", "wait", "settle"], null, null, "blocked", true],
      [3, null, "/factory approve", "waiting_approve", "done", false],
      [4, null, "/factory cancel", "waiting_approve", "cancelled", false],
      [5, null, "/factory retry", "blocked", "blocked", true],
    ] as const) {
      // A host keeps the environment of the runner that started it: a new script needs a new host.
      await stopPiSlotHosts();
      const c = await task(`${ID_1.slice(0, -1)}${n}`);
      if (resting !== null) restingIn(c, resting);
      const before = noted("settled").length;
      expect(await startRunner(c, script === null ? null : [...script], command ?? c.start).exited, command ?? "start").toBe(0);
      expect([await stateOf(c), noted("settled").length > before], command ?? "start").toEqual([end, settles]);
      // The factory tool in that Pi offers only the actions that change nothing (`tool.ts`).
      expect(noted<{ taskSession?: string }>("env").at(-1)?.taskSession).toBe("1");
    }
  }, 60_000);

  test("records one launch per task session: the start run's system parts, none for a later command", async () => {
    await stopPiSlotHosts();
    const c = await task();
    expect(await startRunner(c, ["task", "answer", "run", "running", "wait", "blocked", "appended", "wait", "settle"]).exited).toBe(0);
    await stopPiSlotHosts();
    expect(await startRunner(c, null, "/factory retry").exited).toBe(0);
    const launches = await readAgentContexts({ dir: c.sessionDir, id: c.sessionId });
    expect(launches.map((launch) => launch.role)).toEqual(["coder"]);
    expect(launches[0]!.parts.length).toBeGreaterThan(0);
    expect(launches[0]!.parts.every((part) => part.stable && part.text !== "")).toBe(true);
  }, 30_000);

  test("a prompt pi did not handle as a command (no factory plugin): exits 1 and frees the slot", async () => {
    const c = await task();
    expect(await startRunner(c, ["answer:started", "run", "settle"]).exited).toBe(1);
    expect(await isEverySlotFree()).toBe(true);
  }, 15_000);

  test("an inbox line appended during the run: sent once, the work is on the branch and the slot free once the task rests", async () => {
    const c = await task();
    restingIn(c, "blocked");
    const runner = startRunner(c, ["answer:started", "run", "running", "fix", "followup", "blocked", "settle"], "go on");
    await until(() => noted("state").includes("running"));
    appendFileSync(c.inbox, `${JSON.stringify({ text: "use tabs" })}\n`);
    expect(await runner.exited).toBe(0);
    expect([noted("coder"), await stateOf(c)]).toEqual([["use tabs"], "blocked"]);
    expect(readFileSync(`${c.inbox}.read`, "utf8").trim()).toBe(String(readFileSync(c.inbox).length));
    expect(git(c.repo, "show", `refs/heads/${c.branch}:fix.txt`)).toBe("fixed in round 1");
    expect(await isEverySlotFree()).toBe(true);
  }, 20_000);

  test("an inbox line left after the runner ended: the next runner sends it, and only it", async () => {
    const c = await task();
    restingIn(c, "blocked");
    const first = startRunner(c, null, "go on");
    await until(() => noted("state").includes("running"));
    appendFileSync(c.inbox, `${JSON.stringify({ text: "one" })}\n`);
    expect(await first.exited).toBe(0);
    appendFileSync(c.inbox, `${JSON.stringify({ text: "two" })}\n`);
    expect(await startRunner(c, null, "go on").exited).toBe(0);
    expect(noted("coder")).toEqual(["one", "two"]);
  }, 20_000);

  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    test(`${signal}: aborts the run, the runner ends and its slot is free`, async () => {
      const c = await task();
      const runner = startRunner(c, ["task", "answer", "run", "running", "hold"]);
      await until(() => noted("state").includes("running"));
      runner.kill(signal);
      await runner.exited;
      expect(noted<{ type: string }>("rpc").some((command) => command.type === "abort")).toBe(true);
      expect(await isEverySlotFree()).toBe(true);
    }, 20_000);
  }
});

describe("taskLaunch", () => {
  test("takes the start payload's settings and agents, else the recorded factory-task entry's", async () => {
    const recorded = fakeRecord(ID_1, caseDir);
    const settings = { branch: "main", merge: "auto", maxRounds: 3, review: false, lane: "fast" };
    const agents = (thinking: string) => ({ coder: { tier: "small", model: "a/b", thinking }, reviewer: { tier: "huge", model: "c/d", thinking: null } });
    mkdirSync(recorded.sessionDir, { recursive: true });
    const header = JSON.stringify({ type: "session", version: 3, id: recorded.sessionId, cwd: caseDir });
    const data = { title: "t", request: "r", settings, agents: agents("high"), branch: "b", mainBranch: "main", baseSha: "0".repeat(40) };
    const entry = JSON.stringify({ type: "custom", customType: "factory-task", timestamp: "2026-01-01T00:00:00.000Z", data });
    writeFileSync(join(recorded.sessionDir, `2026-01-01T00-00-00-000Z_${recorded.sessionId}.jsonl`), `${header}\n${entry}\n`);
    const start = `/factory start ${JSON.stringify({ title: "t", request: "r", settings, agents: agents("low") })}`;
    const unrecorded = fakeRecord(ID_2, caseDir);
    const state = JSON.stringify({ type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state: "running", round: 1, reason: "r" } });
    writeFileSync(join(unrecorded.sessionDir, `2026-01-01T00-00-00-000Z_${unrecorded.sessionId}.jsonl`), `${state}\n`);

    expect(await taskLaunch(recorded.sessionDir, recorded.sessionId, start)).toMatchObject({ settings: { lane: "fast" }, agents: { coder: { thinking: "low" } } });
    expect(await taskLaunch(recorded.sessionDir, recorded.sessionId, "a follow-up")).toMatchObject({ settings: { lane: "fast" }, agents: { coder: { thinking: "high" } } });
    expect(await taskLaunch(unrecorded.sessionDir, unrecorded.sessionId, "a follow-up")).toBeUndefined();
  });
});

describe("sendCommand", () => {
  test("starts the runner detached, its output in the task's log, hands it the task lock, and it ends with the task", async () => {
    const record = await task();
    restingIn(record, "waiting_approve");
    await lockTask(record.id);
    await sendCommand(record, "/factory approve");
    expect(existsSync(taskLogPath(record.id))).toBe(true);
    expect(readFileSync(taskLockPath(record.id), "utf8")).not.toStartWith(`${process.pid} `);
    await until(async () => (await stateOf(record)) === "done");
    expect(noted("prompt")).toEqual(["/factory approve"]);
    await until(() => !existsSync(taskLockPath(record.id)));
  }, 15_000);
});
