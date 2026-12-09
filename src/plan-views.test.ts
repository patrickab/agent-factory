/** A plan's own agents as clients see them (`plan-views.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { appendArchitectEvent } from "./architect.ts";
import { callAction } from "./core.ts";
import { caseSerial, caseTests, makeRepo, useCoreFixture, type Listing } from "./core-test-kit.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
  test("waves.list {origin}: a plan's architect row before its first wave is declared", async () => {
    const repo = makeRepo();
    const store = `team/plan-${caseSerial()}`;
    const turn = crypto.randomUUID();
    await appendArchitectEvent(store, { kind: "turn", id: turn, origin: "session-p" });
    await appendArchitectEvent(store, { kind: "end", id: turn, state: "done", decisions: [], specifications: [] });

    const listing = (await callAction("waves.list", { origin: "session-p" }, { cwd: repo })) as Listing;
    expect(listing.plans.map((plan) => plan.plan)).toEqual([store]);
    expect(listing.tree.plans.map((row) => [row.kind, row.rows.map((child) => child.kind)])).toEqual([["plan", ["architect"]]]);
    expect(listing.agents.rows.map((agent) => agent.id)).toEqual([`architect:${store}`]);
  });
});
