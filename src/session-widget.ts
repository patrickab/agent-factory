/**
 * The waves a Pi session declared, as the tree of the widget above its editor (`pi/index.ts`). Pure: no I/O, no
 * colours (`rowLine` takes the surface's `paint`), no clock (`frame` is passed in).
 *
 * - Header: `Factory · <cost of all waves> · <n> workers · <n> active[ · <k> cards to rule on]`; with
 *   no active wave `<n> finished` instead of the active count. No waves, no planner and no card to rule on: no rows (the widget goes)
 * - Cards to rule on (`cardsToRule`): the session's attention notices that no later notice of the same task, wave,
 *   scout or proof replaced and no later decision answered
 * - Workers: the tasks in `running` and the waves a reviewer runs for
 * - Nesting follows the tags: `plugin/m1/w1` is wave `w1` in group `m1` in group `plugin` (track, milestone, wave). A
 *   group that holds one thing is not drawn: its name joins the label below it. Under a wave: its orchestrator (`OrchestratorView`, what it does now, its output tokens so far as a fact) first, then why it needs the
 *   supervisor, then its tasks in declared order, then its scouts (`WaveView.scouts`)
 * - Planners (`PlannerView`): one row each between the header and the waves, also without a wave: what its turn plans
 *   for, or how its last turn ended
 * - Order in a group: what needs the supervisor first (`WaveView.attention`, or building with tasks that can never start), then oldest first; what is finished (`merged`,
 *   `cancelled`, a group of only those) stands under one `<n> finished` row, newest first
 * - Open by default: groups, and waves that are neither queued nor finished. `toggled` flips single rows (a click),
 *   `depth` opens (`all`) or closes (`none`) every row instead
 * - A row: tree lines, `▸`/`▾` when it has rows below, mark, cost, context (`<n>k` tokens), time, tier, label, title, then its facts joined by
 *   ` · `. The rows with a mark line up in columns (`widgetColumns`) from the cost to the title. The mark says the state:
 *   a row names it only when it needs the supervisor; `?` is a task's open question. Only the title gives way to the width.
 * - A wave's facts carry its active stages (`WaveView.stages`)
 * - A started task's row carries its id (`task`, the orchestrator's `orchestrator <wave id>`): a click on it shows the task (`pi/task-detail.ts`). Tag and title go through the agent view's `scrub` (no paths, no long ids)
 */
import type { ScoutState } from "./scouts.ts";
import { scrub } from "./agent-view.ts";
import { slotWait, unreachableTasks } from "./cards.ts";
import { dollars, kiloTokens } from "./util.ts";
import type { OrchestratorView, PlannerView } from "./core-waves.ts";
import { waveFinal, type WaveView } from "./waves.ts";

export type WidgetTone = "title" | "text" | "muted" | "dim" | "accent" | "success" | "warning" | "error" | "cost";
export type WidgetMark = "working" | "done" | "cancelled" | "attention" | "question" | "waiting";
export type WidgetSpan = { text: string; tone: WidgetTone };
export type WidgetDepth = "default" | "all" | "none";

/** One line of the widget. `id`: what a click toggles (`HEADER_ROW`: the depth), null for a row with nothing below. */
export interface WidgetRow {
  id: string | null;
  /** The tree lines before the row. */
  lead: string;
  open: boolean | null;
  mark: WidgetMark | null;
  /** Right after the mark: what it cost, how long it took and a task's model size, "" when unknown. */
  cost: string;
  context: string;
  time: string;
  model: string;
  /** The task a click shows, null for every other row and a task not started. */
  task: string | null;
  label: WidgetSpan;
  title: string;
  facts: WidgetSpan[];
}

export interface SessionWidgetOptions {
  /** The count of cards waiting for a ruling (`cardsToRule`). */
  rulings?: number;
  orchestrators?: readonly OrchestratorView[];
  planners?: readonly PlannerView[];
  depth?: WidgetDepth;
  /** The ids of the rows whose open state is the opposite of what `depth` gives them. */
  toggled?: ReadonlySet<string>;
}

export const HEADER_ROW = "#factory";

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

const ATTENTION_TASK_STATES: readonly string[] = ["blocked", "waiting_approve"];
const ELLIPSIS = "…";

/** `WaveView.stuck`, or building with tasks that can never start even while another task still runs: the user sees it early. */
function stuck(view: WaveView): boolean {
  return view.stuck || (view.stage === "building" && unreachableTasks(view.tasks).length > 0);
}

function needsYou(view: WaveView): boolean {
  return view.attention || stuck(view);
}

function finished(view: WaveView): boolean {
  return waveFinal(view.stage);
}

function state(view: WaveView): string {
  if (view.interrupted) return "interrupted";
  if (stuck(view)) return "stuck";
  return view.stage;
}

function waveMark(view: WaveView): WidgetMark {
  if (view.stage === "merged") return "done";
  if (view.stage === "cancelled") return "cancelled";
  if (needsYou(view)) return "attention";
  return view.stage === "queued" ? "waiting" : "working";
}

function taskMark(task: WaveView["tasks"][number]): WidgetMark {
  const taskState = task.state;
  if (task.interrupted) return "attention";
  if (taskState === "done") return "done";
  if (taskState === "cancelled") return "cancelled";
  if (taskState === "pending") return "waiting";
  if (taskState === "waiting_answer") return "question";
  return ATTENTION_TASK_STATES.includes(taskState) ? "attention" : "working";
}

/** A scout's mark by its state; `failed` and `interrupted` need the supervisor. */
const SCOUT_MARKS: Record<ScoutState | "interrupted", WidgetMark> = { queued: "waiting", running: "working", done: "done", cancelled: "cancelled", failed: "attention", interrupted: "attention" };

const MARK_TONE: Record<WidgetMark, WidgetTone> = { working: "accent", done: "success", cancelled: "dim", attention: "warning", question: "warning", waiting: "dim" };

/** The tasks a coder runs for, and the wave itself while its reviewer runs. */
function workers(view: WaveView): number {
  return view.tasks.filter((task) => task.state === "running").length + Number(view.running && view.stage === "reviewing");
}

function money(cost: number | null): string {
  return cost === null ? "" : dollars(cost);
}

/** The tokens a session holds now, as `<n>k`. */
function contextSize(tokens: number | null): string {
  return tokens === null ? "" : kiloTokens(tokens);
}

/** What an orchestrator does now. */
function orchestratorText(orchestrator: OrchestratorView): string {
  if (orchestrator.doing === null) return "idle";
  return typeof orchestrator.doing === "object" ? `answering ${orchestrator.doing.task}` : orchestrator.doing;
}

/** What the planner's running turn plans for, else how its last turn ended. */
function plannerText(planner: PlannerView): string {
  if (planner.doing !== null) return `planning (${planner.doing.replace("_", " ")})`;
  const last = planner.turns.at(-1)!;
  if (last.state === "done" && last.undeclared.length > 0) return `planned, ${count(last.undeclared.length, "wave")} not declared`;
  return last.state === "done" ? "planned" : `${last.state}${last.error === null ? "" : `: ${last.error}`}`;
}

function totalCost(views: readonly WaveView[]): number | null {
  const costs = views.flatMap((view) => (view.usage === null ? [] : [view.usage.cost]));
  return costs.length === 0 ? null : costs.reduce((sum, cost) => sum + cost, 0);
}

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

function oneLine(text: string): string {
  return scrub(text.replace(/\s+/g, " ").trim());
}

/** A wave, or a group of them under one tag segment. */
type Item = { label: string; id: string; view?: WaveView; items: Item[] };
type Group = { waves: WaveView[]; groups: Map<string, Group> };

function itemsOf(group: Group, path: string): Item[] {
  const items: Item[] = group.waves.map((view) => ({ label: view.tag.split("/").at(-1) ?? view.tag, id: `wave:${view.id}`, view, items: [] }));
  for (const [name, child] of group.groups) {
    const below = itemsOf(child, `${path}${name}/`);
    const [only] = below;
    if (below.length === 1 && only !== undefined) items.push({ ...only, label: `${name}/${only.label}` });
    else items.push({ label: name, id: `group:${path}${name}`, items: below });
  }
  return items;
}

function tree(waves: readonly WaveView[]): Item[] {
  const root: Group = { waves: [], groups: new Map() };
  for (const view of waves) {
    let group = root;
    for (const name of view.tag.split("/").slice(0, -1)) {
      const next = group.groups.get(name) ?? { waves: [], groups: new Map() };
      group.groups.set(name, next);
      group = next;
    }
    group.waves.push(view);
  }
  return itemsOf(root, "");
}

function wavesOf(item: Item): WaveView[] {
  return item.view !== undefined ? [item.view] : item.items.flatMap(wavesOf);
}

function oldest(item: Item): string {
  return wavesOf(item).reduce((least, view) => (view.createdAt < least ? view.createdAt : least), "\uffff");
}

function newest(item: Item): string {
  return wavesOf(item).reduce((most, view) => (view.createdAt > most ? view.createdAt : most), "");
}

function fact(text: string, tone: WidgetTone = "dim"): WidgetSpan[] {
  return text === "" ? [] : [{ text, tone }];
}

/** The rows of the widget, top to bottom; none when there is nothing to show. */
export function widgetRows(waves: readonly WaveView[], { rulings = 0, orchestrators = [], planners = [], depth = "default", toggled }: SessionWidgetOptions = {}): WidgetRow[] {
  const toRule = fact(rulings > 0 ? `${count(rulings, "card")} to rule on` : "", "warning");
  const header = (facts: WidgetSpan[]): WidgetRow => ({ id: waves.length === 0 ? null : HEADER_ROW, lead: "", open: null, mark: null, cost: "", context: "", time: "", model: "", task: null, label: { text: "Factory", tone: "title" }, title: "", facts });
  const plannerRows = planners.map((planner, index): WidgetRow => {
    const isLast = index === planners.length - 1 && waves.length === 0;
    const last = planner.turns.at(-1)!;
    const hasFailed = planner.doing === null && (last.state !== "done" || last.undeclared.length > 0);
    return {
      id: null,
      lead: isLast ? "└─ " : "├─ ",
      open: null,
      mark: planner.doing === null ? "waiting" : "working",
      cost: money(planner.usage?.cost ?? null),
      context: contextSize(planner.context),
      time: duration(planner.time),
      model: planner.tier,
      task: null,
      label: { text: "planner", tone: "text" },
      title: oneLine(scrub(planner.plan)),
      facts: fact(oneLine(plannerText(planner)), hasFailed ? "warning" : "dim"),
    };
  });
  if (waves.length === 0) return toRule.length === 0 && plannerRows.length === 0 ? [] : [header(toRule), ...plannerRows];

  const rows: WidgetRow[] = [];
  const isOpen = (id: string, byDefault: boolean) => (depth === "all" ? true : depth === "none" ? false : byDefault) !== (toggled?.has(id) ?? false);
  const active = waves.filter((view) => !finished(view));
  const busy = waves.reduce((sum, view) => sum + workers(view), 0);
  rows.push(
    header([
      ...fact(money(totalCost(waves)), "cost"),
      ...fact(busy > 0 ? count(busy, "worker") : "", "accent"),
      ...fact(active.length > 0 ? `${active.length} active` : `${waves.length} finished`),
      ...toRule,
    ]),
    ...plannerRows,
  );
  const wave = (item: Item, view: WaveView, lead: string, below: string) => {
    const why = needsYou(view) ? oneLine(view.detail ?? view.reason ?? "") : "";
    const orchestrator = orchestrators.find((candidate) => candidate.wave === view.id);
    const id = why === "" && view.tasks.length === 0 && orchestrator === undefined ? null : item.id;
    const open = id === null ? null : isOpen(id, !finished(view) && view.stage !== "queued");
    const mark = waveMark(view);
    const busyHere = workers(view);
    const rejections = view.reviews.filter((review) => review.verdict === "rejected").length;
    rows.push({
      id,
      lead,
      open,
      mark,
      cost: money(view.usage?.cost ?? null),
      context: "",
      time: duration(view.time.total),
      model: "",
      task: null,
      label: { text: scrub(item.label), tone: "text" },
      title: oneLine(view.title),
      facts: [
        ...fact(`${view.counts.done}/${view.counts.total} tasks`),
        ...fact(view.stages.join(", "), "accent"),
        ...fact((view.goals ?? []).join(", ")),
        ...fact(mark === "attention" ? state(view) : "", "warning"),
        ...fact(view.stage === "queued" && view.after.length > 0 ? `after ${view.after.map((id) => scrub(waves.find((other) => other.id === id)?.tag ?? id.slice(0, 8))).join(", ")}` : ""),
        ...fact(slotWait(view.waitingForSlot)),
        ...fact(busyHere > 0 ? count(busyHere, "worker") : "", "accent"),
        ...fact(rejections > 0 ? count(rejections, "rejection") : ""),
      ],
    });
    if (open !== true) return;
    const lines: Omit<WidgetRow, "lead" | "id" | "open">[] = view.tasks.map((task) => {
      const taskState = taskMark(task);
      return {
        mark: taskState,
        cost: money(task.usage?.cost ?? null),
        context: contextSize(task.context),
        time: duration(task.time),
        model: task.model ?? "default",
        task: task.taskId,
        label: { text: scrub(task.key), tone: taskState === "done" || taskState === "waiting" ? "muted" : "text" },
        title: oneLine(task.title),
        facts: [
          ...fact(taskState === "attention" ? (task.interrupted ? "interrupted" : task.state.replace(/_/g, " ")) : "", "warning"),
          ...fact(task.state === "pending" && task.after.length > 0 ? `after ${task.after.join(", ")}` : ""),
        ],
      };
    });
    for (const scout of view.scouts) {
      const mark = SCOUT_MARKS[scout.state];
      lines.push({ mark, cost: money(scout.usage?.cost ?? null), context: contextSize(scout.context), time: "", model: "", task: null, label: { text: "scout", tone: "text" }, title: oneLine(scout.concern), facts: fact(mark === "attention" ? scout.state : "", "warning") });
    }
    if (why !== "") lines.unshift({ mark: null, cost: "", context: "", time: "", model: "", task: null, label: { text: why, tone: "warning" }, title: "", facts: [] });
    if (orchestrator !== undefined) lines.unshift({ mark: orchestrator.doing === null ? "waiting" : "working", cost: money(orchestrator.usage?.cost ?? null), context: contextSize(orchestrator.context), time: duration(orchestrator.time), model: orchestrator.tier, task: `orchestrator ${orchestrator.wave}`, label: { text: "orchestrator", tone: "text" }, title: oneLine(orchestratorText(orchestrator)), facts: fact(orchestrator.usage === null ? "" : `${kiloTokens(orchestrator.usage.output)} out`) });
    lines.forEach((line, index) => rows.push({ ...line, id: null, open: null, lead: `${below}${index === lines.length - 1 ? "└─ " : "├─ "}` }));
  };

  /** `fold`: what is finished goes under one `<n> finished` row. */
  const level = (items: readonly Item[], indent: string, fold: boolean, path: string) => {
    const done = (item: Item) => wavesOf(item).every(finished);
    const urgent = (item: Item) => Number(wavesOf(item).some(needsYou));
    const shown = items.filter((item) => !fold || !done(item)).sort((a, b) => (fold ? urgent(b) - urgent(a) || oldest(a).localeCompare(oldest(b)) : newest(b).localeCompare(newest(a))));
    const rest = fold ? items.filter(done) : [];
    shown.forEach((item, index) => {
      const last = index === shown.length - 1 && rest.length === 0;
      const lead = `${indent}${last ? "└─ " : "├─ "}`;
      const below = `${indent}${last ? "   " : "│  "}`;
      if (item.view !== undefined) return wave(item, item.view, lead, below);
      const inside = wavesOf(item);
      const open = isOpen(item.id, true);
      const busyHere = inside.reduce((sum, view) => sum + workers(view), 0);
      const mark: WidgetMark = inside.some(needsYou) ? "attention" : inside.every(finished) ? "done" : inside.every((view) => finished(view) || view.stage === "queued") ? "waiting" : "working";
      rows.push({
        id: item.id,
        lead,
        open,
        mark,
        cost: money(totalCost(inside)),
        context: "",
        time: "",
        model: "",
        task: null,
        label: { text: scrub(item.label), tone: "title" },
        title: "",
        facts: [...fact(`${inside.filter(finished).length}/${inside.length} waves`), ...fact(busyHere > 0 ? count(busyHere, "worker") : "", "accent")],
      });
      if (open) level(item.items, below, fold, `${item.id}/`);
    });
    if (rest.length === 0) return;
    const inside = rest.flatMap(wavesOf);
    const id = `finished:${path}`;
    const open = isOpen(id, false);
    rows.push({ id, lead: `${indent}└─ `, open, mark: null, cost: money(totalCost(inside)), context: "", time: "", model: "", task: null, label: { text: `${inside.length} finished`, tone: "muted" }, title: "", facts: [] });
    if (open) level(rest, `${indent}   `, false, `${id}/`);
  };
  level(tree(waves), "", true, "");
  return rows;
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

/** The widths, in columns, the rows with a mark are padded to: they line up from the cost to the title. */
export interface WidgetColumns {
  /** Tree lines, twisty and mark. */
  lead: number;
  cost: number;
  context: number;
  time: number;
  model: number;
  label: number;
}

const NO_COLUMNS: WidgetColumns = { lead: 0, cost: 0, context: 0, time: 0, model: 0, label: 0 };
/** Between two columns. */
const GAP = "  ";

function twistyOf(row: WidgetRow): string {
  return row.open === null ? "" : row.open ? "▾ " : "▸ ";
}

/** The widest of each column over the rows with a mark. */
export function widgetColumns(rows: readonly WidgetRow[]): WidgetColumns {
  const marked = rows.filter((row) => row.mark !== null);
  const widest = (part: (row: WidgetRow) => string) => marked.reduce((most, row) => Math.max(most, columns(part(row))), 0);
  return {
    lead: widest((row) => `${row.lead}${twistyOf(row)}  `),
    cost: widest((row) => row.cost),
    context: widest((row) => row.context),
    time: widest((row) => row.time),
    model: widest((row) => row.model),
    label: widest((row) => row.label.text),
  };
}

/**
 * A row as a line no wider than `width` (counted per code point), its parts coloured by `paint`. A row with a mark is
 * padded to `layout` (`widgetColumns` of every row shown).
 */
export function rowLine(row: WidgetRow, width: number, paint: (tone: WidgetTone, text: string) => string = (_tone, text) => text, frame = 0, layout: WidgetColumns = NO_COLUMNS): string {
  const isAligned = row.mark !== null;
  const tree = `${row.lead}${twistyOf(row)}`;
  const mark = row.mark === null ? "" : `${row.mark === "working" ? SPINNER[frame % SPINNER.length] : MARKS[row.mark]} `;
  const markCell = isAligned ? mark.padEnd(mark.length + layout.lead - columns(tree + mark)) : mark;
  // cost, context and time right-aligned, the model left-aligned; a column empty in every row is left out,
  const cellSpecs = [
    { text: row.cost, column: layout.cost, tone: "cost", isNumber: true },
    { text: row.context, column: layout.context, tone: "dim", isNumber: true },
    { text: row.time, column: layout.time, tone: "dim", isNumber: true },
    { text: row.model, column: layout.model, tone: "dim", isNumber: false },
  ] as const;
  // a row without a mark (`<n> finished`) keeps its own widths
  const cells = cellSpecs
    .map((spec) => ({ ...spec, column: isAligned ? spec.column : columns(spec.text) }))
    .filter((spec) => spec.column > 0)
    .map((spec) => ({ text: spec.isNumber ? spec.text.padStart(spec.column) : spec.text.padEnd(spec.column), tone: spec.tone }));
  const fixed = columns(tree + markCell) + cells.reduce((sum, cell) => sum + columns(cell.text) + GAP.length, 0);
  if (fixed >= width) return paint("dim", truncate(tree + mark, width));
  const facts = row.facts.map((span) => ` · ${span.text}`).join("");
  // Label and facts stay whole while they fit; then the facts go from the right, then the label.
  const label = truncate(row.label.text, width - fixed);
  const labelCell = isAligned && row.title !== "" ? label.padEnd(label.length + Math.min(layout.label, width - fixed) - columns(label)) : label;
  const room = width - fixed - columns(labelCell);
  const title = row.title === "" ? "" : truncate(row.title, room - GAP.length - columns(facts));
  let left = room - (title === "" ? 0 : GAP.length + columns(title));
  const shown: string[] = [];
  for (const span of row.facts) {
    const text = truncate(span.text, left - 3);
    if (text === "") break;
    shown.push(paint("dim", " · ") + paint(span.tone, text));
    left -= 3 + columns(text);
  }
  return [
    paint("dim", tree),
    row.mark === null ? "" : paint(MARK_TONE[row.mark], markCell),
    ...cells.map((cell) => paint(cell.tone, cell.text) + GAP),
    paint(row.label.tone, labelCell),
    title === "" ? "" : `${GAP}${paint(row.mark === "done" || row.mark === "cancelled" || row.mark === "waiting" ? "dim" : "muted", title)}`,
    ...shown,
  ].join("");
}
