/**
 * Per-repository task settings the plugin owns, so a task can start without a caller supplying them.
 * - `SETTINGS` is the one table of the settings: schema, default and the scopes it may be given in (`repo` stored,
 *   `task` and `wave` overrides). `preview` is stored for clients and never acted on
 * - One YAML file per repository, named after its URI-encoded path, is also its registration (`registeredRepos`)
 * - `models` and `roles` resolve over `defaults.yaml`, merged per name; `roleModel` alone picks a role's model
 */
import { readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Schema } from "./feature.ts";
import type { Settings } from "./state.ts";
import type { TaskRole } from "./task-shape.ts";
import { errorText, FactoryError, ifMissing, isRecord, writeAtomic } from "./util.ts";

// DECISION GATE: Rounds limit: user settings `maxRounds` (default 2, at most MAX_ROUNDS_LIMIT)
export const MAX_ROUNDS_LIMIT = 20;
/** The model tiers a project names; `roles` say which role runs on which. */
export const TIERS = ["mini", "small", "big", "huge"] as const;
export type Tier = (typeof TIERS)[number];
/** The tiers a role and a wave's task may run on: mini serves only supervisor scouts and `tasks.start` tasks. */
export const WAVE_TIERS: readonly Tier[] = ["small", "big", "huge"];
/** The tiers a `tasks.start` task may name, by its role. */
export const TASK_TIERS: Record<TaskRole, readonly Tier[]> = { coder: ["mini", "small", "big"], documenter: ["mini", "small", "big"] };
export const MODEL_ROLES = ["coder", "reviewer", "orchestrator", "scout", "planner", "architect"] as const;
export type ModelRole = (typeof MODEL_ROLES)[number];

export type Scope = "repo" | "task" | "wave";
const MODEL: Schema = { type: "string", pattern: "^[^/\\s]+/\\S+$", description: "provider/model; absent: Pi's session model" };
const TIER: Schema = { type: "string", enum: [...WAVE_TIERS] };
const ALL: Scope[] = ["repo", "task", "wave"];

/** Every setting, once: its schema, its default (none: resolved elsewhere), the scopes that take it. */
export const SETTINGS: Record<string, { schema: Schema; default?: unknown; scopes: Scope[] }> = {
  merge: { schema: { type: "string", enum: ["auto", "review"], description: "auto: merge a passed round. review: wait for approve" }, default: "auto", scopes: ALL },
  maxRounds: { schema: { type: "integer", minimum: 1, maximum: MAX_ROUNDS_LIMIT }, default: 2, scopes: ALL },
  review: { schema: { type: "boolean", description: "Run the reviewer on every round" }, default: false, scopes: ALL },
  models: { schema: { type: "object", properties: Object.fromEntries(TIERS.map((tier) => [tier, MODEL])) }, scopes: ALL },
  roles: {
    schema: {
      type: "object",
      description: "The tier each role runs on; coder: the tiers a task's model may name, the last one its default",
      properties: { coder: { type: "array", items: TIER }, reviewer: TIER, orchestrator: TIER, scout: TIER, planner: TIER, architect: TIER },
    },
    scopes: ALL,
  },
  preview: { schema: { type: "boolean" }, default: false, scopes: ["repo"] },
  squash: {
    schema: { type: "boolean", description: "Land a wave as one commit (its title, its commits' subjects), its task commits kept under refs/factory/waves/<tag>-<id>" },
    default: false,
    scopes: ["repo", "wave"],
  },
  fixMinors: {
    schema: { type: "boolean", description: "Once every task of a wave is done, add one small-model fix: task for the minor findings its reviews kept" },
    default: true,
    scopes: ["repo"],
  },
  maxMapChars: {
    schema: { type: "integer", minimum: 1, description: "Characters of the rendered map (current facts) agents get whole; a larger map reaches them as its listing and their reading list" },
    default: 200_000,
    scopes: ["repo"],
  },
  extensions: {
    schema: {
      type: "array",
      items: { type: "string", minLength: 1 },
      description:
        "Extension sources the coder's Pi loads, as Pi's -e takes them (npm:pi-lens, a path, builtin:codemode). Absent: every user extension. Set, an empty list too: Pi starts with the factory's plugin and these only, and without skills, prompt templates and themes; the built-in extensions (mcp, llama.cpp, codemode, tool-search) are off unless listed as builtin:<name>. An npm: source installed for the user (<agent dir>/npm/node_modules/<name>) is loaded from there, not installed at each start",
    },
    scopes: ["repo"],
  },
};

export type TierModels = Record<Tier, string>;
export type Roles = { coder: Tier[] } & Record<Exclude<ModelRole, "coder">, Tier>;
/** Settings as stored or given: every key optional. */
export type StoredSettings = Partial<Omit<Settings, "models" | "branch" | "lane" | "thinking">> & { models?: Partial<TierModels>; roles?: Partial<Roles>; preview?: boolean; squash?: boolean; fixMinors?: boolean; maxMapChars?: number; extensions?: string[] };
export type ModelSettings = { models: TierModels; roles: Roles };
export type ResolvedSettings = Required<Omit<StoredSettings, "extensions" | keyof ModelSettings>> & Pick<StoredSettings, "extensions"> & ModelSettings;

/** The table's schemas of `scope`, for an action's parameters. */
export function schemaOf(scope: Scope): Record<string, Schema> {
  return Object.fromEntries(Object.entries(SETTINGS).flatMap(([key, row]) => (row.scopes.includes(scope) ? [[key, row.schema]] : [])));
}

/**
 * `value` checked against `schema` (type, integer bounds, enum, pattern, `minLength`, items, an object's `properties`);
 * an object with `properties` loses unknown and absent keys. Throws `invalid` as `<name> must be ...`.
 */
export function checkValue(schema: Schema, value: unknown, name: string): unknown {
  const fail = (what: string): never => {
    throw new FactoryError("invalid", `${name} must be ${what}`);
  };
  if (schema.type === "boolean" && typeof value !== "boolean") fail("a boolean");
  if (schema.type === "integer") {
    const { minimum: min, maximum: max } = schema as { minimum?: number; maximum?: number };
    if (typeof value !== "number" || !Number.isInteger(value) || (min !== undefined && value < min) || (max !== undefined && value > max)) {
      fail(`an integer${min !== undefined && max !== undefined ? ` from ${min} to ${max}` : min !== undefined ? ` of at least ${min}` : max !== undefined ? ` of at most ${max}` : ""}`);
    }
  }
  if (schema.type === "string") {
    const allowed = schema.enum as string[] | undefined;
    if (allowed !== undefined && !allowed.includes(value as string)) fail(allowed.map((one) => JSON.stringify(one)).join(" or "));
    if (typeof value !== "string") fail("a string");
    if (schema.minLength === 1 && (value as string).trim() === "") fail("a non-empty string");
    // The table's only pattern is a model's.
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern).test(value as string)) fail('"provider/model"');
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) fail("an array");
    return isRecord(schema.items) ? (value as unknown[]).map((item, index) => checkValue(schema.items as Schema, item, `${name}[${index}]`)) : value;
  }
  if (schema.type !== "object") return value;
  if (!isRecord(value)) return fail("an object");
  if (schema.properties === undefined) return value;
  const checked: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(schema.properties as Record<string, Schema>)) {
    if (value[key] !== undefined) checked[key] = checkValue(inner, value[key], `${name}.${key}`);
  }
  return checked;
}

/** `roles` in today's names: a stored `advisor` is the orchestrator's, a set `orchestrator` wins. */
export function currentRoles(roles: Record<string, unknown>): Record<string, unknown> {
  const { advisor, ...current } = roles;
  const isStoredBeforeRename = advisor !== undefined && !("orchestrator" in roles);
  return isStoredBeforeRename ? { ...current, orchestrator: advisor } : current;
}

/** The keys of `raw` that `scope` takes, checked; others dropped. Nothing is `{}`. `prefix` goes before a wrong key's name. */
export function checkSettings(raw: unknown, scope: Scope, prefix = ""): StoredSettings {
  if (raw === null || raw === undefined) return {};
  // Settings stored before the rename name the orchestrator's role `advisor`.
  if (isRecord(raw) && isRecord(raw.roles)) raw = { ...raw, roles: currentRoles(raw.roles) };
  const keys = Object.keys(SETTINGS).filter((key) => SETTINGS[key].scopes.includes(scope));
  const schema = { type: "object", properties: Object.fromEntries(keys.map((key) => [key, SETTINGS[key].schema])) };
  return checkValue(schema, raw, prefix === "" ? "settings" : prefix.slice(0, -1)) as StoredSettings;
}

export const DEFAULTS_PATH = join(import.meta.dirname, "..", "defaults.yaml");

/** The factory's default tiers and roles: every tier and role named. */
export function loadDefaults(path = DEFAULTS_PATH): ModelSettings {
  try {
    const { models, roles } = checkSettings(Bun.YAML.parse(readFileSync(path, "utf8")), "repo");
    const missing = [...TIERS.filter((tier) => models?.[tier] === undefined).map((tier) => `models.${tier}`), ...MODEL_ROLES.filter((role) => roles?.[role] === undefined).map((role) => `roles.${role}`)];
    if (missing.length > 0) throw new Error(`${missing.join(", ")} missing`);
    return { models, roles } as ModelSettings;
  } catch (error) {
    throw new Error(`the factory's defaults ${path}: ${errorText(error)}`);
  }
}

let cachedDefaults: ModelSettings | undefined;

/** Pi's agent dir: `PI_CODING_AGENT_DIR` (a leading `~` expanded), else `~/.pi/agent`. Read on every call. */
export function agentDir(): string {
  const dir = process.env.PI_CODING_AGENT_DIR;
  if (dir === undefined || dir === "") return join(homedir(), ".pi", "agent");
  if (dir === "~") return homedir();
  return dir.startsWith("~/") ? join(homedir(), dir.slice(2)) : dir;
}

export function factoryHome(): string {
  return join(agentDir(), "factory");
}

/** Pi's directory name of a path (`/a/b` -> `--a-b--`): one sessions folder per repository, as pi-host names it. */
export function repoDirName(repo: string): string {
  return `--${resolve(repo).replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
}

/** Shared process cwd of every session of `role` for the repository `repo` (a primary checkout); the factory writes nothing into it. */
export function roleCwd(role: "orchestrator" | "reviewer", repo: string): string {
  return join(factoryHome(), "cwd", role, repoDirName(repo));
}

function reposDir(): string {
  return join(factoryHome(), "repos");
}

/** `repo` is the primary checkout's absolute path. Encoded, so no two paths share a file. */
export function settingsPath(repo: string): string {
  return join(reposDir(), `${encodeURIComponent(repo)}.yaml`);
}

/** The repositories that have a settings file, sorted. */
export async function registeredRepos(): Promise<string[]> {
  return (await ifMissing(readdir(reposDir()), []))
    .filter((name) => name.endsWith(".yaml"))
    .map((name) => decodeURIComponent(name.slice(0, -".yaml".length)))
    .sort();
}

/** A missing file is `{}`. An invalid file throws an `Error` naming the file and the wrong key. */
export async function loadSettings(repo: string): Promise<StoredSettings> {
  const path = settingsPath(repo);
  const text = await ifMissing(readFile(path, "utf8"), "");
  try {
    return checkSettings(Bun.YAML.parse(text), "repo");
  } catch (error) {
    throw new Error(`${path}: ${errorText(error)}`);
  }
}

/**
 * Checks `settings` like `loadSettings`, drops unknown keys, writes atomically (temp file in the same dir + rename).
 * `by`: the Pi session that set them, stored for the other sessions' notifiers (`loadSettings` drops it).
 */
export async function saveSettings(repo: string, settings: StoredSettings, by?: string): Promise<void> {
  const path = settingsPath(repo);
  let checked: StoredSettings;
  try {
    checked = checkSettings(settings, "repo");
  } catch (error) {
    throw new Error(`${path}: ${errorText(error)}`);
  }
  await writeAtomic(path, `${Bun.YAML.stringify(by === undefined ? checked : { ...checked, by }, null, 2).trimEnd()}\n`);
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

// DECISION GATE: Coder tier of a `tasks.start` task: factory, the supervisor's tier when its role's TASK_TIERS has it, else the `coder` role's default
export function taskCoderTier(settings: ModelSettings, role: TaskRole, tier?: Tier): Tier {
  if (tier === undefined) return roleTier(settings, "coder");
  const allowed = TASK_TIERS[role];
  if (!allowed.includes(tier)) throw new FactoryError("invalid", `a ${role} task's tier must be one of ${allowed.join(", ")}, not ${tier}`);
  return tier;
}
