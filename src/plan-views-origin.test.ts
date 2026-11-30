import { afterEach, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startedPlans } from "./plan-views.ts";

const saved = process.env.MEMORY_STORE_ROOT;
afterEach(() => {
  if (saved === undefined) delete process.env.MEMORY_STORE_ROOT;
  else process.env.MEMORY_STORE_ROOT = saved;
});

test("a plan belongs to the session that started it, before it has a wave or a planner turn", async () => {
  const root = await mkdtemp(join(tmpdir(), "plans-"));
  process.env.MEMORY_STORE_ROOT = root;
  const plan = async (store: string, text: string) => {
    await mkdir(join(root, store, "run"), { recursive: true });
    await writeFile(join(root, store, "run", "plan.md"), text);
  };
  await plan("repo/mine", "repository: /r\norigin: s1\n");
  await plan("repo/other", "repository: /r\norigin: s2\n");
  await plan("repo/old", "repository: /r\n");
  expect(await startedPlans("s1")).toEqual(["repo/mine"]);
  await rm(root, { recursive: true });
});
