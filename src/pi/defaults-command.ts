/**
 * `/factory-defaults`: shows the repository's tiers and roles, and stores a pick through `settings.set`.
 * Consumes `repos.list`, `models.get`, `settings.get` and `settings.set`, each through the CLI child (`factoryCall`);
 * provides the Pi command.
 */
import { primaryOf } from "../actions/action.ts";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { MODEL_ROLES, type ModelRole, type StoredSettings, type Tier, TIERS } from "../answers.ts";
import { WAVE_TIERS } from "../base/settings.ts";
import { errorText } from "../base/util.ts";
import { factoryCall } from "./tool.ts";

const FACTORY_DEFAULT = "factory default";
/** The tier lists a coder may be given: the last tier is a task's default. */
const CODER_TIERS: Tier[][] = [["small"], ["big"], ["huge"], ["small", "big"], ["big", "huge"], ["small", "big", "huge"]];

type Pick = { kind: "tier"; tier: Tier } | { kind: "role"; role: ModelRole };

/** Store `stored` with `key.name` set to `value`, or removed when `value` is undefined. */
async function storeDefault(repo: string, stored: StoredSettings, key: "models" | "roles", name: string, value: unknown): Promise<void> {
  const group: Record<string, unknown> = { ...stored[key] };
  if (value === undefined) delete group[name];
  else group[name] = value;
  await factoryCall("settings.set", { repo, settings: { ...stored, [key]: group } }, { cwd: repo });
}

export async function defaultsCommand(ctx: ExtensionCommandContext): Promise<void> {
  try {
    const repo = await primaryOf("", ctx.cwd).catch(() => undefined);
    if (repo === undefined || !(await factoryCall("repos.list", {}, { cwd: ctx.cwd })).repos.includes(repo)) {
      ctx.ui.notify("factory-defaults: this directory is not in a registered repository", "warning");
      return;
    }
    const { stored, resolved } = await factoryCall("settings.get", { repo }, { cwd: repo });
    const source = (isStored: boolean) => (isStored ? "repository" : FACTORY_DEFAULT);
    const rows = new Map<string, Pick>();
    for (const tier of TIERS) rows.set(`${tier}: ${resolved.models[tier]} (${source(stored.models?.[tier] !== undefined)})`, { kind: "tier", tier });
    for (const role of MODEL_ROLES) rows.set(`${role}: ${[resolved.roles[role]].flat().join(", ")} (${source(stored.roles?.[role] !== undefined)})`, { kind: "role", role });

    const row = await ctx.ui.select(`Factory defaults of ${repo}`, [...rows.keys()]);
    const pick = row === undefined ? undefined : rows.get(row);
    if (pick === undefined) return;
    if (pick.kind === "tier") {
      const { models } = await factoryCall("models.get", {}, { cwd: repo });
      const model = await ctx.ui.select(`Model of the ${pick.tier} tier`, [FACTORY_DEFAULT, ...models]);
      if (model !== undefined) await storeDefault(repo, stored, "models", pick.tier, model === FACTORY_DEFAULT ? undefined : model);
    } else {
      const options = pick.role === "coder" ? CODER_TIERS.map((tiers) => tiers.join(", ")) : [...WAVE_TIERS];
      const tiers = await ctx.ui.select(pick.role === "coder" ? "Tiers a task may name (the last is its default)" : `Tier of the ${pick.role}`, [FACTORY_DEFAULT, ...options]);
      if (tiers === undefined) return;
      const value = pick.role === "coder" ? tiers.split(", ") : tiers;
      await storeDefault(repo, stored, "roles", pick.role, tiers === FACTORY_DEFAULT ? undefined : value);
    }
  } catch (error) {
    ctx.ui.notify(`factory-defaults: ${errorText(error)}`, "error");
  }
}
