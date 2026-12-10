import { expect } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { caseTests, useCoreFixture } from "../task/core-test-kit.ts";
import type { PlanState } from "../answers.ts";
import { appendPlanEvent, readPlanState, type NewPlanEvent } from "./plan-state.ts";
import { memoryStoreRoot } from "../base/store.ts";

useCoreFixture();
const test = caseTests();

const STORE = "repo/p";
const declared: NewPlanEvent = { kind: "declared", repo: "/r", planName: "p", branch: "p", worktree: "/w", target: "main", brainstormRepo: "/r", origin: null };
const open = { plan: STORE, planName: "p", repo: "/r", branch: "p", worktree: "/w", target: "main", brainstormRepo: "/r", origin: null, stage: "open", landed: null, landingFailure: null, minorsWaves: [] };
const runDir = () => join(memoryStoreRoot(), STORE, "run");

const cases: { name: string; events: NewPlanEvent[]; expected: Partial<PlanState> }[] = [
  { name: "declared opens", events: [declared], expected: open as Partial<PlanState> },
  { name: "landing_failed sets the failure", events: [declared, { kind: "landing_failed", reason: "conflict" }], expected: { stage: "landing_failed", landed: null, landingFailure: { reason: "conflict", at: expect.any(String) } } },
  {
    name: "landed sets landed and clears the failure",
    events: [declared, { kind: "landing_failed", reason: "conflict" }, { kind: "landed", target: "main", commit: "abc" }],
    expected: { stage: "landed", landed: { target: "main", commit: "abc", at: expect.any(String) }, landingFailure: null },
  },
  { name: "minors_declared adds the wave", events: [declared, { kind: "minors_declared", wave: "w1" }, { kind: "minors_declared", wave: "w2" }], expected: { stage: "open", minorsWaves: ["w1", "w2"] } },
];

for (const { name, events, expected } of cases) {
  test(`the fold: ${name}`, async () => {
    for (const event of events) await appendPlanEvent(STORE, event);
    expect(await readPlanState(STORE)).toMatchObject(expected);
  });
}

test("readPlanState is null without a fold file and throws naming the store for a corrupt one", async () => {
  expect(await readPlanState(STORE)).toBeNull();
  mkdirSync(runDir(), { recursive: true });
  writeFileSync(join(runDir(), "plan-state.json"), "{ not json");
  await expect(readPlanState(STORE)).rejects.toThrow(STORE);
});

test("a function append that answers null writes nothing", async () => {
  expect(await appendPlanEvent(STORE, async () => null)).toBeNull();
  expect(existsSync(join(runDir(), "plan.jsonl"))).toBe(false);
  expect(existsSync(join(runDir(), "plan-state.json"))).toBe(false);
});
