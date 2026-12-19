/**
 * Decisions (contract `cards`): the cause a supervisor's action settles is read from state at call time, the card of
 * its tool result answers that notice's key, and the session's log lists them in order, also after a restart.
 */
import { describe, expect, test } from "bun:test";
import { callAction, type TaskView } from "../core.ts";
import { expectError, makeRepo, RUN, runnerEnded, startTask, stateOf, until, useCoreFixture } from "../task/core-test-kit.ts";
import { appendDecision, readDecisions } from "./decisions.ts";
import { callFactoryTool } from "../actions/factory-tool.ts";
import { lookWave } from "../wave/wave-views.ts";
import { pendingNotices, taskNotice } from "./notify.ts";
import { appendWaveEvent, createWave, readWave } from "../wave/wave-store.ts";

useCoreFixture();

const tool = (params: Record<string, unknown>, origin: string) => callFactoryTool(params, "supervisor", { origin });

let waveCount = 0;
/** A wave written directly (no runner); `goal` makes it orchestrated. */
async function writeWave(origin: string | null, goal?: string): Promise<string> {
  waveCount += 1;
  const id = `52000000-${RUN}-4000-8000-${String(waveCount).padStart(12, "0")}`;
  const repo = makeRepo(true, `repo-orchestrate-${waveCount}`);
  await createWave({ id, repo, tag: `orchestrate/w${waveCount}`, plan: null, title: "feat: Wave", request: "review it", branch: `main-orchestrate-${waveCount}`, target: "main", base: "abc", origin, createdAt: "2026-01-01T00:00:00.000Z", overrides: {}, goal });
  return id;
}

describe("decisions", () => {
  test("an answer to a question names that question's notice key; the log holds it under the session", async () => {
    const origin = `decide-q-${RUN}`;
    const repo = makeRepo();
    process.env.FAKE_PI_START_END = "waiting_answer";
    const record = await startTask(repo);
    await until(async () => (await stateOf(record)) === "waiting_answer");
    await until(() => runnerEnded(record));
    const asked = (await callAction("tasks.get", { id: record.id })) as TaskView;
    const question = taskNotice(asked, origin);
    expect(question?.key).toStartWith(`task:${record.id}:waiting_answer:`);
    const answer = await tool({ action: "tasks.message", id: record.id, text: "use the old table" }, origin);
    expect(answer.card).toMatchObject({ kind: "decision", answers: question?.key, text: "use the old table" });
    // The message started a runner: stopped without the tool, so the log keeps only the answer.
    await callAction("tasks.cancel", { id: record.id });
    await until(() => runnerEnded(record));
    expect(await readDecisions(origin)).toEqual([{ at: expect.any(String), card: answer.card }]);
  }, 30_000);

  test("waves.message answers the orchestrator's open question and settles its notice", async () => {
    const origin = `decide-orchestrator-${RUN}`;
    const id = await writeWave(origin, "build it");
    await appendWaveEvent(id, { kind: "note", by: "orchestrator", taskId: null, text: "QUESTION-1" });
    const questionNotice = async () => pendingNotices([], [await lookWave(id)]).find((notice) => notice.key.startsWith(`wave:${id}:note:`));
    const asked = await questionNotice();
    expect(asked?.needsAnswer).toBe(true);
    const answer = await tool({ action: "waves.message", id, text: "ANSWER-1" }, origin);
    expect((await readWave(id)).events.at(-1)).toMatchObject({ kind: "message", text: "ANSWER-1" });
    expect(answer.result).toMatchObject({ question: "QUESTION-1" });
    expect(answer.card).toMatchObject({ kind: "decision", answers: asked?.key });
    expect((await questionNotice())?.needsAnswer).toBe(false);
    expect(await readDecisions(origin)).toEqual([{ at: expect.any(String), card: answer.card }]);
    const again = await tool({ action: "waves.message", id, text: "ANSWER-2" }, origin);
    expect(again.card).not.toHaveProperty("answers");
    expect(again.result).toMatchObject({ question: null });
  });

  test("waves.message refuses a wave without an orchestrator or one that is over, and an empty text", async () => {
    const cases = [
      { goal: undefined, stage: undefined, text: "hi", code: "refused" },
      { goal: "build it", stage: "merged", text: "hi", code: "refused" },
      { goal: "build it", stage: "cancelled", text: "hi", code: "refused" },
      { goal: "build it", stage: undefined, text: "", code: "invalid" },
    ] as const;
    for (const { goal, stage, text, code } of cases) {
      const id = await writeWave(null, goal);
      if (stage !== undefined) await appendWaveEvent(id, { kind: "stage", stage, reason: null });
      const before = (await readWave(id)).events;
      await expectError(callAction("waves.message", { id, text }), code);
      expect((await readWave(id)).events).toEqual(before);
    }
  });

  test("the list is in order", async () => {
    const origin = `decide-r-${RUN}`;
    const card = (title: string) => ({ v: 1 as const, kind: "decision" as const, tone: "quiet" as const, title });
    await appendDecision(origin, card("first"));
    await appendDecision(origin, card("second"));
    const listed = (await callAction("decisions.list", { origin }));
    expect(listed.decisions.map((entry) => entry.card.title)).toEqual(["first", "second"]);
    expect(await callAction("decisions.list", {}, { origin })).toEqual(listed);
    await expectError(callAction("decisions.list", {}), "invalid");
  });

  test("a decision on the owner's behalf is read back by its session beside the settling ones, in order", async () => {
    const origin = `decide-behalf-${RUN}`;
    const settled = { v: 1 as const, kind: "decision" as const, tone: "quiet" as const, title: "settled" };
    await appendDecision(origin, settled);
    await tool({ action: "decisions.record", what: "keep the old table", alternative: "migrate it", about: "wave-1" }, origin);
    await tool({ action: "decisions.record", what: "retry once", alternative: "cancel the task" }, origin);
    const { decisions } = await callAction("decisions.list", { origin });
    expect(decisions).toEqual([
      { at: expect.any(String), card: settled },
      { at: expect.any(String), card: expect.objectContaining({ title: "keep the old table" }), onBehalf: { what: "keep the old table", alternative: "migrate it", about: "wave-1" } },
      { at: expect.any(String), card: expect.objectContaining({ title: "retry once" }), onBehalf: { what: "retry once", alternative: "cancel the task" } },
    ]);
  });
});
