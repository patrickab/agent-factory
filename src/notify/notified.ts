/**
 * The sendings of notices so far (invariant 12: once per event, across restarts of the session or of Pi):
 * `notified.jsonl`, a `Log` with one `sending` item per sending. A key's first line is its delivery, more are reminders.
 * - `claimNotices` adds before the send, so a crash loses at most one sending, never doubles one;
 *   it is one compare-and-append (`Log.appendWith`), so two sessions racing for a sending make it once
 * - A notice that `covers` other keys (blocks of one cause) is claimed with them, all or none: each is delivered once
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
 * answers them, in order; one sent meanwhile by another session is left out. A notice's `covers` are first sendings
 * claimed with its key: one of them sent already leaves the notice out.
 */
export async function claimNotices<N extends Pick<Notice, "key" | "covers"> & { sent?: number }>(notices: readonly N[]): Promise<N[]> {
  if (notices.length === 0) return [];
  let claimed: N[] = [];
  await sendingsLog().appendWith(({ items }) => {
    const sentByKey = Map.groupBy(items, (item) => item.key);
    const sendings = (key: string) => sentByKey.get(key)?.length ?? 0;
    const isClaimable = (notice: N) => sendings(notice.key) === (notice.sent ?? 0) && (notice.covers ?? []).every((key) => sendings(key) === 0);
    claimed = notices.filter(isClaimable);
    return claimed.flatMap((notice) => [notice.key, ...(notice.covers ?? [])].map((key) => ({ op: "add" as const, data: { key } })));
  }, BY);
  return claimed;
}
