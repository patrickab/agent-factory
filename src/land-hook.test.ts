import { describe, expect, test } from "bun:test";
import { landHookEnv } from "./land-hook.ts";

describe("landHookEnv", () => {
  test("names the repository, the target branch, the landed commit and the plan store", () => {
    const hook = { repo: "/repos/app", branch: "main", commit: "abc123", plan: "app/release", origin: "session-1", commands: [["deploy.sh"]] };
    expect(landHookEnv(hook)).toEqual({ FACTORY_REPO: "/repos/app", FACTORY_BRANCH: "main", FACTORY_COMMIT: "abc123", FACTORY_PLAN: "app/release" });
  });
});
