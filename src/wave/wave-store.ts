/**
 * A wave's files and runner: its log with the kept fold, the per-repository index, the markers, the plan-store scans
 * and the poke that makes its runner look at it again. The fold itself is `wave-record.ts`.
 * - A wave's home holds what stays after a removal: `wave.jsonl`, `reviews/`, `sessions/`; `wavesDir()` holds what
 *   runs: the link `wavesDir()/<id>` to the home (`wavePath` reads the log through it), the runner's log `<id>.log`
 *   (not the wave's log), lock, the change marker and the poke marker
 * - One log of the record primitive (`memory-store`'s log) per wave: only `event` actions, seq 1 the declaration,
 *   every later one a wave event
 * - The state is the log's kept fold (`WAVE_FOLD`: `{ declaration, fold }`), which memory-store writes beside the log
 *   under the log's own lock and rebuilds when it lags the log: readers never fold. The task states join it in the views
 * - `appendWaveEvents` is a compare-and-append (`Log.appendWith`): appends never interleave, and a line cut short by a
 *   crash is skipped by the primitive's reads
 * - Per repository an index of its waves, `wavesDir()/index/<repo>.json`: open ones null, final ones the time of their
 *   latest event, kept `RECENT_WAVES_MS` from it; `listWaves` reads it instead of every wave ever written. Updated after an append, under its
 *   own lock, never under the log's
 * - Every append rewrites the empty marker `wavesDir()/<id>.changed` (`waveChangedPath`): the notifier watches
 *   `wavesDir()`, while the log lies in the wave's home
 * - `pokeWave` writes the poke marker first: a live runner that holds the lock sees it and looks again before it ends
 * - A wave's syncs (`WaveSync`, contract target-sync) lie in `syncs.jsonl` in its home, never as wave
 *   events: an older release's fold throws on an unknown kind. One `appendFile` per sync; a line cut short is skipped
 */
import { appendFile, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { Log, record, type Fold } from "memory-store";
import type { DecisionAsk, WaveDeclaration, WaveDependency } from "../answers.ts";
import type { FactoryCard } from "../base/card.ts";
import type { SlotDependencies } from "../pool/pi-slots-folder.ts";
import { factoryHome } from "../base/settings.ts";
import { lockFile, lockRunner, startRunner, withLock } from "../base/lock.ts";
import { stopProcesses, type RunnerEnv } from "../base/spawn.ts";
import { memoryStoreRoot } from "../base/store.ts";
import { listTasks, tagInGroup, type TaskRecord } from "../task/tasks.ts";
import { byId, errorText, FactoryError, ifMissing, isBusy, oneLine, readJsonl, short, writeAtomic } from "../base/util.ts";
import { applyWaveEvent, initialFold, waveFinal, type NewWaveEvent, type WaveEvent, type WaveFile, type WaveFold } from "./wave-record.ts";

// `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is not this directory.
export const WAVE_RUNNER_PATH = join(import.meta.dirname, "wave-runner.ts");

/** Wave ids have the shape of task ids (`crypto.randomUUID`): never a path separator. */
const WAVE_ID = /^[0-9a-f-]{36}$/;

export function isWaveId(id: string): boolean {
  return WAVE_ID.test(id);
}

export function wavesDir(): string {
  return join(factoryHome(), "waves");
}

/** A new wave's home: `<store>/run/waves/<tag>/<id 8>` when its plan's store exists, else `<factory home>/homes/<tag>/<id 8>`. */
export function waveHome(wave: { id: string; tag: string; plan: string | null }): string {
  const store = wave.plan ? join(memoryStoreRoot(), wave.plan) : null;
  const root = store !== null && existsSync(store) ? join(store, "run", "waves") : join(factoryHome(), "homes");
  return join(root, wave.tag, wave.id.slice(0, 8));
}

/** The wave's entry in `wavesDir()`: a link to its home. */
export function waveDir(id: string): string {
  return join(wavesDir(), id);
}

export function wavePath(id: string): string {
  return join(waveDir(id), "wave.jsonl");
}

/** Where the detached runner of a wave writes its stdout and stderr. */
export function waveLogPath(id: string): string {
  return join(wavesDir(), `${id}.log`);
}

/** The wave runner's lock: whoever holds it is the wave's one runner. */
export function waveLockPath(id: string): string {
  return join(wavesDir(), `${id}.lock`);
}

/** Rewritten empty after every append to the wave's log (`appendWaveEvents`): a watch of `wavesDir()` hears it. */
export function waveChangedPath(id: string): string {
  return join(wavesDir(), `${id}.changed`);
}

/** The poke marker: present while a poke has not been looked at yet. */
export function wavePokePath(id: string): string {
  return join(wavesDir(), `${id}.poke`);
}

/** The reviewer's sessions and patch files of the wave. */
export function waveReviewsDir(id: string): string {
  return join(waveDir(id), "reviews");
}

/** Takes the wave runner's lock for this process: a `busy` FactoryError while a live runner holds it. */
export async function lockWave(id: string): Promise<void> {
  await lockFile(waveLockPath(id), `wave ${id.slice(0, 8)} has a runner`);
}

/**
 * Makes the wave's runner look at the wave: the marker, then a new runner with `env` (default `process.env`) unless a
 * live one holds the wave's lock. Resolves with true when it started a runner.
 */
export async function pokeWave(id: string, env: RunnerEnv = process.env): Promise<boolean> {
  if (!isWaveId(id)) throw new Error(`${id} is not a wave id`);
  await mkdir(wavesDir(), { recursive: true });
  // The marker first: a runner that holds the lock now looks for it after it let the lock go.
  await writeFile(wavePokePath(id), "", "utf8");
  try {
    await lockWave(id);
  } catch (error) {
    if (isBusy(error)) return false;
    throw error;
  }
  await startRunner({ lock: waveLockPath(id), argv: [WAVE_RUNNER_PATH, id], env, log: waveLogPath(id), cwd: import.meta.dirname });
  return true;
}

/** Pokes the wave's runner; a runner that cannot start is `failed`. */
export async function pokeWaveRunner(id: string, env?: RunnerEnv): Promise<void> {
  try {
    await pokeWave(id, env);
  } catch (error) {
    throw new FactoryError("failed", `wave ${short(id)}: its runner did not start (${oneLine(errorText(error))}); a later poke tries again`);
  }
}

/** The wave's live runner: the holder of its lock (`lockRunner`), named by the wave id; as a list. */
export async function liveWaveRunners(id: string): Promise<number[]> {
  const pid = isWaveId(id) ? await lockRunner(waveLockPath(id), id) : null;
  return pid === null ? [] : [pid];
}

/** Ends the wave's runners (SIGTERM: the runner cancels its commands and lets the lock go). */
export function stopWaveRunners(id: string): Promise<void> {
  return stopProcesses(() => liveWaveRunners(id), `the runner of wave ${id}`);
}

export async function clearPoke(id: string): Promise<void> {
  await rm(wavePokePath(id), { force: true });
}

/** How long an index update waits for the index lock before the index counts as busy. */
const INDEX_LOCK_WAIT_MS = 10_000;

/** How long a final wave, from its last write, stays in the default listing and in its repository's index. */
export const RECENT_WAVES_MS = 24 * 60 * 60 * 1000;

const LOG_FILE = "wave.jsonl";
/** Where memory-store keeps the log's fold: `<base>.fold` beside `wave.jsonl`. */
const KEPT_FOLD_FILE = "wave.fold";

const WAVE_RECORD = record("wave", { describe: "A wave's declaration and the events its state folds from", fields: {} });

/** The kept state of a wave: null before its declaration (seq 1). */
type WaveState = { declaration: WaveDeclaration; fold: WaveFold } | null;

const WAVE_FOLD: Fold<WaveState> = {
  // A new version whenever `applyWaveEvent` or `WaveFold` changes: memory-store then replays each wave once.
  version: "4",
  initial: null,
  // Steps in place: memory-store hands each fold a state of its own, parsed from its file or replayed from `initial`.
  step(state, action) {
    if (state === null) {
      // SAFETY: seq 1 of a wave log is the declaration createWave wrote.
      const declaration = action.data as unknown as WaveDeclaration;
      return { declaration, fold: initialFold(declaration) };
    }
    // SAFETY: every later action is a wave event appendWaveEvents wrote.
    applyWaveEvent(state.fold, state.declaration, action.data as unknown as WaveEvent);
    return state;
  },
};

/**
 * Which waves `listWaves` reads.
 * - `scope`: `open` the index's open waves, `recent` (default) those and the final ones last written within `RECENT_WAVES_MS`,
 *   `all` every wave linked from `wavesDir()`
 * - `plan`, `ids`: those waves whatever `scope` says; `repo`, `tag` (and `plan`, `ids` when both are given) narrow
 */
export type WaveFilter = { repo?: string; plan?: string; ids?: string[]; tag?: string; scope?: "open" | "recent" | "all" };

type WaveLog = Log<Record<string, never>, WaveState>;

function logAt(path: string): WaveLog {
  return new Log(WAVE_RECORD, path, {}, { fold: WAVE_FOLD });
}

function waveLog(id: string): WaveLog {
  return logAt(wavePath(id));
}

function indexPath(repo: string): string {
  return join(wavesDir(), "index", `${encodeURIComponent(repo)}.json`);
}

/** `state` of a declared wave; a log without its declaration throws. */
function declaredState(state: WaveState | undefined, id: string): NonNullable<WaveState> {
  if (state == null) throw new Error(`wave ${id}: the declaration is missing or corrupt`);
  return state;
}

async function keptState(log: WaveLog, id: string): Promise<NonNullable<WaveState> & { seq: number }> {
  const { seq, state } = await log.folded();
  return { seq, ...declaredState(state, id) };
}

/** Makes a new wave's home with its log holding its declaration and its index entry, then links it from `wavesDir()`. Throws when the wave exists. */
export async function createWave(declaration: WaveDeclaration): Promise<void> {
  if (!isWaveId(declaration.id)) throw new Error(`${declaration.id} is not a wave id`);
  const home = waveHome(declaration);
  await mkdir(home, { recursive: true });
  // Exclusive create: an existing wave throws; the link comes last, it makes the wave visible.
  await writeFile(join(home, LOG_FILE), "", { encoding: "utf8", flag: "wx" });
  const log = logAt(join(home, LOG_FILE));
  await log.event({ ...declaration }, "factory");
  await syncIndex(declaration.id, log);
  await mkdir(wavesDir(), { recursive: true });
  await symlink(home, waveDir(declaration.id));
}

/** Appends one event to an existing wave. Returns the event as written. */
export async function appendWaveEvent(id: string, event: NewWaveEvent): Promise<WaveEvent> {
  const [written] = (await appendWaveEvents(id, [event])) ?? [];
  return written;
}

/**
 * Appends events to an existing wave in one write under its log's lock. `events` may be a function of the wave's fold
 * read under that lock (a compare-and-append): it returns the events, or null to append nothing; it may throw, and it
 * never appends to the same wave (it would wait on the lock it runs inside). Returns the events as written, null when
 * the function returned null.
 */
export async function appendWaveEvents(id: string, events: NewWaveEvent[] | ((fold: WaveFold) => NewWaveEvent[] | null | Promise<NewWaveEvent[] | null>)): Promise<WaveEvent[] | null> {
  if (!isWaveId(id)) throw new FactoryError("not_found", `${id} is not a wave id`);
  if ((await ifMissing(stat(wavePath(id)), null)) === null) throw new FactoryError("not_found", `no wave ${id}`);
  const log = waveLog(id);
  const appended = await log.appendWith(async (view) => {
    const chosen = typeof events === "function" ? await events(declaredState(view.fold, id).fold) : events;
    if (chosen === null) return null;
    const at = new Date().toISOString();
    return chosen.map((event) => ({ op: "event", data: { ...event, at: event.at ?? at } }));
  }, "factory");
  if (appended === null) return null;
  await writeFile(waveChangedPath(id), "", "utf8");
  await syncIndex(id, log);
  // SAFETY: the actions are the events just built from `chosen`.
  return appended.map((action) => action.data as unknown as WaveEvent);
}

/** A move of the wave's branch its tasks sync to (contract target-sync). */
export interface WaveSync {
  at: string;
  /** The wave branch's tip the record is about (moved by a merge of its source or of a task): tasks of the wave merge exactly this commit. */
  commit: string;
  /** The orchestrator's message (syncMessage plus the affected task keys with their files and predicted conflicts); null: no task affected, silent. */
  message: string | null;
}

const syncsPath = (waveId: string): string => join(waveDir(waveId), "syncs.jsonl");

export async function appendWaveSync(waveId: string, sync: WaveSync): Promise<void> {
  await appendFile(syncsPath(waveId), `${JSON.stringify(sync)}\n`);
}

/** Oldest first; [] when none. */
export async function readWaveSyncs(waveId: string): Promise<WaveSync[]> {
  return readJsonl<WaveSync>(syncsPath(waveId));
}

/** The wave's file. A missing wave is a `not_found` `FactoryError`; a log without its declaration an `Error` naming it. */
export async function readWave(id: string): Promise<WaveFile> {
  if (!isWaveId(id)) throw new FactoryError("not_found", `${id} is not a wave id`);
  if ((await ifMissing(stat(wavePath(id)), null)) === null) throw new FactoryError("not_found", `no wave ${id}`);
  const log = waveLog(id);
  return waveFileOf(await keptState(log, id), log);
}

/**
 * The waves `filter` chooses (`WaveFilter`), oldest first; waves declared in the same millisecond by id (stable, not
 * their declaration order), never in the varying order the directories are read in. A wave whose link dangles is left out.
 */
export async function listWaves(filter: WaveFilter = {}): Promise<WaveFile[]> {
  const chosen = await chosenWaves(filter);
  const isWanted = ({ declaration }: WaveFile): boolean =>
    (filter.repo === undefined || declaration.repo === filter.repo) &&
    (filter.tag === undefined || tagInGroup(declaration.tag, filter.tag)) &&
    (filter.plan === undefined || declaration.plan === filter.plan) &&
    (filter.ids === undefined || filter.ids.includes(declaration.id));
  const declarationOrder = (a: WaveFile, b: WaveFile): number =>
    a.declaration.createdAt.localeCompare(b.declaration.createdAt) || a.declaration.id.localeCompare(b.declaration.id);
  return chosen.filter(isWanted).sort(declarationOrder);
}

async function chosenWaves(filter: WaveFilter): Promise<WaveFile[]> {
  if (filter.ids !== undefined) return readLinkedWaves(filter.ids);
  if (filter.plan !== undefined) return planWaves(filter.plan);
  const scope = filter.scope ?? "recent";
  if (scope === "all") return readLinkedWaves((await ifMissing(readdir(wavesDir()), [])).filter(isWaveId));
  return readLinkedWaves(await indexedWaveIds(filter.repo, scope));
}

async function readLinkedWaves(ids: readonly string[]): Promise<WaveFile[]> {
  const waves: WaveFile[] = [];
  for (const id of ids) {
    const wave = await readWave(id).catch((error: unknown) => {
      if (error instanceof FactoryError && error.code === "not_found") return undefined;
      throw error;
    });
    if (wave !== undefined) waves.push(wave);
  }
  return waves;
}

/** The plan name of a store `<repo dir>/<plan name>`. */
export function planNameOf(store: string): string {
  return store.slice(store.indexOf("/") + 1);
}

/** The `.deps` links of a wave's pi-slots: its declaration's dependencies as shared checkouts of its plan; undefined without a plan. */
export function waveSlotDependencies(wave: Pick<WaveDeclaration, "plan" | "dependencies">): SlotDependencies | undefined {
  if (wave.plan === null) return undefined;
  return { plan: planNameOf(wave.plan), dependencies: wave.dependencies ?? [] };
}

/** The plan store's dependencies: those of its most recently declared wave that has any; [] when none has. */
export async function storeDependencies(store: string): Promise<WaveDependency[]> {
  const waves = await listWaves({ plan: store });
  const latest = waves.findLast(({ declaration }) => (declaration.dependencies ?? []).length > 0);
  return latest?.declaration.dependencies ?? [];
}

/** The waves whose home lies in the plan store `store` and that are still linked from `wavesDir()`. */
async function planWaves(store: string): Promise<WaveFile[]> {
  const waves: WaveFile[] = [];
  for (const home of await waveHomesUnder(join(memoryStoreRoot(), store, "run", "waves"))) {
    const log = logAt(join(home, LOG_FILE));
    const { seq, state } = await log.folded();
    // A home is named by the first 8 characters of its wave's id; a wave still being created has no declaration
    // yet, and the link to its home comes last.
    if (state == null) continue;
    const isLinked = (await ifMissing(stat(waveDir(state.declaration.id)), null)) !== null;
    if (isLinked) waves.push(await waveFileOf({ seq, ...state }, log));
  }
  return waves;
}

/** The wave homes in `dir` and below: the directories holding a wave log (nested by the waves' tags). */
async function waveHomesUnder(dir: string): Promise<string[]> {
  const entries = await ifMissing(readdir(dir, { withFileTypes: true }), []);
  if (entries.some((entry) => entry.name === LOG_FILE)) return [dir];
  const subdirs = entries.filter((entry) => entry.isDirectory()).map((entry) => join(dir, entry.name));
  return (await Promise.all(subdirs.map(waveHomesUnder))).flat();
}

/** The kept fold of every wave linked from `wavesDir()`: one read of its kept fold each while current. A dangling link is left out. */
export async function readWaveFolds(): Promise<WaveFold[]> {
  const ids = (await ifMissing(readdir(wavesDir()), [])).filter(isWaveId);
  const folds = await Promise.all(
    ids.map(async (id) => ((await ifMissing(stat(wavePath(id)), null)) === null ? [] : [(await keptState(waveLog(id), id)).fold])),
  );
  return folds.flat();
}

/** The ids of the open waves (and with `recent` the final ones last written within the window) of `repo`, of every repository without one. */
async function indexedWaveIds(repo: string | undefined, scope: "open" | "recent"): Promise<string[]> {
  const indexFiles = repo !== undefined ? [indexPath(repo)] : (await ifMissing(readdir(join(wavesDir(), "index")), [])).filter((name) => name.endsWith(".json")).map((name) => join(wavesDir(), "index", name));
  const ids: string[] = [];
  const now = Date.now();
  for (const path of indexFiles) {
    for (const [id, endedAt] of Object.entries(await readIndex(path))) {
      const isChosen = scope === "open" ? endedAt === null : !isWrittenBeforeWindow(endedAt, now);
      if (isChosen) ids.push(id);
    }
  }
  return ids;
}

function isWrittenBeforeWindow(lastWriteAt: string | null, now: number): boolean {
  return lastWriteAt !== null && Date.parse(lastWriteAt) < now - RECENT_WAVES_MS;
}

async function readIndex(path: string): Promise<Record<string, string | null>> {
  const text = await ifMissing(readFile(path, "utf8"), "{}");
  try {
    return JSON.parse(text) as Record<string, string | null>;
  } catch (error) {
    throw new Error(`the wave index ${path} is corrupt: ${errorText(error)}`);
  }
}

/**
 * Changes a repository's index under its own lock, dropping the entries last written before the window. Never taken under a
 * wave log's lock.
 */
async function updateIndex(path: string, change: (entries: Record<string, string | null>) => void | Promise<void>): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await withLock(`${path}.lock`, `the wave index ${path} is busy, try again`, INDEX_LOCK_WAIT_MS, async () => {
    const entries = await readIndex(path);
    await change(entries);
    const now = Date.now();
    const kept = Object.entries(entries).filter(([, endedAt]) => !isWrittenBeforeWindow(endedAt, now));
    await writeAtomic(path, JSON.stringify(Object.fromEntries(kept)));
  });
}

/** The wave's index entry from its newest fold: null while open, else the time of its latest event. */
async function indexEntryOf(id: string, log: WaveLog): Promise<string | null> {
  const { seq, fold } = await keptState(log, id);
  if (!waveFinal(fold.stage)) return null;
  const [latest] = await log.since(seq - 1);
  // SAFETY: a final wave's latest action is a wave event appendWaveEvents wrote.
  return (latest.data as unknown as WaveEvent).at;
}

/** Sets the wave's index entry when the index disagrees: a final wave counts from its last write, so a write after its end brings it back. */
async function syncIndex(id: string, log: WaveLog): Promise<void> {
  const { fold } = await keptState(log, id);
  const entry = await indexEntryOf(id, log);
  if ((await readIndex(indexPath(fold.repo)))[id] === entry) return;
  await updateIndex(indexPath(fold.repo), async (entries) => {
    // Read again under the index's lock: of two appends racing here, the later one writes the newest fold's entry.
    entries[id] = await indexEntryOf(id, log);
  });
}

/** The wave's file from its kept fold: the log's events up to the fold's seq, the declaration (seq 1) left out. */
async function waveFileOf(state: NonNullable<WaveState> & { seq: number }, log: WaveLog): Promise<WaveFile> {
  const actions = await log.since(1);
  // SAFETY: every action after seq 1 is a wave event appendWaveEvents wrote.
  const events = actions.filter((action) => action.seq <= state.seq).map((action) => action.data as unknown as WaveEvent);
  return { declaration: state.declaration, fold: state.fold, events };
}

/** Removes the wave's link, its index entry, its runner log, its lock, its change and poke markers. Its home, tasks and branch stay. */
export async function removeWave(id: string): Promise<void> {
  if (!isWaveId(id)) return;
  // Every index: a wave whose home is gone no longer tells its repository.
  for (const name of await ifMissing(readdir(join(wavesDir(), "index")), [])) {
    if (!name.endsWith(".json")) continue;
    const path = join(wavesDir(), "index", name);
    if (id in (await readIndex(path))) await updateIndex(path, (entries) => {
      delete entries[id];
    });
  }
  for (const path of [waveDir(id), waveLogPath(id), waveLockPath(id), waveChangedPath(id), wavePokePath(id)]) await rm(path, { recursive: true, force: true });
}

/**
 * Replays the wave's whole log into its kept fold and index entry, for a script that rewrote the log underneath while
 * nothing appends to it (`scripts/migrate-wave-specifications.ts`). Returns the fold.
 */
export async function rebuildWaveState(id: string): Promise<WaveFold> {
  await rm(join(waveDir(id), KEPT_FOLD_FILE), { force: true });
  const log = waveLog(id);
  const { fold } = await keptState(log, id);
  await syncIndex(id, log);
  return fold;
}

/**
 * The wave `name` names: its id or a unique prefix of it, else its tag (the newest wave carrying it that is not
 * cancelled, as `after` resolves one). An id prefix wins over a tag: only a name no id starts with reads every wave.
 */
export async function findWave(name: string): Promise<WaveFile> {
  const linkedIds = (await ifMissing(readdir(wavesDir()), [])).filter(isWaveId);
  const wanted = name.trim();
  const isIdPrefix = wanted === "" || linkedIds.some((id) => id.startsWith(wanted));
  if (isIdPrefix) return readWave(byId(linkedIds, (id) => id, wanted, "wave"));
  const tagged = await listWaves({ scope: "all", tag: wanted });
  const newest = tagged.filter(({ declaration, fold }) => declaration.tag === wanted && fold.stage !== "cancelled").at(-1);
  if (newest === undefined) throw new FactoryError("not_found", `no wave has an id starting with "${wanted}" or the tag ${wanted} without being cancelled`);
  return newest;
}

/** The records of the wave's tasks (those it started and that were not removed). */
export async function waveRecords(id: string): Promise<TaskRecord[]> {
  return (await listTasks()).filter((record) => record.wave === id);
}

/** The reviewer's `notify_supervisor`: one `note` event, which `notify.ts` turns into one notice to the wave's origin. */
export async function noteToSupervisor(waveId: string, text: string, taskId: string | null, by?: "orchestrator" | "plan" | "plan_failed" | "retry", card?: FactoryCard, ask?: DecisionAsk): Promise<void> {
  await appendWaveEvents(waveId, [{ kind: "note", text, taskId, ...(by === undefined ? {} : { by }), ...(card === undefined ? {} : { card }), ...(ask === undefined ? {} : { ask }) }]);
}
