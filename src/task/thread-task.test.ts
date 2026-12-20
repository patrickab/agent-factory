/**
 * A task's coder as a t3 thread (`thread-task.ts`): on harness-bridge's t3 test rig with its fake Pi harness, a task
 * started with an engine configured asks its supervisor and waits, the answer continues the same thread, and the
 * round's commit lands on the target.
 */
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callServerTool, fakePiPrompt, reply, writeFakePiLauncher, writeFileToolCall } from "../../node_modules/harness-bridge/test/support/fakePi.ts";
import { startT3Server } from "../../node_modules/harness-bridge/test/support/t3Server.ts";
import { sessionThread } from "../agents/agent-runs.ts";
import { toolServerPaths } from "../agents/tool-server.ts";
import { TIERS } from "../answers.ts";
import { lockHeld } from "../base/lock.ts";
import { agentConfigPath, saveSettings } from "../base/settings.ts";
import { stopProcesses } from "../base/spawn.ts";
import { callAction, type TaskView } from "../core.ts";
import { caseDir, git, makeRepo, recordOf, runnerEnded, stateOf, until, useCoreFixture } from "./core-test-kit.ts";
import type { TaskRecord } from "./tasks.ts";

useCoreFixture();

const RIG_TEST_TIMEOUT_MS = 240_000;
const STATE_WAIT_MS = 90_000;
/** A model the fake Pi harness offers. */
const FAKE_PI_MODEL_ID = "fake/echo";

async function stopToolServer(): Promise<void> {
  const { lock } = toolServerPaths();
  if (!existsSync(lock)) return;
  const pid = Number(readFileSync(lock, "utf8").split(" ")[0]);
  await stopProcesses(async () => ((await lockHeld(lock)) ? [pid] : []), "the tool server");
}

/** Waits until the task rests in `state` and its runner ended. */
async function settles(record: TaskRecord, state: string): Promise<void> {
  await until(async () => (await stateOf(record)) === state, STATE_WAIT_MS);
  await until(() => runnerEnded(record), STATE_WAIT_MS);
}

test(
  "with an engine the coder runs as a thread: its ask waits for the answer, the same thread runs it, its commit lands",
  async () => {
    const t3 = await startT3Server({ providerConfig: { "pi-bare": { binaryPath: await writeFakePiLauncher(mkdtempSync(join(caseDir, "fake-pi-"))) } } });
    try {
      writeFileSync(agentConfigPath(), `engine:\n  url: ${t3.url}\n  token: ${t3.token}\n  agents: true\n`);
      const modelsPath = join(caseDir, "agent", "factory", "models.yaml");
      writeFileSync(modelsPath, Bun.YAML.stringify([...(Bun.YAML.parse(readFileSync(modelsPath, "utf8")) as string[]), FAKE_PI_MODEL_ID]));
      const repo = makeRepo();
      await saveSettings(repo, { models: Object.fromEntries(TIERS.map((tier) => [tier, FAKE_PI_MODEL_ID])) });

      const request = fakePiPrompt(callServerTool("factory", "factory_ask_supervisor", { question: "QUESTION?" }), reply("asked"));
      const record = await recordOf((await callAction("tasks.start", { title: "feat: add b", request }, { cwd: repo })) as TaskView);
      await settles(record, "waiting_answer");
      const session = { dir: record.sessionDir, id: record.sessionId };
      const thread = await sessionThread(session);
      expect(thread).not.toBeNull();

      await callAction("tasks.message", { id: record.id, text: fakePiPrompt(writeFileToolCall("b.txt", "b\n"), reply("added b")) });
      await settles(record, "done");
      expect(git(repo, "show", "main:b.txt")).toBe("b");
      expect(await sessionThread(session)).toBe(thread);
    } finally {
      await stopToolServer();
      await t3.stop();
    }
  },
  RIG_TEST_TIMEOUT_MS,
);
