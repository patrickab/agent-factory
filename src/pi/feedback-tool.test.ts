/** The `feedback` tool against stores under its own `MEMORY_STORE_ROOT`: where an entry lands, and that the call never ends the turn. */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { waveFeedback } from "../feedback.ts";
import { registerFeedbackTool } from "./feedback-tool.ts";
import { restoreEnv } from "../core-test-kit.ts";

const scratch = mkdtempSync(join(tmpdir(), "factory-feedback-test-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const root = join(scratch, "store");
const savedEnv = { ...process.env };
afterAll(() => restoreEnv(savedEnv));
process.env.MEMORY_STORE_ROOT = root;

type Result = { isError?: boolean; content: { text: string }[]; terminate?: boolean; details?: unknown };
function tool(plan: string | null) {
  let execute: ((...args: unknown[]) => Promise<Result>) | undefined;
  const pi = { registerTool: (t: { execute: typeof execute }) => (execute = t.execute) };
  registerFeedbackTool(pi as unknown as ExtensionAPI, { role: "coder", context: async () => ({ task: "task-1", wave: "wave-1", plan }) });
  return (params: unknown) => execute!("call", params, undefined, undefined, {});
}

beforeEach(() => {
  rmSync(root, { recursive: true, force: true });
});
const store = (name: string) => mkdirSync(join(root, name), { recursive: true });

describe("feedback", () => {
  test("an entry lands in the store with its task, wave and role, and the turn goes on", async () => {
    store("plan");
    const result = await tool("plan")({ kind: "context", what: "read 40 files", cost: "2 rounds" });
    expect(result.isError).toBeUndefined();
    expect(result.terminate).toBeUndefined();
    const [stored] = await waveFeedback("plan", "wave-1");
    expect(stored).toMatchObject({ kind: "context", what: "read 40 files", cost: "2 rounds", task: "task-1", wave: "wave-1", role: "coder" });
    await tool("plan")({ kind: "runtime", what: "waited" });
    expect((await waveFeedback("plan", "wave-1")).map((entry) => entry.what)).toEqual(["read 40 files", "waited"]);
    expect(await waveFeedback("plan", "other")).toEqual([]);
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
