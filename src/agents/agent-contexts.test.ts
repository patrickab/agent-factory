/** The context records of agent sessions (`agent-contexts.ts`) in a temp dir. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contextPart, readAgentContexts, recordContext } from "./agent-contexts.ts";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "agent-contexts-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("readAgentContexts folds launches, their parts and first answers; a missing file answers none", async () => {
  const session = { dir: root, id: "session-1" };
  const part = (name: string) => contextPart(name, "input", false, name);
  await recordContext(session, { type: "parts", parts: [part("stray")] });
  await recordContext(session, { type: "launch", at: "2024-01-01T00:00:00Z", role: "orchestrator", parts: [part("a")] });
  await recordContext(session, { type: "parts", parts: [part("b")] });
  await recordContext(session, { type: "first_answer", cacheShare: 0.5 });
  await recordContext(session, { type: "first_answer", cacheShare: 0.9 });
  await recordContext(session, { type: "launch", at: "2024-01-02T00:00:00Z", role: "orchestrator", parts: [] });
  const contexts = await readAgentContexts(session);
  expect(contexts.map((context) => [context.parts.map((p) => p.name), context.cacheShare])).toEqual([[["a", "b"], 0.5], [[], null]]);
  expect(await readAgentContexts({ dir: root, id: "none" })).toEqual([]);
});
