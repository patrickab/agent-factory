import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lookBrainstorm, openBrainstorm } from "./brainstorm.ts";
import { recordGraph } from "./brainstorm-graph.ts";
import { FactoryError } from "./util.ts";

const newRepo = (): string => mkdtempSync(join(tmpdir(), "brainstorm-repo-"));
const openQuestion = { title: "p", text: "", idea: [] };

test("a question is answered exactly while a live decision closes it: on add, edit and purge of the decision", async () => {
  const brainstorm = await openBrainstorm(newRepo());
  const { logs } = brainstorm;
  const statuses = async () => recordGraph((await lookBrainstorm(brainstorm)).logs).nodes.filter((node) => node.kind === "question").map((node) => node.status);
  await logs.question.add(openQuestion, "supervisor");
  await logs.question.add(openQuestion, "supervisor");
  expect(await statuses()).toEqual(["open", "open"]);

  const decision = await logs.decision.add({ title: "d", text: "", closes_questions: ["question-1"] }, "user");
  expect(await statuses()).toEqual(["answered", "open"]);
  await logs.decision.edit(decision.id, { closes_questions: ["question-2"] }, "user", decision.seq);
  expect(await statuses()).toEqual(["open", "answered"]);
  await logs.decision.purge(decision.id, "user");
  expect(await statuses()).toEqual(["open", "open"]);
});

test("a question's stored state of an older store is ignored", async () => {
  const brainstorm = await openBrainstorm(newRepo());
  const stored = { seq: 1, at: "", by: "user", op: "add", id: "question-1", data: { ...openQuestion, from: [], state: "answered" } };
  writeFileSync(brainstorm.logs.question.file, `${JSON.stringify(stored)}\n`);
  expect(recordGraph((await lookBrainstorm(brainstorm)).logs).nodes.map((node) => node.status)).toEqual(["open"]);
});

test("a decision naming an unknown question is refused and writes nothing", async () => {
  const { logs } = await openBrainstorm(newRepo());
  await logs.question.add(openQuestion, "supervisor");

  const adding = logs.decision.add({ title: "d", text: "", closes_questions: ["question-1", "question-9"] }, "user");
  await expect(adding).rejects.toBeInstanceOf(FactoryError);
  await expect(adding).rejects.toMatchObject({ code: "invalid" });
  expect(await logs.decision.state()).toEqual([]);
  expect(await logs.question.state()).toHaveLength(1);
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

test("from names live items of any brainstorm log; unknown ids are refused and write nothing", async () => {
  const { logs } = await openBrainstorm(newRepo());
  const idea = await logs.idea.add({ title: "i", text: "" }, "user");
  const question = await logs.question.add(openQuestion, "user");
  const decision = await logs.decision.add({ title: "d", text: "" }, "user");
  const plan = await logs.plan.add({ plan_name: "p", approved: "no" }, "user");
  const specification = await logs.specification.add({ plan_name: "p", title: "s" }, "user");
  expect([idea, question, decision, plan, specification].map((item) => item.from)).toEqual([[], [], [], [], []]);

  const files = Object.values(logs).map((log) => log.file);
  const contents = () => files.map((file) => (existsSync(file) ? readFileSync(file, "utf8") : ""));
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
