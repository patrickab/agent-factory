/**
 * One-time removal of the files the factory's own wave lock left (contract wave-log-append):
 * `bun scripts/remove-wave-fold-files.ts`, once at deploy, after `migrate-wave-specifications.ts`.
 * - `fold.json` of every wave home (plan stores' `run/waves/...`, the factory home's `homes/...`): memory-store builds
 *   the kept fold `wave.fold` at the wave's first read
 * - Leftover `<id>.log.lock` in the waves dir and `notified-claim.lock` in the factory home; `<id>.changed` stays
 * - Idempotent: prints each file it removed
 */
import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { factoryHome } from "../src/settings.ts";
import { memoryStoreRoot } from "../src/store.ts";
import { wavesDir } from "../src/wave-poke.ts";

/** The paths under `root` matching `pattern`, none when `root` is missing. */
function matches(root: string, pattern: string): string[] {
  if (!existsSync(root)) return [];
  return [...new Bun.Glob(pattern).scanSync({ cwd: root, absolute: true, onlyFiles: true })];
}

const isInWaveHome = (path: string): boolean => existsSync(join(dirname(path), "wave.jsonl"));
const foldFiles = [...matches(memoryStoreRoot(), "**/run/waves/**/fold.json"), ...matches(join(factoryHome(), "homes"), "**/fold.json")].filter(isInWaveHome);
const lockFiles = [...matches(wavesDir(), "*.log.lock"), ...matches(factoryHome(), "notified-claim.lock")];

for (const path of [...foldFiles, ...lockFiles]) {
  rmSync(path, { force: true });
  console.log(`removed ${path}`);
}
