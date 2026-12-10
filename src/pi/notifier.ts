/**
 * Delivery of notifications into the Pi session that started a task or declared a wave, and into every supervisor
 * session of a repository for its plans' waves declared without origin (contract supervisor-notice-routing).
 * A look is one `notices.pending` call through the CLI child (`factoryCall`, `actions-notices.ts`): the core decides
 * and claims, this plugin watches files, sends what it is answered and feeds the widget (`onWaves`)
 * - Looks whenever the watched files change; a slow look (`FALLBACK_MS`) catches a runner that died, which changes no
 *   file. Looks never overlap
 * - What only this process knows goes into each call: the final records it skips, the scouts a tool call waits for
 *   (`skipScout`), the settings last answered, the factory checkout's first new head (its note is told once)
 * - A look's notices start one turn at most: only its last message starts one, when any of them needs an answer
 * - A look that claimed retries of interrupted work makes them (`waves.retry`, `tasks.retry`) and looks again; a
 *   failed retry is not repeated, the work's interruption is reported
 */
import { existsSync, mkdirSync, readFileSync, statSync, watch, type FSWatcher } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { factoryCall } from "./tool.ts";
import type { ActionResult } from "../core.ts";
import type { Notice } from "../notify/notify.ts";
import type { TreeInput, TreeWave } from "../views/view-rows.ts";
import { fileStamp } from "../base/util.ts";

export interface NotifierOptions {
  /** This Pi session's id: notices of this origin only, and of the origin-less plan waves of `repo`. */
  origin: string;
  /** The primary checkout of the session's cwd; absent: outside a repository. */
  repo?: string;
  /** `text` is the agent's; `notice` holds its key and card (`details` of the message). */
  send: (text: string, notice: Notice, startsTurn: boolean) => void;
  /** Checked on every look: a session that became a task's own delivers nothing. */
  isTaskSession: () => boolean;
  onError?: (error: unknown) => void;
  /** After every look: the tree's input `noticeInputs` built, as `waves.list {origin}` builds it. */
  onWaves?: (input: TreeInput) => void;
  /** The factory checkout this plugin was loaded from: its first new commit is told once, later ones are not. */
  factoryCheckout: string;
  /** A scout whose report a tool call is waiting for: the call delivers it. */
  skipScout?: (id: string) => boolean;
  /** The time of the session's last assistant message before this start; null: none, nothing is folded. */
  lastTurnAt: string | null;
}

export interface Notifier {
  /** Looks now and resolves when the look (and any it made follow) has ended. */
  look(): Promise<void>;
  stop(): void;
}

const DEBOUNCE_MS = 500;
const FALLBACK_MS = 60_000;
/** `.log` files are runners' output, written all the time: no record changes there. */
function relevant(name: string | Buffer | null): boolean {
  return name === null || !String(name).endsWith(".log");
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

type NoticeLook = ActionResult<"notices.pending">;

export function startNotifier(options: NotifierOptions): Notifier {
  const { origin, repo, send, lastTurnAt } = options;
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
  /** This origin's waves in the listing's scope that are final and delivered, by id: never read again, their look as last read stands in for a fresh one. */
  const finishedWaves = new Map<string, TreeWave>();
  /** This origin's scouts whose report is delivered: never read again. */
  const reportedScouts = new Set<string>();
  /** The directory of each of this origin's scouts watched, by id. */
  const scoutDirs = new Map<string, string>();
  /** Other sessions' tasks that were final when read: their merge is judged, never read again. */
  const settledPeers = new Set<string>();
  /** Each repository's stored settings as the last look answered them: the next look names the keys that changed. */
  let settingsSeen: NoticeLook["settings"] = {};
  const loadedHead = checkoutHead(options.factoryCheckout);
  /** The first head that differed from `loadedHead`: it keeps the factory note's key, so the note is sent once. */
  let firstNewHead: string | null = null;

  /** The factory checkout's first commit past the one this plugin was loaded from; null while it has not moved. */
  const factoryHead = (): string | null => {
    const head = checkoutHead(options.factoryCheckout);
    if (head === null || head === loadedHead) return null;
    firstNewHead ??= head;
    return firstNewHead;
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

  const unwatch = (dir: string | undefined) => {
    if (dir === undefined) return;
    watchers.get(dir)?.close();
    watchers.delete(dir);
  };

  /** Makes each claimed retry and tells the session of it; a failed retry is not tried again: the next look reports it. */
  const retry = async (retries: NoticeLook["retries"]) => {
    for (const { action, id, notice } of retries) {
      try {
        await factoryCall(action, { id }, { cwd: process.cwd(), origin });
      } catch (error) {
        options.onError?.(error);
        continue;
      }
      send(notice.text, notice, false);
    }
  };

  /** Sends a look's claimed notices: only the last starts a turn, when one of them needs an answer. */
  const deliver = (notices: readonly Notice[]) => {
    const startsTurn = notices.some((notice) => notice.needsAnswer || notice.startsTurn);
    notices.forEach((notice, index) => send(notice.text, notice, startsTurn && index === notices.length - 1));
  };

  const once = async () => {
    if (stopped || options.isTaskSession()) return;
    const skippedTasks = new Set<string>();
    for (const [id, seen] of finishedTasks) {
      if (fileStamp(seen.path) === seen.stamp) skippedTasks.add(id);
      else finishedTasks.delete(id);
    }
    // Stamped before the read: a write between the read and a stamp taken after it would never be read.
    const before = new Map([...sessionPaths].filter(([id]) => !skippedTasks.has(id)).map(([id, path]) => [id, { path, stamp: fileStamp(path) }]));
    const skip = { tasks: [...skippedTasks], waves: [...finishedWaves.keys()], peers: [...settledPeers], scouts: [...reportedScouts, ...[...scoutDirs.keys()].filter((id) => options.skipScout?.(id))] };
    const head = factoryHead();
    const params = { origin, repo, skip, settings: settingsSeen, ...(lastTurnAt === null ? {} : { lastTurnAt }), ...(head === null ? {} : { factoryHead: head }) };
    const look = await factoryCall("notices.pending", params, { cwd: process.cwd(), origin });
    for (const dir of look.watch.dirs) watchDir(dir, relevant);
    sessionIds = new Set([...look.tasks.map((task) => task.sessionId), ...[...finishedTasks.values()].map((seen) => seen.sessionId)]);
    for (const task of look.tasks) {
      if (task.sessionPath === null) continue;
      sessionPaths.set(task.id, task.sessionPath);
      // A session dir watched from now on: what was written to it during this read is read by the next look.
      if (watchDir(dirname(task.sessionPath), (name) => name === null || [...sessionIds].some((id) => basename(String(name)).includes(id)))) again = true;
    }
    // A user's edit of the brainstorm from another view shows at the next look at once.
    if (look.watch.brainstorm !== null && watchDir(look.watch.brainstorm, (name) => name === null || String(name).endsWith(".jsonl"))) again = true;
    if (look.retries.length > 0) {
      await retry(look.retries);
      again = true; // the retried work is read afresh
      return;
    }
    settingsSeen = look.settings;
    deliver(look.notices);
    for (const id of look.settled.peers) settledPeers.add(id);
    for (const scout of look.scouts.open) {
      scoutDirs.set(scout.id, scout.dir);
      watchDir(scout.dir, (name) => name === null || String(name) !== "runner.log");
    }
    for (const id of look.scouts.reported) {
      reportedScouts.add(id);
      unwatch(scoutDirs.get(id));
      scoutDirs.delete(id);
    }
    // Every notice of this look is delivered now (by this session or a racing one): the final ones need no look again.
    for (const task of look.tasks) {
      const seen = before.get(task.id);
      // Final when read, the file stamped before that read: a task first read here is read once more first.
      if (seen !== undefined && seen.path === task.sessionPath && task.isFinal) finishedTasks.set(task.id, { sessionId: task.sessionId, path: seen.path, stamp: seen.stamp });
    }
    // Kept only while in the look's scope (`settled`): a final wave that left it comes as its kept fold.
    const settledWaves = new Set(look.settled.waves);
    for (const id of finishedWaves.keys()) if (!settledWaves.has(id)) finishedWaves.delete(id);
    for (const wave of look.tree.waves) if (settledWaves.has(wave.view.id)) finishedWaves.set(wave.view.id, wave);
    if (!stopped) options.onWaves?.({ ...look.tree, waves: [...look.tree.waves.filter((wave) => !finishedWaves.has(wave.view.id)), ...finishedWaves.values()] });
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

  // The record dirs are watched from the first look's answer on.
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
