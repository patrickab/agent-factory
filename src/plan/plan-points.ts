/**
 * A plan's list of points: brainstorm `point` records whose `from` is the plan record and whose wave is of the plan
 * store; what reviewers and coders noted that no round acted on.
 * - The factory appends a merged wave's points (`recordWavePoints`); `points.close` (`actions-plans.ts`) edits their state
 * - A point's id (its item's `key`) is computed from its content: a point is added only when no item carries its key,
 *   so the same point twice stays once and a dropped one never comes back
 */
import { createHash } from "node:crypto";
import type { Item } from "memory-store";
import type { Brainstorm, PointKind } from "./brainstorm.ts";
import { storePlanRecord } from "./feedback.ts";
import { FactoryError } from "../base/util.ts";
import type { PointsSummary, WaveView } from "../answers.ts";
import type { WaveEvent } from "../wave/wave-record.ts";
import { listWaves } from "../wave/wave-store.ts";

/** Something a reviewer or coder noted, as a plan's list keeps it. */
export interface Point {
  /** 8 hex chars, `pointId`: the same point always has the same id. */
  id: string;
  kind: PointKind;
  state: "open" | "closed";
  text: string;
  /** Its place in the code: a minor finding's file and line; null for a note, and for a finding that cites none. */
  file: string | null;
  line: number | null;
  /** The wave it came from. */
  waveId: string;
  wave: string;
  /** The key of the wave's task it came from; null: the wave's own review. */
  task: string | null;
  /** Why the plan's minors task left it; null otherwise. */
  why: string | null;
}

type PointContent = Pick<Point, "task" | "kind" | "file" | "line" | "text">;

/** The key of the task of a plan's minors wave that fixes the plan's minor findings. */
export const MINORS_TASK = "minors";
const ID_LENGTH = 8;

export function pointId(waveId: string, point: PointContent): string {
  const content = JSON.stringify([waveId, point.task, point.kind, point.file, point.line, point.text]);
  return createHash("sha256").update(content).digest("hex").slice(0, ID_LENGTH);
}

function minorContent(task: string | null, minor: { file: string; line: number | null; text: string }): PointContent {
  return { task, kind: "minor", file: minor.file === "" ? null : minor.file, line: minor.line, text: minor.text };
}

/** The wave's points from its view and log (rules: contract `points-1-open-points`). */
export function wavePoints(view: WaveView, events: readonly WaveEvent[]): Point[] {
  const point = (content: PointContent, state: Point["state"] = "open", why: string | null = null): Point => ({
    id: pointId(view.id, content),
    ...content,
    state,
    waveId: view.id,
    wave: view.tag,
    why,
  });
  const minors = view.minors.map((finding) => point(minorContent(finding.task ?? null, finding)));
  const notes = view.notes.flatMap((note) =>
    note.kind === "risk" || note.kind === "contract_change" ? [point({ task: note.task, kind: note.kind, file: null, line: null, text: note.text })] : [],
  );
  const handovers = events.flatMap((event) => {
    if (event.kind !== "note" || event.to === undefined) return [];
    const task = view.tasks.find((candidate) => candidate.taskId !== null && candidate.taskId === event.taskId)?.key ?? null;
    return [point({ task, kind: "handover", file: null, line: null, text: event.text })];
  });
  const byId = new Map<string, Point>();
  for (const each of [...minors, ...notes, ...handovers]) if (!byId.has(each.id)) byId.set(each.id, each);
  return [...byId.values()];
}

type PointItem = Item<Brainstorm["logs"]["point"]["record"]["fields"]>;

const orNull = (value: string) => (value === "" ? null : value);

function toPoint(item: PointItem): Point {
  return {
    id: item.key,
    kind: item.kind,
    state: item.state as Point["state"],
    text: item.text,
    file: orNull(item.file),
    line: item.line === 0 ? null : item.line,
    waveId: item.waveId,
    wave: item.wave,
    task: orNull(item.task),
    why: orNull(item.why),
  };
}

/** The point records of `store`: from its plan record and of one of its waves, dropped ones included; null for a store without a plan record. */
async function storePointItems(store: string): Promise<{ brainstorm: Brainstorm; planRecord: string; items: PointItem[] } | null> {
  const brainstormPlan = await storePlanRecord(store);
  if (brainstormPlan === null) return null;
  const planRecord = brainstormPlan.record.id;
  const waveIds = new Set((await listWaves({ plan: store })).map((wave) => wave.declaration.id));
  const items = await brainstormPlan.brainstorm.logs.point.query((item) => item.from.includes(planRecord) && waveIds.has(item.waveId));
  return { brainstorm: brainstormPlan.brainstorm, planRecord, items };
}

export async function appendPoints(store: string, points: readonly Point[]): Promise<void> {
  const storeItems = await storePointItems(store);
  if (storeItems === null) return;
  const { brainstorm, planRecord, items } = storeItems;
  const knownKeys = new Set(items.map((item) => item.key));
  const newPoints = points.filter((point) => !knownKeys.has(point.id));
  for (const { id, ...point } of newPoints) {
    const values = { ...point, key: id, file: point.file ?? "", line: point.line ?? 0, task: point.task ?? "", why: point.why ?? "", from: [planRecord] };
    await brainstorm.logs.point.add(values, "factory");
  }
}

/** The plan's list: every point of its waves but the dropped ones, oldest first. */
export async function planPoints(store: string): Promise<Point[]> {
  const storeItems = await storePointItems(store);
  if (storeItems === null) return [];
  return storeItems.items.filter((item) => item.state !== "dropped").map(toPoint);
}

const countOpen = (points: readonly Point[]) => points.filter((point) => point.state === "open").length;

/** Open minor points of `store`; null for a store without a plan record. */
async function openMinorItems(store: string): Promise<{ brainstorm: Brainstorm; items: PointItem[] } | null> {
  const storeItems = await storePointItems(store);
  if (storeItems === null) return null;
  const openMinors = storeItems.items.filter((item) => item.kind === "minor" && item.state === "open");
  return { brainstorm: storeItems.brainstorm, items: openMinors };
}

/** The plan's open minor findings, the ones its minors wave is given. */
export async function openMinorPoints(store: string): Promise<Point[]> {
  return (await openMinorItems(store))?.items.map(toPoint) ?? [];
}

/** A done minors task settles the open minor points of the store's other waves: a `left` one keeps open with its why, every other closes. */
async function settleMinorPoints(store: string, view: WaveView): Promise<Pick<PointsSummary, "fixed" | "left">> {
  const isMinorsDone = view.tasks.some((task) => task.key === MINORS_TASK && task.state === "done");
  if (!isMinorsDone) return { fixed: 0, left: 0 };
  const leftWhy = new Map(view.notes.filter((note) => note.kind === "left" && note.task === MINORS_TASK).map((note) => [note.point, note.text]));
  const openMinors = await openMinorItems(store);
  if (openMinors === null) return { fixed: 0, left: 0 };
  const { brainstorm, items } = openMinors;
  const given = items.filter((item) => item.waveId !== view.id);
  for (const item of given) {
    const why = leftWhy.get(item.key);
    const change = why === undefined ? { state: "closed" as const } : { why };
    await brainstorm.logs.point.edit(item.id, change, "factory", item.seq);
  }
  const left = given.filter((item) => leftWhy.has(item.key)).length;
  return { fixed: given.length - left, left };
}

/** Appends the wave's points to its plan's list and settles the points its minors task was given; for a wave with a plan only. */
export async function recordWavePoints(view: WaveView, events: readonly WaveEvent[]): Promise<PointsSummary> {
  const store = view.plan;
  if (store === null) throw new Error(`wave ${view.id} has no plan: its points have no list to go to`);
  const settled = await settleMinorPoints(store, view);
  const points = wavePoints(view, events);
  await appendPoints(store, points);
  return { ...settled, open: countOpen(points), planOpen: countOpen(await planPoints(store)) };
}

/** What `points.close` answers: the points as they were before, and the list's open count after. */
export type ClosedPoints = { store: string; changed: Point[]; dropped: boolean; open: number };

export async function closePoints(store: string, pointIds: readonly string[], dropped: boolean): Promise<ClosedPoints> {
  const ids = [...new Set(pointIds)];
  const storeItems = await storePointItems(store);
  const items = new Map((storeItems?.items ?? []).filter((item) => item.state !== "dropped").map((item) => [item.key, item]));
  const unknownIds = ids.filter((id) => !items.has(id));
  if (unknownIds.length > 0) throw new FactoryError("not_found", `No point ${unknownIds.join(", ")} on the list of ${store}`);
  const changedItems = ids.map((id) => items.get(id) as PointItem);
  for (const item of changedItems) await storeItems?.brainstorm.logs.point.edit(item.id, { state: dropped ? "dropped" : "closed" }, "supervisor", item.seq);
  return { store, changed: changedItems.map(toPoint), dropped, open: countOpen(await planPoints(store)) };
}
