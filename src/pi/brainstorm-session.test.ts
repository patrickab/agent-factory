/**
 * Session scoping of the brainstorm: two marked sessions on one repository, each told only of its own records' changes
 * (`brainstorm-session.ts`), records owned through `sessions`: the writing session's, its `from` records' for a write
 * without session, adopted by a session's edit when older than the field (`plan/brainstorm.ts`, `plan/plan-approval.ts`).
 */
import { beforeEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brainstormDiffMessage } from "./brainstorm-session.ts";
import { markBrainstormSession, openBrainstorm, sessionsOf, type Brainstorm } from "../plan/brainstorm.ts";
import { performUserCall } from "../plan/plan-approval.ts";
import type { BrainstormRecordName } from "../answers.ts";
import type { Item } from "memory-store";

const SESSION_A = "session-a";
const SESSION_B = "session-b";

let repo: string;
let sessionA: Brainstorm;
let sessionB: Brainstorm;
/** Writes without a session: the factory's, and records older than `sessions`. */
let sessionless: Brainstorm;

beforeEach(async () => {
  repo = mkdtempSync(join(tmpdir(), "brainstorm-session-repo-"));
  await markBrainstormSession(SESSION_A, repo);
  await markBrainstormSession(SESSION_B, repo);
  sessionA = await openBrainstorm(repo, SESSION_A);
  sessionB = await openBrainstorm(repo, SESSION_B);
  sessionless = await openBrainstorm(repo);
});

const turnDiff = async (origin: string): Promise<string> => (await brainstormDiffMessage(origin, []))?.content ?? "";

/** One `brainstorm.call` of the views of session `origin`. */
async function viewCall(origin: string, record: BrainstormRecordName, call: Parameters<typeof performUserCall>[2]): Promise<Item> {
  const { item } = await performUserCall(await openBrainstorm(repo, origin), record, call, { origin });
  return item!;
}
const viewEdit = (origin: string, item: Item, data: Record<string, unknown>) => viewCall(origin, "idea", { op: "edit", id: item.id, based_on_seq: item.seq, data });

test("a session's turn diff holds the changes of its own records only: its tool's, its views' and the user's edits of them", async () => {
  const ideaOfA = await sessionA.logs.idea.add({ title: "of a", text: "" }, "supervisor");
  const ideaOfB = await sessionB.logs.idea.add({ title: "of b", text: "" }, "supervisor");
  const viewIdeaOfA = await viewCall(SESSION_A, "idea", { op: "add", data: { title: "view of a", text: "" } });
  const ownerless = await sessionless.logs.idea.add({ title: "ownerless", text: "" }, "user");
  await viewEdit(SESSION_A, ideaOfA, { text: "edited by the user" });

  const diffOfA = await turnDiff(SESSION_A);
  const diffOfB = await turnDiff(SESSION_B);
  expect(sessionsOf(viewIdeaOfA)).toEqual([SESSION_A]);
  for (const id of [ideaOfA.id, viewIdeaOfA.id]) expect(diffOfA).toContain(`add ${id}`);
  expect(diffOfA).toContain("edited by the user");
  expect(diffOfB).toContain(`add ${ideaOfB.id}`);
  for (const id of [ideaOfA.id, viewIdeaOfA.id]) expect(diffOfB).not.toContain(id);
  expect(diffOfA).not.toContain(ideaOfB.id);
  for (const diff of [diffOfA, diffOfB]) expect(diff).not.toContain(ownerless.id);
});

test("a supervisor write without a brainstorm tool result shows as one line; a user's long edit as a bounded one-line excerpt", async () => {
  const idea = await sessionA.logs.idea.add({ title: "by codemode", text: "supervisor text" }, "supervisor");
  const longText = Array.from({ length: 40 }, (_, line) => `line ${line} of the owner's long text`).join("\n");
  await viewEdit(SESSION_A, idea, { text: longText });

  const lines = (await turnDiff(SESSION_A)).split("\n");
  const supervisorLine = lines.find((line) => line.includes(`add ${idea.id}`));
  const userLine = lines.find((line) => line.includes(`edit ${idea.id}`));
  expect(supervisorLine).toContain("by you");
  expect(supervisorLine).not.toContain("supervisor text");
  expect(userLine).toContain("text: line 0");
  expect(userLine!.length).toBeLessThan(400);
  expect(lines.some((line) => line.startsWith("line 1 "))).toBe(false);
});

test("a view's edit or purge of another session's record is refused and writes nothing", async () => {
  const ideaOfA = await sessionA.logs.idea.add({ title: "of a", text: "" }, "supervisor");
  await expect(viewEdit(SESSION_B, ideaOfA, { text: "by b" })).rejects.toMatchObject({ code: "refused" });
  const questionOfA = await sessionA.logs.question.add({ title: "q of a", text: "" }, "supervisor");
  await expect(viewCall(SESSION_B, "question", { op: "purge", id: questionOfA.id })).rejects.toMatchObject({ code: "refused" });
  expect(await sessionless.logs.idea.get(ideaOfA.id)).toEqual(ideaOfA);
  expect(await sessionless.logs.question.get(questionOfA.id)).toEqual(questionOfA);
});

test("a view parks, unparks and purges another session's idea, which stays that session's; nothing else of it changes", async () => {
  const ideaOfA = await sessionA.logs.idea.add({ title: "of a", text: "" }, "supervisor");
  const parked = await viewEdit(SESSION_B, ideaOfA, { parked: "yes" });
  expect(parked.parked).toBe("yes");
  expect(sessionsOf(parked)).toEqual([SESSION_A]);
  expect(await turnDiff(SESSION_A)).toContain(ideaOfA.id);
  await expect(viewEdit(SESSION_B, parked, { parked: "no", text: "by b" })).rejects.toMatchObject({ code: "refused" });
  const unparked = await viewEdit(SESSION_B, parked, { parked: "no" });
  expect(unparked.parked).toBe("no");
  await viewCall(SESSION_B, "idea", { op: "purge", id: ideaOfA.id });
  expect((await sessionless.logs.idea.state()).map((idea) => idea.id)).not.toContain(ideaOfA.id);
});

test("a view's purge of another session's plan is refused", async () => {
  const planOfA = await sessionA.logs.plan.add({ plan_name: "plan-of-a", approved: "no" }, "supervisor");
  await expect(viewCall(SESSION_B, "plan", { op: "purge", id: planOfA.id })).rejects.toMatchObject({ code: "refused" });
});

test("a record without sessions is adopted by the first session that edits it in a view", async () => {
  const legacy = await sessionless.logs.idea.add({ title: "legacy", text: "" }, "user");
  const adopted = await viewEdit(SESSION_A, legacy, { text: "adopted" });
  expect(sessionsOf(adopted)).toEqual([SESSION_A]);
  expect(await turnDiff(SESSION_A)).toContain(legacy.id);
  await expect(viewEdit(SESSION_B, adopted, { text: "by b" })).rejects.toMatchObject({ code: "refused" });
});

test.each([
  ["one session's record", (ideaOfA: string) => [ideaOfA], [SESSION_A]],
  ["both sessions' records", (ideaOfA: string, ideaOfB: string) => [ideaOfA, ideaOfB], [SESSION_A, SESSION_B]],
  ["no record", () => [], []],
] as const)("a record written without a session from %s belongs to their sessions", async (_name, fromOf, expected) => {
  const ideaOfA = await sessionA.logs.idea.add({ title: "a", text: "" }, "supervisor");
  const ideaOfB = await sessionB.logs.idea.add({ title: "b", text: "" }, "supervisor");
  const specification = await sessionless.logs.specification.add({ plan_name: "p", title: "feat: s", from: fromOf(ideaOfA.id, ideaOfB.id) }, "factory");
  expect(sessionsOf(specification).toSorted()).toEqual([...expected]);
});

test("the factory's writes are counted for the session's own plans only", async () => {
  const planOfA = await sessionA.logs.plan.add({ plan_name: "plan-of-a", approved: "no" }, "supervisor");
  const planOfB = await sessionB.logs.plan.add({ plan_name: "plan-of-b", approved: "no" }, "supervisor");
  for (const plan of [planOfA, planOfB]) await sessionless.logs.point.add({ key: "0123abcd", kind: "minor", state: "open", text: "t", line: 1, from: [plan.id] }, "factory");

  const diffOfA = await turnDiff(SESSION_A);
  expect(diffOfA).toContain("plan-of-a: point 1");
  expect(diffOfA).not.toContain("plan-of-b");
});

test("the tool's explicit list shows every record, other sessions' and ownerless ones too", async () => {
  await sessionA.logs.idea.add({ title: "of a", text: "" }, "supervisor");
  await sessionB.logs.idea.add({ title: "of b", text: "" }, "supervisor");
  await sessionless.logs.idea.add({ title: "ownerless", text: "" }, "user");
  const answer = await sessionA.role("supervisor").tool("brainstorm").execute("call", { record: "idea", op: "list" });
  const listed = answer.content.map((part) => part.text).join("\n");
  for (const title of ["of a", "of b", "ownerless"]) expect(listed).toContain(title);
});
