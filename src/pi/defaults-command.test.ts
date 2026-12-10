import { expect, test } from "bun:test";
import { callAction } from "../core.ts";
import { makeRepo, useCoreFixture } from "../task/core-test-kit.ts";
import { defaultsCommand } from "./defaults-command.ts";

useCoreFixture();

/** A session that answers each `select` with the option starting with the next answer. */
function picking(cwd: string, answers: string[]) {
  const ui = {
    notify: (message: string) => {
      throw new Error(message);
    },
    select: async (_title: string, options: string[]) => {
      const answer = answers.shift() as string;
      return options.find((option) => option.startsWith(answer));
    },
  };
  return { cwd, ui } as never;
}

test("a pick is stored with the other settings kept; factory default removes it", async () => {
  const repo = makeRepo();
  await callAction("models.set", { models: ["a/b"] });
  await callAction("settings.set", { repo, settings: { maxRounds: 3 } });
  await defaultsCommand(picking(repo, ["big:", "a/b"]));
  await defaultsCommand(picking(repo, ["reviewer", "huge"]));
  const stored = async () => ((await callAction("settings.get", { repo })) as { stored: unknown }).stored;
  expect(await stored()).toEqual({ maxRounds: 3, models: { big: "a/b" }, roles: { reviewer: "huge" } });
  await defaultsCommand(picking(repo, ["big:", "factory default"]));
  expect(await stored()).toEqual({ maxRounds: 3, models: {}, roles: { reviewer: "huge" } });
});
