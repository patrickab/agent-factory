import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ModelRole, StoredSettings, TaskRole, Tier } from "../answers.ts";
import { agentConfig, checkSettings, committedSettings, factoryExtensions, loadDefaults, registeredRepos, registerRepo, resolveSettings, roleModel, taskCoderTier } from "./settings.ts";
import { FactoryError } from "./util.ts";
import { commitSettings, git, GIT_ENV, restoreEnv } from "../task/core-test-kit.ts";

let agentDir: string;
const savedEnv = { ...process.env };

beforeEach(async () => {
  agentDir = await mkdtemp(join(tmpdir(), "factory-settings-"));
  Object.assign(process.env, GIT_ENV, { PI_CODING_AGENT_DIR: agentDir });
});

afterEach(async () => {
  restoreEnv(savedEnv);
  await rm(agentDir, { recursive: true, force: true });
});

/** A repo in the test's dir with one commit on `branch`, checked out. */
async function makeRepo(branch = "main"): Promise<string> {
  const repo = join(agentDir, "repo");
  await mkdir(repo);
  git(repo, "init", "--quiet", "-b", branch);
  await writeFile(join(repo, "factory.yaml"), "gates: []\n");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "init");
  return repo;
}

test("a settings change on another branch or in the working tree does not count; merged into the default branch it does", async () => {
  const repo = await makeRepo();
  commitSettings(repo, { maxRounds: 3 });
  git(repo, "checkout", "--quiet", "-b", "feature");
  await writeFile(join(repo, "factory.yaml"), "settings:\n  maxRounds: 5\n");
  git(repo, "commit", "--quiet", "-am", "feature settings");
  git(repo, "checkout", "--quiet", "main");
  await writeFile(join(repo, "factory.yaml"), "settings:\n  maxRounds: 7\n");

  expect(await committedSettings(repo)).toEqual({ stored: { maxRounds: 3 }, source: { path: "factory.yaml", branch: "main", commit: git(repo, "rev-parse", "main") } });
  git(repo, "checkout", "--quiet", "factory.yaml");
  git(repo, "merge", "--quiet", "feature");
  expect((await committedSettings(repo)).stored).toEqual({ maxRounds: 5 });
});

test("the default branch is the one origin/HEAD names, else main, else master; none or no factory.yaml: every value its default", async () => {
  const repo = await makeRepo("dev");
  await writeFile(join(repo, "factory.yaml"), "settings:\n  maxRounds: 4\n");
  git(repo, "commit", "--quiet", "-am", "settings");
  expect(await committedSettings(repo)).toEqual({ stored: {}, source: null });

  git(repo, "update-ref", "refs/remotes/origin/dev", "HEAD");
  git(repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/dev");
  git(repo, "branch", "--quiet", "-m", "dev", "work");
  expect(await committedSettings(repo)).toMatchObject({ stored: { maxRounds: 4 }, source: { branch: "dev" } });

  git(repo, "symbolic-ref", "--delete", "refs/remotes/origin/HEAD");
  git(repo, "checkout", "--quiet", "-b", "master");
  expect(await committedSettings(repo)).toMatchObject({ stored: { maxRounds: 4 }, source: { branch: "master" } });

  git(repo, "rm", "--quiet", "factory.yaml");
  git(repo, "commit", "--quiet", "-m", "no config");
  expect(await committedSettings(repo)).toEqual({ stored: {}, source: null });
});

test("a committed settings section with an unknown key or a value outside its schema is invalid, naming the key", async () => {
  const repo = await makeRepo();
  const invalid: [string, string][] = [
    ["colour: red", "colour"],
    ["maxRounds: 21", "maxRounds"],
    ["maxRounds: 1.5", "maxRounds"],
    ["models:\n    big: sonnet", "models.big"],
    ["preview: 1", "preview"],
    ["fixMinors: yes", "fixMinors"],
  ];
  for (const [section, key] of invalid) {
    await writeFile(join(repo, "factory.yaml"), `settings:\n  ${section}\n`);
    git(repo, "commit", "--quiet", "-am", key);
    const error = await committedSettings(repo).then(() => undefined, (caught: unknown) => caught);
    expect(error).toBeInstanceOf(FactoryError);
    expect((error as FactoryError).code).toBe("invalid");
    expect((error as FactoryError).message).toContain(key);
  }
});

test("a committed factory.yaml with an unknown top-level key is invalid even when its settings are fine", async () => {
  const repo = await makeRepo();
  await writeFile(join(repo, "factory.yaml"), "gatez: []\nsettings:\n  maxRounds: 3\n");
  git(repo, "commit", "--quiet", "-am", "misspelt key");
  const error = await committedSettings(repo).then(() => undefined, (caught: unknown) => caught);
  expect((error as FactoryError).code).toBe("invalid");
  expect((error as FactoryError).message).toContain("gatez");
});

test("roleModel: defaults < stored < overrides per name; a coder's tier must be one of its tiers, absent the last", () => {
  const stored: StoredSettings = { models: { small: "s/small", big: "s/big" }, roles: { coder: ["small", "big", "huge"], scout: "big" } };
  const overrides: StoredSettings = { models: { big: "o/big" }, roles: { reviewer: "huge" } };
  const resolved = resolveSettings([stored, overrides]);
  const { huge } = loadDefaults().models;
  const cases: [ModelRole, Tier | undefined, string][] = [
    ["coder", undefined, huge],
    ["coder", "small", "s/small"],
    ["coder", "big", "o/big"],
    ["reviewer", undefined, huge],
    ["scout", undefined, "o/big"],
    ["orchestrator", undefined, huge],
  ];
  for (const [role, tier, model] of cases) expect(roleModel(resolved, role, tier)).toBe(model);
  expect(() => roleModel(resolveSettings([{ roles: { coder: ["big"] } }]), "coder", "small")).toThrow(FactoryError);
});

test("taskCoderTier: a tasks.start tier is one of its role's tiers, roles.coder aside; mini is no role's tier", () => {
  const resolved = resolveSettings([{ models: { mini: "s/mini", small: "s/small", big: "s/big", huge: "s/huge" }, roles: { coder: ["small", "big"] } }]);
  const cases: [TaskRole, Tier, string | null][] = [
    ["coder", "mini", "s/mini"],
    ["coder", "big", "s/big"],
    ["coder", "huge", null],
    ["documenter", "mini", "s/mini"],
    ["documenter", "big", "s/big"],
    ["documenter", "huge", null],
  ];
  for (const [role, tier, model] of cases) {
    if (model === null) expect(() => taskCoderTier(resolved, role, tier)).toThrow("mini, small, big");
    else expect(resolved.models[taskCoderTier(resolved, role, tier)]).toBe(model);
  }
  expect(resolved.models[taskCoderTier(resolved, "documenter")]).toBe("s/big");
  expect(() => checkSettings({ roles: { coder: ["mini"] } })).toThrow(FactoryError);
  expect(() => checkSettings({ roles: { scout: "mini" } })).toThrow(FactoryError);
});

test("repositories differing only in / and - are registered apart", async () => {
  await Promise.all([registerRepo("/a/b-c"), registerRepo("/a-b/c"), registerRepo("/a/b-c")]);
  expect(await registeredRepos()).toEqual(["/a-b/c", "/a/b-c"]);
});

const agentsPath = () => join(agentDir, "factory", "agents.yaml");

async function writeAgentsFile(text: string): Promise<void> {
  await mkdir(dirname(agentsPath()), { recursive: true });
  await writeFile(agentsPath(), text);
}

test("the shipped defaults.yaml names no extension, tool or fragment file", () => {
  expect(agentConfig()).toEqual({ extensions: [], readingTools: [], hiddenTools: [], prompts: {}, fastPrompts: {} });
  expect(factoryExtensions()).toHaveLength(1);
});

test("a key of the machine file replaces the shipped value whole; the others stay", async () => {
  await writeAgentsFile("readingTools: [symbol_search]\nprompts:\n  coder: [/rules/core.md, ~/rules/quality.md]\n");
  expect(agentConfig()).toEqual({
    extensions: [],
    readingTools: ["symbol_search"],
    hiddenTools: [],
    prompts: { coder: ["/rules/core.md", join(homedir(), "rules", "quality.md")] },
    fastPrompts: {},
  });
});

test("engine.agents defaults to false and is read when set", async () => {
  for (const [line, agents] of [["", false], ["  agents: true\n", true]] as const) {
    await writeAgentsFile(`engine:\n  url: http://t3\n  token: secret\n${line}`);
    expect(agentConfig().engine).toEqual({ url: "http://t3", token: "secret", agents });
  }
});

test("an unknown key or a relative path in the machine file fails naming the file and the key", async () => {
  const invalid: [string, string][] = [
    ["readTools: [read]\n", "readTools"],
    ["extensions: [lens/index.ts]\n", "extensions"],
    ["fastPrompts:\n  coder: [rules/core.md]\n", "fastPrompts.coder"],
    ["hiddenTools: read\n", "hiddenTools"],
    ["engine:\n  url: http://t3\n  token: secret\n  agents: yes please\n", "engine.agents"],
  ];
  for (const [text, key] of invalid) {
    await writeAgentsFile(text);
    expect(() => agentConfig()).toThrow(agentsPath());
    expect(() => agentConfig()).toThrow(key);
  }
});

test("a configured extension that is not installed or does not exist makes factoryExtensions throw naming it", async () => {
  const installed = join(agentDir, "npm", "node_modules", "installed-extension");
  await mkdir(installed, { recursive: true });
  await writeAgentsFile(`extensions: ["npm:installed-extension", "builtin:codemode", ${JSON.stringify(installed)}]\n`);
  expect(factoryExtensions().slice(1)).toEqual([installed, "builtin:codemode", installed]);
  for (const missing of ["npm:missing-extension", join(agentDir, "missing.ts")]) {
    await writeAgentsFile(`extensions: [${JSON.stringify(missing)}]\n`);
    expect(() => factoryExtensions()).toThrow(missing);
  }
});
