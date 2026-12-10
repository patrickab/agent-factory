/** The session widget (`session-widget.ts`): its lines, clicks, scrolling and header over trees of the view fixtures. */
import { describe, expect, test } from "bun:test";
import { AGENTS_ROW, clicked, columnTitle, dragged, initialWidgetState, MIN_WIDGET_LINES, scrolled, windowed, widgetLines, type AgentColumn, type WidgetClick, type WidgetState, type WidgetView } from "./session-widget.ts";
import { agent, NOW, PLAN, planView, wave, waveLook, waveTask } from "./view-fixtures.ts";
import type { FactoryTree, TreeRow } from "../answers.ts";
import { agentTable, factoryTree, LISTED_WINDOW, type TreeInput } from "./view-rows.ts";

const identity = (_tone: string, text: string) => text;
const canvas = (width: number) => ({ width, frame: 0, paint: identity });
const NO_AGENTS = { rows: [], window: LISTED_WINDOW, foot: [], totals: [] };
const ALL: WidgetState = { ...initialWidgetState(), depth: "all" };
/** The fixture's plan store, claimed by the brainstorm plan `metrics`. */
const PLAN_IDENTITIES = { [PLAN]: { key: "agent-factory/metrics", name: "metrics" } };
const EMPTY_INPUT: TreeInput = { waves: [], plans: [], maps: {}, planIdentities: PLAN_IDENTITIES, others: [], ended: [], unknown: [], brainstorm: null, window: LISTED_WINDOW };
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

/** The rows drawn, each with its line. */
function rowLines(tree: FactoryTree, state: WidgetState, width: number): { row: TreeRow; line: string }[] {
  const lines = widgetLines(view(tree), state, canvas(width)).map((line) => line.text);
  return drawnLines(tree, state).flatMap((item, index) => (typeof item === "string" ? [] : [{ row: item, line: lines[index + 1]! }]));
}

const COUNT = /\d+\/\d+ (tasks|specifications)/;

describe("widgetLines", () => {
  test("cells line up on a wide canvas and counts stand where context and tier are", () => {
    const tree = sampleTree();
    const lines = widgetLines(view(tree), ALL, canvas(200)).map((line) => line.text);
    expect(lines).toHaveLength(drawnLines(tree, ALL).length + 1);
    const drawn = rowLines(tree, ALL, 200);
    const nameColumn = lines[0]!.indexOf("Factory");
    const waveLine = drawn.find(({ row }) => row.kind === "wave")!.line;
    const typeColumn = waveLine.indexOf("wave");
    const countColumn = waveLine.match(COUNT)!.index!;
    expect(countColumn).toBeLessThan(typeColumn);
    const statusWidth = Math.max(...drawn.map(({ row }) => row.status.length), `${tree.header.active} active`.length);
    const costEnd = 200 - statusWidth - 2;
    for (const { row, line } of drawn) {
      expect(Array.from(line)).toHaveLength(200);
      if (row.name !== "") expect(line.slice(nameColumn).startsWith(row.name.slice(0, 5))).toBe(true);
      if (row.type !== null) expect(line.slice(typeColumn).startsWith(row.type)).toBe(true);
      if (row.cost !== null) expect(line.slice(0, costEnd)).toEndWith(`$${row.cost.toFixed(2)}`);
      expect(line.slice(200 - statusWidth).trimEnd()).toBe(row.status);
      if (row.count !== null) expect(line.slice(countColumn)).toStartWith(`${row.count.done}/${row.count.total} ${row.count.of}`);
    }
    expect(drawn.some(({ row }) => row.count !== null)).toBe(true);
  });

  test("the prefixes of the drawn titles stand in one aligned column after the name", () => {
    const tree = sampleTree();
    const nameColumn = widgetLines(view(tree), ALL, canvas(200))[0]!.text.indexOf("Factory");
    const prefixed = rowLines(tree, ALL, 200).filter(({ row }) => row.prefix !== "");
    expect(new Set(prefixed.map(({ row }) => row.prefix))).toEqual(new Set(["feat(waves)", "fix!"]));
    const columns = new Set(prefixed.map(({ row, line }) => line.indexOf(row.prefix, nameColumn)));
    expect(columns.size).toBe(1);
    for (const { row, line } of prefixed) expect(line.indexOf(row.description)).toBeGreaterThan(line.indexOf(row.prefix, nameColumn));
  });

  test("narrow canvases cut the description first, then the name column down to 8", () => {
    const tree = sampleTree();
    const wide = widgetLines(view(tree), ALL, canvas(200)).map((line) => line.text);
    const nameColumn = wide[0]!.indexOf("Factory");
    const statusWidth = Math.max(...rowLines(tree, ALL, 200).map(({ row }) => row.status.length), `${tree.header.active} active`.length);
    for (const width of [200, 120, 100, 80, 40]) {
      const lines = widgetLines(view(tree), ALL, canvas(width)).map((line) => line.text);
      for (const line of lines) expect(Array.from(line).length).toBeLessThanOrEqual(width);
      for (const { row, line } of rowLines(tree, ALL, width)) {
        const isStatusShown = Array.from(line).length === width && width >= 100;
        if (isStatusShown) expect(line.slice(width - statusWidth).trimEnd()).toBe(row.status);
        const isDescriptionCut = row.description !== "" && !line.includes(row.description) && line.includes(row.description.slice(0, 2));
        if (isDescriptionCut && width >= 100) expect(line).toContain("…");
        if (row.name.length >= 8 && Array.from(line).length >= nameColumn + 8) expect(line.slice(nameColumn, nameColumn + 7)).toBe(row.name.slice(0, 7));
      }
    }
  });

  test("the name column is as wide as the 90th percentile of the names", () => {
    const keys = ["a1", "bb2", "ccc3", "dddd5", "eeeee6", "ffffff7", "ggggggg8", "hhhhhhhh9", "iiiiiiiii10", "a-very-long-task-key-far-beyond-the-rest"];
    const tasks = keys.map((key) => waveTask(key, "running"));
    const tree = factoryTree({ ...EMPTY_INPUT, waves: [waveLook({ view: wave({ tag: "w1", tasks, counts: { total: tasks.length, done: 0 } }), agents: [] })] }, NOW);
    const lines = widgetLines(view(tree), ALL, canvas(300));
    const names = ["Factory", ...rowLines(tree, ALL, 300).map(({ row }) => row.name)].filter((name) => name !== "");
    const lengths = names.map((name) => name.length).sort((a, b) => a - b);
    const width = lengths[Math.ceil(0.9 * lengths.length) - 1]!;
    const nameColumn = lines[0]!.text.indexOf("Factory");
    const longLine = lines.find((line) => line.clicks[0]?.click.kind === "detail" && (line.clicks[0].click as { name: string }).name === keys.at(-1))!;
    const shown = longLine.text.slice(nameColumn, nameColumn + width);
    expect(shown).toBe(`${keys.at(-1)!.slice(0, width - 1)}…`);
    expect(longLine.text[nameColumn + width]).toBe(" ");
  });

  test("Now and Plans are open and History closed by default; Now without rows reads idle", () => {
    const tree = sampleTree();
    const sections = (state: WidgetState, candidate: FactoryTree) => widgetLines(view(candidate, 1), state, canvas(200)).map((line) => line.text).filter((text) => /^[▾▸]? ?(Now|Plans|History)\b/.test(text));
    expect(sections(initialWidgetState(), tree).map((text) => text.split("  ")[0])).toEqual(["▾ Now", "▾ Plans", "▸ History"]);
    expect(sections(clicked(initialWidgetState(), { kind: "toggle", id: "#history" }), tree)[2]).toStartWith("▾ History");
    const idle = factoryTree({ ...EMPTY_INPUT, waves: [waveLook({ view: wave({ stage: "merged" }), ended: NOW })] }, NOW);
    expect(sections(initialWidgetState(), idle).map((text) => text.trim())).toEqual(["Now  idle", "▸ History  1"]);
  });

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

  test("a plan row stands under the identity its tree input carries, not under its store's name", () => {
    const planRows = rowLines(sampleTree(), ALL, 200).filter(({ row }) => row.kind === "plan");
    expect(planRows.map(({ row }) => row.id)).toEqual(["plans/plan:agent-factory/metrics"]);
    expect(planRows[0]!.line).toContain("metrics");
  });

  test("an empty view draws nothing, or the header and an idle Now while cards wait", () => {
    const empty = factoryTree(EMPTY_INPUT, NOW);
    expect(widgetLines(view(empty, 0), initialWidgetState(), canvas(120))).toEqual([]);
    const lines = widgetLines(view(empty, 2), initialWidgetState(), canvas(120));
    expect(lines.map((line) => line.text.trim().split("  ")[0])).toEqual(["Factory", "Now"]);
    expect(lines[0]!.clicks.map((range) => range.click)).toEqual([{ kind: "depth" }]);
  });

  test("the header names the per-task window's plans and tasks; its durations read `<x>min <y>s`, under a minute `<y>s`", () => {
    const empty = factoryTree(EMPTY_INPUT, NOW);
    const header = { ...empty.header, perTask: { ...empty.header.perTask, plans: 10, tasks: 7, time: 168_000, throughput: 48_000 } };
    const [headerLine] = widgetLines(view({ ...empty, header }, 1), initialWidgetState(), canvas(200));
    expect(headerLine!.text).toContain("last 10 plans");
    expect(headerLine!.text).toContain("7 tasks");
    expect(headerLine!.text).toContain("2min 48s/task");
    expect(headerLine!.text).toContain("throughput 48s/task");
  });
});

describe("the Agents section", () => {
  const agents = agentTable({ ...EMPTY_INPUT, window: { kind: "all" }, others: [
    agent({ id: "orchestrator:w", type: "orchestrator", started: "2025-01-02T10:00:00.000Z", time: 90_000, status: "orchestrating", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 2 } }),
    agent({ id: "coder:a", type: "coder", started: "2025-01-02T10:01:00.000Z", time: 30_000, status: "running", usage: null }),
    agent({ id: "scout:s", type: "scout", started: "2025-01-02T10:02:00.000Z", time: 30_000, status: "done", wave: null, tag: null, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0.5 } }),
    agent({ id: "coder:b", type: "coder", started: "2025-01-02T10:03:00.000Z", time: 10_000, status: "done", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0.5 } }),
  ] }, NOW);
  const tree = factoryTree({ ...EMPTY_INPUT, waves: [waveLook()] }, NOW);
  const agentsView: WidgetView = { tree, agents, rulings: 0 };
  const WIDE = canvas(400);
  const draw = (state: WidgetState) => widgetLines(agentsView, state, WIDE);
  const open = clicked(initialWidgetState(), { kind: "toggle", id: AGENTS_ROW });
  /** The agents' ids in the order their lines stand: the lines after the head, before the foot. */
  const order = (state: WidgetState) => draw(state).slice(3, 3 + agents.rows.length).map((line) => agents.rows.find((row) => line.text.includes(clockTime(row.started)))!.id);
  const clockTime = (iso: string) => { const date = new Date(iso); return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`; };
  /** The click at the second column of `column`'s name in the head line. */
  const sortClick = (state: WidgetState, column: AgentColumn): WidgetClick => {
    const head = draw(state)[2]!;
    const at = head.text.indexOf(columnTitle(column)) + 1;
    return head.clicks.find((range) => range.from <= at && at < range.to)!.click;
  };

  test("the section counts its rows and names their window; without rows it is not drawn", () => {
    const section = draw(initialWidgetState())[1]!.text;
    expect(section).toContain("Agents");
    expect(section).toContain("4 agents");
    expect(section).toContain("all time");
    const totalsOnly = { ...NO_AGENTS, totals: [{ type: "coder" as const, count: 3, cost: 1, time: 1000 }] };
    const lines = widgetLines({ tree, agents: totalsOnly, rulings: 0 }, initialWidgetState(), WIDE).map((line) => line.text);
    expect(lines.some((text) => text.includes("Agents"))).toBe(false);
  });

  test("closed: one section line below the header; open: head, agents by started, foot per type in aligned columns", () => {
    const closed = draw(initialWidgetState());
    expect(closed[1]!.clicks.map((range) => range.click)).toEqual([{ kind: "toggle", id: AGENTS_ROW }]);
    expect(closed.slice(2).some((line) => line.text.includes("started"))).toBe(false);

    const lines = draw(open).map((line) => line.text);
    const table = lines.slice(2, 3 + agents.rows.length + agents.foot.length);
    expect(order(open)).toEqual(agents.rows.map((row) => row.id));
    expect(table.slice(-agents.foot.length).map((text) => text.trim().split(/\s+/).find((word) => agents.foot.some((entry) => entry.type === word)))).toEqual(agents.foot.map((entry) => entry.type));
    const statusColumn = table[0]!.indexOf("status");
    for (const text of table.slice(1)) expect(text[statusColumn - 1]).toBe(" ");
    expect(table.slice(1, -agents.foot.length).map((text) => text.slice(statusColumn).trim())).toEqual(agents.rows.map((row) => row.status));
    expect(table.slice(-agents.foot.length).map((text) => text.slice(statusColumn).trim())).toEqual(agents.foot.map((entry) => `${entry.count} ${entry.count === 1 ? "agent" : "agents"}`));
    const waveColumn = table[0]!.indexOf("wave");
    const scoutLine = table[1 + agents.rows.findIndex((row) => row.id === "scout:s")]!;
    expect(scoutLine.slice(waveColumn).split(/\s+/)[0]).toBe("-");
    const costEnd = table[0]!.indexOf("cost") + "cost".length;
    const coderLine = table[1 + agents.rows.findIndex((row) => row.id === "coder:a")]!;
    expect(coderLine.slice(costEnd - 4, costEnd).trim()).toBe("?");
  });

  test.each<[AgentColumn, string[]]>([
    ["cost", ["scout:s", "coder:b", "orchestrator:w", "coder:a"]],
    ["time", ["coder:b", "coder:a", "scout:s", "orchestrator:w"]],
    ["wave", ["orchestrator:w", "coder:a", "coder:b", "scout:s"]],
    ["status", ["scout:s", "coder:b", "orchestrator:w", "coder:a"]],
  ])("a click on %s sorts ascending, a second reverses, the foot stays", (column, ascending) => {
    const once = clicked(open, sortClick(open, column));
    expect(order(once)).toEqual(ascending);
    const twice = clicked(once, sortClick(once, column));
    expect(order(twice)).toEqual([...ascending].reverse());
    const footOf = (state: WidgetState) => draw(state).slice(3 + agents.rows.length, 3 + agents.rows.length + agents.foot.length).map((line) => line.text);
    expect(footOf(twice).map((text) => agents.foot.findIndex((entry) => text.includes(entry.type)))).toEqual(agents.foot.map((_, index) => index));
    const other = column === "time" ? "cost" : "time";
    const third = clicked(twice, sortClick(twice, other));
    expect(third.sort).toEqual({ column: other, descending: false });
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
