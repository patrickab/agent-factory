/**
 * Renders the repository's map (memory store) into `.docs/` of a worktree a merge lands from and commits it.
 * - A render failure never fails the merge: `.docs/` goes back to HEAD and a record in `render-failures/` of the
 *   factory home tells the declaring session once (`render` notices)
 * - A repository without a memory store renders nothing and records nothing
 */
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { MemoryStoreError } from "memory-store";
import { mapFacts, readMap, readModuleMap, repoStoreName } from "repo-map";
import { card, notice } from "./cards.ts";
import { feature } from "./feature.ts";
import { commitFile, git } from "./git.ts";
import type { Notice } from "./notify.ts";
import type { Exec } from "./run.ts";
import { factoryHome } from "./settings.ts";
import { errorText, ifMissing, writeAtomic } from "./util.ts";

export const RENDER_COMMIT_SUBJECT = "docs: render the repository's map into .docs";
const DOCS_DIR = ".docs";

export type RenderFailure = { id: string; origin: string | null; repo: string; branch: string; error: string; at: string };

/** A failure of a merge a session declared: the only ones that reach a session. */
type SessionRenderFailure = RenderFailure & { origin: string };

export const renderFailuresDir = () => join(factoryHome(), "render-failures");

/** Renders and commits `.docs` in `root`; true when a commit was made. */
export async function renderDocs(exec: Exec, root: string, failure: { origin: string | null; branch: string }): Promise<boolean> {
  let repo = root;
  try {
    repo = await repoStoreName(root);
    const mapFiles = await readMap(repo, root);
    if (mapFiles.length === 0) return false;
    await writeDocs(join(root, DOCS_DIR), { "module-map": await readModuleMap(root), ...Object.fromEntries(mapFiles.map((file) => [file.path, mapFacts([file])])) });
    return await commitFile(exec, root, DOCS_DIR, RENDER_COMMIT_SUBJECT);
  } catch (error) {
    if (error instanceof MemoryStoreError && error.code === "memory_store_missing") return false;
    await restoreDocs(exec, root);
    await writeRenderFailure({ ...failure, repo, error: errorText(error) });
    return false;
  }
}

/** Replaces `docsDir` whole by one `<name>.md` per entry of `pages`. */
async function writeDocs(docsDir: string, pages: Record<string, string>): Promise<void> {
  await rm(docsDir, { recursive: true, force: true });
  for (const [name, text] of Object.entries(pages)) {
    const path = join(docsDir, `${name}.md`);
    await mkdir(dirname(path), { recursive: true });
    await writeAtomic(path, text);
  }
}

async function restoreDocs(exec: Exec, root: string): Promise<void> {
  const tracked = await git(exec, root, ["ls-tree", "--name-only", "HEAD", "--", DOCS_DIR]);
  if (tracked !== "") await git(exec, root, ["checkout", "HEAD", "--", DOCS_DIR]);
  await git(exec, root, ["clean", "-fdq", "--", DOCS_DIR]);
}

async function writeRenderFailure(fields: Omit<RenderFailure, "id" | "at">): Promise<void> {
  const record: RenderFailure = { id: crypto.randomUUID(), ...fields, at: new Date().toISOString() };
  await mkdir(renderFailuresDir(), { recursive: true });
  await writeAtomic(join(renderFailuresDir(), `${record.id}.json`), JSON.stringify(record));
}

/** The render failures of merges `origin` declared. */
export async function renderFailuresOf(origin: string): Promise<SessionRenderFailure[]> {
  const names = await ifMissing(readdir(renderFailuresDir()), []);
  const failures: SessionRenderFailure[] = [];
  for (const name of names.filter((name) => name.endsWith(".json"))) {
    const failure = JSON.parse(await readFile(join(renderFailuresDir(), name), "utf8")) as RenderFailure;
    if (failure.origin === origin) failures.push({ ...failure, origin });
  }
  return failures;
}

function renderFailureNotice(failure: SessionRenderFailure): Notice {
  const title = `merge into ${failure.branch} landed without rendering .docs`;
  const rows = [
    { label: "repo", text: failure.repo },
    { label: "branch", text: failure.branch },
  ];
  return notice(`render:${failure.id}:failed`, failure.origin, title, () => card("action", "attention", title, { text: failure.error, rows }));
}

export const RENDER = feature({
  name: "render",
  actions: {},
  handlers: {},
  notices: (items) => (items as readonly SessionRenderFailure[]).map(renderFailureNotice),
});
