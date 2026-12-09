/**
 * One-time migration to the kept wave totals: `bun scripts/migrate-wave-totals.ts`, once at deploy.
 * - For every ended wave linked from `wavesDir()` without `totals` in its fold: one `lookWave`, then its `totals` event
 *   (`recordWaveTotals` in `src/wave-views.ts`)
 * - Idempotent: a wave that has its totals is skipped
 */
import { recordWaveTotals } from "../src/wave-views.ts";
import { readWaveFolds, waveFinal } from "../src/waves.ts";

const folds = await readWaveFolds();
const missing = folds.filter((fold) => waveFinal(fold.stage) && fold.totals === undefined);
for (const fold of missing) {
  await recordWaveTotals(fold.id);
  console.log(`${fold.id} ${fold.tag}: totals recorded`);
}
console.log(`${missing.length} of ${folds.length} waves given their totals`);
