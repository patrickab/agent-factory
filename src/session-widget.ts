/**
 * The session's widget above its editor (`pi/index.ts`). Pure: no I/O, no colours (the canvas's `paint`), no clock
 * (`frame` is passed in).
 *
 * - Cards to rule on (`cardsToRule`): the session's attention notices that no later notice of the same task, wave,
 *   scout or proof replaced and no later decision answered
 *
 * `widgetLines` and `clicked`: draw the `FactoryTree` and `AgentTable` of `view-rows.ts` on one grid
 * (`tree marks | time | context | tier | type | name | description | cost | status`), building no row itself. They
 * provide painted lines with their click ranges; `WidgetState` holds what the user set by mouse. Below the header
 * line stands the `Agents` section (closed by default): the session's agents in columns of their own
 * (`AGENT_COLUMNS`), sorted by the clicked column, with a foot line per type.
 *
 * The height (`windowed`, `scrolled`, `dragged`): Pi sets none, so the surface draws a window of the lines.
 */
import { dollars, kiloTokens } from "./util.ts";
import type { AgentTable, FactoryTree, TreeRow } from "./view-rows.ts";

export type WidgetTone = "title" | "text" | "muted" | "dim" | "accent" | "success" | "warning" | "error" | "cost";
type WidgetMark = "working" | "done" | "cancelled" | "attention" | "question" | "waiting";
export type WidgetDepth = "default" | "all" | "none";

/** The subject of a notice key: `task:<id>`, `wave:<id>`, `scout:<id>`, `proof:<id>`. */
function subject(key: string): string {
  return key.split(":").slice(0, 2).join(":");
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
}

/** Notice events of a wave beside its stage (`notify.ts`): contract changes and the reviewer's notes and fix tasks. */
const QUIET_SIDE_EVENTS: readonly string[] = ["contract", "note", "fix"];

/**
 * The count of a session branch's cards waiting for a ruling: per subject the latest `factory-notice`, when its card's
 * tone is `attention` (a quiet contract, reviewer note or fix-task notice replaces none) and no `factory` tool result after it carries a decision card that answers that subject.
 */
export function cardsToRule(branch: Iterable<unknown>): number {
  const open = new Map<string, boolean>();
  for (const entry of branch) {
    const item = record(entry);
    if (item?.type === "custom_message" && item.customType === "factory-notice") {
      const details = record(item.details);
      const card = record(details?.card);
      if (typeof details?.key !== "string" || card === undefined) continue;
      // a quiet contract, reviewer note or fix-task notice (`wave:<id>:<contract|note|fix>:<n>`) says nothing of the
      // wave's stage: it keeps an open entry
      if (card.tone !== "attention" && QUIET_SIDE_EVENTS.includes(details.key.split(":")[2] ?? "")) continue;
      open.set(subject(details.key), card.tone === "attention");
      continue;
    }
    const message = record(item?.message);
    if (item?.type !== "message" || message?.role !== "toolResult" || message.toolName !== "factory") continue;
    const answers = record(record(message.details)?.card)?.answers;
    if (typeof answers === "string") open.delete(subject(answers));
  }
  return [...open.values()].filter(Boolean).length;
}

const ELLIPSIS = "…";

const MARK_TONE: Record<WidgetMark, WidgetTone> = { working: "accent", done: "success", cancelled: "dim", attention: "warning", question: "warning", waiting: "dim" };

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** `42s`, `8m`, `1h05m`; nothing for no time at all. */
function duration(ms: number): string {
  if (ms <= 0) return "";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return `${Math.max(0, Math.floor(ms / 1000))}s`;
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}m`;
}

/** Columns, counted per code point: every character the widget draws itself is one column wide. */
function columns(text: string): number {
  return Array.from(text).length;
}

function truncate(text: string, width: number): string {
  if (width <= 0) return "";
  const chars = Array.from(text);
  return chars.length <= width ? text : `${chars.slice(0, width - 1).join("")}${ELLIPSIS}`;
}

/** The marks; `working` is drawn as `SPINNER[frame]`. */
const MARKS: Record<Exclude<WidgetMark, "working">, string> = { done: "✓", cancelled: "✗", attention: "!", question: "?", waiting: "○" };

/**
 * An arc that runs around one braille cell: three dots, then four (the head moves on), then three again (the tail
 * follows). Sixteen half steps a turn instead of a spinner's eight to ten whole ones.
 */
const SPINNER: readonly string[] = (() => {
  const ring = [0x01, 0x08, 0x10, 0x20, 0x80, 0x40, 0x04, 0x02];
  const arc = (from: number, length: number) => String.fromCodePoint(0x2800 + Array.from({ length }, (_, i) => ring[(from + i) % ring.length] ?? 0).reduce((bits, bit) => bits | bit, 0));
  return ring.flatMap((_, from) => [arc(from, 3), arc(from, 4)]);
})();
/** Milliseconds a frame of `SPINNER` stays. */
export const SPINNER_FRAME_MS = 60;

/** Between two cells. */
const GAP = "  ";

/** The agents table's columns in the order drawn. The one home of this enumeration. */
export const AGENT_COLUMNS = ["started", "time", "type", "tier", "wave", "cost", "context", "cacheHit", "status"] as const;
export type AgentColumn = (typeof AGENT_COLUMNS)[number];
/** The id of the `Agents` section's row in `WidgetState.toggled`. */
export const AGENTS_ROW = "#agents";

/** What the user set by mouse; the surface keeps one per Pi session. */
export interface WidgetState {
  depth: WidgetDepth;
  /** Ids of the rows whose open state is the opposite of what `depth` and the row's own `open` give. */
  toggled: ReadonlySet<string>;
  sort: { column: AgentColumn; descending: boolean };
  /** The most lines drawn; null: all of them. */
  height: number | null;
  /** Lines scrolled away below the first line while `height` cuts the widget. */
  scroll: number;
}

/** Depth `default`, nothing toggled, sorted by `started` ascending, height null, scroll 0. */
export function initialWidgetState(): WidgetState {
  return { depth: "default", toggled: new Set(), sort: { column: "started", descending: false }, height: null, scroll: 0 };
}

export type WidgetClick =
  | { kind: "depth" }
  | { kind: "toggle"; id: string }
  /** `name`: the row's name in full, also when the line shows it cut. */
  | { kind: "detail"; detail: NonNullable<TreeRow["detail"]>; name: string }
  | { kind: "sort"; column: AgentColumn }
  /** Show the pending changes of these plans. */
  | { kind: "pending"; plans: string[] }
  /** Apply the pending changes of these plans. */
  | { kind: "flush"; plans: string[] };

export interface WidgetLine {
  /** Painted; its visible text is no wider than the canvas (counted per code point). */
  text: string;
  /** It draws the mark of something working: the surface redraws while one line has it. */
  isWorking: boolean;
  /** What a click does, by column of the visible text: 0-based, `to` exclusive. Ranges may overlap: the first that holds the column wins. A column in no range does nothing. */
  clicks: { from: number; to: number; click: WidgetClick }[];
}
export interface WidgetView {
  tree: FactoryTree;
  agents: AgentTable;
  /** `cardsToRule` of the session. */
  rulings: number;
}
export interface WidgetCanvas {
  width: number;
  /** Which frame of the spinner. */
  frame: number;
  paint: (tone: WidgetTone, text: string) => string;
}

const NEXT_DEPTH: Record<WidgetDepth, WidgetDepth> = { default: "all", all: "none", none: "default" };

/** The state after `click`; `detail`, `pending` and `flush` leave it as it is. */
export function clicked(state: WidgetState, click: WidgetClick): WidgetState {
  switch (click.kind) {
    case "depth":
      return { ...state, depth: NEXT_DEPTH[state.depth], toggled: new Set() };
    case "toggle": {
      const toggled = new Set(state.toggled);
      if (!toggled.delete(click.id)) toggled.add(click.id);
      return { ...state, toggled };
    }
    case "sort": {
      const descending = state.sort.column === click.column && !state.sort.descending;
      return { ...state, sort: { column: click.column, descending } };
    }
    case "detail":
    case "pending":
    case "flush":
      return state;
  }
}

function isRowOpen(state: WidgetState, id: string, open: boolean): boolean {
  const byDepth = state.depth === "all" ? true : state.depth === "none" ? false : open;
  return byDepth !== state.toggled.has(id);
}

/** `click`: what a click on this segment's visible text does, before the line's own click. */
type Segment = { tone: WidgetTone; text: string; click?: WidgetClick };

/** The cells of one line before the widths are known. */
interface GridLine {
  marks: Segment[];
  time: string;
  context: string;
  tier: string;
  count: string | null;
  type: string;
  name: string;
  nameTone: WidgetTone;
  description: Segment[];
  cost: string;
  status: Segment;
  isDim: boolean;
  isWorking: boolean;
  click: WidgetClick | null;
}

/** The narrowest the name column gets on a narrow canvas. */
const MIN_NAME_WIDTH = 8;
const NAME_PERCENTILE = 0.9;
const FACT_SEPARATOR = " · ";
const HEADER_NAME = "Factory";

function timeText(ms: number | null): string {
  if (ms === null) return "";
  return duration(ms) || "0s";
}

function clockTime(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function countText(count: { done: number; total: number; of: string }): string {
  return `${count.done}/${count.total} ${count.of}`;
}

function statusTone(mark: TreeRow["mark"]): WidgetTone {
  if (mark === "attention" || mark === "question") return "warning";
  return mark === "working" ? "accent" : "dim";
}

/** The head text of a column: `cacheHit` reads `cache`. */
export const columnTitle = (column: AgentColumn): string => (column === "cacheHit" ? "cache" : column);

function headerLine(view: WidgetView): GridLine {
  const header = view.tree.header;
  const description: Segment[] = [];
  if (view.rulings > 0) description.push({ tone: "warning", text: `${view.rulings} cards to rule on` });
  const { goals, plans } = header.pending;
  if (goals > 0) {
    description.push({ tone: "warning", text: `${goals} goals pending`, click: { kind: "pending", plans } });
    description.push({ tone: "accent", text: "flush", click: { kind: "flush", plans } });
  }
  if (header.costPerTask !== null) description.push({ tone: "muted", text: `${dollars(header.costPerTask)}/task` });
  if (header.timePerTask !== null) description.push({ tone: "muted", text: `${timeText(header.timePerTask)}/task` });
  const joined = description.flatMap((segment, index) => (index === 0 ? [segment] : [{ tone: "muted" as const, text: FACT_SEPARATOR }, segment]));
  return {
    marks: [],
    time: timeText(header.time),
    context: "",
    tier: "",
    count: countText(header.count),
    type: "plan",
    name: HEADER_NAME,
    nameTone: "title",
    description: joined,
    cost: dollars(header.cost),
    status: { tone: "dim", text: `${header.active} active` },
    isDim: false,
    isWorking: false,
    click: { kind: "depth" },
  };
}

function rowLineOf(row: TreeRow, lead: string, isOpen: boolean | null, frame: number): GridLine {
  const twisty = isOpen === null ? "" : isOpen ? "▾ " : "▸ ";
  const marks: Segment[] = [{ tone: "dim", text: `${lead}${twisty}` }];
  if (row.mark !== null) marks.push({ tone: MARK_TONE[row.mark], text: row.mark === "working" ? SPINNER[frame % SPINNER.length]! : MARKS[row.mark] });
  const descriptionText = [row.description, row.at === null ? "" : clockTime(row.at), ...row.facts].filter((part) => part !== "").join(FACT_SEPARATOR);
  const click: WidgetClick | null = isOpen !== null ? { kind: "toggle", id: row.id } : row.detail !== null ? { kind: "detail", detail: row.detail, name: row.name } : null;
  return {
    marks,
    time: timeText(row.time),
    context: row.context === null ? "" : kiloTokens(row.context),
    tier: row.tier ?? "",
    count: row.count === null ? null : countText(row.count),
    type: row.type ?? "",
    name: row.name,
    nameTone: row.kind === "milestone" || row.kind === "tasks" ? "title" : row.kind === "finished" ? "muted" : "text",
    description: descriptionText === "" ? [] : [{ tone: row.kind === "why" ? "warning" : "muted", text: descriptionText }],
    cost: row.cost === null ? "" : dollars(row.cost),
    status: { tone: statusTone(row.mark), text: row.status },
    isDim: row.kind === "planned",
    isWorking: row.mark === "working",
    click,
  };
}

/** The header and the rows the open state shows, depth-first. */
function gridLines(view: WidgetView, state: WidgetState, frame: number): GridLine[] {
  const lines: GridLine[] = [headerLine(view)];
  const walk = (rows: readonly TreeRow[], indent: string, isTop: boolean): void => {
    rows.forEach((row, index) => {
      const isLast = index === rows.length - 1;
      const lead = isTop ? "" : `${indent}${isLast ? "└─ " : "├─ "}`;
      const isOpen = row.rows.length === 0 ? null : isRowOpen(state, row.id, row.open);
      lines.push(rowLineOf(row, lead, isOpen, frame));
      if (isOpen) walk(row.rows, isTop ? "" : `${indent}${isLast ? "   " : "│  "}`, false);
    });
  };
  walk(view.tree.rows, "", true);
  return lines;
}

/** The name length at the 90th percentile of the non-empty names. */
function nameColumnWidth(lines: readonly GridLine[]): number {
  const lengths = lines.map((line) => columns(line.name)).filter((length) => length > 0).sort((a, b) => a - b);
  return lengths[Math.ceil(NAME_PERCENTILE * lengths.length) - 1] ?? 0;
}

/** `segments` cut to `width` columns, with `…` as the last column when `withEllipsis` and something was cut. */
function cutSegments(segments: readonly Segment[], width: number, withEllipsis: boolean): Segment[] {
  const total = segments.reduce((sum, segment) => sum + columns(segment.text), 0);
  if (total <= width) return [...segments];
  let room = width;
  const cut: Segment[] = [];
  for (const segment of segments) {
    if (room <= 0) break;
    const chars = Array.from(segment.text);
    cut.push({ ...segment, text: chars.slice(0, room).join("") });
    room -= Math.min(room, chars.length);
  }
  const last = cut.at(-1);
  if (withEllipsis && last !== undefined && width > 0) last.text = `${Array.from(last.text).slice(0, -1).join("")}${ELLIPSIS}`;
  return cut;
}

function widest(lines: readonly GridLine[], cell: (line: GridLine) => string): number {
  return lines.reduce((most, line) => Math.max(most, columns(cell(line))), 0);
}

/** Every line of the widget, top to bottom. None when the tree has no rows, the table has no rows and `rulings` is 0. */
export function widgetLines(view: WidgetView, state: WidgetState, canvas: WidgetCanvas): WidgetLine[] {
  const isEmpty = view.tree.rows.length === 0 && view.agents.rows.length === 0 && view.rulings === 0;
  if (isEmpty) return [];
  const lines = gridLines(view, state, canvas.frame);
  const agentLines = agentsSection(view.agents, state, canvas.width);
  const marksWidth = widest(lines, (line) => line.marks.map((segment) => segment.text).join(""));
  const timeWidth = widest(lines, (line) => line.time);
  const contextWidth = widest(lines, (line) => line.context);
  const countWidth = widest(lines, (line) => line.count ?? "");
  const tierWidth = Math.max(widest(lines, (line) => line.tier), countWidth - contextWidth - GAP.length);
  const typeWidth = widest(lines, (line) => line.type);
  const costWidth = widest(lines, (line) => line.cost);
  const statusWidth = widest(lines, (line) => line.status.text);
  const fixedWithoutName = [marksWidth, timeWidth, contextWidth, tierWidth, typeWidth, costWidth, statusWidth].reduce((sum, width) => sum + width + GAP.length, 0);
  const fullNameWidth = nameColumnWidth(lines);
  const overflow = fixedWithoutName + fullNameWidth - canvas.width;
  const nameWidth = overflow > 0 ? Math.min(fullNameWidth, Math.max(MIN_NAME_WIDTH, fullNameWidth - overflow)) : fullNameWidth;
  // the room between the name and the cost: the description and its gap, down to nothing
  const descriptionRoom = Math.max(0, canvas.width - fixedWithoutName - nameWidth);
  const descriptionWidth = Math.max(0, descriptionRoom - GAP.length);

  const drawn = lines.map((line): WidgetLine => {
    const pad = (text: string, width: number, isRight = false): string => (isRight ? text.padStart(text.length + width - columns(text)) : text.padEnd(text.length + width - columns(text)));
    const marksText = line.marks.map((segment) => segment.text).join("");
    const contextAndTier: Segment[] =
      line.count === null
        ? [{ tone: "dim", text: pad(line.context, contextWidth, true) }, { tone: "dim", text: GAP }, { tone: "dim", text: pad(line.tier, tierWidth) }]
        : [{ tone: "dim", text: pad(line.count, contextWidth + GAP.length + tierWidth) }];
    const description = cutSegments(line.description, descriptionWidth, true);
    const descriptionLength = description.reduce((sum, segment) => sum + columns(segment.text), 0);
    const gap: Segment = { tone: "dim", text: GAP };
    const segments: Segment[] = [
      ...line.marks,
      { tone: "dim", text: " ".repeat(marksWidth - columns(marksText)) },
      gap,
      { tone: "dim", text: pad(line.time, timeWidth, true) },
      gap,
      ...contextAndTier,
      gap,
      { tone: "dim", text: pad(line.type, typeWidth) },
      gap,
      { tone: line.nameTone, text: pad(truncate(line.name, nameWidth), nameWidth) },
      { tone: "dim", text: descriptionRoom > GAP.length ? GAP : " ".repeat(descriptionRoom) },
      ...description,
      { tone: "dim", text: " ".repeat(descriptionWidth - descriptionLength) },
      gap,
      { tone: "cost", text: pad(line.cost, costWidth, true) },
      gap,
      { tone: line.status.tone, text: pad(line.status.text, statusWidth) },
    ];
    const visible = cutSegments(segments, canvas.width, false);
    const visibleWidth = visible.reduce((sum, segment) => sum + columns(segment.text), 0);
    const text = visible.map((segment) => (segment.text === "" ? "" : canvas.paint(line.isDim ? "dim" : segment.tone, segment.text))).join("");
    const segmentClicks: WidgetLine["clicks"] = [];
    let column = 0;
    for (const segment of visible) {
      const width = columns(segment.text);
      if (segment.click !== undefined && width > 0) segmentClicks.push({ from: column, to: column + width, click: segment.click });
      column += width;
    }
    const clicks = line.click === null ? segmentClicks : [...segmentClicks, { from: 0, to: visibleWidth, click: line.click }];
    return { text, isWorking: line.isWorking, clicks };
  });
  const painted = agentLines.map(({ tone, text, isWorking, clicks }) => ({ text: canvas.paint(tone, text), isWorking, clicks }));
  return [drawn[0]!, ...painted, ...drawn.slice(1)];
}

type AgentRowData = AgentTable["rows"][number];
type AgentLine = { tone: WidgetTone; text: string; isWorking: false; clicks: WidgetLine["clicks"] };

const AGENTS_INDENT = "  ";
const RIGHT_ALIGNED: ReadonlySet<AgentColumn> = new Set(["time", "cost", "context", "cacheHit"]);
const PERCENT = 100;

function sortValue(row: AgentRowData, column: AgentColumn): string | number | null {
  if (column === "cost") return row.usage?.cost ?? null;
  if (column === "tier") return row.agent?.tier ?? null;
  return row[column];
}

/** `rows` ordered by `sort`: nulls below every value, ties in the data's order, `descending` reverses the whole. */
function sortedAgents(rows: readonly AgentRowData[], sort: WidgetState["sort"]): AgentRowData[] {
  const ascending = rows
    .map((row, index) => ({ row, index, value: sortValue(row, sort.column) }))
    .sort((a, b) => {
      if (a.value === b.value) return a.index - b.index;
      if (a.value === null) return 1;
      if (b.value === null) return -1;
      const order = typeof a.value === "number" && typeof b.value === "number" ? a.value - b.value : String(a.value).localeCompare(String(b.value));
      return order === 0 ? a.index - b.index : order;
    })
    .map((entry) => entry.row);
  return sort.descending ? ascending.reverse() : ascending;
}

function agentCells(row: AgentRowData): Record<AgentColumn, string> {
  return {
    started: clockTime(row.started),
    time: timeText(row.time),
    type: row.type,
    tier: row.agent?.tier ?? "",
    wave: row.wave ?? "-",
    cost: row.usage === null ? "" : dollars(row.usage.cost),
    context: row.context === null ? "" : kiloTokens(row.context),
    cacheHit: row.cacheHit === null ? "" : `${Math.round(row.cacheHit * PERCENT)}%`,
    status: row.status,
  };
}

/** The `Agents` section's line and, while open, the table's head, agent and foot lines; unpainted. */
function agentsSection(table: AgentTable, state: WidgetState, width: number): AgentLine[] {
  if (table.rows.length === 0) return [];
  const isOpen = isRowOpen(state, AGENTS_ROW, false);
  const sectionText = `${isOpen ? "▾ " : "▸ "}Agents${GAP}${count(table.rows.length, "agent")}`;
  const section: AgentLine = { tone: "title", text: truncate(sectionText, width), isWorking: false, clicks: [{ from: 0, to: Math.min(width, columns(sectionText)), click: { kind: "toggle", id: AGENTS_ROW } }] };
  if (!isOpen) return [section];

  const arrow = state.sort.descending ? " ▼" : " ▲";
  const head = Object.fromEntries(AGENT_COLUMNS.map((column) => [column, column === state.sort.column ? `${columnTitle(column)}${arrow}` : columnTitle(column)])) as Record<AgentColumn, string>;
  const body = sortedAgents(table.rows, state.sort).map(agentCells);
  const foot = table.foot.map((entry): Record<AgentColumn, string> => ({ started: "", time: timeText(entry.time), type: entry.type, tier: "", wave: "", cost: dollars(entry.cost), context: "", cacheHit: "", status: count(entry.count, "agent") }));
  const widths = Object.fromEntries(AGENT_COLUMNS.map((column) => [column, Math.max(...[head, ...body, ...foot].map((cells) => columns(cells[column])))])) as Record<AgentColumn, number>;
  const starts: number[] = [];
  const lineOf = (cells: Record<AgentColumn, string>): string => {
    let text = AGENTS_INDENT;
    AGENT_COLUMNS.forEach((column, index) => {
      if (index > 0) text += GAP;
      starts[index] = columns(text);
      const cell = cells[column];
      const padding = " ".repeat(widths[column] - columns(cell));
      text += RIGHT_ALIGNED.has(column) ? padding + cell : cell + padding;
    });
    return truncate(text.trimEnd(), width);
  };
  const headText = lineOf(head);
  const headClicks = AGENT_COLUMNS.map((column, index) => ({ from: starts[index]!, to: Math.min(width, starts[index]! + widths[column]), click: { kind: "sort" as const, column } })).filter((range) => range.from < range.to);
  const plain = (text: string, tone: WidgetTone): AgentLine => ({ tone, text, isWorking: false, clicks: [] });
  return [section, { ...plain(headText, "muted"), clicks: headClicks }, ...body.map((cells) => plain(lineOf(cells), "text")), ...foot.map((cells) => plain(lineOf(cells), "dim"))];
}

/** The header line and one more. */
export const MIN_WIDGET_LINES = 2;

/** Lines the window hides below the first line. */
function hiddenLines(total: number, height: number): number {
  return Math.max(0, total - height);
}

/** The lines drawn: all when `height` is null or holds them; else the first line, then `height - 1` lines from `1 + scroll` on. */
export function windowed(lines: readonly WidgetLine[], state: Pick<WidgetState, "height" | "scroll">): WidgetLine[] {
  if (state.height === null || lines.length <= state.height) return [...lines];
  const scroll = Math.min(state.scroll, hiddenLines(lines.length, state.height));
  return [lines[0]!, ...lines.slice(1 + scroll, state.height + scroll)];
}

/** The state after the wheel moved `delta` lines over `total` lines. */
export function scrolled(state: WidgetState, delta: number, total: number): WidgetState {
  if (state.height === null) return state;
  const scroll = Math.min(Math.max(0, state.scroll + delta), hiddenLines(total, state.height));
  return { ...state, scroll };
}

/** The state while the upper edge is dragged to the screen row `screenY`; `from` is where the button went down. */
export function dragged(state: WidgetState, from: { lines: number; screenY: number }, screenY: number, maxLines: number): WidgetState {
  const height = from.lines + from.screenY - screenY;
  return { ...state, height: Math.min(Math.max(height, MIN_WIDGET_LINES), maxLines) };
}
