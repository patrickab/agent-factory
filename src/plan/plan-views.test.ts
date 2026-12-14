/** A plan's own agents as clients see them (`plan-views.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appendArchitectEvent, architectDir } from "./architect.ts";
import { callAction } from "../core.ts";
import { caseSerial, caseTests, makeRepo, useCoreFixture, type Listing } from "../task/core-test-kit.ts";
import { seedAgentRecord } from "../wave/wave-test-kit.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
  test("waves.list {origin}: a plan's architect row before its first wave is declared, its usage from the turn session its agent record names", async () => {
    const repo = makeRepo();
    const store = `team/plan-${caseSerial()}`;
    const turn = crypto.randomUUID();
    await appendArchitectEvent(store, { kind: "turn", id: turn, origin: "session-p" });
    const session = { dir: join(architectDir(store), turn), id: crypto.randomUUID() };
    const answer = { type: "message", timestamp: new Date().toISOString(), message: { role: "assistant", content: [{ type: "text", text: "done" }], usage: { input: 1, output: 1, cost: { total: 0.75 } } } };
    mkdirSync(session.dir, { recursive: true });
    writeFileSync(join(session.dir, `0_${session.id}.jsonl`), `${JSON.stringify(answer)}\n`);
    await seedAgentRecord(`architect:${store}`, "architect", { kind: "plan", id: store }, session);
    await appendArchitectEvent(store, { kind: "end", id: turn, state: "done", decisions: [], specifications: [] });

    const listing = (await callAction("waves.list", { origin: "session-p" }, { cwd: repo })) as Listing;
    expect(listing.plans.map((plan) => plan.plan)).toEqual([store]);
    expect(listing.tree.plans.map((row) => [row.kind, row.rows.map((child) => child.kind)])).toEqual([["plan", ["architect"]]]);
    expect(listing.agents.rows.map((agent) => [agent.id, agent.usage?.cost, agent.sessionIds])).toEqual([[`architect:${store}`, 0.75, [session.id]]]);
  });
});
