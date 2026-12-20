/**
 * The brainstorm digest of a thread bound as supervisor (`agent-tools.ts`, `brainstorm-session.ts`): a user's edit of
 * the session's records heads its next supervisor tool answer once; its own writes and other sessions' records never
 * show; before any `seen` in its binding, the brainstorm mark's baseline counts.
 */
import { beforeEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SUPERVISOR_AGENT_TOOLS } from "./agent-tools.ts";
import { BRAINSTORM_TOOL } from "./brainstorm-session.ts";
import { supervisorBindingPath, type SupervisorBinding } from "../agents/tool-server.ts";
import { writeAtomic } from "../base/util.ts";
import { markBrainstormSession, openBrainstorm } from "../plan/brainstorm.ts";
import { performUserCall } from "../plan/plan-approval.ts";
import type { Item } from "memory-store";

let repo: string;
let session: string;

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "thread-supervisor-digest-repo-"));
  session = `thread-${randomUUID()}`;
});

async function bind(boundSession: string): Promise<void> {
  const binding: SupervisorBinding = { session: boundSession, workspace: repo, boundAt: Date.now() };
  await writeAtomic(supervisorBindingPath(boundSession), JSON.stringify(binding));
}

/** One brainstorm tool call of the bound thread: an add of a fresh idea; answers its text and the added id. */
async function supervisorAdd(title: string): Promise<{ text: string; id: string }> {
  const tool = SUPERVISOR_AGENT_TOOLS.find((candidate) => candidate.name === BRAINSTORM_TOOL)!;
  const { text, isError } = await tool.execute({ record: "idea", op: "add", data: { title, text: "" } }, { cwd: repo, sessionId: session, signal: new AbortController().signal });
  expect(isError).toBe(false);
  return { text, id: text.match(/add (\S+) seq/)![1]! };
}

/** The user's edit through the views of `origin`. */
async function userEdit(origin: string, id: string, text: string): Promise<void> {
  const brainstorm = await openBrainstorm(repo, origin);
  const item = (await brainstorm.logs.idea.get(id)) as Item;
  await performUserCall(brainstorm, "idea", { op: "edit", id, based_on_seq: item.seq, data: { text } }, { origin });
}

test("a user's edit heads the next answer once; the session's own writes and other sessions' records never show", async () => {
  const otherSession = `other-${randomUUID()}`;
  await markBrainstormSession(session, repo);
  await markBrainstormSession(otherSession, repo);
  await bind(session);
  const otherIdea = await (await openBrainstorm(repo, otherSession)).logs.idea.add({ title: "of the other", text: "" }, "supervisor");

  const first = await supervisorAdd("first");
  await userEdit(session, first.id, "user-marker-one");
  await userEdit(otherSession, otherIdea.id, "user-marker-other");
  const second = await supervisorAdd("second");
  const third = await supervisorAdd("third");

  expect(first.text.indexOf(`add ${first.id}`)).toBe(0);
  expect(second.text.indexOf("user-marker-one")).toBeGreaterThan(-1);
  expect(second.text.indexOf("user-marker-one")).toBeLessThan(second.text.indexOf(`add ${second.id}`));
  expect(second.text).not.toContain(`add ${first.id}`);
  for (const answer of [second, third]) expect(answer.text).not.toContain(otherIdea.id);
  expect(third.text).not.toContain("user-marker-one");
  expect(third.text).not.toContain(second.id);
});

test("with no seen in the binding, the brainstorm mark's baseline counts", async () => {
  const before = await (await openBrainstorm(repo, session)).logs.idea.add({ title: "before the mark", text: "" }, "supervisor");
  await userEdit(session, before.id, "user-marker-before");
  await markBrainstormSession(session, repo);
  await bind(session);

  const first = await supervisorAdd("first");
  await userEdit(session, before.id, "user-marker-after");
  const second = await supervisorAdd("second");

  expect(first.text).not.toContain("user-marker-before");
  expect(second.text).toContain("user-marker-after");
});
