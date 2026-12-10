/**
 * One-time rewrite of the stored gate records into `GateStep`s (contract gate-runner): `bun scripts/migrate-gate-steps.ts`.
 * - Every linked wave's `gate` event: its old aggregate (`passed`, `wallMs`, `log`, `flaky`) becomes one step, so the
 *   fold answers the same `WaveGate`; `commit` and `baseRed` stay. The wave fold's new version replays each wave
 * - Every proof's `end` event: each old `ProofStep` becomes a step whose argv is `[command]`
 * - Idempotent: a record already of the new shape is left as it is; a line cut short by a crash is kept as it is
 * - Each log is rewritten under its memory-store lock (`<base>.lock`), so no append of a live runner is lost
 */
import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { GateStep } from "../src/task/gates.ts";
import { proofsDir } from "../src/task/gates-prove.ts";
import { withLock } from "../src/base/lock.ts";
import { writeAtomic } from "../src/base/util.ts";
import { isWaveId, wavesDir } from "../src/wave/wave-store.ts";

const LOCK_WAIT_MS = 30_000;

type OldWaveGate = { kind: "gate"; passed: boolean; wallMs: number; log: string | null; flaky?: string[] };
type OldProofStep = { command: string; passed: boolean; wallMs: number; flaky: string[] };
type LogLine = { op: string; data: Record<string, unknown> };

function migratedStep(argv: string[], passed: boolean, durationMs: number, outputTail: string, flaky: readonly string[] | undefined): GateStep {
  const step: GateStep = { argv, exitCode: passed ? 0 : 1, killed: false, durationMs, outputTail };
  if (flaky !== undefined && flaky.length > 0) step.flaky = [...flaky];
  return step;
}

/** An old wave `gate` event as one step; null for any other event. */
function migratedWaveEvent({ op, data }: LogLine): Record<string, unknown> | null {
  const isOldGate = op === "event" && data.kind === "gate" && !Array.isArray(data.steps);
  if (!isOldGate) return null;
  const { passed, wallMs, log, flaky, ...context } = data as OldWaveGate & Record<string, unknown>;
  return { ...context, steps: [migratedStep([], passed, wallMs, log ?? "", flaky)] };
}

/** An old proof `end` event with `GateStep`s; null for any other action. */
function migratedProofEnd({ op, data }: LogLine): Record<string, unknown> | null {
  const steps = data.steps as Record<string, unknown>[] | undefined;
  const isOldEnd = op === "event" && Array.isArray(steps) && steps.some((step) => "command" in step);
  if (!isOldEnd) return null;
  const oldSteps = steps as OldProofStep[];
  return { ...data, steps: oldSteps.map((step) => migratedStep([step.command], step.passed, step.wallMs, "", step.flaky)) };
}

/** Rewrites the actions of the log `file` that `migrate` changes; answers whether it changed any. */
async function rewriteLog(file: string, migrate: (line: LogLine) => Record<string, unknown> | null): Promise<boolean> {
  const lockPath = `${file.slice(0, -".jsonl".length)}.lock`;
  return withLock(lockPath, `log ${file} is busy`, LOCK_WAIT_MS, async () => {
    let changed = false;
    const lines = (await readFile(file, "utf8")).split("\n").map((text) => {
      let line: LogLine;
      try {
        line = JSON.parse(text) as LogLine;
      } catch {
        return text;
      }
      const data = migrate(line);
      if (data === null) return text;
      changed = true;
      return JSON.stringify({ ...line, data });
    });
    if (changed) await writeAtomic(file, lines.join("\n"));
    return changed;
  });
}

const waveLogs = existsSync(wavesDir())
  ? readdirSync(wavesDir())
      .filter(isWaveId)
      .map((id) => join(wavesDir(), id, "wave.jsonl"))
      .filter(existsSync)
  : [];
const proofLogs = existsSync(proofsDir())
  ? readdirSync(proofsDir())
      .filter((name) => name.endsWith(".jsonl"))
      .map((name) => join(proofsDir(), name))
  : [];

let rewritten = 0;
for (const file of waveLogs) if (await rewriteLog(file, migratedWaveEvent)) rewritten++;
for (const file of proofLogs) if (await rewriteLog(file, migratedProofEnd)) rewritten++;
console.log(`${rewritten} of ${waveLogs.length} wave and ${proofLogs.length} proof logs rewritten`);
