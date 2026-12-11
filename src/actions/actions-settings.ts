/**
 * The settings namespace: what a repository is set up with: models, repositories, branches, settings, `factory.yaml`.
 * - `settings.set` refuses a model not on the factory models list, and anything while it is empty; reads never check it
 * - `config.write` checks the text before it writes it, and never commits
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { action, namespace, primaryOf, REPO } from "./action.ts";
import type { StoredSettings } from "../answers.ts";
import { fenced } from "../views/cards.ts";
import { card, type CardRow } from "../base/card.ts";
import { parseFactoryYaml } from "../base/config.ts";
import { initDraft } from "../base/draft.ts";
import { git } from "../base/git.ts";
import { loadModels, requireModels, saveModels } from "../base/models.ts";
import { runCommand } from "../base/run.ts";
import { checkSettings, loadSettings, registeredRepos, resolveSettings, saveSettings, schemaOf, type ResolvedSettings } from "../base/settings.ts";
import { errorText, FactoryError, ifMissing, plural } from "../base/util.ts";

type SettingsAnswer = { stored: StoredSettings; resolved: ResolvedSettings; defaults: ResolvedSettings };

async function settingsOf(repo: string): Promise<SettingsAnswer> {
  const stored = await loadSettings(repo);
  return { stored, resolved: resolveSettings([stored]), defaults: resolveSettings([]) };
}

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
    const stored = (answer.stored[key as keyof StoredSettings] ?? {}) as Record<string, unknown>;
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) add(key, "none", key in answer.stored);
    for (const [inner, innerValue] of entries) add(`${key}.${inner}`, innerValue, inner in stored);
  }
  return rows;
}

const modelRows = (models: string[]): CardRow[] => models.map((model) => ({ label: "model", text: model }));

export const SETTINGS = namespace({
  name: "settings",
  actions: {
    "models.get": action({
      summary: "The factory models: the provider/model ids tasks and settings may use",
      help: "- Answers `{models: string[]}`",
      params: {},
      mutates: false,
      run: async () => ({ models: await loadModels() }),
      view: (result) => card("action", "quiet", result.models.length === 0 ? "no models set" : "models", { rows: modelRows(result.models) }),
    }),
    "models.set": action({
      summary: "Replace the factory models",
      help: ["- `models` replaces the whole list", "- Answers `{models: string[]}`, the list now stored"].join("\n"),
      params: { models: { type: "array", items: { type: "string" }, description: "Every provider/model id the factory may use" } },
      required: ["models"],
      mutates: true,
      run: async (params) => {
        await saveModels(params.models);
        return { models: await loadModels() };
      },
      view: (result) => card("action", "quiet", `${plural(result.models.length, "model")} set`, { rows: modelRows(result.models) }),
    }),
    "repos.list": action({
      summary: "The registered repositories (those with a settings file)",
      help: "- Answers `{repos: string[]}`: primary checkout paths",
      params: {},
      mutates: false,
      run: async () => ({ repos: await registeredRepos() }),
      view: (result) =>
        card("action", "quiet", result.repos.length === 0 ? "no repositories registered" : result.repos.length === 1 ? "1 repository" : `${result.repos.length} repositories`, {
          rows: result.repos.map((repo) => ({ label: "repository", text: repo })),
        }),
    }),
    "repos.add": action({
      summary: "Register a repository: give it a settings file",
      help: [
        "- `repo`: a path inside the repository; its primary checkout is registered",
        "- Already registered: nothing changes",
        "- Answers `{repo, repos}`: the primary checkout and every registered repository",
        "- Refused (not_found) when `repo` is not inside a git repository",
      ].join("\n"),
      params: { repo: { ...REPO, description: "A path inside the repository to register" } },
      required: ["repo"],
      mutates: true,
      run: async (params, { cwd }) => {
        const repo = await primaryOf(params.repo, cwd);
        if (!(await registeredRepos()).includes(repo)) await saveSettings(repo, {});
        return { repo, repos: await registeredRepos() };
      },
      view: (result) => card("action", "quiet", `registered ${result.repo}`),
    }),
    "branches.list": action({
      summary: "The repository's local branches",
      help: ["- Answers `{branches: {name}[]}`", "- Refused (not_found) when `repo` is not inside a git repository"].join("\n"),
      params: { repo: REPO },
      required: ["repo"],
      mutates: false,
      run: async (params, { cwd }) => {
        const repo = await primaryOf(params.repo, cwd);
        const refs = (await git(runCommand, repo, ["for-each-ref", "--format=%(refname)", "refs/heads"])).split("\n").filter((ref) => ref !== "");
        return { branches: refs.map((ref) => ({ name: ref.slice("refs/heads/".length) })) };
      },
      view: (result) =>
        card("action", "quiet", result.branches.length === 0 ? "no branches" : result.branches.length === 1 ? "1 branch" : `${result.branches.length} branches`, {
          rows: result.branches.map((branch) => ({ label: "branch", text: branch.name })),
        }),
    }),
    "settings.get": action({
      summary: "The repository's settings: stored, resolved over the defaults, and the defaults",
      help: [
        "- Answers `{stored, resolved, defaults}`: `resolved` is the stored settings over the defaults",
        "- Refused (not_found) when `repo` is not inside a git repository",
      ].join("\n"),
      params: { repo: REPO },
      required: ["repo"],
      mutates: false,
      run: async (params, { cwd }) => settingsOf(await primaryOf(params.repo, cwd)),
      view: (result) => card("action", "quiet", "settings", { rows: settingsRows(result) }),
    }),
    "settings.set": action({
      summary: "Replace the repository's stored settings",
      help: [
        "- `settings` replaces the stored settings whole: a key left out falls back to its default; read the current and default values with settings.get first",
        "- Answers `{stored, resolved, defaults}` as settings.get",
        "- Refused when a model in `settings.models` is not a factory model (see models.get) or no factory models are set; invalid when a value does not fit its setting",
      ].join("\n"),
      params: { repo: REPO, settings: { type: "object", description: "The new stored settings, replacing the old whole", properties: schemaOf("repo") } },
      required: ["repo", "settings"],
      mutates: true,
      run: async (params, { cwd, origin }) => {
        const repo = await primaryOf(params.repo, cwd);
        const settings = checkSettings(params.settings, "repo", "settings.");
        await requireModels(settings.models ?? {});
        await saveSettings(repo, settings, origin);
        return settingsOf(repo);
      },
      view: (result, params) => {
        const rows = settingsRows(result, new Set(Object.keys(params.settings)));
        return card("action", "quiet", rows.length === 0 ? "settings set: every value is the default" : "settings set", { rows });
      },
    }),
    "config.get": action({
      summary: "The repository's factory.yaml, or a draft when it has none",
      help: [
        "- Reads `factory.yaml` of the primary checkout's working copy",
        "- Answers `{exists, text, draft, source}`: with a file `text` holds it; without one `draft` holds a drafted factory.yaml and `source` what it was drafted from",
      ].join("\n"),
      params: { repo: REPO },
      required: ["repo"],
      mutates: false,
      run: async (params, { cwd }) => {
        const repo = await primaryOf(params.repo, cwd);
        const text = await ifMissing(readFile(join(repo, "factory.yaml"), "utf8"), null);
        if (text !== null) return { exists: true, text, draft: null, source: [] };
        const draft = initDraft(repo);
        return { exists: false, text: null, draft: draft.text, source: draft.source === "" ? [] : [draft.source] };
      },
      view: (result) =>
        result.exists
          ? card("action", "quiet", "factory.yaml", { rows: [{ label: "from", text: "working copy" }], text: fenced(result.text, "yaml") })
          : card("action", "quiet", "no factory.yaml: a draft", { rows: result.source.length > 0 ? [{ label: "from", text: result.source.join(", ") }] : [], text: fenced(result.draft, "yaml") }),
    }),
    "config.write": action({
      summary: "Check factory.yaml text and write it into a registered repository's checkout",
      help: [
        "- Writes `factory.yaml` into the primary checkout's working copy; nothing is committed",
        "- Answers `{path}`: the file written",
        "- Refused: not_found when the repository is not registered (repos.add first); invalid when `text` is not a valid factory.yaml; refused when the file exists and `overwrite` is not true",
      ].join("\n"),
      params: {
        repo: REPO,
        text: { type: "string", description: "The factory.yaml text to write" },
        overwrite: { type: "boolean", description: "true: replace an existing factory.yaml" },
      },
      required: ["repo", "text"],
      mutates: true,
      run: async (params, { cwd }) => {
        const repo = await primaryOf(params.repo, cwd);
        if (!(await registeredRepos()).includes(repo)) throw new FactoryError("not_found", `${repo} is not registered, add it with repos.add first`);
        try {
          parseFactoryYaml(params.text);
        } catch (error) {
          throw new FactoryError("invalid", errorText(error));
        }
        const path = join(repo, "factory.yaml");
        if (params.overwrite !== true && existsSync(path)) throw new FactoryError("refused", `${path} exists, give overwrite: true to replace it`);
        await writeFile(path, params.text, "utf8");
        return { path };
      },
      view: () => card("action", "quiet", "wrote factory.yaml (not committed)"),
    }),
  },
});
