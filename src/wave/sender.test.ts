/** A message to a task names its sender (`messageTask` in `wave-task-steps.ts`), and the orchestrator is told the supervisor's. */
import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callAction } from "../core.ts";
import { callFactoryTool } from "../actions/factory-tool.ts";
import { caseDir, makeRepo, RUN, runnerEnded, runnerHolding, startTask, stateOf, until, useCoreFixture } from "../task/core-test-kit.ts";
import { stopRunners, taskInboxPath } from "../task/launch.ts";
import { writeTask } from "../task/tasks.ts";
import { untoldMessages } from "./wave-record.ts";
import { appendWaveEvent, createWave, liveWaveRunners, readWave, waveLockPath } from "./wave-store.ts";

useCoreFixture();

test("a message reaches the task with its sender line; only the supervisor's is told to the orchestrator", async () => {
  process.env.FAKE_PI_HOLD = "1";
  const repo = makeRepo(true, "repo-sender");
  const running = await startTask(repo);
  await until(async () => (await stateOf(running)) === "running");
  const wave = `63000000-${RUN}-4000-8000-000000000001`;
  await createWave({ id: wave, repo, tag: "plan/s1", plan: null, title: "feat: Wave", request: "r", goal: "build it", branch: "main-plan-s1", target: "main", base: "abc", origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
  await appendWaveEvent(wave, { kind: "tasks", tasks: [{ key: "a", title: "feat: Task a", request: "do a", after: [], id: running.id }] });
  await appendWaveEvent(wave, { kind: "task", key: "a", taskId: running.id, sessionId: running.sessionId });
  await appendWaveEvent(wave, { kind: "stage", stage: "building", reason: null });
  const record = { ...running, wave };
  await writeTask(record);
  // A stand-in of the wave's runner holds its lock, so a poke starts none.
  const runnerEnd = join(caseDir, "sender-runner-end");
  const waveRunner = await runnerHolding(waveLockPath(wave), wave, { ...process.env, FAKE_RUNNER_END: runnerEnd });
  await until(async () => (await liveWaveRunners(wave)).length === 1);
  try {
    await callAction("tasks.message", { id: record.id, text: "stop here" });
    await callFactoryTool({ action: "tasks.message", key: "a", text: "go on" }, "orchestrator", { wave });
    const inbox = readFileSync(taskInboxPath(record.id), "utf8").trim().split("\n").map((line) => (JSON.parse(line) as { text: string }).text);
    expect(inbox).toEqual(["From the supervisor:\nstop here", "From your orchestrator:\ngo on"]);
    const untold = untoldMessages((await readWave(wave)).events).map((message) => message.text);
    expect(untold).toHaveLength(1);
    expect(untold[0]).toContain("stop here");
    expect(untold.join("\n")).not.toContain("go on");
  } finally {
    await stopRunners(record);
    await until(() => runnerEnded(record));
    writeFileSync(runnerEnd, "");
    await waveRunner.exited;
  }
}, 30_000);
