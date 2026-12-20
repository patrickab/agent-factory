/**
 * Delivery of notices to thread supervisors against a temp factory home: binding files of the contract's shape, task
 * records with a session file holding their state, a fake `wake` (the engine is the boundary).
 */
import { afterAll, afterEach, expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { caseSerial, caseTests, restoreEnv, TASK_ENTRY, until } from "../task/core-test-kit.ts";
import { writeTask } from "../task/tasks.ts";
import { supervisorBindingPath, type SupervisorBinding } from "../agents/tool-server.ts";
import { ASSIGNMENT_ENV } from "./agent-values.ts";
import { startThreadSupervisors } from "./thread-supervisors.ts";

const scratch = mkdtempSync(join(tmpdir(), "factory-thread-supervisors-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const savedEnv = { ...process.env };
afterAll(() => restoreEnv(savedEnv));
const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

const test = caseTests(() => {
  delete process.env[ASSIGNMENT_ENV];
  process.env.PI_CODING_AGENT_DIR = join(scratch, `agent-${caseSerial()}`);
});

// Distinct in the first 8 characters: a brief names a task by them.
const taskId = (n: number) => `${String(caseSerial() * 10 + n).padStart(8, "0")}-0000-4000-8000-000000000000`;

/** A blocked task started by `origin`. */
async function blockedTaskOf(n: number, origin: string): Promise<void> {
  const sessionDir = join(process.env.PI_CODING_AGENT_DIR!, "factory", "sessions", "repo");
  const sessionId = `session-${caseSerial()}-${n}`;
  mkdirSync(sessionDir, { recursive: true });
  const blocked = { type: "custom", customType: "factory-state", data: { state: "blocked", round: 1, reason: "gates_failed" }, timestamp: "2026-01-01T00:01:00.000Z" };
  writeFileSync(join(sessionDir, `2026-01-01T00-00-00-000Z_${sessionId}.jsonl`), `${JSON.stringify(TASK_ENTRY)}\n${JSON.stringify(blocked)}\n`);
  await writeTask({ id: taskId(n), repo: join(scratch, "repo"), branch: `task-${n}`, title: `task ${n}`, sessionId, sessionDir, createdAt: "2026-01-01T00:00:00.000Z", tag: "team/a", plan: null, wave: null, start: "", origin });
}

function bind(session: string, fields: Partial<SupervisorBinding> = {}): void {
  const binding: SupervisorBinding = { session, workspace: scratch, boundAt: Date.now(), ...fields };
  mkdirSync(join(supervisorBindingPath(session), ".."), { recursive: true });
  writeFileSync(supervisorBindingPath(session), JSON.stringify(binding));
}

test("a bound session is woken once per notice with one short line; after its binding goes, nothing", async () => {
  const wakes: { session: string; line: string }[] = [];
  const errors: unknown[] = [];
  const delivery = startThreadSupervisors({ wake: async (session, line) => void wakes.push({ session, line }), onError: (error) => errors.push(error) });
  stops.push(() => delivery.stop());

  bind("thread-a");
  await blockedTaskOf(1, "thread-a");
  await until(() => wakes.length > 0);
  // The digest rewrites the binding in place: the same notifier goes on, the first notice is not delivered again.
  bind("thread-a", { seen: { "brainstorm-1": 3 } });
  await blockedTaskOf(2, "thread-a");
  await until(() => wakes.length > 1);

  rmSync(supervisorBindingPath("thread-a"));
  await blockedTaskOf(3, "thread-a");
  bind("thread-b");
  await blockedTaskOf(4, "thread-b");
  await until(() => wakes.some((wake) => wake.session === "thread-b"));

  const linesOf = (session: string) => wakes.filter((wake) => wake.session === session).map((wake) => wake.line);
  const holds = (line: string | undefined, n: number) => line?.includes(taskId(n).slice(0, 8)) ?? false;
  const linesA = linesOf("thread-a");
  expect(linesA).toHaveLength(2);
  expect([holds(linesA[0], 1), holds(linesA[0], 2), holds(linesA[1], 2), holds(linesA[1], 1)]).toEqual([true, false, true, false]);
  expect(wakes.every((wake) => wake.line.length <= 500 && !wake.line.includes("\n"))).toBe(true);
  expect(wakes.some((wake) => holds(wake.line, 3))).toBe(false);
  expect(errors).toEqual([]);
});
