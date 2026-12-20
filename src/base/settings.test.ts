import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ModelRole, StoredSettings, TaskRole, Tier } from "../answers.ts";
import { agentConfig, checkSettings, factoryExtensions, loadDefaults, loadSettings, resolveSettings, roleModel, saveSettings, taskCoderTier } from "./settings.ts";
import { FactoryError } from "./util.ts";
import { restoreEnv } from "../task/core-test-kit.ts";

const REPO = "/home/someone/git/project";
let agentDir: string;
const savedEnv = { ...process.env };

beforeEach(async () => {
  agentDir = await mkdtemp(join(tmpdir(), "factory-settings-"));
  process.env.PI_CODING_AGENT_DIR = agentDir;
});

afterEach(async () => {
  restoreEnv(savedEnv);
  await rm(agentDir, { recursive: true, force: true });
});

const settingsPath = () => join(agentDir, "factory", "repos", `${encodeURIComponent(REPO)}.yaml`);

test("an invalid settings file throws naming the file and the key", async () => {
  const invalid: [string, string][] = [
    ["merge: [\n", ""],
    ["- 1\n", ""],
    ["maxRounds: 21\n", "maxRounds"],
    ["maxRounds: 1.5\n", "maxRounds"],
    ["models:\n  big: sonnet\n", "models.big"],
    ["preview: 1\n", "preview"],
    ["fixMinors: yes\n", "fixMinors"],
  ];
  await mkdir(dirname(settingsPath()), { recursive: true });
  for (const [text, key] of invalid) {
    await writeFile(settingsPath(), text);
    const error = (await loadSettings(REPO).then(() => undefined, (caught: unknown) => caught)) as Error;
    expect(error.message).toContain(settingsPath());
    expect(error.message).toContain(key);
  }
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
  expect(() => checkSettings({ roles: { coder: ["mini"] } }, "repo")).toThrow(FactoryError);
  expect(() => checkSettings({ roles: { scout: "mini" } }, "repo")).toThrow(FactoryError);
});

test("two concurrent saves leave one valid file; repos differing only in / and - have their own", async () => {
  const first: StoredSettings = { fixMinors: false, maxRounds: 3 };
  const second: StoredSettings = { maxRounds: 7 };
  await Promise.all([saveSettings(REPO, first), saveSettings(REPO, second)]);
  expect([first, second]).toContainEqual(await loadSettings(REPO));
  expect(await readdir(dirname(settingsPath()))).toEqual([`${encodeURIComponent(REPO)}.yaml`]);
  await saveSettings("/a/b-c", { fixMinors: false });
  expect(await loadSettings("/a-b/c")).toEqual({});
  expect(await loadSettings("/a/b-c")).toEqual({ fixMinors: false });
});

test("a stored file with the removed keys merge, review and squash loads, those keys dropped, the others kept", async () => {
  await mkdir(dirname(settingsPath()), { recursive: true });
  await writeFile(settingsPath(), "merge: review\nreview: true\nmaxRounds: 4\nsquash: true\n");
  expect(await loadSettings(REPO)).toEqual({ maxRounds: 4 });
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
