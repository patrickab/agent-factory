/**
 * Delivery of notifications into the Pi session that started a task or declared a wave (`notify.ts` decides what).
 * - Looks whenever the watched files change; a slow look (`FALLBACK_MS`) catches a runner that died, which changes no file
 * - A look claims its notices (`claimNotices`) before it sends them: each reaches one session once, also after a
 *   restart and when two sessions race. Looks never overlap
 * - An open notice that needs an answer is sent again as a one-line reminder (`REMINDER_MINUTES`), and at a
 *   notifier's first look whatever the time: a session that restarted or lost it in a compaction gets it back
 * - A look's notices start one turn at most: only its last message starts one, when any of them needs an answer
 * - Work of this origin found interrupted is retried once (`retryInterrupted`); a second interruption is reported
 * - Peer notes (`peerNotices`), one line each, never start a turn: what other sessions' work did on the repositories
 *   of this session's open work, the repository settings another session set (keys changed since the last look), and
 *   the first new commit of the factory checkout this plugin was loaded from (its tool runs the new code already)
 */
import { existsSync, mkdirSync, readFileSync, statSync, watch, type FSWatcher } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { callAction, noticeInputs } from "../core.ts";
import type { WaveLook } from "../wave-views.ts";
import type { TreeInput } from "../view-rows.ts";
import { plannerNoticeItems } from "../feature-planner.ts";
import { isPlanLanded } from "../feature-plans.ts";
import { isFinal } from "../state.ts";
import { claimNotices, readDelivered, type Sending } from "../notified.ts";
import { openWork, peerNote, peerNotices, pendingNotices, scoutNoticeKey, type Notice, type NoticeWave } from "../notify.ts";
import { card, notice as buildNotice } from "../cards.ts";
import { callerKey, scoutDirs, scoutsDir, scoutView, type ScoutView } from "../scouts.ts";
import { proofsDir, proofsOf } from "../gates-prove.ts";
import { endedLandHooksOf, landHooksDir } from "../land-hook.ts";
import { renderFailuresDir } from "../feature-render.ts";
import { renderFailuresOf } from "../feature-render.ts";
import { settingsPath } from "../settings.ts";
import { memoryStoreRoot } from "../store.ts";
import { tasksDir } from "../tasks.ts";
import type { TaskView } from "../core-tasks.ts";
import { ifMissing, isRecord, short } from "../util.ts";
import { waveFinal } from "../waves.ts";
import { wavePath, wavesDir } from "../wave-poke.ts";

export interface NotifierOptions {
  /** This Pi session's id: notices of this origin only. */
  origin: string;
  /** `text` is the agent's; `notice` holds its key and card (`details` of the message). */
  send: (text: string, notice: Notice, startsTurn: boolean) => void;
  /** Checked on every look: a session that became a task's own delivers nothing. */
  isTaskSession: () => boolean;
  onError?: (error: unknown) => void;
  /** After every look: the looks of all of this origin's waves (the finished ones as last read), its planners, planned entries and other agents. */
  onWaves?: (input: TreeInput) => void;
  /** The factory checkout this plugin was loaded from: its first new commit is told once, later ones are not. */
  factoryCheckout: string;
  /** A scout whose report a tool call is waiting for: the call delivers it. */
  skipScout?: (id: string) => boolean;
}

export interface Notifier {
  /** Looks now and resolves when the look (and any it made follow) has ended. */
  look(): Promise<void>;
  stop(): void;
}

const DEBOUNCE_MS = 500;
const FALLBACK_MS = 60_000;
/** Minutes from a notice's last sending to its reminder, by its sendings so far: 10, 30, then every 60. */
const REMINDER_MINUTES = [10, 30, 60];

function isReminderDue(sending: Sending, now: number): boolean {
  return now - sending.last > REMINDER_MINUTES[Math.min(sending.count, REMINDER_MINUTES.length) - 1] * 60_000;
}

/** One line: what is open, since when, the actions valid now. */
function reminderText(notice: Notice, sending: Sending, now: number): string {
  const minutes = Math.round((now - sending.first) / 60_000);
  const open = minutes < 120 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
  const next = notice.card.rows?.find((row) => row.label === "next")?.text;
  return `factory: still open after ${open}: ${notice.card.title} (${notice.card.id})${next === undefined ? "" : `; next: ${next}`}`;
}

/** `.log` files are runners' output, written all the time: no record changes there. */
function relevant(name: string | Buffer | null): boolean {
  return name === null || !String(name).endsWith(".log");
}

/** What changes when a file is written: size and mtime; null when it is gone. */
function fileStamp(path: string): string | null {
  const stat = statSync(path, { throwIfNoEntry: false });
  return stat === undefined ? null : `${stat.size}:${stat.mtimeMs}`;
}

/** The commit checked out in `root`, from its files alone (no git process per look); null when it cannot be read. */
export function checkoutHead(root: string): string | null {
  try {
    let gitDir = join(root, ".git");
    // A worktree's `.git` is a file naming its git dir; its branches live in the common dir.
    if (statSync(gitDir).isFile()) gitDir = resolve(root, readFileSync(gitDir, "utf8").trim().slice("gitdir: ".length));
    const head = readFileSync(join(gitDir, "HEAD"), "utf8").trim();
    if (!head.startsWith("ref: ")) return head;
    const ref = head.slice("ref: ".length);
    const commondir = join(gitDir, "commondir");
    const common = existsSync(commondir) ? resolve(gitDir, readFileSync(commondir, "utf8").trim()) : gitDir;
    if (existsSync(join(common, ref))) return readFileSync(join(common, ref), "utf8").trim();
    const packed = readFileSync(join(common, "packed-refs"), "utf8").split("\n").find((line) => line.endsWith(` ${ref}`));
    return packed?.split(" ")[0] ?? null;
  } catch {
    return null; // no note about the factory beats a notifier that cannot look
  }
}

/** The stores of the plans whose waves hold a failed-landing note and that landed since. */
async function landedPlansOf(waves: readonly NoticeWave[]): Promise<string[]> {
  const failed = waves.filter(({ events }) => events.some((event) => event.kind === "note" && (event as { by?: string }).by === "plan_failed"));
  const stores = [...new Set(failed.flatMap(({ view }) => (view.plan === null ? [] : [view.plan])))];
  const landed = await Promise.all(stores.map((store) => isPlanLanded(store)));
  return stores.filter((_store, index) => landed[index]);
}

export function startNotifier(options: NotifierOptions): Notifier {
  const { origin, send } = options;
  let stopped = false;
  let running: Promise<void> | undefined;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watchers = new Map<string, FSWatcher>();
  /** The session ids of this origin's tasks, whose files in their session dirs are watched. */
  let sessionIds = new Set<string>();
  /** This origin's finished tasks whose notices are delivered, by id: their session file as it was before the read that found them final. */
  const finishedTasks = new Map<string, { sessionId: string; path: string; stamp: string | null }>();
  /** The session file of every task of this origin read so far, by id: stamped before the next read. */
  const sessionPaths = new Map<string, string>();
  /** This origin's waves that are final and delivered, by id: never read again, their look as last read. */
  const finishedWaves = new Map<string, WaveLook>();
  /** This origin's scouts whose report is delivered: never read again. */
  const reportedScouts = new Set<string>();
  const scoutCaller = { kind: "session" as const, id: origin };
  let firstLook = true;
  /** Other sessions' tasks that were final when read: their merge is judged, never read again. */
  const settledPeers = new Set<string>();
  /** Each repository's stored settings as last read, JSON by key: a later read names the keys that changed. */
  const settingsSeen = new Map<string, Record<string, string>>();
  const loadedHead = checkoutHead(options.factoryCheckout);
  /** The first head that differed from `loadedHead`: it keeps the factory note's key, so the note is sent once. */
  let firstNewHead: string | null = null;

  /** The keys another session (`by` in the file) changed in the settings of `repos` since the last look. */
  const settingsNotes = async (repos: ReadonlySet<string>): Promise<Notice[]> => {
    const notes: Notice[] = [];
    for (const repo of repos) {
      const path = settingsPath(repo);
      const raw: unknown = Bun.YAML.parse(await ifMissing(readFile(path, "utf8"), ""));
      const { by, ...settings } = isRecord(raw) ? raw : {};
      const now = Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, JSON.stringify(value)]));
      const seen = settingsSeen.get(repo);
      settingsSeen.set(repo, now);
      if (seen === undefined || by === origin) continue;
      const changed = [...new Set([...Object.keys(seen), ...Object.keys(now)])].filter((key) => seen[key] !== now[key]);
      if (changed.length > 0) notes.push(peerNote(origin, `settings:${repo}:${fileStamp(path)}`, `the settings of ${basename(repo)} changed: ${changed.join(", ")}`));
    }
    return notes;
  };

  /** This session's own note, once, when the factory checkout moved past the commit this plugin was loaded from. */
  const factoryNote = (): Notice[] => {
    const head = checkoutHead(options.factoryCheckout);
    if (head === null || head === loadedHead) return [];
    firstNewHead ??= head;
    return [peerNote(origin, `factory:${firstNewHead}`, "the factory was updated: its tool runs the new code; the notices, the widget and the tool's schema stay old until this session reloads")];
  };

  const reported = (id: string) => {
    reportedScouts.add(id);
    const dir = join(scoutsDir(), callerKey(scoutCaller), id);
    watchers.get(dir)?.close();
    watchers.delete(dir);
  };

  /** The origin's scouts not reported yet; each one's directory watched. */
  const openScouts = async (delivered: ReadonlyMap<string, Sending>): Promise<ScoutView[]> => {
    const scouts: ScoutView[] = [];
    for (const dir of await scoutDirs(scoutCaller)) {
      const id = basename(dir);
      if (reportedScouts.has(id) || options.skipScout?.(id)) continue;
      if (delivered.has(scoutNoticeKey(id))) {
        reported(id);
        continue;
      }
      const scout = await scoutView(dir).catch(() => undefined);
      if (scout === undefined) continue;
      watchDir(dir, (name) => name === null || String(name) !== "runner.log");
      scouts.push(scout);
    }
    return scouts;
  };

  /** Watches `dir` unless it is watched already; true when it was not. */
  const watchDir = (dir: string, filter: (name: string | Buffer | null) => boolean): boolean => {
    if (stopped || watchers.has(dir)) return false;
    try {
      mkdirSync(dir, { recursive: true });
      const watcher = watch(dir, (_event, name) => {
        if (filter(name)) schedule();
      });
      watcher.on("error", () => undefined);
      watcher.unref?.();
      watchers.set(dir, watcher);
      return true;
    } catch (error) {
      options.onError?.(error);
      return false;
    }
  };

  /** Retries each interrupted wave and task not retried before (claimed once by its key) and tells the session; true when one was retried. */
  const retryInterrupted = async (tasks: readonly TaskView[], waves: readonly NoticeWave[]): Promise<boolean> => {
    const interruptedWaves = waves.filter((wave) => wave.view.interrupted);
    // `waves.retry` retries the interrupted tasks of its wave.
    const waveIds = new Set(interruptedWaves.map((wave) => wave.view.id));
    const interruptedTasks = tasks.filter((task) => task.interrupted && !(task.wave !== null && waveIds.has(task.wave)));
    const retries = [
      ...interruptedWaves.map((wave) => ({ action: "waves.retry", id: wave.view.id, name: `wave ${wave.view.tag}` })),
      ...interruptedTasks.map((task) => ({ action: "tasks.retry", id: task.id, name: `task ${short(task.id)}` })),
    ];
    const claimed = await claimNotices(retries.map((retry) => ({ ...buildNotice(`retry:${retry.id}`, origin, `${retry.name} was interrupted; retried once`, () => card("action", "quiet", `${retry.name} was interrupted; retried once`)), retry })));
    let isRetried = false;
    for (const { retry, ...notice } of claimed) {
      // A failed retry is not tried again: its interruption is reported by this look.
      try {
        await callAction(retry.action, { id: retry.id }, { origin });
      } catch (error) {
        options.onError?.(error);
        continue;
      }
      send(notice.text, notice, false);
      isRetried = true;
    }
    return isRetried;
  };

  const once = async () => {
    if (stopped || options.isTaskSession()) return;
    const skip = new Set<string>();
    for (const [id, seen] of finishedTasks) {
      if (fileStamp(seen.path) === seen.stamp) skip.add(id);
      else finishedTasks.delete(id);
    }
    for (const id of finishedWaves.keys()) if (fileStamp(wavePath(id)) === null) finishedWaves.delete(id);
    // Stamped before the read: a write between the read and a stamp taken after it would never be read.
    const before = new Map([...sessionPaths].filter(([id]) => !skip.has(id)).map(([id, path]) => [id, { path, stamp: fileStamp(path) }]));
    const { tasks, waves, peers, planners, planned, pending, others, brainstorm } = await noticeInputs(origin, { tasks: skip, waves: new Set(finishedWaves.keys()), peers: settledPeers });
    sessionIds = new Set([...tasks.map((task) => task.sessionId), ...[...finishedTasks.values()].map((seen) => seen.sessionId)]);
    for (const task of tasks) {
      if (task.sessionPath === null) continue;
      sessionPaths.set(task.id, task.sessionPath);
      // A session dir watched from now on: what was written to it during this read is read by the next look.
      if (watchDir(dirname(task.sessionPath), (name) => name === null || [...sessionIds].some((id) => basename(String(name)).includes(id)))) again = true;
    }
    // A user's edit of the brainstorm from another view shows at the next look at once.
    if (brainstorm !== null && watchDir(join(memoryStoreRoot(), brainstorm.store, "run"), (name) => name === null || String(name).endsWith(".jsonl"))) again = true;
    // A plan's pending writes and flushes only append to its plan file: watched so the header's count follows at once.
    for (const { plan } of pending) {
      if (watchDir(join(memoryStoreRoot(), plan, "run"), (name) => name === null || basename(String(name)) === "plan-file.jsonl")) again = true;
    }
    // Every look, not only the first: work interrupted while this session runs is retried too (once per key, claimed).
    if (await retryInterrupted(tasks, waves)) {
      again = true; // the retried work is read afresh
      return;
    }
    const landedPlans = await landedPlansOf(waves);
    const proofs = await proofsOf(origin);
    const delivered = await readDelivered();
    const scouts = await openScouts(delivered);
    const open = openWork(tasks, waves);
    const peerNotes = [...peerNotices(origin, open, waves, peers), ...(await settingsNotes(new Set(open.map((work) => work.repo)))), ...factoryNote()];
    // First: a look's last message starts its turn, a peer note never does.
    const notices = [...peerNotes, ...pendingNotices(tasks, waves, { scouts, gates: proofs, planner: await plannerNoticeItems(planners), plans: await endedLandHooksOf(origin), render: await renderFailuresOf(origin), landedPlans }).filter((notice) => !scouts.some((scout) => notice.key === scoutNoticeKey(scout.id) && options.skipScout?.(scout.id)))];
    const now = Date.now();
    const due = notices.flatMap((notice) => {
      const sending = delivered.get(notice.key);
      if (sending === undefined) return [notice];
      const isReminded = notice.needsAnswer && (firstLook || isReminderDue(sending, now));
      // A first look sends it whole: a session that restarted or compacted has lost the original.
      return isReminded ? [{ ...notice, text: firstLook ? notice.text : reminderText(notice, sending, now), sent: sending.count }] : [];
    });
    if (stopped) return;
    const claimed = await claimNotices(due);
    const startsTurn = claimed.some((notice) => notice.needsAnswer || notice.startsTurn);
    claimed.forEach((notice, index) => send(notice.text, notice, startsTurn && index === claimed.length - 1));
    firstLook = false;
    for (const task of peers.tasks) if (task.state !== null && isFinal(task.state)) settledPeers.add(task.id);
    // Claimed here or by a racing session: delivered either way.
    for (const scout of scouts) if (notices.some((notice) => notice.key === scoutNoticeKey(scout.id))) reported(scout.id);
    // Every notice of this look is delivered now (by this session or a racing one): the final ones need no look again.
    for (const task of tasks) {
      const seen = before.get(task.id);
      // Final when read, the file stamped before that read: a task first read here is read once more first.
      if (seen !== undefined && seen.path === task.sessionPath && task.state !== null && isFinal(task.state)) {
        finishedTasks.set(task.id, { sessionId: task.sessionId, path: seen.path, stamp: seen.stamp });
      }
    }
    for (const wave of waves) if (waveFinal(wave.view.stage)) finishedWaves.set(wave.view.id, wave);
    if (!stopped) options.onWaves?.({ waves: [...waves.filter((wave) => !finishedWaves.has(wave.view.id)), ...finishedWaves.values()], planners, planned, others, pending, brainstorm });
  };

  const look = (): Promise<void> => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await once().catch((error: unknown) => options.onError?.(error));
      } while (again && !stopped);
    })().finally(() => {
      running = undefined;
    });
    return running;
  };

  function schedule() {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(() => void look(), DEBOUNCE_MS);
    timer.unref?.();
  }

  watchDir(tasksDir(), relevant);
  // A wave's log lies in its home, out of this watch's reach: its appends are heard through `<id>.log.lock` here,
  // which each append takes and removes (`appendWaveEvents`).
  watchDir(wavesDir(), relevant);
  watchDir(join(scoutsDir(), callerKey(scoutCaller)), relevant);
  watchDir(proofsDir(), relevant);
  watchDir(landHooksDir(), relevant);
  watchDir(renderFailuresDir(), relevant);
  const fallback = setInterval(() => void look(), FALLBACK_MS);
  fallback.unref?.();
  void look();

  return {
    look,
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(fallback);
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
    },
  };
}
