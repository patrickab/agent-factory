import { expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { openChain } from "./chain.ts";
import { callAction } from "./core.ts";
import { caseTests, expectError, failure, makeRepo, useCoreFixture } from "./core-test-kit.ts";
import type { Item } from "./records.ts";

useCoreFixture();
const test = caseTests();

type LogView = { seq: number; items: Item[] };
type ChainView = { repo: string; store: string; logs: Record<string, LogView> };

const call = async (repo: string, tool: string, args: Record<string, unknown>) => ((await callAction("chain.call", { repo, tool, args })) as { item: Item | null }).item;

test("chain.call writes as the user and chain.get answers every log in priority order", async () => {
  const repo = makeRepo();
  const chain = await openChain(repo);
  const point = await call(repo, "point_add", { title: "p", text: "t", idea: [], state: "open" });
  const decision = await call(repo, "decision_add", { title: "d", text: "t", closes_points: [point?.id] });
  const low = await call(repo, "idea_add", { title: "low", text: "t", priority: 1 });
  const high = await call(repo, "idea_add", { title: "high", text: "t", priority: 5 });
  expect([point?.id, decision?.id, low?.id, high?.id]).toEqual(["point-1", "decision-1", "idea-1", "idea-2"]);

  const view = (await callAction("chain.get", { repo })) as ChainView;
  expect(view.repo).toBe(repo);
  expect(view.store).toBe(`${basename(repo)}/chain`);
  for (const [name, log] of Object.entries(view.logs)) {
    const file = chain.logs[name as keyof typeof chain.logs].file;
    const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
    const lastSeq = lines.length === 0 ? 0 : (JSON.parse(lines.at(-1) as string) as { seq: number }).seq;
    expect(log.seq).toBe(lastSeq);
    expect(log.items.every((item) => item.by === "user")).toBe(true);
  }
  expect(view.logs.point.items[0].state).toBe("closed");
  expect(view.logs.idea.items.map((item) => item.title)).toEqual(["high", "low"]);
});

test("chain.get without a store is not_found, and chain.call refuses ops the user lacks and stale edits", async () => {
  await expectError(callAction("chain.get", { repo: makeRepo(true, "bare") }), "not_found");

  const repo = makeRepo();
  const chain = await openChain(repo);
  await chain.logs.idea.add({ title: "i", text: "t" }, "user");
  await chain.logs.idea.edit("idea-1", { title: "j" }, "user", 1);
  const cases = [
    { tool: "idea_list", args: {}, code: "invalid" },
    { tool: "idea_remove", args: { id: "idea-1" }, code: "invalid" },
    { tool: "idea_edit", args: { id: "idea-1", based_on_seq: 1, title: "k" }, code: "refused" },
  ] as const;
  for (const { tool, args, code } of cases) {
    const before = readFileSync(chain.logs.idea.file, "utf8");
    expect((await failure(callAction("chain.call", { repo, tool, args }))).code).toBe(code);
    expect(readFileSync(chain.logs.idea.file, "utf8")).toBe(before);
  }
});
