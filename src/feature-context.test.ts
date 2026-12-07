import { expect, test } from "bun:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { appendArchitectEvent, architectDir } from "./architect.ts";
import { contextPart, recordContext, type AgentContext, type AgentSession } from "./context-launcher.ts";
import { callAction } from "./core.ts";
import { expectError, fakeRecord, git, ID_1, ID_2, ID_3, makeRepo, useCoreFixture } from "./core-test-kit.ts";
import { orchestratorHome } from "./orchestrator.ts";
import { appendPlannerEvent, plannerDir } from "./planner.ts";
import { taskReviewsDir } from "./review.ts";
import type { AgentRole } from "./role-settings.ts";
import { scoutDir } from "./scouts.ts";
import { writeTask } from "./tasks.ts";
import { waveReviewsDir } from "./wave-poke.ts";
import { createWave } from "./waves.ts";

useCoreFixture();

const STORE = "repo/plan";
const SCOUT_ID = "5c0a1234-0000-4000-8000-0000000000aa";
const AGENT = { tier: "big", model: "a/b", thinking: null } as const;

/** Records one launch with one part named `name` and its cache share; answers the context a reader should get. */
async function launch(session: AgentSession, role: AgentRole, at: string, name: string, cacheShare: number | null): Promise<AgentContext> {
  const part = contextPart(name, "input", false, `text of ${name}`);
  await recordContext(session, { type: "launch", at, role, parts: [part] });
  await recordContext(session, { type: "first_answer", cacheShare });
  return { role, at, parts: [part], cacheShare };
}

const contextsOf = async (agent: string) => ((await callAction("contexts.get", { agent })) as { contexts: AgentContext[] }).contexts;

test("contexts.get answers each agent exactly its own launches, ordered by at", async () => {
  const repo = makeRepo();
  await createWave({ id: ID_1, repo, tag: "factory/w1", plan: null, title: "feat: w", request: "r", branch: "main-factory-w1", target: "main", base: git(repo, "rev-parse", "main"), origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides: {} });
  const coderTask = fakeRecord(ID_2, repo);
  const neighbour = fakeRecord(ID_3, repo);
  await writeTask(coderTask);
  await writeTask(neighbour);
  const home = orchestratorHome(ID_1);
  await mkdir(scoutDir({ kind: "session", id: "s" }, SCOUT_ID), { recursive: true });
  await appendPlannerEvent(STORE, { kind: "launch", id: "t1", agent: AGENT });
  await appendPlannerEvent(STORE, { kind: "launch", id: "t2", agent: AGENT });
  await appendArchitectEvent(STORE, { kind: "launch", id: "a1", agent: AGENT });
  const reviews = taskReviewsDir(coderTask.sessionId);

  const expected: Record<string, AgentContext[]> = {
    [`orchestrator:${ID_1}`]: [await launch({ dir: home.dir, id: home.sessionId }, "orchestrator", "2026-01-01T00:00:01Z", "brief", 0.5)],
    [`reviewer:${ID_1}`]: [await launch({ dir: waveReviewsDir(ID_1), id: ID_1 }, "reviewer", "2026-01-01T00:00:02Z", "review", null)],
    [`reviewer:${ID_2}`]: [
      await launch({ dir: reviews, id: "round-1" }, "task-reviewer", "2026-01-01T00:00:03Z", "round 1", 0.1),
      await launch({ dir: reviews, id: "round-2" }, "task-reviewer", "2026-01-01T00:00:04Z", "round 2", 0.2),
    ],
    [`planner:${STORE}`]: [
      await launch({ dir: join(plannerDir(STORE), "t1"), id: "p1" }, "planner", "2026-01-01T00:00:05Z", "turn 1", 0.3),
      await launch({ dir: join(plannerDir(STORE), "t2"), id: "p2" }, "planner", "2026-01-01T00:00:06Z", "turn 2", 0.4),
    ],
    [`architect:${STORE}`]: [await launch({ dir: join(architectDir(STORE), "a1"), id: "x" }, "architect", "2026-01-01T00:00:07Z", "arch", 0.6)],
    [`scout:${SCOUT_ID}`]: [await launch({ dir: join(scoutDir({ kind: "session", id: "s" }, SCOUT_ID), "session"), id: "sc" }, "scout", "2026-01-01T00:00:08Z", "concern", 0.7)],
    [`coder:${ID_2}`]: [await launch({ dir: coderTask.sessionDir, id: coderTask.sessionId }, "coder", "2026-01-01T00:00:09Z", "own", 0.8)],
    [`reviewer:${ID_3}`]: [],
  };
  await launch({ dir: neighbour.sessionDir, id: neighbour.sessionId }, "coder", "2026-01-01T00:00:00Z", "other task", 0.9);
  // Recorded later but launched earlier: the answer orders by at.
  expected[`reviewer:${ID_2}`]!.unshift(await launch({ dir: reviews, id: "round-0" }, "task-reviewer", "2026-01-01T00:00:00Z", "round 0", null));

  for (const [handle, contexts] of Object.entries(expected)) expect({ handle, contexts: await contextsOf(handle) }).toEqual({ handle, contexts });
  await expectError(callAction("contexts.get", { agent: `nobody:${ID_2}` }), "invalid");
});
