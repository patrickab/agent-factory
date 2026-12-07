import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brainstormTree, openBrainstorm, type BrainstormLook, type BrainstormRecordName } from "./brainstorm.ts";
import type { Item } from "memory-store";
import { FactoryError } from "./util.ts";

const newRepo = (): string => mkdtempSync(join(tmpdir(), "brainstorm-repo-"));
const openQuestion = { title: "p", text: "", idea: [], state: "open" as const };
const stateOf = async (log: { get(id: string): Promise<{ state: string } | undefined> }, id: string) => (await log.get(id))?.state;

test("a question added without a state is open", async () => {
  const { logs } = await openBrainstorm(newRepo());
  await logs.question.add({ title: "p", text: "", idea: [] }, "supervisor");
  expect(await stateOf(logs.question, "question-1")).toBe("open");
});

test("a decision answers the open questions it names, on add and on edit", async () => {
  const { logs } = await openBrainstorm(newRepo());
  await logs.question.add(openQuestion, "supervisor");
  await logs.question.add(openQuestion, "supervisor");
  await logs.question.add({ ...openQuestion, state: "answered" }, "supervisor");

  const decision = await logs.decision.add({ title: "d", text: "", closes_questions: ["question-1", "question-3"] }, "user");
  expect([await stateOf(logs.question, "question-1"), await stateOf(logs.question, "question-2"), await stateOf(logs.question, "question-3")]).toEqual(["answered", "open", "answered"]);
  expect((await logs.question.get("question-1"))?.by).toBe("user");

  await logs.decision.edit(decision.id, { closes_questions: ["question-2"] }, "user", decision.seq);
  expect(await stateOf(logs.question, "question-2")).toBe("answered");
  expect((await logs.question.state()).map((question) => question.id)).toEqual(["question-1", "question-2", "question-3"]);
});

test("a decision naming an unknown question is refused and writes nothing", async () => {
  const { logs } = await openBrainstorm(newRepo());
  await logs.question.add(openQuestion, "supervisor");

  const adding = logs.decision.add({ title: "d", text: "", closes_questions: ["question-1", "question-9"] }, "user");
  await expect(adding).rejects.toBeInstanceOf(FactoryError);
  await expect(adding).rejects.toMatchObject({ code: "invalid" });
  expect(await logs.decision.state()).toEqual([]);
  expect(await stateOf(logs.question, "question-1")).toBe("open");
});

test("a link to an unknown idea is refused and writes nothing; a known one is kept", async () => {
  const { logs } = await openBrainstorm(newRepo());
  await logs.idea.add({ title: "i", text: "" }, "user");
  await logs.question.add({ ...openQuestion, idea: ["idea-1"] }, "user");
  const decision = await logs.decision.add({ title: "d", text: "" }, "user");
  const spec = { plan_name: "p", title: "s" };
  const files = Object.values(logs).map((log) => log.file);
  const contents = () => files.map((file) => { try { return readFileSync(file, "utf8"); } catch { return ""; } });
  const writes = [
    () => logs.decision.add({ title: "d", text: "", ideas: ["idea-9"] }, "user"),
    () => logs.specification.add({ ...spec, ideas: ["idea-9"] }, "user"),
    () => logs.question.add({ ...openQuestion, idea: ["idea-9"] }, "user"),
    () => logs.decision.edit(decision.id, { ideas: ["idea-1", "idea-9"] }, "user", decision.seq),
  ];
  for (const write of writes) {
    const before = contents();
    await expect(write()).rejects.toMatchObject({ code: "invalid" });
    expect(contents()).toEqual(before);
  }
  const edited = await logs.decision.edit(decision.id, { ideas: ["idea-1"] }, "user", decision.seq);
  expect(edited.ideas).toEqual(["idea-1"]);
});

const item = (id: string, fields: Record<string, unknown> = {}): Item => ({ id, seq: 1, at: "", by: "user", ...fields }) as Item;
const logsOf = (items: Partial<Record<BrainstormRecordName, Item[]>>): BrainstormLook["logs"] => {
  const names: BrainstormRecordName[] = ["idea", "question", "decision", "plan", "specification"];
  return Object.fromEntries(names.map((name) => [name, { seq: 1, items: items[name] ?? [] }])) as BrainstormLook["logs"];
};

test("brainstormTree places every live item under its links", () => {
  const logs = logsOf({
    idea: [item("idea-1"), item("idea-2")],
    question: [item("question-1", { idea: ["idea-2"] }), item("question-2", { idea: [] })],
    decision: [
      item("decision-1", { ideas: ["idea-1"], closes_questions: [] }),
      item("decision-2", { ideas: ["idea-2"], closes_questions: ["question-1"] }),
      item("decision-3", { ideas: [], closes_questions: ["question-1"] }),
      item("decision-4", { ideas: [], closes_questions: [] }),
    ],
    plan: [item("plan-1", { plan_name: "a" })],
    specification: [
      item("specification-1", { plan_name: "a", ideas: ["idea-1"] }),
      item("specification-2", { plan_name: "a", ideas: ["idea-1", "idea-7"] }),
      item("specification-3", { plan_name: "b", ideas: [] }),
    ],
  });
  const ideaOne = { idea: "idea-1", questions: [], decisions: ["decision-1"] };
  expect(brainstormTree(logs)).toEqual({
    plans: [
      { plan_name: "a", plan: "plan-1", specifications: [{ specification: "specification-1", ideas: [ideaOne] }, { specification: "specification-2", ideas: [ideaOne] }] },
      { plan_name: "b", plan: null, specifications: [{ specification: "specification-3", ideas: [] }] },
    ],
    ideas: [{ idea: "idea-2", questions: ["question-1"], decisions: ["decision-2", "decision-3"] }],
    questions: ["question-2"],
    decisions: ["decision-4"],
  });
});

test("from names live items of any brainstorm log; unknown ids are refused and write nothing", async () => {
  const { logs } = await openBrainstorm(newRepo());
  const idea = await logs.idea.add({ title: "i", text: "" }, "user");
  const question = await logs.question.add(openQuestion, "user");
  const decision = await logs.decision.add({ title: "d", text: "" }, "user");
  const plan = await logs.plan.add({ plan_name: "p", approved: "no" }, "user");
  const specification = await logs.specification.add({ plan_name: "p", title: "s" }, "user");
  expect([idea, question, decision, plan, specification].map((item) => item.from)).toEqual([[], [], [], [], []]);

  const files = Object.values(logs).map((log) => log.file);
  const contents = () => files.map((file) => readFileSync(file, "utf8"));
  const cases: { write: (from: string[]) => Promise<{ from: string[] }> }[] = [
    { write: (from) => logs.idea.add({ title: "i", text: "", from }, "user") },
    { write: (from) => logs.question.add({ ...openQuestion, from }, "user") },
    { write: (from) => logs.decision.add({ title: "d", text: "", from }, "user") },
    { write: (from) => logs.plan.add({ plan_name: "q", approved: "no", from }, "user") },
    { write: (from) => logs.specification.add({ plan_name: "p", title: "s", from }, "user") },
    { write: (from) => logs.idea.edit(idea.id, { from }, "user", idea.seq) },
    { write: (from) => logs.question.edit(question.id, { from }, "user", question.seq) },
    { write: (from) => logs.decision.edit(decision.id, { from }, "user", decision.seq) },
    { write: (from) => logs.plan.edit(plan.id, { from }, "user", plan.seq) },
    { write: (from) => logs.specification.edit(specification.id, { from }, "user", specification.seq) },
  ];
  for (const { write } of cases) {
    for (const unknown of ["idea-9", "task-1"]) {
      const before = contents();
      await expect(write(["idea-1", unknown])).rejects.toMatchObject({ code: "invalid" });
      expect(contents()).toEqual(before);
    }
  }
  for (const { write } of cases) {
    const from = ["idea-1", "question-1", "decision-1", "plan-1", "specification-1"];
    expect((await write(from)).from).toEqual(from);
  }
});
