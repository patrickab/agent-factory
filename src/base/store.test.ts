/** `store.ts` against the memory-store library under the case's own root. */
import { beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { caseDir, useCoreFixture } from "../task/core-test-kit.ts";
import { apply, create, facts, ls, read } from "./store.ts";
import { FactoryError } from "./util.ts";

useCoreFixture();

const STORE = "s";

beforeEach(async () => {
  process.env.MEMORY_STORE_ROOT = join(caseDir, "stores");
  await create(STORE, ["a", "empty"]);
  await apply(STORE, [
    { op: "add", path: "a/x", description: "X", text: "old" },
    { op: "add", path: "a/x", text: "new" },
    { op: "write_doc", path: "a/d.md", text: "the doc" },
  ]);
});

test("apply stores the valid op and throws failed naming the failed one", async () => {
  const failure = await apply(STORE, [{ op: "add", path: "a/x", text: "added" }, { op: "add", path: "nope/y", description: "Y", text: "t" }]).catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(FactoryError);
  expect((failure as FactoryError).code).toBe("failed");
  const message = (failure as FactoryError).message;
  expect(message).toContain("nope/y");
  expect((await facts(STORE, "a/x")).map((fact) => fact.text)).toEqual(["added", "new", "old"]);
});

test("read gives fact lines, ids only when asked, null for a missing path and the document text", async () => {
  const ids = (await facts(STORE, "a/x")).map((fact) => fact.id);
  expect(await read(STORE, ["a/x", "a/missing", "a/d.md"])).toEqual(["- new\n- old", null, "the doc"]);
  expect(await read(STORE, ["a/x"], true)).toEqual([`- [${ids[0]}] new\n- [${ids[1]}] old`]);
});

test("facts are newest first, none for a missing store", async () => {
  expect((await facts(STORE, "a/x")).map((fact) => fact.text)).toEqual(["new", "old"]);
  expect(await facts("missing", "a/x")).toEqual([]);
});

test("ls lists dirs, memories then documents and nested stores; null only for what does not exist", async () => {
  await create(`${STORE}/nested`, []);
  const cases: [string | undefined, { dirs: string[]; facts: string[]; stores: string[] }][] = [
    [undefined, { dirs: ["a", "empty"], facts: [], stores: [`${STORE}/nested`] }],
    ["a", { dirs: [], facts: ["a/x", "a/d.md"], stores: [] }],
    ["empty", { dirs: [], facts: [], stores: [] }],
  ];
  for (const [dir, expected] of cases) expect(await ls(STORE, dir)).toMatchObject(expected);
  expect(await ls("missing")).toBeNull();
});
