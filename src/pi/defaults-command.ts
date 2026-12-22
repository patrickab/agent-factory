/**
 * `/factory-defaults`: shows the repository's tiers and roles and where each comes from: the `settings` section of
 * `factory.yaml` on the default branch, or the factory's default. It changes nothing: settings change by a commit.
 * Consumes `repos.list` and `settings.get`, each through the CLI child (`factoryCall`); provides the Pi command.
 */
import { primaryOf } from "../actions/action.ts";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { MODEL_ROLES, TIERS } from "../answers.ts";
import { errorText } from "../base/util.ts";
import { factoryCall } from "./tool.ts";

export async function defaultsCommand(ctx: ExtensionCommandContext): Promise<void> {
  try {
    const repo = await primaryOf("", ctx.cwd).catch(() => undefined);
    if (repo === undefined || !(await factoryCall("repos.list", {}, { cwd: ctx.cwd })).repos.includes(repo)) {
      ctx.ui.notify("factory-defaults: this directory is not in a registered repository", "warning");
      return;
    }
    const { stored, resolved, source } = await factoryCall("settings.get", { repo }, { cwd: repo });
    const origin = (isCommitted: boolean) => (isCommitted ? "repository" : "factory default");
    const lines = [
      `Factory defaults of ${repo}`,
      ...TIERS.map((tier) => `${tier}: ${resolved.models[tier]} (${origin(stored.models?.[tier] !== undefined)})`),
      ...MODEL_ROLES.map((role) => `${role}: ${[resolved.roles[role]].flat().join(", ")} (${origin(stored.roles?.[role] !== undefined)})`),
      source === null ? "No factory.yaml on the default branch." : `From ${source.path} on ${source.branch} (${source.commit.slice(0, 7)}).`,
      "Change them in the `settings` section of factory.yaml by a commit on the default branch.",
    ];
    ctx.ui.notify(lines.join("\n"), "info");
  } catch (error) {
    ctx.ui.notify(`factory-defaults: ${errorText(error)}`, "error");
  }
}
