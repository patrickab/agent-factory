/**
 * One-time backfill for the session totals: `bun scripts/backfill-session-totals.ts`, once at deploy; the supervisor deletes it after.
 * - Every final wave linked from `wavesDir()` whose kept totals are missing or lack the new fields: `recordWaveTotals` once
 * - Every task record whose repo lies under the system temp dir and no longer exists (leaked by tests): removed with its log and lock
 * - Idempotent: a second run finds nothing to change
 */
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { listTasks, removeTask } from "../src/tasks.ts";
import { recordWaveTotals } from "../src/wave-views.ts";
import { readWaveFolds, waveFinal } from "../src/waves.ts";

const tempRoot = join(tmpdir(), sep);
let changes = 0;

const folds = await readWaveFolds();
const stale = folds.filter((fold) => waveFinal(fold.stage) && (fold.totals === undefined || fold.totals.doneTaskTime === undefined));
for (const fold of stale) {
  await recordWaveTotals(fold.id).catch((error: unknown) => {
    throw new Error(`wave ${fold.id} ${fold.tag}: recording totals failed`, { cause: error });
  });
  console.log(`wave ${fold.id} ${fold.tag}: totals recorded`);
  changes++;
}

const leaked = (await listTasks()).filter((task) => task.repo.startsWith(tempRoot) && !existsSync(task.repo));
for (const task of leaked) {
  await removeTask(task.id);
  console.log(`task ${task.id} (${task.repo}): removed`);
  changes++;
}

console.log(`${changes} changes: ${stale.length} of ${folds.length} waves given totals, ${leaked.length} leaked task records removed`);
