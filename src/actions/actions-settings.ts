/**
 * The settings namespace: what a repository is set up with: models, repositories, branches, settings, `factory.yaml`.
 * - A repo's settings live in the `settings` section of its `factory.yaml` on its default branch (`settings.ts`):
 *   `settings.get` reads them there; `settings.set` stays declared for clients that read its params, and refuses
 * - `config.write` checks the text before it writes it, and never commits
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { arr, bool, opt, str } from "@earendil-works/pi-schema";
import { action, namespace, primaryOf, REPO } from "./action.ts";
import type { SettingsSource, StoredSettings } from "../answers.ts";
import { fenced } from "../views/cards.ts";
import { card, type CardRow } from "../base/card.ts";
import { parseFactoryYaml } from "../base/config.ts";
import { initDraft } from "../base/draft.ts";
import { localBranches } from "../base/git.ts";
import { loadModels, saveModels } from "../base/models.ts";
import { runCommand } from "../base/run.ts";
import { committedSettings, registeredRepos, registerRepo, resolveSettings, settingsSchema, type ResolvedSettings } from "../base/settings.ts";
import { errorText, FactoryError, ifMissing, plural } from "../base/util.ts";

type SettingsAnswer = { stored: StoredSettings; resolved: ResolvedSettings; defaults: ResolvedSettings; source: SettingsSource | null };

/** Where the values come from, then `key: value`, `models.big: x`; `(default)` after a value not committed. */
function settingsRows(answer: SettingsAnswer): CardRow[] {
  const { source } = answer;
  const from = source === null ? "defaults: no factory.yaml on the default branch" : `${source.path} on ${source.branch} (${source.commit.slice(0, 7)})`;
  const rows: CardRow[] = [{ label: "from", text: from }];
  const add = (label: string, value: unknown, stored: boolean) => rows.push({ label, text: `${String(value)}${stored ? "" : " (default)"}` });
  for (const [key, value] of Object.entries(answer.resolved)) {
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
      params: { models: arr(str(), { description: "Every provider/model id the factory may use" }) },
      mutates: true,
      run: async (params) => {
        await saveModels(params.models);
        return { models: await loadModels() };
      },
      view: (result) => card("action", "quiet", `${plural(result.models.length, "model")} set`, { rows: modelRows(result.models) }),
    }),
    "repos.list": action({
      summary: "The registered repositories",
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
      summary: "Register a repository",
      help: [
        "- `repo`: a path inside the repository; its primary checkout is registered",
        "- Already registered: nothing changes",
        "- Answers `{repo, repos}`: the primary checkout and every registered repository",
        "- Refused (not_found) when `repo` is not inside a git repository",
      ].join("\n"),
      params: { repo: { ...REPO, description: "A path inside the repository to register" } },
      mutates: true,
      run: async (params, { cwd }) => {
        const repo = await primaryOf(params.repo, cwd);
        if (!(await registeredRepos()).includes(repo)) await registerRepo(repo);
        return { repo, repos: await registeredRepos() };
      },
      view: (result) => card("action", "quiet", `registered ${result.repo}`),
    }),
    "branches.list": action({
      summary: "The repository's local branches",
      help: ["- Answers `{branches: {name}[]}`", "- Refused (not_found) when `repo` is not inside a git repository"].join("\n"),
      params: { repo: REPO },
      mutates: false,
      run: async (params, { cwd }) => {
        const repo = await primaryOf(params.repo, cwd);
        return { branches: (await localBranches(runCommand, repo)).map((name) => ({ name })) };
      },
      view: (result) =>
        card("action", "quiet", result.branches.length === 0 ? "no branches" : result.branches.length === 1 ? "1 branch" : `${result.branches.length} branches`, {
          rows: result.branches.map((branch) => ({ label: "branch", text: branch.name })),
        }),
    }),
    "settings.get": action({
      summary: "The repository's settings: committed in factory.yaml on its default branch, resolved over the defaults, and the defaults",
      help: [
        "- Answers `{stored, resolved, defaults, source}`: `stored` is the `settings` section of `factory.yaml` at the default branch's tip, `resolved` it over the defaults; `source` `{path, branch, commit}`, null without a factory.yaml there",
        "- Refused (not_found) when `repo` is not inside a git repository; invalid when the committed `settings` section is wrong",
      ].join("\n"),
      params: { repo: REPO },
      mutates: false,
      run: async (params, { cwd }) => {
        const { stored, source } = await committedSettings(await primaryOf(params.repo, cwd));
        return { stored, resolved: resolveSettings([stored]), defaults: resolveSettings([]), source };
      },
      view: (result) => card("action", "quiet", "settings", { rows: settingsRows(result) }),
    }),
    // Kept while clients read its params; it changes nothing.
    "settings.set": action({
      summary: "Refused: settings live in the `settings` section of the repository's factory.yaml on its default branch",
      help: "- Always refused: change the `settings` section of `factory.yaml` by a commit on the default branch; settings.get reads it",
      params: { repo: REPO, settings: { ...settingsSchema("repo"), description: "Not stored: settings change by a commit of factory.yaml" } },
      mutates: false,
      run: async (): Promise<never> => {
        throw new FactoryError("refused", "settings live in the `settings` section of the repository's factory.yaml on its default branch; change them by a commit there");
      },
      view: () => card("action", "quiet", "settings not set"),
    }),
    "config.get": action({
      summary: "The repository's factory.yaml, or a draft when it has none",
      help: [
        "- Reads `factory.yaml` of the primary checkout's working copy",
        "- Answers `{exists, text, draft, source}`: with a file `text` holds it; without one `draft` holds a drafted factory.yaml and `source` what it was drafted from",
      ].join("\n"),
      params: { repo: REPO },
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
        text: str({ description: "The factory.yaml text to write" }),
        overwrite: opt(bool({ description: "true: replace an existing factory.yaml" })),
      },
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
