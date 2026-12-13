/** The orchestrator's output notice (`registerOutputNotice` in `reviewer-tool.ts`) against a fake `pi` and session branch. */
import { expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ORCHESTRATOR_NOTICE_TOKENS, ORCHESTRATOR_NOTICE_TYPE, registerOutputNotice } from "./reviewer-tool.ts";

function orchestrator() {
  const branch: Record<string, unknown>[] = [{ type: "message", message: { role: "user", content: "rule" } }];
  let turnEnd: (event: unknown, ctx: unknown) => any = () => undefined;
  registerOutputNotice({ on: (_name: string, handler: typeof turnEnd) => (turnEnd = handler) } as unknown as ExtensionAPI);
  const ctx = { sessionManager: { getBranch: () => branch } };
  const assistant = (tokens: number, toolNames: string[] = ["read"]) =>
    branch.push({ type: "message", message: { role: "assistant", usage: { output: tokens }, content: toolNames.map((name) => ({ type: "toolCall", name })) } });
  const endTurn = () => {
    const result = turnEnd({ outcome: "completed", toolResults: [{}], entries: [] }, ctx);
    if (result) branch.push(...result.entries);
    return result;
  };
  return { assistant, endTurn };
}

test("told once past the limit; a factory call resets the count and a new crossing tells again", () => {
  const { assistant, endTurn } = orchestrator();
  assistant(ORCHESTRATOR_NOTICE_TOKENS - 1);
  expect(endTurn()).toBeUndefined();

  assistant(1);
  expect(endTurn()).toMatchObject({ continue: true, entries: [expect.objectContaining({ customType: ORCHESTRATOR_NOTICE_TYPE })] });
  assistant(ORCHESTRATOR_NOTICE_TOKENS);
  expect(endTurn()).toBeUndefined();

  assistant(10, ["factory"]);
  assistant(ORCHESTRATOR_NOTICE_TOKENS - 1);
  expect(endTurn()).toBeUndefined();
  assistant(1);
  expect(endTurn()).toMatchObject({ continue: true });
});
