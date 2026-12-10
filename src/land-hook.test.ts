import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { until } from "./core-test-kit.ts";
import { endedLandHooksOf, landHookEnv, landHooksDir, startLandHook, type LandHook } from "./land-hook.ts";

const landing = { repo: "/repos/app", branch: "main", commit: "abc123", origin: "session-1", commands: [["deploy.sh"]] };
const landingEnv = { FACTORY_REPO: "/repos/app", FACTORY_BRANCH: "main", FACTORY_COMMIT: "abc123" };

describe("landHookEnv", () => {
  test.each([
    ["a plan's landing names its plan store", "app/release", { ...landingEnv, FACTORY_PLAN: "app/release" }],
    ["a task's merge sets no FACTORY_PLAN", null, landingEnv],
  ])("%s", (_case, plan, env) => {
    expect(landHookEnv({ ...landing, plan })).toEqual(env);
  });
});

describe("startLandHook", () => {
  test("a second start of the same (repo, branch, commit) declares and runs nothing more", async () => {
    const repo = realpathSync(mkdtempSync(join(tmpdir(), "factory-land-hook-test-")));
    const ranLog = join(repo, "ran.log");
    const origin = `session-${crypto.randomUUID()}`;
    const hook: LandHook = { repo, branch: "main", commit: "f".repeat(40), plan: null, origin, commands: [["sh", "-c", `echo ran >> ${ranLog}`]] };
    await Promise.all([startLandHook(hook, process.env), startLandHook(hook, process.env)]);
    await until(async () => (await endedLandHooksOf(origin)).length > 0);
    await startLandHook(hook, process.env);

    const declarationsOfRepo = readdirSync(landHooksDir())
      .filter((name) => name.endsWith(".json"))
      .filter((name) => (JSON.parse(readFileSync(join(landHooksDir(), name), "utf8")) as LandHook).repo === repo);
    expect(declarationsOfRepo).toHaveLength(1);
    expect(readFileSync(ranLog, "utf8")).toBe("ran\n");
  });
});
