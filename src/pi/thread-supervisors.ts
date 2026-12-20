/**
 * Delivery of factory notices to thread supervisors (contract supervisor-delivery, Notice delivery): one notifier
 * (`notifier.ts`) per supervisor binding file, started when the file appears and stopped when it goes.
 * - The notices a look delivers (claimed by `notices.pending`, so exactly once) become ONE wake line of at most
 *   `MAX_WAKE_LINE_CHARS`: their briefs flattened; a cut line says how many notices it holds and where they are
 * - A look sends its notices synchronously one after another: they are collected and woken once in a microtask
 * - A failed wake goes to `onError` and is not retried: the notices are claimed, as on Pi
 * - A binding file rewritten in place (the digest's `seen`) keeps its notifier
 * Works with the tool server process, which owns the binding files (`agents/tool-server.ts`) and the wake.
 */
import { mkdirSync, watch } from "node:fs";
import { readdir } from "node:fs/promises";
import { basename } from "node:path";
import { readSupervisorBinding, supervisorBindingsDir } from "../agents/tool-server.ts";
import { primaryCheckout } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import { startNotifier, type Notifier } from "./notifier.ts";

const MAX_WAKE_LINE_CHARS = 500;
const BINDING_SUFFIX = ".json";

export interface ThreadSupervisorsOptions {
  wake(session: string, line: string): Promise<void>;
  onError(error: unknown): void;
}

/** The briefs as one line of at most `MAX_WAKE_LINE_CHARS`. */
function wakeLine(briefs: readonly string[]): string {
  const line = briefs.map((brief) => brief.replace(/\s+/g, " ").trim()).join(" | ");
  if (line.length <= MAX_WAKE_LINE_CHARS) return line;
  const ending = `… (${briefs.length} notices: the factory tool shows them)`;
  return line.slice(0, MAX_WAKE_LINE_CHARS - ending.length) + ending;
}

/** The primary checkout of `workspace`; undefined outside a repository. */
async function repositoryOf(workspace: string): Promise<string | undefined> {
  try {
    return (await primaryCheckout(runCommand, workspace)).primary;
  } catch {
    return undefined;
  }
}

export function startThreadSupervisors(options: ThreadSupervisorsOptions): { stop(): void } {
  const { wake, onError } = options;
  const directory = supervisorBindingsDir();
  const notifiers = new Map<string, Notifier>();
  let stopped = false;
  let reconciling = Promise.resolve();

  const startFor = async (session: string) => {
    const binding = await readSupervisorBinding(session);
    if (binding === null || stopped) return;
    const repo = await repositoryOf(binding.workspace);
    if (stopped) return;
    let briefs: string[] = [];
    const flush = () => {
      const line = wakeLine(briefs);
      briefs = [];
      // A look in flight when the binding went: its notices are claimed, but nothing reaches a revoked session.
      if (notifiers.get(session) !== notifier) return;
      wake(session, line).catch(onError);
    };
    const send = (brief: string) => {
      if (briefs.length === 0) queueMicrotask(flush);
      briefs.push(brief);
    };
    const notifier = startNotifier({ origin: session, repo, send, isTaskSession: () => false, onError, lastTurnAt: null });
    notifiers.set(session, notifier);
  };

  /** Starts a notifier for every binding without one and stops those whose file is gone. */
  const reconcile = async () => {
    if (stopped) return;
    const names = await readdir(directory);
    const sessions = new Set(names.filter((name) => name.endsWith(BINDING_SUFFIX)).map((name) => basename(name, BINDING_SUFFIX)));
    for (const [session, notifier] of notifiers) {
      if (sessions.has(session)) continue;
      notifier.stop();
      notifiers.delete(session);
    }
    for (const session of sessions) if (!notifiers.has(session)) await startFor(session);
  };

  // Reconciles never overlap: a removal seen while a start is pending is applied by the next one.
  const schedule = () => {
    reconciling = reconciling.then(reconcile).catch(onError);
  };

  mkdirSync(directory, { recursive: true });
  const watcher = watch(directory, schedule);
  watcher.on("error", onError);
  schedule();

  return {
    stop() {
      stopped = true;
      watcher.close();
      for (const notifier of notifiers.values()) notifier.stop();
      notifiers.clear();
    },
  };
}
