/** A resting task resumes in any free pi-slot (`scenario-kit.ts`): real git, runners and `pi`; the model scripted. */
import { afterEach, expect } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { worktreePath } from "../task/launch.ts";
import { lastSlotDir, sessionFolder } from "../base/session-move.ts";
import { scenario, write, type Case, type Script } from "./scenario-kit.ts";
import { listTasks } from "../task/tasks.ts";

const originalPiSlots = process.env.FACTORY_PI_SLOTS;
afterEach(() => {
  if (originalPiSlots === undefined) delete process.env.FACTORY_PI_SLOTS;
  else process.env.FACTORY_PI_SLOTS = originalPiSlots;
});

const ask = (question: string) => ({ name: "factory_ask_supervisor", args: { question } });

/** Task A writes a file and asks; its answer writes another and asks again; task B's model call waits on `releaseB`. */
function scriptWithHeldB(): { script: Script; afterTool: Script; releaseB: () => void } {
  let releaseB = () => {};
  // The question goes after the write's result: a question ends the coder's turn.
  let question: string | null = null;
  const afterTool: Script = () => {
    const reply = question === null ? undefined : [ask(question)];
    question = null;
    return reply;
  };
  const heldB = new Promise<void>((resolve) => (releaseB = resolve));
  const script: Script = async ({ prompt }) => {
    if (prompt.includes("TASK-B")) {
      await heldB;
      return "done";
    }
    if (prompt.includes("ANSWER-A")) {
      question = "second?";
      return [write("a2.txt", "a2\n")];
    }
    if (prompt.includes("TASK-A")) {
      question = "first?";
      return [write("a1.txt", "a1\n")];
    }
    return undefined;
  };
  return { script, afterTool, releaseB: () => releaseB() };
}

async function sessionOf(taskId: string): Promise<{ dir: string; id: string; file: string }> {
  const record = (await listTasks()).find((task) => task.id === taskId)!;
  const name = readdirSync(record.sessionDir).find((file) => file.endsWith(`_${record.sessionId}.jsonl`))!;
  return { dir: record.sessionDir, id: record.sessionId, file: join(record.sessionDir, name) };
}

const headerCwd = (text: string): string => JSON.parse(text.split("\n", 1)[0]).cwd;

async function startRestingA(c: Case): Promise<{ id: string; session: { dir: string; id: string; file: string }; before: string }> {
  const task = await c.act("tasks.start", { title: "feat: add a files", request: "TASK-A" });
  await c.act("tasks.wait", { ids: [task.id], timeoutMs: 30_000 });
  expect((await c.act("tasks.get", { id: task.id })).state).toBe("waiting_answer");
  const session = await sessionOf(task.id);
  const before = readFileSync(session.file, "utf8");
  expect(headerCwd(before)).toBe(sessionFolder(session));
  expect(await lastSlotDir(session)).toBe(worktreePath(c.repo, "slot-1"));
  return { id: task.id, session, before };
}

async function answerA(c: Case, id: string): Promise<void> {
  await c.act("tasks.message", { id, text: "ANSWER-A" });
  await c.act("tasks.wait", { ids: [id], timeoutMs: 30_000 });
  expect((await c.act("tasks.get", { id })).question).toBe("second?");
}

function expectBranchHoldsWork(c: Case, branch: string): void {
  expect(c.git("show", `${branch}:a1.txt`)).toBe("a1");
  expect(c.git("show", `${branch}:a2.txt`)).toBe("a2");
}

const held = scriptWithHeldB();
scenario("R1 a resting task resumes in another pi-slot while its last one is held: its folder points there, its file is not rewritten", held.script, async (c) => {
  process.env.FACTORY_PI_SLOTS = "2";
  const a = await startRestingA(c);
  const b = await c.act("tasks.start", { title: "feat: hold slot", request: "TASK-B" });
  await c.until(() => c.calls.some((call) => call.prompt.includes("TASK-B")));
  await answerA(c, a.id);
  expect((await c.act("tasks.get", { id: b.id })).state).toBe("running");
  const after = readFileSync(a.session.file, "utf8");
  expect(await lastSlotDir(a.session)).toBe(worktreePath(c.repo, "slot-2"));
  expect(after.startsWith(a.before)).toBe(true);
  expect(after.split("\n").length).toBeGreaterThan(a.before.split("\n").length);
  const record = (await listTasks()).find((task) => task.id === a.id)!;
  expectBranchHoldsWork(c, record.branch);
  held.releaseB();
}, { afterTool: held.afterTool });

const free = scriptWithHeldB();
scenario("R2 a resting task resumes in its last pi-slot when free: its session file is not rewritten", free.script, async (c) => {
  process.env.FACTORY_PI_SLOTS = "2";
  const a = await startRestingA(c);
  await answerA(c, a.id);
  const after = readFileSync(a.session.file, "utf8");
  expect(after.startsWith(a.before)).toBe(true);
  expect(await lastSlotDir(a.session)).toBe(worktreePath(c.repo, "slot-1"));
  const record = (await listTasks()).find((task) => task.id === a.id)!;
  expectBranchHoldsWork(c, record.branch);
}, { afterTool: free.afterTool });
