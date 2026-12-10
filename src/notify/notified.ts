/**
 * The sendings of notices so far (invariant 12: once per event, across restarts of the session or of Pi):
 * `notified.jsonl`, a `Log` with one `sending` item per sending. A key's first line is its delivery, more are reminders.
 * - `claimNotices` adds before the send, so a crash loses at most one sending, never doubles one;
 *   `releaseNotice` takes a claim back when the send failed. Each is one compare-and-append (`Log.appendWith`), so
 *   two sessions racing for a sending make it once
 */
import { join } from "node:path";
import type { Notice } from "./notify.ts";
import { factoryHome } from "../base/settings.ts";
import { line, Log, record } from "memory-store";

const BY = "factory";

export function notifiedPath(): string {
  return join(factoryHome(), "notified.jsonl");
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
  let claimed: N[] = [];
  await sendingsLog().appendWith(({ items }) => {
    const sentByKey = Map.groupBy(items, (item) => item.key);
    claimed = notices.filter((notice) => (sentByKey.get(notice.key)?.length ?? 0) === (notice.sent ?? 0));
    return claimed.map((notice) => ({ op: "add", data: { key: notice.key } }));
  }, BY);
  return claimed;
}

/** Takes back the latest sending of `key` after its send failed, so the next check claims it again. */
export async function releaseNotice(key: string): Promise<void> {
  await sendingsLog().appendWith(({ items }) => {
    const latest = items.findLast((item) => item.key === key);
    return latest === undefined ? null : [{ op: "remove", id: latest.id }];
  }, BY);
}
