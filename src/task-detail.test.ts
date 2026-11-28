import { expect, test } from "bun:test";
import type { TimelineEntry } from "./core-tasks.ts";
import { taskDetail } from "./task-detail.ts";
import { task } from "./view-fixtures.ts";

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
