/**
 * A plan's list of points (`run/points` of its store): what reviewers and coders noted that no round acted on.
 * - The factory appends a merged wave's points (`recordWavePoints`); `points.close` closes or drops them
 * - Entries are JSON facts: a `Point`, or a change `{id, change, at}`; `planPoints` folds them
 * - A point's id is computed from its content, so appending the same point twice keeps it once
 */
import { createHash } from "node:crypto";
import { card, type CardRow } from "./cards.ts";
import { feature, spec } from "./feature.ts";
import type { Handlers } from "./feature.ts";
import { apply, facts } from "./store.ts";
import { FactoryError } from "./util.ts";
import type { WaveEvent, WaveView } from "./waves.ts";

export const POINT_KINDS = ["minor", "handover", "risk", "contract_change"] as const;
export type PointKind = (typeof POINT_KINDS)[number];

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
  /** Why the minors task left it; null otherwise. */
  why: string | null;
}

/** The counts of a merged wave's points (`points` event, `WaveFold.points`). */
export interface PointsSummary {
  /** The findings the minors task was given and did not leave: closed. */
  fixed: number;
  /** The findings the minors task left (open, with `why`). */
  left: number;
  /** Every open point of the wave, the left ones included. */
  open: number;
  /** The open points of the plan's list after the wave's were appended. */
  planOpen: number;
}

type PointChange = { id: string; change: "closed" | "dropped"; at: string };
type PointContent = Pick<Point, "task" | "kind" | "file" | "line" | "text">;

/** The key of the wave's task that fixes its minor findings. */
export const MINORS_TASK = "minors";
export const POINTS_PATH = "run/points";
const POINTS_DESCRIPTION = "points the plan's waves left";
const ID_LENGTH = 8;

export function pointId(waveId: string, point: PointContent): string {
  const content = JSON.stringify([waveId, point.task, point.kind, point.file, point.line, point.text]);
  return createHash("sha256").update(content).digest("hex").slice(0, ID_LENGTH);
}

/** The id of a minor finding: `wavePoints` and the minors task's request share it. */
export function minorPointId(waveId: string, task: string | null, minor: { file: string; line: number | null; text: string }): string {
  return pointId(waveId, minorContent(task, minor));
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
  const taskKeys = view.tasks.map((task) => task.key);
  const minorsIndex = taskKeys.indexOf(MINORS_TASK);
  const isMinorsDone = view.tasks[minorsIndex]?.state === "done";
  const leftWhy = new Map(view.notes.filter((note) => note.kind === "left" && note.task === MINORS_TASK).map((note) => [note.point, note.text]));
  const wasGivenToMinors = (task: string | null) => isMinorsDone && task !== null && taskKeys.indexOf(task) !== -1 && taskKeys.indexOf(task) < minorsIndex;

  const minors = view.minors.map((finding) => {
    const content = minorContent(finding.task ?? null, finding);
    const why = leftWhy.get(pointId(view.id, content)) ?? null;
    const isFixed = why === null && wasGivenToMinors(content.task);
    return point(content, isFixed ? "closed" : "open", why);
  });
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

async function appendEntries(store: string, entries: readonly (Point | PointChange)[]): Promise<void> {
  if (entries.length === 0) return;
  await apply(store, entries.map((entry) => ({ op: "add", path: POINTS_PATH, text: JSON.stringify(entry), description: POINTS_DESCRIPTION })));
}

export async function appendPoints(store: string, points: readonly Point[]): Promise<void> {
  await appendEntries(store, points);
}

/** The plan's points, open and closed, in the order they were added; dropped ones never come back. */
export async function planPoints(store: string): Promise<Point[]> {
  const entries = (await facts(store, POINTS_PATH)).reverse().map(({ text }) => JSON.parse(text) as Point | PointChange);
  const points = new Map<string, Point>();
  const dropped = new Set<string>();
  for (const entry of entries) {
    if (!("change" in entry)) {
      if (!points.has(entry.id) && !dropped.has(entry.id)) points.set(entry.id, entry);
    } else if (entry.change === "dropped") {
      dropped.add(entry.id);
      points.delete(entry.id);
    } else {
      const closing = points.get(entry.id);
      if (closing !== undefined) points.set(entry.id, { ...closing, state: "closed" });
    }
  }
  return [...points.values()];
}

const countOpen = (points: readonly Point[]) => points.filter((point) => point.state === "open").length;

/** Appends the wave's points to its plan's list; for a wave with a plan only. */
export async function recordWavePoints(view: WaveView, events: readonly WaveEvent[]): Promise<PointsSummary> {
  const store = view.plan;
  if (store === null) throw new Error(`wave ${view.id} has no plan: its points have no list to go to`);
  const points = wavePoints(view, events);
  await appendPoints(store, points);
  const minors = points.filter((point) => point.kind === "minor");
  return {
    fixed: minors.filter((point) => point.state === "closed").length,
    left: minors.filter((point) => point.why !== null).length,
    open: countOpen(points),
    planOpen: countOpen(await planPoints(store)),
  };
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
  const ids = params.ids as string[];
  const dropped = params.drop === true;
  const points = new Map((await planPoints(store)).map((point) => [point.id, point]));
  const unknownIds = ids.filter((id) => !points.has(id));
  if (unknownIds.length > 0) throw new FactoryError("not_found", `No point ${unknownIds.join(", ")} on the list of ${store}`);
  const at = new Date().toISOString();
  await appendEntries(store, ids.map((id): PointChange => ({ id, change: dropped ? "dropped" : "closed", at })));
  return { store, changed: ids.map((id) => points.get(id) as Point), dropped, open: countOpen(await planPoints(store)) };
}

export const POINTS = feature({
  name: "points",
  actions: {
    "points.close": spec(
      "Close points of a plan's list (handled), or with drop: true remove them for good (never valid, or of no interest). Every id must be on the list, else nothing is written. Answers {store, changed: the points as they were, dropped, open: the list's open count after}",
      {
        plan: { type: "string", description: "The plan's memory-store" },
        ids: { type: "array", items: { type: "string" }, description: "Whole point ids (8 hex chars)" },
        drop: { type: "boolean", description: "true: remove the points from the list. Default: mark them closed" },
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
  toolBlurb: '"points.close" closes or drops points of a plan\'s list.',
});
