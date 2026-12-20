/**
 * A coder thread's `factory_ask_supervisor` and `factory_note` (`agent-tools.ts`), run as the tool server runs them:
 * `agent-call.ts` in a child process, its caller from a thread record naming the task. What they leave is read from
 * the task's tool outbox, as the task runner drains it.
 */
import { afterAll, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { State } from "../answers.ts";
import { AGENT_ROLE_ENV } from "../agents/agent-roles.ts";
import { threadRecordPath, type ThreadRecord } from "../agents/tool-server.ts";
import { TASK_ID_VALUE } from "../task/launch.ts";
import { TASK_SESSION_ENV } from "../task/session-inbox.ts";
import { writeTask, type TaskRecord } from "../task/tasks.ts";
import { drainOutbox, type OutboxLine } from "../task/tool-outbox.ts";

const AGENT_CALL = join(import.meta.dirname, "..", "agent-call.ts");
const scratch = await mkdtemp(join(tmpdir(), "coder-thread-tools-test-"));
afterAll(() => rm(scratch, { recursive: true, force: true }));

/** A coder thread on a task whose log ends in `state`; answers its engine session id and its task. */
async function coderThread(state: State): Promise<{ session: string; task: TaskRecord }> {
  const root = await mkdtemp(join(scratch, "task-"));
  const id = randomUUID();
  const sessionId = randomUUID();
  const task: TaskRecord = { id, repo: root, branch: "task", title: "feat: a", sessionId, sessionDir: join(root, "sessions"), createdAt: new Date().toISOString(), tag: "test", plan: null, wave: null, origin: null, start: "" };
  await writeTask(task);
  const log = [
    { type: "custom", customType: "factory-task", data: { request: "Build it. [p1] keep it short" } },
    { type: "custom", customType: "factory-state", data: { state, round: 1, reason: "" } },
  ];
  await mkdir(task.sessionDir, { recursive: true });
  await writeFile(join(task.sessionDir, `2026_${sessionId}.jsonl`), log.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
  const session = `thread-${randomUUID()}`;
  const record: ThreadRecord = { role: "coder", systemPrompt: "", startedAt: 0, workspace: root, values: { [TASK_SESSION_ENV]: "1", [AGENT_ROLE_ENV]: "coder", [TASK_ID_VALUE]: id } };
  await mkdir(join(threadRecordPath(session), ".."), { recursive: true });
  await writeFile(threadRecordPath(session), JSON.stringify(record));
  return { session, task };
}

async function agentCall(tool: string, session: string, params: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  // `env` given: Bun's default is the environment the test process started with, not the preload's agent dir.
  const child = Bun.spawn(["bun", AGENT_CALL, tool, "--session", session], { env: process.env, stdin: new Blob([JSON.stringify(params)]), stdout: "pipe", stderr: "inherit" });
  const output = await new Response(child.stdout).text();
  await child.exited;
  return JSON.parse(output) as { text: string; isError: boolean };
}

const outbox = (task: TaskRecord): Promise<OutboxLine[]> => drainOutbox({ dir: task.sessionDir, id: task.sessionId });

test("an ask on a running task appends exactly one ask line", async () => {
  const { session, task } = await coderThread("running");
  const answer = await agentCall("factory_ask_supervisor", session, { question: "Which way?" });
  expect(answer.isError).toBe(false);
  expect(await outbox(task)).toEqual([{ kind: "ask", question: "Which way?", ask: null }]);
});

test("an ask on a resting task is refused and appends nothing", async () => {
  const { session, task } = await coderThread("blocked");
  const answer = await agentCall("factory_ask_supervisor", session, { question: "Which way?" });
  expect(answer.isError).toBe(true);
  expect(await outbox(task)).toEqual([]);
});

test("a note appends one note line", async () => {
  const { session, task } = await coderThread("running");
  expect((await agentCall("factory_note", session, { kind: "left", text: "out of scope", point: "p1" })).isError).toBe(false);
  expect(await outbox(task)).toEqual([{ kind: "note", note: { kind: "left", text: "out of scope", point: "p1" } }]);
});
