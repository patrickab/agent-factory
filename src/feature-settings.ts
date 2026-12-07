/** Models, repositories, branches, settings and factory.yaml (`core-settings.ts`). */
import { SETTINGS_HANDLERS } from "./core-settings.ts";
import { card, fenced, type CardRow } from "./cards.ts";
import { plural } from "./agent-view.ts";
import type { Params } from "./core-shared.ts";
import { feature, REPO, spec } from "./feature.ts";
import { schemaOf } from "./settings.ts";
import type { Handlers } from "./feature.ts";

type SettingsAnswer = { stored: Record<string, unknown>; resolved: Record<string, unknown>; defaults: Record<string, unknown> };

/** `key: value`, `models.big: x`; `(default)` after a value not stored. */
function settingsRows(answer: SettingsAnswer, only?: Set<string>): CardRow[] {
  const rows: CardRow[] = [];
  const add = (label: string, value: unknown, stored: boolean) => rows.push({ label, text: `${String(value)}${stored ? "" : " (default)"}` });
  for (const [key, value] of Object.entries(answer.resolved)) {
    if (only !== undefined && !only.has(key)) continue;
    if (value === null || typeof value !== "object") {
      add(key, value, key in answer.stored);
      continue;
    }
    const stored = (answer.stored[key] ?? {}) as Record<string, unknown>;
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) add(key, "none", key in answer.stored);
    for (const [inner, innerValue] of entries) add(`${key}.${inner}`, innerValue, inner in stored);
  }
  return rows;
}

export const SETTINGS = feature({
  name: "settings",
  setup: true,
  actions: {
    "models.get": spec(
      { summary: "The factory models: the provider/model ids tasks and settings may use", help: [
        "- Answers `{models: string[]}`",
      ].join("\n") },
      {}, [], false, (_params, result: { models: string[] }) =>
      card("action", "quiet", result.models.length === 0 ? "no models set" : "models", { rows: result.models.map((model) => ({ label: "model", text: model })) }),
    ),
    "models.set": spec(
      { summary: "Replace the factory models", help: [
        "- `models` replaces the whole list",
        "- Answers `{models: string[]}`, the list now stored",
      ].join("\n") },
      { models: { type: "array", items: { type: "string" }, description: "Every provider/model id the factory may use" } },
      ["models"],
      true,
      (_params, result: { models: string[] }) => card("action", "quiet", `${plural(result.models.length, "model")} set`, { rows: result.models.map((model) => ({ label: "model", text: model })) }),
    ),
    "repos.list": spec(
      { summary: "The registered repositories (those with a settings file)", help: [
        "- Answers `{repos: string[]}`: primary checkout paths",
      ].join("\n") },
      {}, [], false, (_params, result: { repos: string[] }) =>
      card("action", "quiet", result.repos.length === 0 ? "no repositories registered" : (result.repos.length === 1 ? "1 repository" : `${result.repos.length} repositories`), { rows: result.repos.map((repo) => ({ label: "repository", text: repo })) }),
    ),
    "repos.add": spec(
      { summary: "Register a repository: give it a settings file", help: [
        "- `repo`: a path inside the repository; its primary checkout is registered",
        "- Already registered: nothing changes",
        "- Answers `{repo, repos}`: the primary checkout and every registered repository",
        "- Refused (not_found) when `repo` is not inside a git repository",
      ].join("\n") },
      { repo: { ...REPO, description: "A path inside the repository to register" } }, ["repo"], true, (_params, result: { repo: string }) => card("action", "quiet", `registered ${result.repo}`)),
    "branches.list": spec(
      { summary: "The repository's local branches", help: [
        "- Answers `{branches: {name}[]}`",
        "- Refused (not_found) when `repo` is not inside a git repository",
      ].join("\n") },
      { repo: REPO }, ["repo"], false, (_params, result: { branches: { name: string }[] }) =>
      card("action", "quiet", result.branches.length === 0 ? "no branches" : (result.branches.length === 1 ? "1 branch" : `${result.branches.length} branches`), {
        rows: result.branches.map((branch) => ({ label: "branch", text: branch.name })),
      }),
    ),
    "settings.get": spec(
      { summary: "The repository's settings: stored, resolved over the defaults, and the defaults", help: [
        "- Answers `{stored, resolved, defaults}`: `resolved` is the stored settings over the defaults",
        "- Refused (not_found) when `repo` is not inside a git repository",
      ].join("\n") },
      { repo: REPO }, ["repo"], false, (_params, result: SettingsAnswer) =>
      card("action", "quiet", "settings", { rows: settingsRows(result) }),
    ),
    "settings.set": spec(
      { summary: "Replace the repository's stored settings", help: [
        "- `settings` replaces the stored settings whole: a key left out falls back to its default; read the current and default values with settings.get first",
        "- Answers `{stored, resolved, defaults}` as settings.get",
        "- Refused when a model in `settings.models` is not a factory model (see models.get) or no factory models are set; invalid when a value does not fit its setting",
      ].join("\n") },
      { repo: REPO, settings: { type: "object", description: "The new stored settings, replacing the old whole", properties: schemaOf("repo") } },
      ["repo", "settings"],
      true,
      (params, result: SettingsAnswer) => {
        const rows = settingsRows(result, new Set(Object.keys((params.settings ?? {}) as Params)));
        return card("action", "quiet", rows.length === 0 ? "settings set: every value is the default" : "settings set", { rows });
      },
    ),
    "config.get": spec(
      { summary: "The repository's factory.yaml, or a draft when it has none", help: [
        "- Reads `factory.yaml` of the primary checkout's working copy",
        "- Answers `{exists, text, draft, source}`: with a file `text` holds it; without one `draft` holds a drafted factory.yaml and `source` what it was drafted from",
      ].join("\n") },
      { repo: REPO },
      ["repo"],
      false,
      (_params, result: { exists: boolean; text: string | null; draft: string | null; source: string[] }) =>
        result.exists
          ? card("action", "quiet", "factory.yaml", { rows: [{ label: "from", text: "working copy" }], text: fenced(result.text, "yaml") })
          : card("action", "quiet", "no factory.yaml: a draft", { rows: result.source.length > 0 ? [{ label: "from", text: result.source.join(", ") }] : [], text: fenced(result.draft, "yaml") }),
    ),
    "config.write": spec(
      { summary: "Check factory.yaml text and write it into a registered repository's checkout", help: [
        "- Writes `factory.yaml` into the primary checkout's working copy; nothing is committed",
        "- Answers `{path}`: the file written",
        "- Refused: not_found when the repository is not registered (repos.add first); invalid when `text` is not a valid factory.yaml; refused when the file exists and `overwrite` is not true",
      ].join("\n") },
      {
        repo: REPO,
        text: { type: "string", description: "The factory.yaml text to write" },
        overwrite: { type: "boolean", description: "true: replace an existing factory.yaml" },
      },
      ["repo", "text"],
      true,
      () => card("action", "quiet", "wrote factory.yaml (not committed)"),
    ),
  },
  get handlers(): Handlers {
    return SETTINGS_HANDLERS;
  },
});
