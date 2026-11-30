import { expect, test } from "bun:test";
import { decisionsMarkdown } from "./decisions-file.ts";

test("decisions file lists the questions a decision answers and its ideas", () => {
  const decision = { id: "d1", title: "T", text: "body", priority: 0, closes_questions: ["q1", "q2"], ideas: ["i1"] };
  const markdown = decisionsMarkdown([decision] as never);
  expect(markdown).toContain("Answers: q1, q2");
  expect(markdown).toContain("Ideas: i1");
});
