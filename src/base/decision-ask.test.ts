import { expect, test } from "bun:test";
import { type AskParams, decisionAsk } from "./decision-ask.ts";

const complete: AskParams = {
  question: "Which store holds the ask?",
  problem: "Two stores could hold it",
  implications: "Readers follow the choice",
  options: [
    { label: "session", implications: "Folded with the task", recommended: true },
    { label: "wave", implications: "Folded with the wave" },
  ],
  default: "session",
};
const [recommended, other] = complete.options!;

test("a free-text ask passes without structure", () => {
  expect(decisionAsk({ question: "Which one?\nMore context on a second line" })).toBeNull();
});

test("a complete structured ask passes", () => {
  expect(decisionAsk(complete)).toEqual(complete as ReturnType<typeof decisionAsk>);
});

test.each<[string, AskParams]>([
  ["empty free-text question", { question: " " }],
  ["multi-line question", { ...complete, question: "Which?\nReally?" }],
  ["missing problem", { ...complete, problem: undefined }],
  ["empty implications", { ...complete, implications: " " }],
  ["missing implications", { ...complete, implications: undefined }],
  ["fewer than 2 options", { ...complete, options: [recommended!] }],
  ["empty label", { ...complete, options: [recommended!, { ...other!, label: "" }] }],
  ["duplicate label", { ...complete, options: [recommended!, { ...other!, label: recommended!.label }] }],
  ["empty option implications", { ...complete, options: [recommended!, { ...other!, implications: "" }] }],
  ["no recommended option", { ...complete, options: [{ ...recommended!, recommended: false }, other!] }],
  ["two recommended options", { ...complete, options: [recommended!, { ...other!, recommended: true }] }],
  ["default naming no option", { ...complete, default: "neither" }],
])("refuses %s", (_case, params) => {
  expect(() => decisionAsk(params)).toThrow();
});
