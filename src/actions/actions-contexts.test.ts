import { expect, test } from "bun:test";
import { join } from "node:path";
import { recordAgentLaunch, type AgentCaller } from "../agents/agent-runs.ts";
import type { AgentRole } from "../agents/agent-roles.ts";
import { contextPart, recordContext, type AgentContext } from "../agents/context-launcher.ts";
import { callAction } from "../core.ts";
import { caseDir, expectError, useCoreFixture } from "../task/core-test-kit.ts";

useCoreFixture();

const STORE = "repo/plan";
const SCOUT_ID = "5c0a1234-0000-4000-8000-0000000000aa";
const WAVE_ID = "11111111-0000-4000-8000-000000000001";
const TASK_ID = "22222222-0000-4000-8000-000000000002";
const NEIGHBOUR_ID = "33333333-0000-4000-8000-000000000003";
const sessionsDir = () => join(caseDir, "sessions");

/** Records one launch of `handle` in its own session with one part named `name`; answers the context a reader should get. */
async function launch(handle: string, caller: AgentCaller, sessionId: string, role: AgentRole, at: string, name: string, cacheShare: number | null): Promise<AgentContext> {
  const session = { dir: join(sessionsDir(), handle.split(":")[0]!), id: sessionId };
  await recordAgentLaunch({ handle, role, caller, session, at });
  const part = contextPart(name, "input", false, `text of ${name}`);
  await recordContext(session, { type: "launch", at, role, parts: [part] });
  await recordContext(session, { type: "first_answer", cacheShare });
  return { role, at, parts: [part], cacheShare };
}

const contextsOf = async (agent: string) => ((await callAction("contexts.get", { agent })) as { contexts: AgentContext[] }).contexts;

test("contexts.get answers each agent exactly its own launches, ordered by at", async () => {
  const wave = { kind: "wave", id: WAVE_ID } as const;
  const task = { kind: "task", id: TASK_ID } as const;
  const expected: Record<string, AgentContext[]> = {
    [`orchestrator:${WAVE_ID}`]: [await launch(`orchestrator:${WAVE_ID}`, wave, "orchestrator", "orchestrator", "2026-01-01T00:00:01Z", "brief", 0.5)],
    [`reviewer:${WAVE_ID}`]: [await launch(`reviewer:${WAVE_ID}`, wave, WAVE_ID, "reviewer", "2026-01-01T00:00:02Z", "review", null)],
    [`reviewer:${TASK_ID}`]: [
      await launch(`reviewer:${TASK_ID}`, task, "round-1", "task-reviewer", "2026-01-01T00:00:03Z", "round 1", 0.1),
      await launch(`reviewer:${TASK_ID}`, task, "round-2", "task-reviewer", "2026-01-01T00:00:04Z", "round 2", 0.2),
    ],
    [`architect:${STORE}`]: [await launch(`architect:${STORE}`, { kind: "plan", id: STORE }, "turn-1", "architect", "2026-01-01T00:00:07Z", "arch", 0.6)],
    [`scout:${SCOUT_ID}`]: [await launch(`scout:${SCOUT_ID}`, { kind: "session", id: "s" }, "sc", "scout", "2026-01-01T00:00:08Z", "concern", 0.7)],
    [`coder:${TASK_ID}`]: [await launch(`coder:${TASK_ID}`, task, "own", "coder", "2026-01-01T00:00:09Z", "own", 0.8)],
    [`reviewer:${NEIGHBOUR_ID}`]: [],
  };
  await launch(`coder:${NEIGHBOUR_ID}`, { kind: "task", id: NEIGHBOUR_ID }, "neighbour", "coder", "2026-01-01T00:00:00Z", "other task", 0.9);
  // Recorded later but launched earlier: the answer orders by at.
  expected[`reviewer:${TASK_ID}`]!.unshift(await launch(`reviewer:${TASK_ID}`, task, "round-0", "task-reviewer", "2026-01-01T00:00:00Z", "round 0", null));
  // A unique id prefix names its agent.
  expected[`coder:${TASK_ID.slice(0, 4)}`] = expected[`coder:${TASK_ID}`]!;

  for (const [handle, contexts] of Object.entries(expected)) expect({ handle, contexts: await contextsOf(handle) }).toEqual({ handle, contexts });
  await expectError(callAction("contexts.get", { agent: `nobody:${TASK_ID}` }), "invalid");
});
