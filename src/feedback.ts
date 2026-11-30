/**
 * Feedback the agents give about the factory's work (`pi/feedback-tool.ts`): one `feedback` item per entry in the log
 * `<memoryStoreRoot()>/<store>/run/feedback.jsonl`, the store being the task's (for the wave reviewer's fit pass the
 * wave's) `plan`. Items are only added; this module is the log's only reader and writer.
 * - No plan or no such store folder: nothing is stored, the entry stays in the task's session
 */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { choice, line, Log, record, text } from "./records.ts";
import { memoryStoreRoot } from "./store.ts";

export const FEEDBACK_KINDS = ["runtime", "context", "request", "contract", "tools", "environment", "communication"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export interface FeedbackEntry {
  kind: FeedbackKind;
  what: string;
  cost: string | null;
  suggestion: string | null;
  /** Null: the wave's own (its reviewer's fit pass). */
  task: string | null;
  wave: string | null;
  role: string;
}

const feedbackRecord = record("feedback", {
  describe: "What cost an agent runtime or context",
  fields: { kind: choice(FEEDBACK_KINDS), what: text({ required: true }), cost: text(), suggestion: text(), task: line(), wave: line() },
});

const feedbackLog = (store: string) => new Log(feedbackRecord, join(memoryStoreRoot(), store, "run", "feedback.jsonl"), {});
const orNull = (value: string) => (value === "" ? null : value);

/** Adds the entry to `store`'s log: true when it landed, false when there is no store to keep it in. */
export async function storeFeedback(storeName: string | null, entry: FeedbackEntry): Promise<boolean> {
  if (storeName === null || !existsSync(join(memoryStoreRoot(), storeName))) return false;
  const log = feedbackLog(storeName);
  await mkdir(dirname(log.file), { recursive: true });
  const { role, ...fields } = entry;
  await log.add({ ...fields, cost: fields.cost ?? "", suggestion: fields.suggestion ?? "", task: fields.task ?? "", wave: fields.wave ?? "" }, role);
  return true;
}

/** The entries of the wave `wave` in the store `storeName`, oldest first; none without a store. */
export async function waveFeedback(storeName: string | null, wave: string): Promise<FeedbackEntry[]> {
  if (storeName === null) return [];
  const items = await feedbackLog(storeName).query((item) => item.wave === wave);
  return items.map((item) => ({
    kind: item.kind,
    what: item.what,
    cost: orNull(item.cost),
    suggestion: orNull(item.suggestion),
    task: orNull(item.task),
    wave: orNull(item.wave),
    role: item.by,
  }));
}
