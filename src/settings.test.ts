import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkSettings, loadDefaults, loadSettings, resolveSettings, roleModel, saveSettings, taskCoderTier, type ModelRole, type StoredSettings, type Tier } from "./settings.ts";
import type { TaskRole } from "./task-shape.ts";
import { FactoryError } from "./util.ts";
import { restoreEnv } from "./core-test-kit.ts";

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
    ["merge: later\n", "merge"],
    ["maxRounds: 21\n", "maxRounds"],
    ["maxRounds: 1.5\n", "maxRounds"],
    ["review: yes please\n", "review"],
    ["models:\n  big: sonnet\n", "models.big"],
    ["preview: 1\n", "preview"],
    ["squash: yes\n", "squash"],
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
  const first: StoredSettings = { merge: "review", maxRounds: 3 };
  const second: StoredSettings = { merge: "auto", maxRounds: 7, review: true };
  await Promise.all([saveSettings(REPO, first), saveSettings(REPO, second)]);
  expect([first, second]).toContainEqual(await loadSettings(REPO));
  expect(await readdir(dirname(settingsPath()))).toEqual([`${encodeURIComponent(REPO)}.yaml`]);
  await saveSettings("/a/b-c", { merge: "review" });
  expect(await loadSettings("/a-b/c")).toEqual({});
  expect(await loadSettings("/a/b-c")).toEqual({ merge: "review" });
});

test("checkSettings reads a stored roles.advisor as the orchestrator's, a set orchestrator wins", () => {
  const cases = [
    { stored: { roles: { advisor: "big" } }, orchestrator: "big" },
    { stored: { roles: { advisor: "big", orchestrator: "small" } }, orchestrator: "small" },
  ];
  for (const { stored, orchestrator } of cases) {
    const checked = checkSettings(stored, "repo");
    expect(checked).toEqual({ roles: { orchestrator } } as StoredSettings);
    expect(checked.roles).not.toHaveProperty("advisor");
  }
});
