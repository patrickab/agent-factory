/** The session's agents outside its waves: sessionAgents (`tree-input.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { caseTests, fakeRecord, makeRepo, taskId, TASK_ENTRY, useCoreFixture, writeSession } from "../task/core-test-kit.ts";
import { sessionAgents } from "./tree-input.ts";
import { scoutDir, writeScoutDeclaration } from "../agents/scouts.ts";
import type { AgentCaller } from "../agents/agent-runs.ts";
import { writeTask } from "../task/tasks.ts";
import { writeScoutSession } from "../wave/wave-test-kit.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
  test("sessionAgents answers the coder, reviewer and scouts of a session's task outside a wave and the session's own scouts", async () => {
    const repo = makeRepo();
    const at = (second: number) => `2026-01-01T00:00:0${second}.000Z`;
    const own = { ...fakeRecord(taskId(1), repo), origin: "session-a", createdAt: at(1) };
    const other = { ...fakeRecord(taskId(2), repo), origin: "session-b", createdAt: at(1) };
    for (const record of [own, other]) await writeTask(record);
    const reviewUsage = { input: 100, output: 1, cacheRead: 0, cacheWrite: 0, cost: 2 };
    writeSession(own, [
      TASK_ENTRY,
      { type: "message", timestamp: at(2), message: { role: "assistant", content: [{ type: "text", text: "work" }], usage: { input: 10, output: 1, cost: { total: 0.5 } } } },
      { type: "custom", customType: "factory-review", timestamp: at(5), data: { round: 1, status: "ok", approved: true, findings: [], model: null, sessionFile: null, wallMs: 2000, usage: reviewUsage } },
      { type: "custom", customType: "factory-state", timestamp: at(5), data: { state: "blocked", round: 1, reason: "gates" } },
    ]);
    writeSession(other, [TASK_ENTRY]);
    const scout = async (caller: AgentCaller, createdAt: string) => {
      const scoutId = crypto.randomUUID();
      const dir = scoutDir(caller, scoutId);
      await writeScoutDeclaration(dir, { id: scoutId, caller, repo, cwd: repo, concern: "c", questions: [], mapStore: "map", plan: null, writes: ["map/a/b"], length: "normal", commit: "c", agent: { tier: "small", model: "test/scout", thinking: null }, createdAt });
      await writeScoutSession(dir, caller, { ...reviewUsage, cost: 0.25 });
    };
    await scout({ kind: "task", id: own.id }, at(4));
    await scout({ kind: "session", id: "session-a" }, at(6));

    const agents = await sessionAgents("session-a");
    expect(agents.map((agent) => [agent.id, agent.wave, agent.usage?.cost])).toEqual([
      [`coder:${own.id}`, null, 0.5],
      [`reviewer:${own.id}`, null, 2],
      [expect.stringMatching(/^scout:/), null, 0.25],
      [expect.stringMatching(/^scout:/), null, 0.25],
    ]);
    expect(agents[1]).toMatchObject({ started: at(3), time: 2000, context: null });
  });
});
