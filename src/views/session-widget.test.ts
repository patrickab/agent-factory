/** The session widget (`session-widget.ts`): its lines, clicks, scrolling and header over trees of the view fixtures. */
import { describe, expect, test } from "bun:test";
import { clicked, dragged, initialWidgetState, MIN_WIDGET_LINES, scrolled, windowed, widgetLines, type WidgetClick, type WidgetState, type WidgetView } from "./session-widget.ts";
import { NOW, PLAN, planView, wave, waveLook, waveTask } from "./view-fixtures.ts";
import type { FactoryTree, TreeRow } from "../answers.ts";
import { factoryTree, LISTED_WINDOW, type TreeInput } from "./view-rows.ts";

const identity = (_tone: string, text: string) => text;
const canvas = (width: number) => ({ width, frame: 0, paint: identity });
const NO_AGENTS = { rows: [], window: LISTED_WINDOW, foot: [], totals: [] };
const ALL: WidgetState = { ...initialWidgetState(), depth: "all" };
/** The fixture's plan store, claimed by the brainstorm plan `metrics`. */
const PLAN_IDENTITIES = { [PLAN]: { key: "agent-factory/metrics", name: "metrics" } };
const EMPTY_INPUT: TreeInput = { waves: [], plans: [], maps: {}, planIdentities: PLAN_IDENTITIES, others: [], ended: [], unknown: [], brainstorm: null, workspaces: [], window: LISTED_WINDOW, at: NOW };
/** The groups in the order drawn, with their section ids and default open state. */
const GROUPS = [
  { group: "now", title: "Now", id: "#now", open: true },
  { group: "plans", title: "Plans", id: "#plans", open: true },
  { group: "history", title: "History", id: "#history", open: false },
] as const;

function view(tree: FactoryTree, rulings = 0): WidgetView {
  return { tree, agents: NO_AGENTS, rulings };
}

function sampleTree(): FactoryTree {
  const open = wave({
    attention: true,
    detail: "a ruling is needed",
    title: "feat(waves): the wave mechanism",
    tasks: [waveTask("record", "done"), waveTask("cleanup", "done"), waveTask("actions", "running", ["record"]), waveTask("docs", "pending", ["actions"])],
    counts: { total: 4, done: 2 },
  });
  const merged = wave({ id: "77b0c2e1-0000-4000-8000-000000000000", tag: "factory/w0", title: "fix!: a merged wave", stage: "merged", running: false });
  return factoryTree({ ...EMPTY_INPUT, waves: [waveLook({ view: open }), waveLook({ view: merged, agents: [], ended: "2025-01-02T10:30:00.000Z" })], plans: [planView()] }, NOW);
}

function isOpen(state: WidgetState, id: string, open: boolean): boolean {
  const byDepth = state.depth === "all" ? true : state.depth === "none" ? false : open;
  return byDepth !== state.toggled.has(id);
}

/** What each line after the header draws: a group's section line (its title) or a row. */
function drawnLines(tree: FactoryTree, state: WidgetState): (TreeRow | string)[] {
  const drawn: (TreeRow | string)[] = [];
  const walk = (rows: readonly TreeRow[]) => {
    for (const row of rows) {
      drawn.push(row);
      if (row.rows.length > 0 && isOpen(state, row.id, row.open)) walk(row.rows);
    }
  };
  for (const group of GROUPS) {
    const rows = tree[group.group];
    if (rows.length === 0 && group.group !== "now") continue;
    drawn.push(group.title);
    if (rows.length > 0 && isOpen(state, group.id, group.open)) walk(rows);
  }
  return drawn;
}

describe("widgetLines", () => {
  test("open state and clicks", () => {
    const queued = wave({ id: "99b0c2e1-0000-4000-8000-000000000000", tag: "factory/w3", stage: "queued", running: false, createdAt: "2025-01-02T10:50:00.000Z" });
    const tree = sampleTree();
    const withQueued = factoryTree(
      { ...EMPTY_INPUT, waves: [waveLook(), waveLook({ view: queued, began: null }), waveLook({ view: wave({ id: "77b0c2e1-0000-4000-8000-000000000000", tag: "factory/w0", stage: "merged" }), agents: [], ended: "2025-01-02T10:30:00.000Z" })], plans: [planView()] },
      NOW,
    );
    const states: WidgetState[] = [initialWidgetState(), { ...initialWidgetState(), toggled: new Set(["#history", "#now"]) }, ALL, { ...initialWidgetState(), depth: "none" }];
    for (const candidate of [tree, withQueued]) {
      for (const state of states) {
        const expected = drawnLines(candidate, state);
        const lines = widgetLines(view(candidate), state, canvas(200));
        expect(lines).toHaveLength(expected.length + 1);
        expect(lines[0]!.clicks.map((range) => range.click)).toEqual([{ kind: "depth" }]);
        for (const [index, item] of expected.entries()) {
          const clicks = lines[index + 1]!.clicks.map((range) => range.click);
          if (typeof item === "string") expect(clicks).toEqual([{ kind: "toggle", id: GROUPS.find((group) => group.title === item)!.id }]);
          else if (item.rows.length > 0) expect(clicks).toEqual([{ kind: "toggle", id: item.id }]);
          else if (item.detail !== null) expect(clicks).toEqual([{ kind: "detail", detail: item.detail, name: item.name }]);
          else expect(clicks).toEqual([]);
        }
      }
    }
    const toggle: WidgetClick = { kind: "toggle", id: "#history" };
    const toggledIn = clicked(initialWidgetState(), toggle);
    expect([...toggledIn.toggled]).toEqual(["#history"]);
    expect([...clicked(toggledIn, toggle).toggled]).toEqual([]);
    const depths = [clicked(toggledIn, { kind: "depth" })];
    depths.push(clicked(depths[0]!, { kind: "depth" }), clicked(clicked(depths[0]!, { kind: "depth" }), { kind: "depth" }));
    expect(depths.map((state) => state.depth)).toEqual(["all", "none", "default"]);
    expect(depths[0]!.toggled.size).toBe(0);
  });
  test("an empty view draws nothing, or the header and an idle Now while cards wait", () => {
    const empty = factoryTree(EMPTY_INPUT, NOW);
    expect(widgetLines(view(empty, 0), initialWidgetState(), canvas(120))).toEqual([]);
    const lines = widgetLines(view(empty, 2), initialWidgetState(), canvas(120));
    expect(lines.map((line) => line.text.trim().split("  ")[0])).toEqual(["Factory", "Now"]);
    expect(lines[0]!.clicks.map((range) => range.click)).toEqual([{ kind: "depth" }]);
  });
});
describe("windowed, scrolled and dragged", () => {
  const lines = Array.from({ length: 10 }, (_, index) => ({ text: `l${index}`, isWorking: false, clicks: [] }));
  const texts = (state: { height: number | null; scroll: number }) => windowed(lines, state).map((line) => line.text);
  const all = lines.map((line) => line.text);

  test.each([
    [null, 0, all],
    [20, 0, all],
    [4, 0, ["l0", "l1", "l2", "l3"]],
    [4, 3, ["l0", "l4", "l5", "l6"]],
    [4, 50, ["l0", "l7", "l8", "l9"]],
  ])("height %p scroll %p draws %p", (height, scroll, expected) => {
    expect(texts({ height, scroll })).toEqual(expected);
  });

  test("the wheel stays between the start and the hidden lines; no height, no change", () => {
    const state = { ...initialWidgetState(), height: 4 };
    expect(scrolled(state, -1, 10).scroll).toBe(0);
    expect(scrolled({ ...state, scroll: 5 }, 9, 10).scroll).toBe(6);
    expect(scrolled(state, 2, 10).scroll).toBe(2);
    const free = initialWidgetState();
    expect(scrolled(free, 3, 10)).toBe(free);
  });

  test("a drag grows by the rows moved up, within the minimum and maxLines", () => {
    const state = initialWidgetState();
    const from = { lines: 6, screenY: 10 };
    expect(dragged(state, from, 7, 8).height).toBe(8);
    expect(dragged(state, from, 30, 8).height).toBe(MIN_WIDGET_LINES);
    expect(dragged(state, from, 9, 8).height).toBe(7);
  });
});
