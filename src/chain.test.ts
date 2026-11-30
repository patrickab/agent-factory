import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openChain } from "./chain.ts";
import { FactoryError } from "./util.ts";

const newRepo = (): string => mkdtempSync(join(tmpdir(), "chain-repo-"));
const openQuestion = { title: "p", text: "", idea: [], state: "open" as const };
const stateOf = async (log: { get(id: string): Promise<{ state: string } | undefined> }, id: string) => (await log.get(id))?.state;

test("a decision answers the open questions it names, on add and on edit", async () => {
  const { logs } = await openChain(newRepo());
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
  const { logs } = await openChain(newRepo());
  await logs.question.add(openQuestion, "supervisor");

  const adding = logs.decision.add({ title: "d", text: "", closes_questions: ["question-1", "question-9"] }, "user");
  await expect(adding).rejects.toBeInstanceOf(FactoryError);
  await expect(adding).rejects.toMatchObject({ code: "invalid" });
  expect(await logs.decision.state()).toEqual([]);
  expect(await stateOf(logs.question, "question-1")).toBe("open");
});
