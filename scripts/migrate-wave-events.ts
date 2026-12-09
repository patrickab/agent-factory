/**
 * One-time: drops the wave events of kinds the fold no longer knows (`held`, `recut`, ...) from every wave log.
 * Other lines stay byte-identical; each file is replaced atomically under the wave's log lock.
 * Run once at the deploy (`bun scripts/migrate-wave-events.ts`), then delete this script.
 */
import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { withLock } from "../src/lock.ts";
import { ifMissing, writeAtomic } from "../src/util.ts";
import { isWaveId, waveLogLockPath, wavePath, wavesDir } from "../src/wave-poke.ts";

const KNOWN_KINDS = new Set([
  "tasks", "task", "stage", "start", "proof", "orchestrated", "gate", "review", "task_review", "merge", "points", "contract",
  "update", "message", "told", "orchestrator_launch", "launch", "conflict", "note", "ruling", "timeout",
]);
const LOCK_WAIT_MS = 10_000;

/** The event kind of a log line (undefined: the declaration or an empty line). */
function eventKind(line: string): string | undefined {
  if (!line.trim()) return undefined;
  return JSON.parse(line).data?.kind;
}

for (const id of readdirSync(wavesDir()).filter(isWaveId)) {
  const file = wavePath(id);
  await withLock(waveLogLockPath(id), `wave ${id} is busy`, LOCK_WAIT_MS, async () => {
    const original = await ifMissing(readFile(file, "utf8"), undefined);
    if (original === undefined) return;
    const dropped: Record<string, number> = {};
    const kept = original.split("\n").filter((line) => {
      const kind = eventKind(line);
      if (kind === undefined || KNOWN_KINDS.has(kind)) return true;
      dropped[kind] = (dropped[kind] ?? 0) + 1;
      return false;
    });
    if (Object.keys(dropped).length === 0) return;
    await writeAtomic(file, kept.join("\n"));
    console.log(`migrated ${file}: dropped ${JSON.stringify(dropped)}`);
  });
}
