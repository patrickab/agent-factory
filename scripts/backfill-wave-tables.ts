/**
 * One-time backfill of `Kept.table` (contract agent-table): `bun scripts/backfill-wave-tables.ts`, run once by the
 * promotion; the supervisor deletes it later.
 * - A final wave whose last `kept` event has no table gets one, computed now from what is left of its records and
 *   session files (`computeWaveTable`, the one builder; a missing session gives a row of unknown figures)
 * - The table is computed before the log's lock is taken: the look reads the fold, which may take that same lock
 * - Under the log's lock (`wave.lock`, memory-store's) the kept line is rewritten in one atomic write; every other line
 *   stays byte for byte. The kept fold `wave.fold` is removed first: its seq still matches the log, so it would never
 *   be rebuilt, and a reader that finds it missing waits on the lock and folds the new log
 * - A wave with a table is left untouched, so a second run changes nothing
 */
import { existsSync } from "node:fs";
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { WaveTable } from "../src/answers.ts";
import { withLock } from "../src/base/lock.ts";
import { ifMissing, writeAtomic } from "../src/base/util.ts";
import { computeWaveTable } from "../src/wave/wave-table.ts";
import { isWaveId, readWave, waveDir, wavePath, wavesDir } from "../src/wave/wave-store.ts";
import { lookWave } from "../src/wave/wave-views.ts";

const LOG_LOCK_WAIT_MS = 30_000;

/** A line of a wave log: a memory-store action whose `data` is the wave event. */
type LogLine = { data?: { kind?: unknown; table?: unknown } };

/** The parsed line, or null for one a crash cut short (the log's reads skip it too, so it stays as it is). */
function parsedLine(text: string): LogLine | null {
  try {
    return JSON.parse(text) as LogLine;
  } catch {
    return null;
  }
}

/** Whether the wave's fold holds a kept record without a table: the records written before the table existed. */
async function lacksTable(waveId: string): Promise<boolean> {
  const { kept } = (await readWave(waveId)).fold;
  // SAFETY: `table` is required in `Kept` now; kept records written before it lack it.
  return kept !== undefined && (kept as { table?: WaveTable }).table === undefined;
}

/** Sets the table on the wave's last kept event when it has none; resolves with whether it did. */
async function backfillWave(waveId: string): Promise<boolean> {
  if (!(await lacksTable(waveId))) return false;
  const table = await computeWaveTable(await lookWave(waveId));
  return withLock(join(waveDir(waveId), "wave.lock"), `wave ${waveId} log is busy`, LOG_LOCK_WAIT_MS, async () => {
    const texts = (await readFile(wavePath(waveId), "utf8")).split("\n");
    const keptIndex = texts.map(parsedLine).findLastIndex((line) => line?.data?.kind === "kept");
    const keptLine = parsedLine(texts[keptIndex] as string) as LogLine & { data: Record<string, unknown> };
    if (keptLine.data.table !== undefined) return false;
    texts[keptIndex] = JSON.stringify({ ...keptLine, data: { ...keptLine.data, table } });
    await rm(join(waveDir(waveId), "wave.fold"), { force: true });
    await writeAtomic(wavePath(waveId), texts.join("\n"));
    return true;
  });
}

const waveIds = (await ifMissing(readdir(wavesDir()), [])).filter(isWaveId);
let filledTotal = 0;
let doneTotal = 0;
let failedTotal = 0;
for (const waveId of waveIds) {
  // A dangling link: its wave was removed.
  if (!existsSync(wavePath(waveId))) continue;
  try {
    if (await backfillWave(waveId)) filledTotal += 1;
    else doneTotal += 1;
  } catch (error) {
    failedTotal += 1;
    console.error(`wave ${waveId} failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
console.log(`${waveIds.length} waves: ${filledTotal} got their table, ${doneTotal} were already done, ${failedTotal} failed`);
if (failedTotal > 0) process.exit(1);
