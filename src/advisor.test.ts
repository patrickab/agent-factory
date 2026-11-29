/** The advisor's turns (`advisor.ts`) with the kit's fake `pi` as the child: the messages they are given and the brief. */
import { expect } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { answerQuestion, runAdvisor, turnSubject, type GoalChange } from "./advisor.ts";
import { caseDir, caseTests, git, makeRepo, noted, useCoreFixture } from "./core-test-kit.ts";
import { writeFakeMemoryStore } from "./fake-memory-store.ts";
import { runCommand } from "./run.ts";
import { appendWaveEvent, createWave, readWave, type NewWaveEvent, type WaveEvent } from "./waves.ts";

useCoreFixture();

const test = caseTests();
const deps = { cancelled: () => false, signal: new AbortController().signal, log: () => {} };

/** A wave of a plan with goal `goal` and `events` in its log; its worktree a fresh repo. */
async function adviseableWave(goal: string, events: NewWaveEvent[]) {
  writeFakeMemoryStore(join(caseDir, "bin"));
  mkdirSync(join(caseDir, "stores"));
  Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores"), FAKE_ADVICE: "advised" });
  const repo = makeRepo();
  const id = crypto.randomUUID();
  const base = git(repo, "rev-parse", "main");
  await createWave({ id, repo, tag: "plan/w1", plan: `plan-${id}`, title: "feat: w", request: "r", goal, branch: "main-plan-w1", target: "main", base, origin: null, createdAt: new Date().toISOString(), overrides: {} });
  for (const event of events) await appendWaveEvent(id, event);
  return { id, repo };
}

async function advise(id: string, repo: string, change?: GoalChange) {
  const { fold } = await readWave(id);
  return runAdvisor(runCommand, { ...fold, plan: fold.plan as string }, repo, deps, change);
}

const lastPrompt = () => noted<{ prompt: string }>("reviewed").at(-1)?.prompt as string;
const toldEvents = async (id: string) => (await readWave(id)).events.filter((event): event is Extract<WaveEvent, { kind: "told" }> => event.kind === "told");

test("messages reach the next turn once, with the question they answer", async () => {
  const { id, repo } = await adviseableWave("GOAL", [
    { kind: "note", text: "QUESTION-1", taskId: null, by: "advisor" },
    { kind: "message", text: "ANSWER-1" },
  ]);
  await advise(id, repo);
  const prompt = lastPrompt();
  for (const text of ["ANSWER-1", "QUESTION-1"]) expect(prompt).toContain(text);
  expect(turnSubject(prompt)).toEqual({ waveIdPrefix: id.slice(0, 8) });
  expect((await readWave(id)).events.at(-1)).toMatchObject({ kind: "told", count: 1 });
  await advise(id, repo);
  expect(lastPrompt()).not.toContain("ANSWER-1");
  expect(await toldEvents(id)).toHaveLength(1);
}, 30_000);

test("a failed turn tells its messages again", async () => {
  const { id, repo } = await adviseableWave("GOAL", [{ kind: "message", text: "ANSWER-2" }]);
  process.env.FAKE_PI_EXIT = "1";
  await advise(id, repo);
  expect(await toldEvents(id)).toHaveLength(0);
  delete process.env.FAKE_PI_EXIT;
  await advise(id, repo);
  expect(lastPrompt()).toContain("ANSWER-2");
}, 30_000);

test("a question turn is given the messages too", async () => {
  const { id, repo } = await adviseableWave("GOAL", [{ kind: "message", text: "ANSWER-3" }]);
  const { fold } = await readWave(id);
  await answerQuestion(runCommand, { ...fold, plan: fold.plan as string }, repo, { id: "task-1", key: "a", question: "Which?" }, deps);
  const prompt = lastPrompt();
  expect(prompt).toContain("ANSWER-3");
  expect(turnSubject(prompt)).toEqual({ task: "a", question: "Which?" });
}, 30_000);

test("the brief of a turn after held tasks holds why and the wave's tasks, the goal once", async () => {
  const { id, repo } = await adviseableWave("GOAL-A", [
    { kind: "advised", summary: "s", goal: "GOAL-A" },
    { kind: "stage", stage: "advising", reason: null, detail: "DETAIL-WHY" },
  ]);
  await advise(id, repo, { before: "GOAL-A", tasks: [{ key: "a", title: "feat: A", state: "done" }] });
  const prompt = lastPrompt();
  expect(turnSubject(prompt)).toEqual({ waveIdPrefix: id.slice(0, 8) });
  const brief = readFileSync((/its brief is in (\S+),/.exec(prompt) as RegExpExecArray)[1] as string, "utf8");
  for (const text of ["DETAIL-WHY", "- a "]) expect(brief).toContain(text);
  expect(brief.split("GOAL-A")).toHaveLength(2);
}, 30_000);
