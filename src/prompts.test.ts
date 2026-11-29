import { expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentPrompt } from "./prompts.ts";

// A child starts without Pi's context files: the repository's rules reach it only through this prompt.
test("a role's prompt carries the rules of the repository it starts in", async () => {
  const withRules = await mkdtemp(join(tmpdir(), "factory-prompts-"));
  const withoutRules = await mkdtemp(join(tmpdir(), "factory-prompts-"));
  await writeFile(join(withRules, "AGENTS.md"), "Run one test with `env bun test <file>`\n");

  expect(agentPrompt("coder", withRules)).toEndWith("Run one test with `env bun test <file>`");
  expect(agentPrompt("coder", withoutRules)).not.toContain("repository's rules");
});
