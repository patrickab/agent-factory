/**
 * The sendings of notices so far (invariant 12: once per event, across restarts of the session or of Pi):
 * `notified.jsonl`, a `Log` with one `sending` item per sending. A key's first line is its delivery, more are reminders.
 * - `claimNotices` adds under the claim lock before the send, so a crash loses at most one sending, never doubles one;
 *   `releaseNotice` takes a claim back when the send failed;
 *   two sessions racing for a sending make it once
 */
import { join } from "node:path";
import type { Notice } from "./notify.ts";
import { factoryHome } from "./settings.ts";
import { withLock } from "./lock.ts";
import { line, Log, record } from "memory-store";

/** How long a claim waits for the lock another session holds. */
const LOCK_WAIT_MS = 10_000;

const BY = "factory";

export function notifiedPath(): string {
  return join(factoryHome(), "notified.jsonl");
}

/** Makes check-then-add atomic across sessions; not `notified.lock`, which is the Log's own. */
function claimLockPath(): string {
  return join(factoryHome(), "notified-claim.lock");
}

const sending = record("sending", { describe: "one sending of a notice", fields: { key: line({ required: true }) } });

const sendingsLog = () => new Log(sending, notifiedPath(), {});

/** How often a notice was sent and when, first and last (epoch ms). */
export type Sending = { count: number; first: number; last: number };

export async function readDelivered(): Promise<Map<string, Sending>> {
  const sendings = new Map<string, Sending>();
  for (const item of await sendingsLog().state()) {
    const at = Date.parse(item.at);
    const seen = sendings.get(item.key);
    sendings.set(item.key, seen === undefined ? { count: 1, first: at, last: at } : { count: seen.count + 1, first: seen.first, last: at });
  }
  return sendings;
}

/**
 * Records a sending of each of `notices` whose key was sent `sent` times so far (0 when unset: a first delivery) and
 * answers them, in order; one sent meanwhile by another session is left out.
 */
export async function claimNotices<N extends Pick<Notice, "key"> & { sent?: number }>(notices: readonly N[]): Promise<N[]> {
  if (notices.length === 0) return [];
  return withLock(claimLockPath(), "the notified list is busy", LOCK_WAIT_MS, async () => {
    const delivered = await readDelivered();
    const claimed = notices.filter((notice) => (delivered.get(notice.key)?.count ?? 0) === (notice.sent ?? 0));
    const log = sendingsLog();
    for (const notice of claimed) await log.add({ key: notice.key }, BY);
    return claimed;
  });
}

/** Takes back the latest sending of `key` after its send failed, so the next check claims it again. */
export async function releaseNotice(key: string): Promise<void> {
  await withLock(claimLockPath(), "the notified list is busy", LOCK_WAIT_MS, async () => {
    const log = sendingsLog();
    const latest = (await log.query((item) => item.key === key)).at(-1);
    if (latest !== undefined) await log.remove(latest.id, BY);
  });
}
