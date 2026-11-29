/**
 * The sendings of notices so far (invariant 12: once per event, across restarts of the session or of Pi):
 * `notified.jsonl`, one `{key, at}` line per sending, append-only. A key's first line is its delivery, more are reminders.
 * - `claimNotices` appends under the lock before the send, so a crash loses at most one sending, never doubles one;
 *   `releaseNotice` takes a claim back when the send failed;
 *   two sessions racing for a sending make it once
 */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Notice } from "./notify.ts";
import { factoryHome } from "./settings.ts";
import { withLock } from "./lock.ts";
import { readJsonl, writeAtomic } from "./util.ts";

/** How long a claim waits for the lock another session holds. */
const LOCK_WAIT_MS = 10_000;

export function notifiedPath(): string {
  return join(factoryHome(), "notified.jsonl");
}

function notifiedLockPath(): string {
  return join(factoryHome(), "notified.lock");
}

/** How often a notice was sent and when, first and last (epoch ms). */
export type Sending = { count: number; first: number; last: number };

export async function readDelivered(): Promise<Map<string, Sending>> {
  const sendings = new Map<string, Sending>();
  for (const entry of await readJsonl(notifiedPath())) {
    if (typeof entry.key !== "string") continue;
    const at = Date.parse(String(entry.at));
    const seen = sendings.get(entry.key);
    sendings.set(entry.key, seen === undefined ? { count: 1, first: at, last: at } : { count: seen.count + 1, first: seen.first, last: at });
  }
  return sendings;
}

/**
 * Records a sending of each of `notices` whose key was sent `sent` times so far (0 when unset: a first delivery) and
 * answers them, in order; one sent meanwhile by another session is left out.
 */
export async function claimNotices<N extends Pick<Notice, "key"> & { sent?: number }>(notices: readonly N[]): Promise<N[]> {
  if (notices.length === 0) return [];
  return withLock(notifiedLockPath(), "the notified list is busy", LOCK_WAIT_MS, async () => {
    const delivered = await readDelivered();
    const claimed = notices.filter((notice) => (delivered.get(notice.key)?.count ?? 0) === (notice.sent ?? 0));
    if (claimed.length === 0) return [];
    await mkdir(factoryHome(), { recursive: true });
    // A line a crash cut short must not swallow the next one.
    const text = await readFile(notifiedPath(), "utf8").catch(() => "");
    const lead = text !== "" && !text.endsWith("\n") ? "\n" : "";
    const at = new Date().toISOString();
    await appendFile(notifiedPath(), lead + claimed.map((notice) => `${JSON.stringify({ key: notice.key, at })}\n`).join(""), "utf8");
    return claimed;
  });
}

/** Takes back the latest sending of `key` after its send failed, so the next check claims it again. */
export async function releaseNotice(key: string): Promise<void> {
  await withLock(notifiedLockPath(), "the notified list is busy", LOCK_WAIT_MS, async () => {
    const lines = (await readFile(notifiedPath(), "utf8")).split("\n").filter(Boolean);
    const latest = lines.findLastIndex((line) => (JSON.parse(line) as { key?: string }).key === key);
    lines.splice(latest, 1);
    await writeAtomic(notifiedPath(), lines.map((line) => `${line}\n`).join(""));
  });
}
