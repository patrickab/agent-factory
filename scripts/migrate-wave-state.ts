/**
 * One-time migration to the kept wave state: `bun scripts/migrate-wave-state.ts`, once at deploy.
 * - For every wave linked from `wavesDir()`: replays its log, writes its `fold.json` and its repository's index entry
 *   (`rebuildWaveState` in `src/waves.ts`, under the wave's log lock); an ended wave older than the window gets none
 * - Run before `scripts/migrate-plan-log.ts`, which refuses to run while a linked wave has no `fold.json`
 * - Idempotent: a second run writes the same state
 */
import { readdir } from "node:fs/promises";
import { ifMissing } from "../src/util.ts";
import { isWaveId, wavesDir } from "../src/wave-poke.ts";
import { rebuildWaveState } from "../src/waves.ts";

const waveIds = (await ifMissing(readdir(wavesDir()), [])).filter(isWaveId);
for (const id of waveIds) {
  const fold = await rebuildWaveState(id);
  console.log(`${id} ${fold.tag}: ${fold.stage}`);
}
console.log(`${waveIds.length} waves written`);
