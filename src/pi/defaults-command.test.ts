import { expect, test } from "bun:test";
import { callAction } from "../core.ts";
import { commitSettings, makeRepo, useCoreFixture } from "../task/core-test-kit.ts";
import { defaultsCommand } from "./defaults-command.ts";

useCoreFixture();

test("shows each tier and role with whether the committed settings or the factory default set it", async () => {
  const repo = makeRepo();
  await callAction("repos.add", { repo });
  commitSettings(repo, { models: { big: "a/b" }, roles: { reviewer: "huge" } });
  const shown: string[] = [];
  await defaultsCommand({ cwd: repo, ui: { notify: (message: string) => shown.push(message) } } as never);
  const lines = shown.join("\n").split("\n");
  expect(lines).toContain("big: a/b (repository)");
  expect(lines).toContain("reviewer: huge (repository)");
  expect(lines.find((line) => line.startsWith("small:"))).toEndWith("(factory default)");
});
