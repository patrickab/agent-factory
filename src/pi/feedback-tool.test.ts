/** The `feedback` tool against a plan store of the core fixture: where an entry lands, and that the call never ends the turn. */
import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { openBrainstorm } from "../plan/brainstorm.ts";
import { waveFeedback } from "../plan/feedback.ts";
import { registerFeedbackTool } from "./feedback-tool.ts";
import { approvedPlanStore, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";

useCoreFixture();

type Result = { isError?: boolean; content: { text: string }[]; terminate?: boolean; details?: unknown };
function tool(plan: string | null) {
  let execute: ((...args: unknown[]) => Promise<Result>) | undefined;
  const pi = { registerTool: (t: { execute: typeof execute }) => (execute = t.execute) };
  registerFeedbackTool(pi as unknown as ExtensionAPI, { role: "coder", context: async () => ({ task: "task-1", wave: "wave-1", plan }) });
  return (params: unknown) => execute!("call", params, undefined, undefined, {});
}


describe("feedback", () => {
  test("an entry lands in the plan's brainstorm with its task, wave and role, and the turn goes on", async () => {
    const repo = makeRepo();
    const { plan, planId } = await approvedPlanStore(repo);
    const result = await tool(plan.plan)({ kind: "context", what: "read 40 files", cost: "2 rounds" });
    expect(result.isError).toBeUndefined();
    expect(result.terminate).toBeUndefined();
    const [stored] = await waveFeedback(plan.plan, "wave-1");
    expect(stored).toMatchObject({ kind: "context", what: "read 40 files", cost: "2 rounds", task: "task-1", wave: "wave-1", role: "coder" });
    await tool(plan.plan)({ kind: "runtime", what: "waited" });
    expect((await waveFeedback(plan.plan, "wave-1")).map((entry) => entry.what)).toEqual(["read 40 files", "waited"]);
    expect(await waveFeedback(plan.plan, "other")).toEqual([]);
    expect((await (await openBrainstorm(repo)).logs.feedback.state()).map((item) => item.from)).toEqual([[planId], [planId]]);
  });

  test("without a store the result holds it", async () => {
    const held = { task: "task-1", wave: "wave-1", role: "coder" };
    const call = tool(null);
    const result = await call({ kind: "runtime", what: "waited" });
    expect([result.isError, result.details]).toMatchObject([undefined, { kind: "runtime", what: "waited", ...held }]);
    const missing = await tool("no-such-store")({ kind: "tools", what: "guessed" });
    expect([missing.isError, missing.details]).toMatchObject([undefined, { kind: "tools", what: "guessed", ...held }]);
  });
});
