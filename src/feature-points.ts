/**
 * A plan's list of points: brainstorm `point` records whose `from` is the plan record and whose wave is of the plan
 * store; what reviewers and coders noted that no round acted on.
 * - The factory appends a merged wave's points (`recordWavePoints`); `points.close` edits their state
 * - A point's id (its item's `key`) is computed from its content: a point is added only when no item carries its key,
 *   so the same point twice stays once and a dropped one never comes back
 */
import { createHash } from "node:crypto";
import type { Item } from "memory-store";
import type { Brainstorm, PointKind } from "./brainstorm.ts";
import { card, type CardRow } from "./cards.ts";
import { feature, spec } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { storePlanRecord } from "./feedback.ts";
import { FactoryError } from "./util.ts";
import { listWaves, type WaveEvent, type WaveView } from "./waves.ts";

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

/** The counts of a merged wave's points (`points` event, `WaveFold.points`). */
export interface PointsSummary {
  /** The plan's minor points the wave's minors task did not leave: closed; 0 for a wave without one. */
  fixed: number;
  /** The plan's minor points the wave's minors task left (open, with `why`). */
  left: number;
  /** Every open point of the wave, the left ones included. */
  open: number;
  /** The open points of the plan's list after the wave's were appended. */
  planOpen: number;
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

export function pointRow(point: Point): CardRow {
  const place = point.file === null ? "" : `${point.file}${point.line === null ? "" : `:${point.line}`}: `;
  const origin = point.task === null ? point.wave : `${point.wave}, task ${point.task}`;
  const left = point.why === null ? "" : ` · left: ${point.why}`;
  return { label: `${point.id} ${point.kind}`, text: `${place}${point.text} (${origin})${left}` };
}

type CloseResult = { store: string; changed: Point[]; dropped: boolean; open: number };

async function closePoints(params: Record<string, unknown>): Promise<CloseResult> {
  const store = params.plan as string;
  const ids = [...new Set(params.ids as string[])];
  const dropped = params.drop === true;
  const storeItems = await storePointItems(store);
  const items = new Map((storeItems?.items ?? []).filter((item) => item.state !== "dropped").map((item) => [item.key, item]));
  const unknownIds = ids.filter((id) => !items.has(id));
  if (unknownIds.length > 0) throw new FactoryError("not_found", `No point ${unknownIds.join(", ")} on the list of ${store}`);
  const changedItems = ids.map((id) => items.get(id) as PointItem);
  for (const item of changedItems) await storeItems?.brainstorm.logs.point.edit(item.id, { state: dropped ? "dropped" : "closed" }, "supervisor", item.seq);
  return { store, changed: changedItems.map(toPoint), dropped, open: countOpen(await planPoints(store)) };
}

export const POINTS = feature({
  name: "points",
  actions: {
    "points.close": spec(
      {
        summary: "Close or drop points of a plan's open-points list",
        help: [
          "- A point: something a reviewer or coder noted in a merged wave that no round acted on: a minor finding, a handover, a risk or a contract change request. The factory appends a wave's points to its plan's list when the wave merges",
          "- `ids`: whole point ids, 8 hex chars computed from the point's content, as `plans.report` lists them",
          "- Default: the points are marked closed (handled) and stay on the list; `drop: true` removes them for good (never valid, or of no interest): a dropped point never comes back",
          "- Answers `{store, changed: Point[] (the points as they were before), dropped, open: the list's open count after}`",
          "- Refused (`not_found`) when an id is not on the list (dropped ones count as absent); nothing is written then",
        ].join("\n"),
      },
      {
        plan: { type: "string", description: "The plan whose list holds the points" },
        ids: { type: "array", items: { type: "string" }, description: "Whole point ids (8 hex chars)" },
        drop: { type: "boolean", description: "true: remove the points for good. Default: mark them closed" },
      },
      ["plan", "ids"],
      true,
      (_params, result: CloseResult) =>
        card("action", "quiet", `points ${result.dropped ? "dropped" : "closed"}: ${result.changed.length}`, {
          rows: [...result.changed.map(pointRow), { label: "open points", text: String(result.open) }],
        }),
    ),
  },
  get handlers(): Handlers {
    return { "points.close": (params) => closePoints(params) };
  },
  toolBlurb: '"points.close" settles points of a plan\'s open-points list.',
});
