/**
 * The core's own part (`core.ts`): `callAction`'s errors, over the fixture of `core-test-kit.ts`.
 * The areas' tests: `actions-tasks.test.ts`, `actions-waves.test.ts`.
 */
import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBrainstorm } from "./plan/brainstorm.ts";
import { callAction } from "./core.ts";
import { caseDir, expectError, failure, fakeRecord, ID_1, ID_2, makeRepo, useCoreFixture } from "./task/core-test-kit.ts";
import { writeTask } from "./task/tasks.ts";

useCoreFixture();

describe("callAction", () => {
  test("invalid: an unknown action, a missing or mistyped param, an ambiguous id", async () => {
    await expectError(callAction("tasks.fly", {}), "invalid");
    await expectError(callAction("tasks.get", {}), "invalid");
    await expectError(callAction("tasks.timeline", { id: "x", since: "1" }), "invalid");
    await writeTask(fakeRecord(ID_1, "/r"));
    await writeTask(fakeRecord(ID_2, "/r"));
    await expectError(callAction("tasks.get", { id: "abc" }), "invalid");
  });

  test("invalid names the offending param: an unknown key, a missing required one, a wrong type; null counts as absent", async () => {
    const cases = [
      { name: "tasks.get", params: { id: "x", bogus: 1 }, field: "bogus" },
      { name: "tasks.get", params: {}, field: "id" },
      { name: "tasks.get", params: { id: null }, field: "id" },
      { name: "tasks.timeline", params: { id: "x", since: "1" }, field: "since" },
      { name: "waves.add", params: { id: "x", tasks: [{ key: "k" }] }, field: "tasks.0.title" },
    ];
    for (const { name, params, field } of cases) {
      const error = await failure(callAction(name, params));
      expect(error.code).toBe("invalid");
      expect(error.message).toContain(field);
    }
    expect(await callAction("tasks.list", { repo: null, tag: null })).toEqual({ tasks: [] });
  });

  test("not_found: an unknown id, a path outside git", async () => {
    await expectError(callAction("tasks.get", { id: "zz" }), "not_found");
    await expectError(callAction("branches.list", {}, { cwd: caseDir }), "not_found");
  });

  test("failed: a stored settings file that does not parse", async () => {
    const repo = makeRepo();
    await callAction("repos.add", { repo });
    writeFileSync(join(caseDir, "agent", "factory", "repos", `${encodeURIComponent(repo)}.yaml`), "merge: [\n");
    await expectError(callAction("settings.get", { repo }), "failed");
  });

  test("a Log's MemoryStoreError becomes a FactoryError with its code and message", async () => {
    const repo = makeRepo();
    await openBrainstorm(repo);
    const cases = [
      { params: { record: "idea", op: "edit", id: "idea-9", based_on_seq: 0, data: { title: "k" } }, code: "not_found", message: "no item idea-9" },
      { params: { record: "plan", op: "add", data: {} }, code: "invalid", message: "field approved" },
    ] as const;
    for (const { params, code, message } of cases) {
      const error = await failure(callAction("brainstorm.call", { repo, ...params }, { origin: "view-session" }));
      expect(error.code).toBe(code);
      expect(error.message).toContain(message);
    }
  });
});
