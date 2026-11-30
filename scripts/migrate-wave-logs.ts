/**
 * One-time conversion of every `wave.jsonl` into a log of the record primitive (`src/records.ts`): line 1 = the
 * declaration, every later line one event, as `event` actions; old names (advisor) rewritten to today's.
 * Run: `bun scripts/migrate-wave-logs.ts [root ...]` (default: the factory home and the memory store root).
 * Run once at deployment, before any wave starts; delete with its test afterwards.
 */
import { readdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import type { Action } from "../src/records.ts";
import { currentRoles, factoryHome } from "../src/settings.ts";
import { memoryStoreRoot } from "../src/store.ts";
import { jsonLines, writeAtomic } from "../src/util.ts";
import type { WaveDeclaration, WaveEvent } from "../src/waves.ts";

const WAVE_FILE = "wave.jsonl";

/** Every `wave.jsonl` under `root`, by real path; links are followed. */
async function findWaveFiles(root: string, found: Set<string>, visited = new Set<string>()): Promise<void> {
  const realRoot = await realpath(root).catch(() => null);
  if (realRoot === null || visited.has(realRoot)) return;
  visited.add(realRoot);
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.name === WAVE_FILE) found.add(await realpath(path));
    else if (entry.isDirectory()) await findWaveFiles(path, found, visited);
    else if (entry.isSymbolicLink()) {
      const target = await realpath(path).catch(() => null);
      if (target !== null && !target.endsWith(".jsonl")) await findWaveFiles(path, found, visited);
    }
  }
}

function currentDeclaration(declaration: WaveDeclaration): WaveDeclaration {
  const roles = declaration.overrides.roles;
  if (roles === undefined) return declaration;
  const overrides = { ...declaration.overrides, roles: currentRoles(roles) as typeof roles };
  return { ...declaration, overrides };
}

/** The event in today's names: `advised` -> `orchestrated`, stage `advising`, note by and contract key `advisor`. */
function currentEvent(stored: Record<string, unknown>): WaveEvent {
  const event = { ...stored };
  if (event.kind === "advised") event.kind = "orchestrated";
  if (event.kind === "stage" && event.stage === "advising") event.stage = "orchestrating";
  if (event.kind === "note" && event.by === "advisor") event.by = "orchestrator";
  if (event.kind === "contract" && "advisor" in event) {
    const { advisor, ...rest } = event;
    return { ...rest, orchestrator: advisor } as WaveEvent;
  }
  return event as WaveEvent;
}

/** The converted text of an old-format log; null when it is already converted. */
function convertWaveLog(text: string, file: string): string | null {
  const [first, ...rest] = jsonLines(text);
  if (first === undefined) throw new Error(`${file}: no declaration line`);
  if ("op" in first) return null;
  const declaration = currentDeclaration(first as unknown as WaveDeclaration);
  const events = rest.map(currentEvent);
  const declarationAction: Action = { seq: 1, at: declaration.createdAt, by: "factory", op: "event", data: { ...declaration } };
  const eventActions = events.map((event, index): Action => ({ seq: index + 2, at: event.at, by: "factory", op: "event", data: { ...event } }));
  return [declarationAction, ...eventActions].map((action) => `${JSON.stringify(action)}\n`).join("");
}

const roots = process.argv.length > 2 ? process.argv.slice(2) : [factoryHome(), memoryStoreRoot()];
const files = new Set<string>();
for (const root of roots) await findWaveFiles(root, files);
let converted = 0;
for (const file of files) {
  const text = convertWaveLog(await readFile(file, "utf8"), file);
  if (text === null) continue;
  await writeAtomic(file, text);
  converted++;
  console.log(`converted ${file}`);
}
console.log(`${converted} of ${files.size} wave logs converted`);
