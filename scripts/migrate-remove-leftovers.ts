/**
 * One-time removal of leftovers no code reads: `bun scripts/migrate-remove-leftovers.ts`, once at deploy; idempotent.
 * - Every `*.state.json` under the memory-store root and the factory home (old Log folds, the removed cache's files);
 *   a live `run/plan-state.json` ends in `-state.json` and stays
 * - The test stores leaked into the memory-store root (`repo`, `repo-<n>`, `plan-<uuid>`, ...) and the dead factory
 *   folders `agent-slots/`, `cwd/`, `render-failures/`
 * - Run only after every process on old code is restarted (pi-hosts, supervisor sessions): old memory-store code
 *   rewrites `<log>.state.json`, old factory code still writes into a `repo` store
 */
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { factoryHome } from "../src/base/settings.ts";
import { memoryStoreRoot } from "../src/base/store.ts";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const TEST_STORE = new RegExp(`^(repo|repo-\\d+|repo-goal-from|brainstorm-repo|plan-${UUID}|report-${UUID})$`);
// Git worktrees of served repositories may track a `*.state.json` of their own.
const IN_WORKTREE_FOLDER = /^(waves|pi-slots)\//;
const DEAD_FACTORY_FOLDERS = ["agent-slots", "cwd", "render-failures"];

const roots = [memoryStoreRoot(), factoryHome()].filter(existsSync);
const testStores = roots.includes(memoryStoreRoot())
  ? readdirSync(memoryStoreRoot(), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && TEST_STORE.test(entry.name))
      .map((entry) => join(memoryStoreRoot(), entry.name))
  : [];
const deadFolders = DEAD_FACTORY_FOLDERS.map((name) => join(factoryHome(), name)).filter(existsSync);
const leftovers = [...testStores, ...deadFolders];
for (const path of leftovers) rmSync(path, { recursive: true, force: true });

// Scanned after the folders are gone, so no file is listed twice; a Set because the roots may nest.
const stateFiles = new Set(
  roots.flatMap((root) =>
    readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((path) => path.endsWith(".state.json") && !IN_WORKTREE_FOLDER.test(path))
      .map((path) => join(root, path)),
  ),
);
for (const path of stateFiles) rmSync(path, { force: true });

const removed = [...leftovers, ...stateFiles];
for (const path of removed) console.log(`removed ${path}`);
console.log(`${removed.length} paths removed`);
