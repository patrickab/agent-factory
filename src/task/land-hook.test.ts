import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseFactoryYaml } from "../base/config.ts";
import { until } from "./core-test-kit.ts";
import { endedLandHooksOf, landHookEnv, landHooksDir, pushLanded, renderLanded, startLandHook, type LandHook } from "./land-hook.ts";

const landing = { repo: "/repos/app", branch: "main", commit: "abc123", origin: "session-1", commands: [["deploy.sh"]], pushError: null };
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
    const hook: LandHook = { repo, branch: "main", commit: "f".repeat(40), plan: null, origin, commands: [["sh", "-c", `echo ran >> ${ranLog}`]], pushError: null };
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

describe("pushLanded", () => {
  type Remote = "tracked" | "untracked" | "refusing";
  const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

  /** A repo whose `main` landed one commit beyond its bare remote's `main`. */
  function landedRepo(remoteKind: Remote): { repo: string; remote: string; pushedBefore: string; commit: string } {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "factory-push-test-")));
    const repo = join(root, "repo");
    const remote = join(root, "remote.git");
    run(root, "init", "--quiet", "--bare", "-b", "main", remote);
    if (remoteKind === "refusing") writeFileSync(join(remote, "hooks", "pre-receive"), "#!/bin/sh\necho 'protected branch' >&2\nexit 1\n", { mode: 0o755 });
    run(root, "init", "--quiet", "-b", "main", repo);
    const commit = (message: string) => run(repo, "-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "--quiet", "--allow-empty", "-m", message);
    commit("init");
    run(repo, "remote", "add", "origin", remote);
    const pushedBefore = run(repo, "rev-parse", "main");
    // The hook refuses every push, so the refusing remote gets its first commit by hand.
    run(remote, "fetch", "--quiet", repo, "main:main");
    run(repo, "fetch", "--quiet", "origin");
    if (remoteKind !== "untracked") run(repo, "branch", "--quiet", "--set-upstream-to=origin/main", "main");
    commit("landed");
    return { repo, remote, pushedBefore, commit: run(repo, "rev-parse", "main") };
  }

  test.each([
    ["pushes the landed target to its upstream", "tracked", "push: true", "landed", false],
    ["skips a target that tracks no upstream", "untracked", "push: true", "before", false],
    ["reports a refused push and still runs after_land", "refusing", "push: true", "before", true],
    ["pushes nothing with push: false", "tracked", "push: false", "before", false],
  ] as const)("%s", async (_case, remoteKind, pushKey, remoteHolds, isPushRefused) => {
    const { repo, remote, pushedBefore, commit } = landedRepo(remoteKind);
    const ranLog = join(repo, "..", "ran.log");
    const config = parseFactoryYaml(`${pushKey}\nhooks:\n  after_land:\n    - [sh, -c, 'echo ran >> ${ranLog}']\n`);
    const origin = `session-${crypto.randomUUID()}`;

    const push = await pushLanded(repo, "main", commit, config);
    await startLandHook({ repo, branch: "main", commit, plan: null, origin, commands: config.hooks.after_land, pushError: push?.error ?? null }, process.env);
    await until(async () => (await endedLandHooksOf(origin)).length > 0);

    const [ended] = await endedLandHooksOf(origin);
    expect(run(remote, "rev-parse", "main")).toBe(remoteHolds === "landed" ? commit : pushedBefore);
    expect(push === null).toBe(!config.push);
    expect(ended.pushError !== null).toBe(isPushRefused);
    expect(readFileSync(ranLog, "utf8")).toBe("ran\n");
  });
});

describe("renderLanded", () => {
  const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const commitAll = (repo: string, message: string) => run(repo, "-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "--quiet", "--allow-empty", "-m", message);
  const renderOn = parseFactoryYaml("render_map: true\n");

  /** A repo whose `main` just landed a commit with one source file; its map store is its own (unique name). */
  function landedRepo(): { repo: string; commit: string } {
    const repo = join(realpathSync(mkdtempSync(join(tmpdir(), "factory-render-test-"))), `repo-${crypto.randomUUID()}`);
    run(tmpdir(), "init", "--quiet", "-b", "main", repo);
    writeFileSync(join(repo, "app.ts"), "export const app = 1;\n");
    run(repo, "add", "app.ts");
    commitAll(repo, "landed");
    return { repo, commit: run(repo, "rev-parse", "main") };
  }

  test("a render that differs lands one commit of only the rendered paths on the landed commit", async () => {
    const { repo, commit } = landedRepo();

    const render = await renderLanded(repo, "main", commit, renderOn);

    expect(render).toEqual({ tip: run(repo, "rev-parse", "main"), error: null });
    expect(run(repo, "rev-parse", "main^")).toBe(commit);
    expect(run(repo, "log", "-1", "--format=%s", "main")).toBe("docs(map): render the module map");
    const changed = run(repo, "diff", "--name-only", commit, "main").split("\n");
    expect(changed).toContain(".docs/module-map.md");
    expect(changed.every((path) => path === ".docs/module-map.md" || path.startsWith(".docs/map/"))).toBe(true);
  });

  test.each([
    ["an unchanged render", "render_map: true\n", true],
    ["render_map: false", "render_map: false\n", false],
  ])("%s moves nothing", async (_case, yaml, isRenderedBefore) => {
    const landed = landedRepo();
    const commit = isRenderedBefore ? (await renderLanded(landed.repo, "main", landed.commit, renderOn)).tip : landed.commit;

    const render = await renderLanded(landed.repo, "main", commit, parseFactoryYaml(yaml));

    expect(render).toEqual({ tip: commit, error: null });
    expect(run(landed.repo, "rev-parse", "main")).toBe(commit);
  });

  test.each([
    ["the render fails", "missing commit"],
    ["the target moved meanwhile", "moved target"],
  ] as const)("%s: the target stays and the failure is answered", async (_case, failure) => {
    const { repo, commit } = landedRepo();
    const renderedCommit = failure === "missing commit" ? "f".repeat(40) : commit;
    if (failure === "moved target") commitAll(repo, "landed meanwhile");
    const tip = run(repo, "rev-parse", "main");

    const render = await renderLanded(repo, "main", renderedCommit, renderOn);

    expect(render.tip).toBe(renderedCommit);
    expect(render.error).not.toBeNull();
    expect(run(repo, "rev-parse", "main")).toBe(tip);
  });
});
