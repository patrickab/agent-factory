import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openChain } from "./chain.ts";
import { FactoryError } from "./util.ts";

const newRepo = (): string => mkdtempSync(join(tmpdir(), "chain-repo-"));
const openPoint = { title: "p", text: "", idea: [], state: "open" as const };
const stateOf = async (log: { get(id: string): Promise<{ state: string } | undefined> }, id: string) => (await log.get(id))?.state;

test("a decision closes the open points it names, on add and on edit", async () => {
  const { logs } = await openChain(newRepo());
  await logs.point.add(openPoint, "supervisor");
  await logs.point.add(openPoint, "supervisor");
  await logs.point.add({ ...openPoint, state: "closed" }, "supervisor");

  const decision = await logs.decision.add({ title: "d", text: "", closes_points: ["point-1", "point-3"] }, "user");
  expect([await stateOf(logs.point, "point-1"), await stateOf(logs.point, "point-2"), await stateOf(logs.point, "point-3")]).toEqual(["closed", "open", "closed"]);
  expect((await logs.point.get("point-1"))?.by).toBe("user");

  await logs.decision.edit(decision.id, { closes_points: ["point-2"] }, "user", decision.seq);
  expect(await stateOf(logs.point, "point-2")).toBe("closed");
});

test("a decision naming an unknown point is refused and writes nothing", async () => {
  const { logs } = await openChain(newRepo());
  await logs.point.add(openPoint, "supervisor");

  const adding = logs.decision.add({ title: "d", text: "", closes_points: ["point-1", "point-9"] }, "user");
  await expect(adding).rejects.toBeInstanceOf(FactoryError);
  await expect(adding).rejects.toMatchObject({ code: "invalid" });
  expect(await logs.decision.state()).toEqual([]);
  expect(await stateOf(logs.point, "point-1")).toBe("open");
});
