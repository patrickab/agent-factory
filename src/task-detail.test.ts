import { expect, test } from "bun:test";
import type { TimelineEntry } from "./core-tasks.ts";
import type { PlannedState } from "./execution-plan.ts";
import { detailTarget } from "./pi/task-detail-tui.ts";
import { pendingDetail, plannerDetail, reviewerDetail, taskDetail } from "./task-detail.ts";
import { changesMarkdown, type PlanChange } from "./plan-file.ts";
import { FINDINGS, PLAN, review, task, TASK_ID } from "./view-fixtures.ts";
import type { WaveTaskReview } from "./waves.ts";

const at = (minute: number) => `2025-01-02T10:${String(minute).padStart(2, "0")}:00.000Z`;
const entry = (minute: number, kind: TimelineEntry["kind"], data: object): TimelineEntry => ({ at: at(minute), kind, data });

test("the brief, the final message of a finished task only, and what was said in order with one message per turn of the coder", () => {
  const entries = [
    entry(0, "task", { title: "t", request: "THE BRIEF" }),
    entry(0, "user", { text: "THE BRIEF" }),
    entry(1, "coder", { text: "reading" }),
    entry(2, "question", { text: "which branch?" }),
    entry(3, "user", { text: "master" }),
    entry(4, "coder", { text: "narration" }),
    entry(5, "coder", { text: "done, see the handoff" }),
    entry(6, "gate", { round: 1, argv: ["bun", "test"], exitCode: 1, outputTail: "1 failed" }),
    entry(7, "gate", { round: 2, argv: ["bun", "test"], exitCode: 0, outputTail: "ok" }),
    entry(8, "review", { round: 2, approved: false, findings: [{ file: "a.ts", line: 3, severity: "major", text: "wrong" }] }),
    entry(9, "coder", { text: "FINAL" }),
  ];
  const running = taskDetail(task({ lastMessage: "FINAL" }), entries);
  expect(running).toContain("## Brief\n\nTHE BRIEF");
  expect(running).not.toContain("## Final message");
  expect(running).not.toContain("narration");
  expect(running.split("## Messages")[1]).not.toContain("THE BRIEF");
  const said = ["reading", "which branch?", "master", "done, see the handoff", "1 failed", "major `a.ts:3` wrong", "FINAL"];
  const places = said.map((text) => running.indexOf(text, running.indexOf("## Messages")));
  expect(places.every((place) => place > 0)).toBe(true);
  expect([...places].sort((a, b) => a - b)).toEqual(places);
  expect(taskDetail(task({ state: "done", running: false, lastMessage: "FINAL" }), entries)).toContain("## Final message\n\nFINAL");
});

test("a reviewer's task reviews oldest first with their findings, and the wave's own passes apart", () => {
  const taskReview = (key: string, round: number, verdict: "approved" | "rejected", minute: number): WaveTaskReview => ({
    ...review(verdict, verdict === "rejected" ? [FINDINGS[0]!] : []),
    round,
    at: at(minute),
    key,
    taskId: TASK_ID,
    tree: "t",
    base: "b",
    change: "c",
    contracts: null,
  });
  const detail = reviewerDetail({ tag: "views/w1", taskReviews: [taskReview("grid", 1, "rejected", 1), taskReview("details", 2, "approved", 2)], reviews: [review("approved")] });
  const [tasks = "", waves = ""] = detail.split("## Task reviews")[1]!.split("## Wave reviews");
  const places = ["grid", "round 1", "rejected", "src/wave-runner.ts:309", "A wave whose tasks", "details", "round 2", "approved"].map((text) => tasks.indexOf(text));
  expect(places.every((place) => place >= 0)).toBe(true);
  expect([...places].sort((a, b) => a - b)).toEqual(places);
  expect(waves).toContain("approved");
  const empty = reviewerDetail({ tag: "views/w1", taskReviews: [], reviews: [] });
  expect(empty).toContain("## Task reviews\n\n_none_");
  expect(empty).toContain("## Wave reviews\n\n_none_");
});

test("a planner's execution plan names every entry with its state and waits, or says there is none", () => {
  const entry = (tag: string, state: PlannedState["state"], after: string[]): PlannedState => ({ tag, title: `feat: ${tag}`, goals: ["G1"], scope: "scope", after, reading: [], tasks: [], orchestrated: true, state, wave: state === "planned" ? null : "3f2a91c0", waits: after });
  const detail = plannerDetail(PLAN, { at: at(1), by: "planner", waves: [entry("m/declared", "building", []), entry("m/next", "planned", ["m/declared"])] });
  for (const text of [PLAN, "m/declared", "feat: m/declared", "building", "m/next", "feat: m/next", "planned", "waits for m/declared"]) expect(detail).toContain(text);
  expect(plannerDetail(PLAN, null)).toContain("no execution plan");
});

test("a task's detail shows the whole row name; /factory show texts name their targets", () => {
  const name = "a-task-key-longer-than-any-column-of-the-grid-could-ever-show";
  const entries = [entry(0, "task", { title: "t", request: "B" })];
  expect(taskDetail(task(), entries, name)).toContain(name);
  expect(taskDetail(task(), entries)).not.toContain(name);
  expect(taskDetail(task(), entries, undefined)).toBe(taskDetail(task(), entries));
  expect(["4ae7325b", "orchestrator", "orchestrator 3f2a91c0", "reviewer 3f2a91c0", "planner agent-factory/waves"].map(detailTarget)).toEqual([
    { kind: "task", id: "4ae7325b" },
    { kind: "orchestrator", id: "" },
    { kind: "orchestrator", id: "3f2a91c0" },
    { kind: "reviewer", id: "3f2a91c0" },
    { kind: "planner", id: "agent-factory/waves" },
  ]);
});

test("pendingDetail: the store's heading and changesMarkdown unchanged, no goal section without changes", () => {
  const changes: PlanChange[] = [{ goal: "g1", old: { id: "g1", title: "old title", requirements: ["old"] }, new: { id: "g1", title: "new title", requirements: ["new"] } }];
  const text = pendingDetail("plans/p", changes);
  expect(text).toContain("# Pending changes of plans/p");
  expect(text).toContain(changesMarkdown(changes));
  const empty = pendingDetail("plans/p", []);
  expect(empty).toContain("# Pending changes of plans/p");
  expect(empty).toBe("# Pending changes of plans/p\n\n_nothing pending_");
});
