/**
 * Per-repository task settings, so a task can start without a caller supplying them.
 * - `SETTINGS` is the one table of the settings: pi-schema schema, default and the scopes it may be given in (`repo`
 *   committed, `task` and `wave` overrides). `preview` is kept for clients and never acted on
 * - A repo's stored settings are the `settings` section of its `factory.yaml` committed at its default branch's tip
 *   (`committedSettings`), read through harness-bridge's default-branch rule (the one its place resolver uses): the
 *   working tree and other branches never count. `config.ts` checks the same section with `checkSettings`
 * - One empty file per repository under `<factoryHome>/repos`, named after its URI-encoded path, is its registration
 *   (`registeredRepos`); its content is never read
 * - `models` and `roles` resolve over `defaults.yaml`, merged per name; `roleModel` alone picks a role's model
 * - `agentConfig`: the agent configuration (extensions, reading and hidden tools, prompt fragments, the machine's t3
 *   engine, the harness per tier of its threads), the `agents` key
 *   of `defaults.yaml` with each key `<factoryHome>/agents.yaml` sets replaced whole; read on every call, so a test's
 *   agent dir and a changed file reach the next launch. A wrong key fails naming the file and the key
 * - `factoryExtensions` resolves and checks the configured extensions: a missing one fails the launch, never pi's install
 */
import { existsSync, readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { arr, bool, compile, int, obj, oneOf, opt, type Schema, str, type Validator } from "@earendil-works/pi-schema";
import { MODEL_ROLES, type ModelRole, type Roles, type SettingsSource, type StoredSettings, type TaskRole, type Tier, type TierModels, TIERS } from "../answers.ts";
import { defaultBranch, piAgentDir, readCommittedFile } from "harness-bridge";
import { parseFactoryConfig } from "./config.ts";
import { checked, errorText, FactoryError, ifMissing, isRecord, writeAtomic } from "./util.ts";

// DECISION GATE: Rounds limit: user settings `maxRounds` (default 2, at most MAX_ROUNDS_LIMIT)
export const MAX_ROUNDS_LIMIT = 20;
/** The tiers a role and a wave's task may run on: mini serves only supervisor scouts and `tasks.start` tasks. */
export const WAVE_TIERS: readonly Tier[] = ["small", "big", "huge"];
/** The tiers a `tasks.start` task may name, by its role. */
export const TASK_TIERS: Record<TaskRole, readonly Tier[]> = { coder: ["mini", "small", "big"], documenter: ["mini", "small", "big"] };

export type Scope = "repo" | "task" | "wave";
const MODEL = opt(str({ pattern: "^[^/\\s]+/\\S+$", description: "provider/model; absent: Pi's session model" }));
const TIER = oneOf(WAVE_TIERS);
const ALL: Scope[] = ["repo", "task", "wave"];

/** Every setting, once: its schema, its default (none: resolved elsewhere), the scopes that take it. */
export const SETTINGS: Record<string, { schema: Schema; default?: unknown; scopes: Scope[] }> = {
  maxRounds: { schema: int({ minimum: 1, maximum: MAX_ROUNDS_LIMIT }), default: 2, scopes: ALL },
  models: { schema: obj(Object.fromEntries(TIERS.map((tier) => [tier, MODEL]))), scopes: ALL },
  roles: {
    schema: obj(
      { coder: opt(arr(TIER)), reviewer: opt(TIER), orchestrator: opt(TIER), scout: opt(TIER), architect: opt(TIER) },
      { description: "The tier each role runs on; coder: the tiers a task's model may name, the last one its default" },
    ),
    scopes: ALL,
  },
  outputReportTokens: {
    schema: int({ minimum: 0, description: "Output tokens of a task's agent since its last file change or report before it is told once to report; 0: off" }),
    default: 25000,
    scopes: ["repo"],
  },
  outputStopTokens: {
    schema: int({ minimum: 0, description: "Output tokens of a task's agent in one round before it writes its handoff and the task rests blocked (output limit); 0: off" }),
    default: 100000,
    scopes: ["repo"],
  },
  preview: { schema: bool(), default: false, scopes: ["repo"] },
  fixMinors: {
    schema: bool({ description: "Once every wave of a plan ended, one wave with a small-model fix: task for the plan's open minor findings" }),
    default: true,
    scopes: ["repo"],
  },
  workspaceIdleDays: {
    schema: int({ minimum: 1, description: "Days without a workspaces.* call naming a workspace before the factory releases it" }),
    default: 7,
    scopes: ["repo"],
  },
};

export type ModelSettings = { models: TierModels; roles: Roles };
export type ResolvedSettings = Required<Omit<StoredSettings, keyof ModelSettings>> & ModelSettings;

function scopeKeys(scope: Scope): string[] {
  return Object.keys(SETTINGS).filter((key) => SETTINGS[key].scopes.includes(scope));
}

/** The settings `scope` takes, each optional, no other key: an action's param and the check of committed settings. */
export function settingsSchema(scope: Scope): Schema<StoredSettings> {
  return obj(Object.fromEntries(scopeKeys(scope).map((key) => [key, opt(SETTINGS[key].schema)]))) as Schema<StoredSettings>;
}

let repoValidator: Validator<StoredSettings> | undefined;

/** `raw` as repo settings, nothing being `{}`; an unknown key or a value outside its schema is `invalid`, named after `name`. */
export function checkSettings(raw: unknown, name = "settings"): StoredSettings {
  if (raw === null || raw === undefined) return {};
  repoValidator ??= compile(settingsSchema("repo"));
  return checked(repoValidator, raw, name);
}

export const DEFAULTS_PATH = join(import.meta.dirname, "..", "..", "defaults.yaml");

/** The factory's default tiers and roles: every tier and role named. */
export function loadDefaults(path = DEFAULTS_PATH): ModelSettings {
  try {
    const parsed: unknown = Bun.YAML.parse(readFileSync(path, "utf8"));
    const { models, roles } = checkSettings(isRecord(parsed) ? { models: parsed.models, roles: parsed.roles } : parsed);
    const missing = [...TIERS.filter((tier) => models?.[tier] === undefined).map((tier) => `models.${tier}`), ...MODEL_ROLES.filter((role) => roles?.[role] === undefined).map((role) => `roles.${role}`)];
    if (missing.length > 0) throw new Error(`${missing.join(", ")} missing`);
    return { models, roles } as ModelSettings;
  } catch (error) {
    throw new Error(`the factory's defaults ${path}: ${errorText(error)}`);
  }
}

let cachedDefaults: ModelSettings | undefined;

/**
 * - `extensions`: pi `-e` sources after the factory entry: "npm:<package>", "builtin:<name>" or a path
 * - `readingTools`: loaded tools every role with an `otherTools` list sees beside it
 * - `hiddenTools`: tools no role sees
 * - `prompts`, `fastPrompts`: per role the fragment files leading its (fast-lane) system prompt
 * - `engine`: the machine's t3 engine (`base/engine.ts`): tool server, supervisor threads, transcripts; `agents: true`
 *   also runs every agent as a thread, else agents run on Pi
 * - `harnesses`: tier -> harness id of the threads the factory starts (`threadHarness`); absent: pi-bare
 */
export interface AgentConfig {
  extensions: string[];
  readingTools: string[];
  hiddenTools: string[];
  prompts: Record<string, string[]>;
  fastPrompts: Record<string, string[]>;
  engine?: EngineConfig;
  harnesses?: Partial<Record<Tier, string>>;
}

export type EngineConfig = { url: string; token: string; agents: boolean };

const DEFAULT_THREAD_HARNESS = "pi-bare";

/** The keys the shipped defaults must set; `engine` is the machine's own. */
const SHIPPED_AGENT_KEYS: readonly (keyof AgentConfig)[] = ["extensions", "readingTools", "hiddenTools", "prompts", "fastPrompts"];
const AGENT_CONFIG_KEYS: readonly (keyof AgentConfig)[] = [...SHIPPED_AGENT_KEYS, "engine", "harnesses"];
// The entry goes first so its `before_agent_start` runs before another extension's edit-tool swap.
const FACTORY_ENTRY = join(import.meta.dirname, "..", "pi", "factory-agent.ts");

export function agentConfigPath(): string {
  return join(factoryHome(), "agents.yaml");
}

/** The shipped `agents` with each key the machine file sets replaced; `~/` expanded in every path. */
export function agentConfig(): AgentConfig {
  const shipped = readAgentKeys(DEFAULTS_PATH, (parsed) => (isRecord(parsed) ? parsed.agents : undefined), "agents.");
  const missing = SHIPPED_AGENT_KEYS.filter((key) => shipped[key] === undefined);
  if (missing.length > 0) throw new Error(`the factory's defaults ${DEFAULTS_PATH}: ${missing.map((key) => `agents.${key}`).join(", ")} missing`);
  const machine = existsSync(agentConfigPath()) ? readAgentKeys(agentConfigPath(), (parsed) => parsed, "") : {};
  return { ...(shipped as AgentConfig), ...machine };
}

/** The harness a thread of an agent on `tier` runs on: the configured one, else pi-bare. */
export function threadHarness(tier: Tier): string {
  return agentConfig().harnesses?.[tier] ?? DEFAULT_THREAD_HARNESS;
}

/** The agent keys of the YAML file at `path`, checked; an error names the file and `prefix` + the key. */
function readAgentKeys(path: string, section: (parsed: unknown) => unknown, prefix: string): Partial<AgentConfig> {
  try {
    return checkAgentKeys(section(Bun.YAML.parse(readFileSync(path, "utf8"))), prefix);
  } catch (error) {
    throw new Error(`${path}: ${errorText(error)}`);
  }
}

function checkAgentKeys(raw: unknown, prefix: string): Partial<AgentConfig> {
  if (raw === null || raw === undefined) return {};
  if (!isRecord(raw)) throw new Error(`${prefix || "the file"} must be a map of ${AGENT_CONFIG_KEYS.join(", ")}`);
  const checked: Partial<AgentConfig> = {};
  for (const [key, value] of Object.entries(raw)) {
    const name = `${prefix}${key}`;
    if (key === "extensions") checked.extensions = stringList(value, name).map((source) => extensionSource(source, name));
    else if (key === "readingTools" || key === "hiddenTools") checked[key] = stringList(value, name);
    else if (key === "prompts" || key === "fastPrompts") checked[key] = fragmentFiles(value, name);
    else if (key === "engine") checked.engine = engineConfig(value, name);
    else if (key === "harnesses") checked.harnesses = tierHarnesses(value, name);
    else throw new Error(`${name} is no agent key; the keys are ${AGENT_CONFIG_KEYS.join(", ")}`);
  }
  return checked;
}

function stringList(value: unknown, name: string): string[] {
  const isStringList = Array.isArray(value) && value.every((item) => typeof item === "string");
  if (!isStringList) throw new Error(`${name} must be a list of strings`);
  return value;
}

function engineConfig(value: unknown, name: string): EngineConfig {
  const isEngineConfig = isRecord(value) && typeof value.url === "string" && typeof value.token === "string";
  if (!isEngineConfig) throw new Error(`${name} must be a map of url and token, both strings, and optional agents`);
  const agents = value.agents ?? false;
  if (typeof agents !== "boolean") throw new Error(`${name}.agents must be true or false`);
  return { url: value.url as string, token: value.token as string, agents };
}

function tierHarnesses(value: unknown, name: string): Partial<Record<Tier, string>> {
  const isTierHarnesses = isRecord(value) && Object.entries(value).every(([tier, harness]) => TIERS.includes(tier as Tier) && typeof harness === "string" && harness !== "");
  if (!isTierHarnesses) throw new Error(`${name} must be a map of tier (${TIERS.join(", ")}) to harness id`);
  return value as Partial<Record<Tier, string>>;
}

function fragmentFiles(value: unknown, name: string): Record<string, string[]> {
  if (!isRecord(value)) throw new Error(`${name} must be a map of role to fragment files`);
  return Object.fromEntries(Object.entries(value).map(([role, files]) => [role, stringList(files, `${name}.${role}`).map((file) => configuredPath(file, `${name}.${role}`))]));
}

function extensionSource(source: string, name: string): string {
  return source.startsWith("npm:") || source.startsWith("builtin:") ? source : configuredPath(source, name);
}

function configuredPath(path: string, name: string): string {
  if (path.startsWith("~/")) return join(homedir(), path.slice(2));
  if (!isAbsolute(path)) throw new Error(`${name}: ${path} must be an absolute or "~/" path`);
  return path;
}

/** Pi's `-e` sources of every factory pi in load order: the factory entry, then the configured extensions, an `npm:` one as its installed directory. */
export function factoryExtensions(): string[] {
  return [FACTORY_ENTRY, ...agentConfig().extensions.map(installedExtension)];
}

// An `npm:` source is passed as its installed directory: pi would install it again at every start.
function installedExtension(source: string): string {
  if (source.startsWith("builtin:")) return source;
  const isNpm = source.startsWith("npm:");
  const path = isNpm ? join(piAgentDir(), "npm", "node_modules", source.slice("npm:".length)) : source;
  if (!existsSync(path)) throw new FactoryError("failed", `the configured extension ${source} (${agentConfigPath()}) ${isNpm ? `is not installed at ${path}` : "does not exist"}`);
  return path;
}

export function factoryHome(): string {
  return join(piAgentDir(), "factory");
}

/** The factory's releases (`src/release.ts`): its link `current` names the commit every runner and Pi's plugin run. */
export function releasesDir(): string {
  return join(factoryHome(), "releases");
}

/** Pi's directory name of a path (`/a/b` -> `--a-b--`): one sessions folder per repository, as pi-host names it. */
export function repoDirName(repo: string): string {
  return `--${resolve(repo).replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
}

function reposDir(): string {
  return join(factoryHome(), "repos");
}

/** `repo` is the primary checkout's absolute path. Encoded, so no two paths share a file. */
function registrationPath(repo: string): string {
  return join(reposDir(), `${encodeURIComponent(repo)}.yaml`);
}

/** Registers `repo` (a primary checkout): its registration file, empty. */
export async function registerRepo(repo: string): Promise<void> {
  await writeAtomic(registrationPath(repo), "");
}

/** The registered repositories, sorted. */
export async function registeredRepos(): Promise<string[]> {
  return (await ifMissing(readdir(reposDir()), []))
    .filter((name) => name.endsWith(".yaml"))
    .map((name) => decodeURIComponent(name.slice(0, -".yaml".length)))
    .sort();
}

const SETTINGS_FILE = "factory.yaml";

/** A repo's stored settings and where they come from; `source` null: no `factory.yaml` on a default branch. */
export type CommittedSettings = { stored: StoredSettings; source: SettingsSource | null };

/**
 * The `settings` section of `factory.yaml` at the tip of `repo`'s default branch; `{}` without a default branch, the
 * file or the section. Throws `invalid` naming the key when the committed file is wrong.
 */
export async function committedSettings(repo: string): Promise<CommittedSettings> {
  const tip = await defaultBranch(repo);
  if (tip === null) return { stored: {}, source: null };
  const text = await readCommittedFile(repo, tip.commit, join(repo, SETTINGS_FILE));
  if (text === null) return { stored: {}, source: null };
  const where = `${SETTINGS_FILE} on ${tip.branch} (${tip.commit.slice(0, 7)})`;
  let parsed: unknown;
  try {
    parsed = Bun.YAML.parse(text);
    parseFactoryConfig(parsed);
  } catch (error) {
    throw new FactoryError("invalid", `${where}: ${errorText(error)}`);
  }
  const stored = checkSettings(isRecord(parsed) ? parsed.settings : undefined, `${where}: settings`);
  return { stored, source: { path: SETTINGS_FILE, ...tip } };
}

/** `committedSettings` without its source: what every reader of a repo's settings resolves over. */
export async function loadSettings(repo: string): Promise<StoredSettings> {
  return (await committedSettings(repo)).stored;
}

/**
 * Each key: the last layer that sets it, else the table's default. `models` and `roles`
 * merge per name over `defaults.yaml`.
 */
export function resolveSettings(layers: readonly StoredSettings[]): ResolvedSettings {
  cachedDefaults ??= loadDefaults();
  const resolved: Record<string, unknown> = structuredClone(cachedDefaults) as Record<string, unknown>;
  for (const [key, row] of Object.entries(SETTINGS)) {
    if ("default" in row) resolved[key] = structuredClone(row.default);
    const isMergedPerName = key in cachedDefaults;
    for (const layer of layers as Record<string, unknown>[]) {
      if (layer[key] !== undefined) resolved[key] = isMergedPerName ? { ...(resolved[key] as object), ...(layer[key] as object) } : layer[key];
    }
  }
  return resolved as ResolvedSettings;
}

// DECISION GATE: Model of a role: factory, the given tier or the role's default tier, resolved from the settings' models
/** The tier `role` runs on. `tier`: a task's `model`, one of `roles.coder` (refused otherwise), absent its last. */
export function roleTier(settings: ModelSettings, role: ModelRole, tier?: Tier): Tier {
  if (role !== "coder") return settings.roles[role];
  const tiers = settings.roles.coder;
  const picked = tier ?? tiers.at(-1);
  if (picked === undefined || !tiers.includes(picked)) throw new FactoryError("invalid", `a task's model must be one of the coder's tiers [${tiers.join(", ")}], not ${picked}`);
  return picked;
}

/** The model `role` runs on: the model of its `roleTier`. */
export function roleModel(settings: ModelSettings, role: ModelRole, tier?: Tier): string {
  return settings.models[roleTier(settings, role, tier)];
}

// DECISION GATE: Coder model per task: factory, from the task spec's `model` tier, else the `coder` role's default
/** The coder models of a wave's `specs`, by task; a task's tier the coder has not is refused. */
export function coderModels(settings: ModelSettings, specs: readonly { key: string; model?: Tier }[]): Record<string, string> {
  return Object.fromEntries(specs.map((spec) => [`task ${spec.key} coder`, roleModel(settings, "coder", spec.model)]));
}

// DECISION GATE: Coder tier of a `tasks.start` task: factory, the supervisor's tier when its role's TASK_TIERS has it, else the `coder` role's default
export function taskCoderTier(settings: ModelSettings, role: TaskRole, tier?: Tier): Tier {
  if (tier === undefined) return roleTier(settings, "coder");
  const allowed = TASK_TIERS[role];
  if (!allowed.includes(tier)) throw new FactoryError("invalid", `a ${role} task's tier must be one of ${allowed.join(", ")}, not ${tier}`);
  return tier;
}
