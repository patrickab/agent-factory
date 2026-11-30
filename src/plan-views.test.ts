/** A plan's planner and planned waves as clients see them (`plan-views.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect } from "bun:test";
import { callAction } from "./core.ts";
import { caseSerial, caseTests, makeRepo, useCoreFixture, writeExecutionPlanFile, type Listing } from "./core-test-kit.ts";
import { appendPlannerEvent } from "./planner.ts";

useCoreFixture();

const test = caseTests();

describe("waves", () => {
  test("waves.list {origin}: a plan's planner row and planned rows before its first wave is declared", async () => {
    const repo = makeRepo();
    const store = `team/plan-${caseSerial()}`;
    writeExecutionPlanFile(store, [{ tag: "p/w1", after: [] }, { tag: "p/w2", after: ["p/w1"] }]);
    const turn = crypto.randomUUID();
    await appendPlannerEvent(store, { kind: "turn", id: turn, cause: { kind: "asked" }, planFileAt: "2026-01-01T00:00:00.000Z", origin: "session-p" });
    await appendPlannerEvent(store, { kind: "end", id: turn, state: "done" });

    const listing = (await callAction("waves.list", { origin: "session-p" }, { cwd: repo })) as Listing;
    expect(listing.planners.map((planner) => planner.plan)).toEqual([store]);
    expect(listing.tree.rows.map((row) => row.kind)).toEqual(["planner", "milestone"]);
    expect(listing.tree.rows[1]!.rows.map((row) => [row.kind, row.name])).toEqual([
      ["planned", "w1"],
      ["planned", "w2"],
    ]);
    expect(listing.agents.rows.map((agent) => agent.id)).toEqual([`planner:${store}`]);
  });
});
