import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lookBrainstorm, openBrainstorm } from "./brainstorm.ts";
import { BRAINSTORM_RECORDS } from "../answers.ts";
import { recordGraph } from "./brainstorm-graph.ts";
import { FactoryError } from "../base/util.ts";

const newRepo = (): string => mkdtempSync(join(tmpdir(), "brainstorm-repo-"));
const openQuestion = { title: "p", text: "" };

test("a question is answered exactly while a live decision's from names it: on add, edit and purge of the decision", async () => {
  const brainstorm = await openBrainstorm(newRepo());
  const { logs } = brainstorm;
  const statuses = async () => recordGraph((await lookBrainstorm(brainstorm)).logs).nodes.filter((node) => node.kind === "question").map((node) => node.status);
  await logs.question.add(openQuestion, "supervisor");
  await logs.question.add(openQuestion, "supervisor");
  expect(await statuses()).toEqual(["open", "open"]);

  const decision = await logs.decision.add({ title: "d", text: "", from: ["question-1"] }, "user");
  expect(await statuses()).toEqual(["answered", "open"]);
  await logs.decision.edit(decision.id, { from: ["question-2"] }, "user", decision.seq);
  expect(await statuses()).toEqual(["open", "answered"]);
  await logs.decision.purge(decision.id, "user");
  expect(await statuses()).toEqual(["open", "open"]);
});

test("a lines field sent as one string is refused, naming the field and one valid call that then succeeds", async () => {
  const brainstorm = await openBrainstorm(newRepo());
  const tool = brainstorm.role("supervisor").tool("brainstorm");
  const call = { record: "specification", op: "add", data: { plan_name: "p", title: "feat: s", today: "first\nsecond" } };

  const refused = await tool.execute("call-1", call);
  expect(refused.isError).toBe(true);
  const message = refused.content[0]!.text;
  expect(message).toContain("today");
  expect(await brainstorm.logs.specification.state()).toEqual([]);

  const validCall = JSON.parse(message.slice(message.indexOf("{")));
  expect(validCall.data.today).toEqual(["first", "second"]);
  expect((await tool.execute("call-2", validCall)).isError).toBeUndefined();
  expect((await brainstorm.logs.specification.state()).map((item) => item.today)).toEqual([["first", "second"]]);
});

test("the supervisor tool's help names each field's format for every record", async () => {
  const brainstorm = await openBrainstorm(newRepo());
  const { description } = brainstorm.role("supervisor").tool("brainstorm");
  const formatOfKind: Record<string, string> = {
    line: "a single-line string",
    text: "a string, may span lines",
    number: "a number",
    priority: "a number",
    choice: "one of ",
    lines: "an array of single-line strings",
  };
  for (const name of BRAINSTORM_RECORDS) {
    const fields = Object.values(brainstorm.log(name).record.fields).filter((field) => field.name !== "sessions");
    for (const field of fields) expect(description).toContain(`- ${field.name}${field.editable ? " (editable)" : ""}: ${formatOfKind[field.kind]}`);
  }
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

  const adding = logs.decision.add({ title: "d", text: "", from: ["question-1", "question-9"] }, "user");
  await expect(adding).rejects.toBeInstanceOf(FactoryError);
  await expect(adding).rejects.toMatchObject({ code: "invalid" });
  expect(await logs.decision.state()).toEqual([]);
  expect(await logs.question.state()).toHaveLength(1);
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
