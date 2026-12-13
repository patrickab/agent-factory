/** A session's summary (`task-views.ts` `summarize`): the handoff of the coder's report (contract merged-task-handoffs). */
import { expect, test } from "bun:test";
import { summarize } from "./task-views.ts";
import { COMMIT_ASK_TYPE } from "./state.ts";

const assistant = (text: string) => ({ type: "message", timestamp: "t", message: { role: "assistant", content: [{ type: "text", text }], stopReason: "stop" } });
const handoffOf = (...texts: string[]) => summarize(texts.map(assistant)).handoff;

test("the handoff runs from the last labelled line to the end of the report, the label left out", () => {
  const cases: [string[], string | null][] = [
    [["Done.\n## Handoff\nB needs x.\nAnd y."], "B needs x.\nAnd y."],
    [["Done.\n**Handoff:**\nB needs x."], "B needs x."],
    [["Done.\n**Handoff**: B needs x."], "B needs x."],
    [["Done.\nHandoff: B needs x."], "B needs x."],
    [["Done.\nhandoff\nB needs x."], "B needs x."],
    [["Handoff: old\nmore\n### Handoff\nnew"], "new"],
    [["Handoff: from the first report", "Second report.\nHandoff: from the second"], "from the second"],
    [["Handoff: from the report", "Thanks, nothing else."], "from the report"],
    [["Done, nothing to hand over."], null],
    [["Done.\nHandoffs are none"], null],
    [["Done.\nHANDOFF-NOTES follow"], null],
    [["Done.\n**Handoff:**  \n  "], null],
    [["Handoff: earlier", "Done.\nHandoff:"], null],
  ];
  for (const [texts, expected] of cases) expect([texts, handoffOf(...texts)]).toEqual([texts, expected]);
});

test("the answer to the commit message ask is not the report", () => {
  const entries = [
    assistant("Done.\nHandoff: REPORT"),
    { type: "custom_message", customType: COMMIT_ASK_TYPE, timestamp: "t" },
    assistant("feat: add x\n\nHandoff: COMMIT"),
  ];
  expect(summarize(entries).handoff).toBe("REPORT");
});
