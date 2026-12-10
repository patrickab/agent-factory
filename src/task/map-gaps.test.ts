/** The map gaps of a change (`map-gaps.ts`), against a real git repo and memory-store under the case's root. */
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readPage, writeOverview, type Author } from "repo-map";
import { git, makeRepo, useCoreFixture } from "./core-test-kit.ts";
import { snapshotCommit } from "../base/git.ts";
import { mapGaps, type MapGaps } from "./map-gaps.ts";
import { runCommand } from "../base/run.ts";

useCoreFixture();

const STORE = "repo";
const CODER: Author = { role: "coder", id: "task-1" };

function writeFiles(repo: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
}

/** `src/a.ts` and `src/b.ts` with headers, `lib/c.ts` with one; `src` has an overview, `lib` and the root none. */
async function repoWithOverview(): Promise<string> {
  const repo = makeRepo();
  writeFiles(repo, { "src/a.ts": "/** A. */\nexport const a = 1;\n", "src/b.ts": "/** B. */\nexport const b = 2;\n", "lib/c.ts": "/** C. */\nexport const c = 3;\n" });
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "sources");
  await writeOverview({ store: STORE, repositoryDir: repo, directory: "src", base: null, author: CODER, text: "The sources." });
  return repo;
}

const none: MapGaps = { headerless: [], staleOverviews: [] };
const cases: { name: string; committed?: Record<string, string>; changed: Record<string, string>; confirm?: boolean; expected: MapGaps }[] = [
  { name: "a changed code file without header is a gap", changed: { "tools/new.ts": "export const n = 1;\n" }, expected: { headerless: ["tools/new.ts"], staleOverviews: [] } },
  { name: "a changed code file with a header is none", changed: { "tools/new.ts": "/** New. */\nexport const n = 1;\n" }, expected: none },
  { name: "changed .md and .json files are none", changed: { "tools/notes.md": "notes\n", "tools/data.json": "{}\n" }, expected: none },
  { name: "a test file is none", changed: { "tools/new.test.ts": "export {};\n" }, expected: none },
  {
    name: "an overview stale by a file the change added is a gap",
    changed: { "src/d.ts": "/** D. */\n" },
    expected: { headerless: [], staleOverviews: [{ directory: "src", reasons: [{ kind: "file_added", path: "src/d.ts" }] }] },
  },
  {
    name: "an overview stale by a header the change changed is a gap",
    changed: { "src/a.ts": "/** A, now different. */\nexport const a = 1;\n" },
    expected: { headerless: [], staleOverviews: [{ directory: "src", reasons: [{ kind: "header_changed", path: "src/a.ts" }] }] },
  },
  { name: "an overview stale only for a path outside the change is none", committed: { "src/a.ts": "/** A, changed before. */\n" }, changed: { "src/b.ts": "/** B. */\nexport const b = 22;\n" }, expected: none },
  { name: "a directory without overview is none", changed: { "lib/c.ts": "/** C, now different. */\n" }, expected: none },
  { name: "an overview the coder confirmed against its working tree is none", changed: { "src/d.ts": "/** D. */\n" }, confirm: true, expected: none },
];

test.each(cases)("$name", async ({ committed, changed, confirm, expected }) => {
  const repo = await repoWithOverview();
  if (committed) {
    writeFiles(repo, committed);
    git(repo, "commit", "--quiet", "-am", "outside the change");
  }
  writeFiles(repo, changed);
  if (confirm) {
    const commit = await snapshotCommit(runCommand, repo, "coder's snapshot");
    const { overview } = await readPage(repo, "src", { store: STORE, commit });
    await writeOverview({ store: STORE, repositoryDir: repo, directory: "src", base: overview!.version, author: CODER, commit });
  }

  const commit = await snapshotCommit(runCommand, repo, "turn's snapshot");
  expect(await mapGaps(repo, Object.keys(changed), { store: STORE, commit })).toEqual(expected);
});
