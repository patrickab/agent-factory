/**
 * One-time rewrite of every wave log from the `totals` event to the kept record (contract metrics `Kept`). Run it at
 * the deploy while no process appends to a wave log (wave runners stopped, pi-hosts and supervisor sessions restarted
 * on the new code), once per factory home; then delete it in a commit.
 * 1. Empties `<factoryHome>/cache/sessions`: summaries cached before the reader counted `usage` entries must not feed
 *    the kept records
 * 2. Removes the `totals` lines of every wave log linked from `wavesDir()`, seqs renumbered without a gap, then rebuilds
 *    the wave's kept fold and index entry (the fold refuses an unknown event kind)
 * 3. Records the kept record of every final wave from its session files; a wave that fails is printed with why, and
 *    the script ends non-zero
 * - Idempotent: a second run only appends fresh kept records
 */
import { existsSync, readdirSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { factoryHome } from "../src/base/settings.ts";
import { errorText, writeAtomic } from "../src/base/util.ts";
import { isWaveId, rebuildWaveState, wavePath, wavesDir } from "../src/wave/wave-store.ts";
import { recordWaveKept } from "../src/wave/wave-views.ts";
import { waveFinal } from "../src/wave/wave-record.ts";

type LogLine = { seq: number; data: { kind?: unknown } };

/** Removes the `totals` lines of the wave log at `path`, the later seqs moved up. */
async function removeTotals(path: string): Promise<void> {
  const content = await readFile(path, "utf8");
  const lines = content.split("\n").filter((text) => text.trim() !== "").map((text) => JSON.parse(text) as LogLine);
  const kept = lines.filter((line) => line.data.kind !== "totals");
  if (kept.length === lines.length) return;
  const renumbered = kept.map((line, index) => JSON.stringify({ ...line, seq: index + 1 }));
  await writeAtomic(path, `${renumbered.join("\n")}\n`);
}

await rm(join(factoryHome(), "cache", "sessions"), { recursive: true, force: true });
const ids = readdirSync(wavesDir()).filter(isWaveId);
const failures: string[] = [];
let recorded = 0;
for (const id of ids) {
  // A dangling link: its wave was removed.
  if (!existsSync(wavePath(id))) continue;
  await removeTotals(wavePath(id));
  const fold = await rebuildWaveState(id);
  if (!waveFinal(fold.stage)) continue;
  try {
    await recordWaveKept(id);
    recorded += 1;
  } catch (error) {
    failures.push(`${id} ${fold.tag}: ${errorText(error)}`);
  }
}
for (const failure of failures) console.error(`not recorded: ${failure}`);
console.log(`${recorded} of ${ids.length} waves have their kept record, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
