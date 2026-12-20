import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendOutbox, drainOutbox, type OutboxLine } from "./tool-outbox.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function newSession() {
  const root = mkdtempSync(join(tmpdir(), "factory-outbox-"));
  roots.push(root);
  return { dir: join(root, "sessions"), id: "session-1" };
}

const note = (text: string): OutboxLine => ({ kind: "note", note: { kind: "risk", text } });
const ask: OutboxLine = { kind: "ask", question: "Which way?", ask: null };

test("a drain answers the lines appended since the last one, oldest first and each once", async () => {
  const session = newSession();
  expect(await drainOutbox(session)).toEqual([]);
  await appendOutbox(session, note("first"));
  await appendOutbox(session, ask);
  expect(await drainOutbox(session)).toEqual([note("first"), ask]);
  expect(await drainOutbox(session)).toEqual([]);
  await appendOutbox(session, note("later"));
  expect(await drainOutbox(session)).toEqual([note("later")]);
  expect(await drainOutbox(session)).toEqual([]);
});
