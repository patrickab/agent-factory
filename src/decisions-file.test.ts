import { expect, test } from "bun:test";
import { decisionsMarkdown } from "./decisions-file.ts";

test("decisions file lists the records a decision comes from", () => {
  const decision = { id: "d1", title: "T", text: "body", priority: 0, from: ["q1", "i1"] };
  expect(decisionsMarkdown([decision] as never)).toContain("From: q1, i1");
});
