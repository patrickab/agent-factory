import { expect } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { BRAINSTORM_RECORDS, brainstormSession, brainstormStore, findBrainstorm, openBrainstorm } from "./brainstorm.ts";
import { callAction } from "./core.ts";
import { caseDir, caseTests, expectError, failure, git, makeRepo, useCoreFixture } from "./core-test-kit.ts";
import { lockFile } from "./lock.ts";
import { readPlanFile } from "./plan-file.ts";
import { plannerDir, plannerLockPath } from "./planner.ts";
import { memoryStoreRoot } from "./store.ts";
import type { Item } from "memory-store";
import { factoryHome } from "./settings.ts";

useCoreFixture();
const test = caseTests();

type LogView = { seq: number; items: Item[] };
type BrainstormView = { repo: string; store: string; logs: Record<string, LogView>; graph: { nodes: { id: string; status: string }[] } };

const call = async (repo: string, tool: string, args: Record<string, unknown>) => {
  const [record, op] = tool.split("_");
  const { id, based_on_seq, ...data } = args;
  return ((await callAction("brainstorm.call", { repo, record, op, id, based_on_seq, data })) as { item: Item | null }).item;
};

test("brainstorm.call writes as the user and brainstorm.get answers every log in priority order", async () => {
  const repo = makeRepo();
  const brainstorm = await openBrainstorm(repo);
  const question = await call(repo, "question_add", { title: "p", text: "t", idea: [] });
  const decision = await call(repo, "decision_add", { title: "d", text: "t", closes_questions: [question?.id] });
  const low = await call(repo, "idea_add", { title: "low", text: "t", priority: 1 });
  const high = await call(repo, "idea_add", { title: "high", text: "t", priority: 5 });
  expect([question?.id, decision?.id, low?.id, high?.id]).toEqual(["question-1", "decision-1", "idea-1", "idea-2"]);

  const view = (await callAction("brainstorm.get", { repo })) as BrainstormView;
  expect(view.repo).toBe(repo);
  expect(view.store).toBe(`${basename(repo)}/brainstorm`);
  for (const [name, log] of Object.entries(view.logs)) {
    const file = brainstorm.logs[name as keyof typeof brainstorm.logs].file;
    const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
    const lastSeq = lines.length === 0 ? 0 : (JSON.parse(lines.at(-1) as string) as { seq: number }).seq;
    expect(log.seq).toBe(lastSeq);
    expect(log.items.every((item) => item.by === "user")).toBe(true);
  }
  expect(view.graph.nodes.find((node) => node.id === question?.id)?.status).toBe("answered");
  expect(view.logs.idea.items.map((item) => item.title)).toEqual(["high", "low"]);
  const scratch = await call(repo, "idea_add", { title: "scratch", text: "t" });
  expect(await call(repo, "idea_purge", { id: scratch?.id })).toBeNull();
});

test("brainstorm.get without a store is not_found, and brainstorm.call refuses ops the user lacks and stale edits", async () => {
  await expectError(callAction("brainstorm.get", { repo: makeRepo(true, "bare") }), "not_found");

  const repo = makeRepo();
  const brainstorm = await openBrainstorm(repo);
  await brainstorm.logs.idea.add({ title: "i", text: "t" }, "user");
  await brainstorm.logs.idea.edit("idea-1", { title: "j" }, "user", 1);
  const cases = [
    { record: "idea", op: "list", code: "invalid" },
    { record: "idea", op: "remove", id: "idea-1", code: "invalid" },
    { record: "idea", op: "edit", id: "idea-1", data: { title: "k" }, code: "invalid" },
    { record: "nope", op: "add", data: { title: "k" }, code: "invalid" },
    { record: "idea", op: "edit", id: "idea-1", based_on_seq: 1, data: { title: "k" }, code: "refused" },
  ] as const;
  for (const { code, ...params } of cases) {
    const before = readFileSync(brainstorm.logs.idea.file, "utf8");
    expect((await failure(callAction("brainstorm.call", { repo, ...params }))).code).toBe(code);
    expect(readFileSync(brainstorm.logs.idea.file, "utf8")).toBe(before);
  }
});

type Flushed = { store: string; goals: string[]; changed: boolean };

/** A plan `p-<uuid>` started from `repo` (memory-store library under the case's root), its planner's lock held so no runner starts. */
async function startedPlan(repo: string): Promise<{ store: string; planName: string }> {
  process.env.MEMORY_STORE_ROOT = join(caseDir, "stores");
  await callAction("repos.add", {}, { cwd: repo });
  const planName = `p-${crypto.randomUUID()}`;
  const { store } = (await callAction("plans.start", { name: planName }, { cwd: repo })) as { store: string };
  mkdirSync(plannerDir(store), { recursive: true });
  await lockFile(plannerLockPath(plannerDir(store)), "held by the test");
  return { store, planName };
}

async function addSpecifications(repo: string, planName: string): Promise<void> {
  const brainstorm = await openBrainstorm(repo);
  for (const [title, priority, plan_name] of [["one", 1, planName], ["five-a", 5, planName], ["five-b", 5, planName], ["other", 9, "other"]] as const) {
    await brainstorm.logs.specification.add({ plan_name, title, today: [], requirements: [`REQ ${title}`], constraints: [], priority }, "user");
  }
}

const planFileText = (store: string) => {
  const file = join(memoryStoreRoot(), store, "run", "plan-file.jsonl");
  return existsSync(file) ? readFileSync(file, "utf8") : "";
};

test("brainstorm.flush writes an approved plan's specifications as its goals, and refuses otherwise", async () => {
  const cases = [
    { name: "approved", approved: "yes", specified: true, pending: false },
    { name: "not approved", approved: "no", specified: true, pending: false },
    { name: "no plan item", approved: null, specified: true, pending: false },
    { name: "no specification", approved: "yes", specified: false, pending: false },
    { name: "pending", approved: "yes", specified: true, pending: true },
  ] as const;
  for (const [index, setup] of cases.entries()) {
    const repo = makeRepo(true, `repo-${index}`);
    const { store, planName } = await startedPlan(repo);
    const brainstorm = await openBrainstorm(repo);
    if (setup.approved !== null) await brainstorm.logs.plan.add({ plan_name: planName, approved: setup.approved, priority: 1 }, "user");
    if (setup.specified) await addSpecifications(repo, planName);
    if (setup.pending) await callAction("plans.write", { plan: store, goals: [{ id: "g", title: "G", requirements: ["R"] }], pending: true });
    const before = planFileText(store);
    const flush = () => callAction("brainstorm.flush", { repo, plan_name: planName });
    if (setup.name !== "approved") {
      expect((await failure(flush())).code).toBe("refused");
      expect(planFileText(store)).toBe(before);
      continue;
    }
    const flushed = (await flush()) as Flushed;
    expect(flushed.changed).toBe(true);
    const goals = (await readPlanFile(store))!.goals;
    expect(goals.map((goal) => [goal.id, goal.title])).toEqual([["specification-2", "five-a"], ["specification-3", "five-b"], ["specification-1", "one"]]);
    expect(flushed.goals).toEqual(goals.map((goal) => goal.id));
    expect(goals.map((goal) => goal.from)).toEqual(goals.map((goal) => [goal.id]));
    expect(((await flush()) as Flushed).changed).toBe(false);
  }
});

test("brainstorm.flush finds no plan of another repository with the same directory name", async () => {
  const first = makeRepo();
  const second = join(caseDir, "elsewhere", "repo");
  mkdirSync(second, { recursive: true });
  for (const args of [["init", "--quiet", "-b", "main"], ["commit", "--quiet", "--allow-empty", "-m", "init"]]) git(second, ...args);
  writeFileSync(join(second, "factory.yaml"), "gates: []\n");
  const { store, planName } = await startedPlan(first);
  const brainstorm = await openBrainstorm(second);
  await brainstorm.logs.plan.add({ plan_name: planName, approved: "yes", priority: 1 }, "user");
  await addSpecifications(second, planName);
  const before = planFileText(store);
  expect((await failure(callAction("brainstorm.flush", { repo: second, plan_name: planName }))).code).toBe("not_found");
  expect(planFileText(store)).toBe(before);
});

test("brainstorm.open marks the calling session idempotently and refuses a call without a session", async () => {
  const repo = makeRepo();
  const first = (await callAction("brainstorm.open", { repo }, { cwd: repo, origin: "s1" })) as { repo: string; store: string; seqs: Record<string, number> };
  expect(findBrainstorm(repo)).not.toBeNull();
  expect(brainstormSession("s1")).toEqual({ repo, store: brainstormStore(repo) });
  expect(Object.keys(first.seqs).toSorted()).toEqual([...BRAINSTORM_RECORDS].toSorted());
  expect(await callAction("brainstorm.open", { repo }, { cwd: repo, origin: "s1" })).toEqual(first);
  const marks = join(factoryHome(), "brainstorm-sessions");
  const marksBefore = readdirSync(marks);
  await expectError(callAction("brainstorm.open", { repo }, { cwd: repo }), "invalid");
  expect(readdirSync(marks)).toEqual(marksBefore);
});

test("brainstorm.flush with a target writes that repository's plan and records its store, which no brainstorm tool edits", async () => {
  const brainstormRepo = makeRepo(true, "brainstormed");
  const targetRepo = makeRepo(true, "target");
  const { store, planName } = await startedPlan(targetRepo);
  const brainstorm = await openBrainstorm(brainstormRepo);
  const planItem = await brainstorm.logs.plan.add({ plan_name: planName, approved: "yes", priority: 1 }, "user");
  await addSpecifications(brainstormRepo, planName);
  const flushed = (await callAction("brainstorm.flush", { repo: brainstormRepo, plan_name: planName, target: targetRepo })) as Flushed;
  expect([flushed.store, flushed.changed]).toEqual([store, true]);
  expect((await readPlanFile(store))!.goals).toHaveLength(3);
  const recorded = (await brainstorm.logs.plan.state()).find((item) => item.id === planItem.id)!;
  expect(recorded.factory_plans).toEqual([store]);
  const edit = callAction("brainstorm.call", { repo: brainstormRepo, record: "plan", op: "edit", id: planItem.id, based_on_seq: recorded.seq, data: { factory_plans: [] } });
  expect((await failure(edit)).code).toBe("invalid");
});

test("brainstorm.flush refuses while a question under the plan's ideas is open, naming it", async () => {
  const repo = makeRepo();
  const { store, planName } = await startedPlan(repo);
  const brainstorm = await openBrainstorm(repo);
  await brainstorm.logs.plan.add({ plan_name: planName, approved: "yes", priority: 1 }, "user");
  const idea = await brainstorm.logs.idea.add({ title: "i", text: "t" }, "user");
  const open = await brainstorm.logs.question.add({ title: "still open", text: "t", idea: [idea.id] }, "user");
  const answered = await brainstorm.logs.question.add({ title: "answered", text: "t", idea: [idea.id] }, "user");
  await brainstorm.logs.decision.add({ title: "d", text: "t", closes_questions: [answered.id] }, "user");
  await brainstorm.logs.specification.add({ plan_name: planName, title: "s", today: [], requirements: ["R"], constraints: [], ideas: [idea.id] }, "user");
  const flush = () => callAction("brainstorm.flush", { repo, plan_name: planName });

  const before = planFileText(store);
  const refusal = await failure(flush());
  expect(refusal.code).toBe("refused");
  expect(refusal.message).toContain(open.id);
  expect(refusal.message).not.toContain(answered.id);
  expect(planFileText(store)).toBe(before);

  await brainstorm.logs.decision.add({ title: "e", text: "t", closes_questions: [open.id] }, "user");
  expect(((await flush()) as Flushed).changed).toBe(true);
});

test("brainstorm.flush refuses while a specification links to a purged record, naming it", async () => {
  const repo = makeRepo();
  const { store, planName } = await startedPlan(repo);
  const brainstorm = await openBrainstorm(repo);
  await brainstorm.logs.plan.add({ plan_name: planName, approved: "yes", priority: 1 }, "user");
  const idea = await brainstorm.logs.idea.add({ title: "i", text: "t" }, "user");
  await brainstorm.logs.specification.add({ plan_name: planName, title: "s", today: [], requirements: ["R"], constraints: [], ideas: [idea.id] }, "user");
  await brainstorm.logs.idea.purge(idea.id, "user");

  const before = planFileText(store);
  const refusal = await failure(callAction("brainstorm.flush", { repo, plan_name: planName }));
  expect(refusal.code).toBe("refused");
  expect(refusal.message).toContain(idea.id);
  expect(planFileText(store)).toBe(before);
});

test("brainstorm.call stores the reason on the edit's log line", async () => {
  const repo = makeRepo();
  const brainstorm = await openBrainstorm(repo);
  const decision = await brainstorm.logs.decision.add({ title: "d", text: "t", closes_questions: [] }, "user");
  await callAction("brainstorm.call", { repo, record: "decision", op: "edit", id: decision.id, based_on_seq: decision.seq, reason: "owner changed his mind", data: { text: "u" } });
  const lines = readFileSync(brainstorm.logs.decision.file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { op: string; reason?: string });
  expect(lines.at(-1)).toMatchObject({ op: "edit", reason: "owner changed his mind" });
});
