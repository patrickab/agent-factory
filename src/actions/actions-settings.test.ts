/** The settings namespace's actions (`actions-settings.ts`), over the fixture of `core-test-kit.ts`. */
import { describe, expect, test } from "bun:test";
import { callAction } from "../core.ts";
import { expectError, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";
import { MAX_ROUNDS_LIMIT } from "../base/settings.ts";
import { listTasks } from "../task/tasks.ts";

useCoreFixture();

describe("models", () => {
  test("a model not on the list: settings.set and tasks.start (stored or override) are refused", async () => {
    const repo = makeRepo();
    await expectError(callAction("settings.set", { repo, settings: { models: { big: "a/b", huge: "z/z" } } }), "refused");
    await expectError(callAction("tasks.start", { title: "feat: t", request: "r", overrides: { models: { big: "q/q" } } }, { cwd: repo }), "refused");
    await callAction("settings.set", { repo, settings: { models: { big: "c/d" } } });
    await callAction("models.set", { models: ["a/b"] });
    await expectError(callAction("tasks.start", { title: "feat: t", request: "r" }, { cwd: repo }), "refused");
    expect(await listTasks()).toEqual([]);
  });
});

describe("settings", () => {
  test("settings.set stores over the defaults, settings.get reads it back; an invalid value changes nothing", async () => {
    const repo = makeRepo();
    const set = (await callAction("settings.set", { repo, settings: { fixMinors: false, preview: true } })) as { resolved: object };
    expect(set.resolved).toMatchObject({ fixMinors: false, preview: true });
    await expectError(callAction("settings.set", { repo, settings: { preview: "yes" } }), "invalid");
    expect(await callAction("settings.get", { repo })).toMatchObject({ stored: { fixMinors: false, preview: true }, resolved: set.resolved });
  });

  test("settings.set refuses an unknown settings key and a maxRounds out of bounds, storing nothing", async () => {
    const repo = makeRepo();
    await callAction("repos.add", { repo });
    for (const settings of [{ maxRounds: 3, colour: "red" }, { maxRounds: 0 }, { maxRounds: MAX_ROUNDS_LIMIT + 1 }]) {
      await expectError(callAction("settings.set", { repo, settings }), "invalid");
    }
    expect((await callAction("settings.get", { repo })).stored).toEqual({});
  });
});
