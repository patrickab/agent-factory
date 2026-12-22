/**
 * One-time move of the per-repository settings out of the core store (contract factory-yaml-settings):
 * `bun scripts/migrate-repo-settings.ts`, run once by the promotion; the supervisor deletes it later.
 * - Reads every `<factoryHome>/repos/<URI-encoded repo>.yaml` and writes `<factoryHome>/settings-migration.md`: per
 *   repository the `settings:` block for its `factory.yaml`, holding the stored repo-scope keys of `SETTINGS` unchanged
 *   (`by` and keys of removed settings are dropped)
 * - Only after the report is written is each file emptied; it stays in place, its existence is the registration
 * - Never edits or commits to a repository: the supervisor commits the blocks
 * - A second run finds only emptied files: it says so and leaves the earlier report alone, so no value is lost. A run
 *   that stopped while emptying leaves non-empty files: the rerun appends their sections to the report, never replaces it
 * - A file that is not a YAML map stops the run before anything is written
 */
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { factoryHome, SETTINGS } from "../src/base/settings.ts";
import { writeAtomic } from "../src/base/util.ts";

const REPORT_NAME = "settings-migration.md";

type StoredFile = { path: string; repo: string; isEmpty: boolean; repoSettings: Record<string, unknown> };

const REPO_KEYS = Object.keys(SETTINGS).filter((key) => SETTINGS[key].scopes.includes("repo"));

async function readStoredFile(reposDir: string, name: string): Promise<StoredFile> {
  const path = join(reposDir, name);
  const text = await readFile(path, "utf8");
  const repo = decodeURIComponent(name.slice(0, -".yaml".length));
  const isEmpty = text.trim() === "";
  const stored = isEmpty ? {} : Bun.YAML.parse(text);
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)) throw new Error(`${path}: not a YAML map`);
  const repoSettings = Object.fromEntries(Object.entries(stored).filter(([key]) => REPO_KEYS.includes(key)));
  return { path, repo, isEmpty, repoSettings };
}

function repoSection(file: StoredFile): string {
  const heading = `## ${file.repo}`;
  if (Object.keys(file.repoSettings).length === 0) return `${heading}\n\nNothing to move: no stored setting.\n`;
  const block = Bun.YAML.stringify({ settings: file.repoSettings }, null, 2).trimEnd();
  return `${heading}\n\nPaste into \`factory.yaml\`:\n\n\`\`\`yaml\n${block}\n\`\`\`\n`;
}

function report(files: StoredFile[]): string {
  const intro =
    "Per-repository settings no longer live in the core store: they are the `settings` key of each repository's `factory.yaml`.\n\n" +
    "Until a block below is committed into that repository's `factory.yaml` on its default branch, the repository runs on defaults.\n";
  return [`# Settings migration`, intro, ...files.map(repoSection)].join("\n");
}

const reposDir = join(factoryHome(), "repos");
const names = existsSync(reposDir) ? (await readdir(reposDir)).filter((name) => name.endsWith(".yaml")).sort() : [];
const files = await Promise.all(names.map((name) => readStoredFile(reposDir, name)));

if (files.every((file) => file.isEmpty)) {
  console.log(`Nothing to move: no stored settings (an earlier report stays at ${join(factoryHome(), REPORT_NAME)})`);
  process.exit(0);
}

const reportPath = join(factoryHome(), REPORT_NAME);
const earlierReport = existsSync(reportPath) ? await readFile(reportPath, "utf8") : "";
const pending = files.filter((file) => !file.isEmpty);
await writeAtomic(reportPath, earlierReport === "" ? report(files) : `${earlierReport}\n${pending.map(repoSection).join("\n")}`);
for (const file of files) await writeFile(file.path, "");
console.log(reportPath);
