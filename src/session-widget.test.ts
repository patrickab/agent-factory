import { describe, expect, test } from "bun:test";
import { AGENTS_ROW, clicked, columnTitle, dragged, initialWidgetState, MIN_WIDGET_LINES, scrolled, windowed, widgetLines, type AgentColumn, type WidgetClick, type WidgetState, type WidgetView } from "./session-widget.ts";
import { agent, NOW, plannerView, wave, waveLook, waveTask } from "./view-fixtures.ts";
import { agentTable, factoryTree, type FactoryTree, type TreeRow } from "./view-rows.ts";

const identity = (_tone: string, text: string) => text;
const canvas = (width: number) => ({ width, frame: 0, paint: identity });
const NO_AGENTS = { rows: [], foot: [] };
const ALL: WidgetState = { ...initialWidgetState(), depth: "all" };

function view(tree: FactoryTree, rulings = 0): WidgetView {
  return { tree, agents: NO_AGENTS, rulings };
}

function sampleTree(): FactoryTree {
  const open = wave({
    attention: true,
    detail: "a ruling is needed",
    tasks: [waveTask("record", "done"), waveTask("cleanup", "done"), waveTask("actions", "running", ["record"]), waveTask("docs", "pending", ["actions"])],
    counts: { total: 4, done: 2 },
  });
  const merged = wave({ id: "77b0c2e1-0000-4000-8000-000000000000", tag: "factory/w0", stage: "merged", running: false });
  return factoryTree(
    {
      waves: [waveLook({ view: open }), waveLook({ view: merged, agents: [], ended: "2025-01-02T10:30:00.000Z" })],
      planners: [plannerView()],
      planned: [{ tag: "factory/w2", title: "the next wave", waits: ["factory/w1"], at: "2025-01-02T10:40:00.000Z" }],
      others: [],
      pending: [],
      brainstorm: null,
    },
    NOW,
  );
}

function flatten(rows: readonly TreeRow[]): TreeRow[] {
  return rows.flatMap((row) => [row, ...flatten(row.rows)]);
}

/** The gap before the header's cost plus the padding of a cost narrower than the widest. */
function GAP_AND_COST_PAD(tree: FactoryTree): number {
  const costs = flatten(tree.rows).flatMap((row) => (row.cost === null ? [] : [`$${row.cost.toFixed(2)}`.length]));
  return 2 + Math.max(0, ...costs) - `$${tree.header.cost.toFixed(2)}`.length;
}

const COUNT = /\d+\/\d+ (tasks|waves)/;

describe("widgetLines", () => {
  test("cells line up on a wide canvas and counts stand where context and tier are", () => {
    const tree = sampleTree();
    const lines = widgetLines(view(tree), ALL, canvas(200)).map((line) => line.text);
    const rows = flatten(tree.rows);
    expect(lines).toHaveLength(rows.length + 1);
    const header = lines[0]!;
    const nameColumn = header.indexOf("Factory");
    const typeColumn = header.indexOf("plan");
    const headerTime = header.trimStart().split(" ")[0]!;
    const timeEnd = header.indexOf(headerTime) + headerTime.length;
    const statusWidth = Math.max(...rows.map((row) => row.status.length), `${tree.header.active} active`.length);
    const costEnd = 200 - statusWidth - 2;
    const headerCount = header.match(COUNT)!;
    const countColumn = headerCount.index!;
    expect(countColumn).toBeLessThan(typeColumn);
    for (const [index, row] of rows.entries()) {
      const line = lines[index + 1]!;
      expect(Array.from(line)).toHaveLength(200);
      if (row.name !== "") expect(line.slice(nameColumn).startsWith(row.name.slice(0, 5))).toBe(true);
      if (row.type !== null) expect(line.slice(typeColumn).startsWith(row.type)).toBe(true);
      if (row.time !== null) expect(line.slice(0, timeEnd).endsWith(` ${line.slice(0, timeEnd).trim().split(" ").at(-1)}`)).toBe(true);
      if (row.cost !== null) expect(line.slice(0, costEnd)).toEndWith(`$${row.cost.toFixed(2)}`);
      expect(line.slice(200 - statusWidth).trimEnd()).toBe(row.status);
      const description = line.slice(nameColumn + 1).slice(0, costEnd - nameColumn - 8);
      if (row.count !== null) {
        expect(line.slice(countColumn)).toStartWith(`${row.count.done}/${row.count.total} ${row.count.of}`);
        expect(description).not.toMatch(COUNT);
      }
    }
    expect(rows.some((row) => row.count !== null)).toBe(true);
  });

  test("narrow canvases cut the description first, then the name column down to 8", () => {
    const tree = sampleTree();
    const rows = flatten(tree.rows);
    const wide = widgetLines(view(tree), ALL, canvas(200)).map((line) => line.text);
    const nameColumn = wide[0]!.indexOf("Factory");
    const names = ["Factory", ...rows.map((row) => row.name).filter((name) => name !== "")].map((name) => name.length).sort((a, b) => a - b);
    const nameWidth = names[Math.ceil(0.9 * names.length) - 1]!;
    const descriptionRoom = wide[0]!.indexOf(`$${tree.header.cost.toFixed(2)}`) - GAP_AND_COST_PAD(tree) - (nameColumn + nameWidth);
    const fixed = 200 - descriptionRoom;
    for (const width of [fixed + 30, fixed + 3, fixed, fixed - 4, 40]) {
      const lines = widgetLines(view(tree), ALL, canvas(width)).map((line) => line.text);
      for (const line of lines) expect(Array.from(line).length).toBeLessThanOrEqual(width);
      for (const [index, row] of rows.entries()) {
        const line = lines[index + 1]!;
        if (width >= fixed) {
          expect(Array.from(line)).toHaveLength(width);
          expect(line.trimEnd()).toEndWith(row.status === "" ? (row.cost === null ? line.trimEnd() : `$${row.cost.toFixed(2)}`) : row.status);
          if (row.cost !== null) expect(line).toContain(`$${row.cost.toFixed(2)}`);
          const isDescriptionCut = row.description !== "" && !line.includes(row.description) && line.includes(row.description.slice(0, 2));
          if (isDescriptionCut) expect(line).toContain("…");
        } else if (row.name.length >= 8 && Array.from(line).length >= nameColumn + 8) {
          expect(line.slice(nameColumn, nameColumn + 7)).toBe(row.name.slice(0, 7));
        }
      }
    }
  });

  test("the name column is as wide as the 90th percentile of the names", () => {
    const keys = ["a1", "bb2", "ccc3", "dddd5", "eeeee6", "ffffff7", "ggggggg8", "hhhhhhhh9", "iiiiiiiii10", "a-very-long-task-key-far-beyond-the-rest"];
    const tasks = keys.map((key) => waveTask(key, "running"));
    const tree = factoryTree({ waves: [waveLook({ view: wave({ tag: "w1", tasks, counts: { total: tasks.length, done: 0 } }), agents: [] })], planners: [], planned: [], others: [], pending: [], brainstorm: null }, NOW);
    const lines = widgetLines(view(tree), ALL, canvas(300));
    const names = ["Factory", "w1", ...keys];
    const lengths = names.map((name) => name.length).sort((a, b) => a - b);
    const width = lengths[Math.ceil(0.9 * lengths.length) - 1]!;
    const nameColumn = lines[0]!.text.indexOf("Factory");
    const longLine = lines.find((line) => line.clicks[0]?.click.kind === "detail" && (line.clicks[0].click as { name: string }).name === keys.at(-1))!;
    const shown = longLine.text.slice(nameColumn, nameColumn + width);
    expect(shown).toBe(`${keys.at(-1)!.slice(0, width - 1)}…`);
    expect(longLine.text[nameColumn + width]).toBe(" ");
  });

  test("open state and clicks", () => {
    const queued = wave({ id: "99b0c2e1-0000-4000-8000-000000000000", tag: "factory/w3", stage: "queued", running: false, createdAt: "2025-01-02T10:50:00.000Z" });
    const tree = sampleTree();
    const withQueued = factoryTree(
      { waves: [waveLook(), waveLook({ view: queued, began: null }), waveLook({ view: wave({ id: "77b0c2e1-0000-4000-8000-000000000000", tag: "factory/w0", stage: "merged" }), agents: [], ended: "2025-01-02T10:30:00.000Z" })], planners: [plannerView()], planned: [], others: [], pending: [], brainstorm: null },
      NOW,
    );
    const states: WidgetState[] = [initialWidgetState(), { ...initialWidgetState(), toggled: new Set(["group:factory"]) }, ALL, { ...initialWidgetState(), depth: "none" }];
    for (const candidate of [tree, withQueued]) {
      for (const state of states) {
        const expected: TreeRow[] = [];
        const walk = (rows: readonly TreeRow[]) => {
          for (const row of rows) {
            expected.push(row);
            const byDepth = state.depth === "all" ? true : state.depth === "none" ? false : row.open;
            if (row.rows.length > 0 && byDepth !== state.toggled.has(row.id)) walk(row.rows);
          }
        };
        walk(candidate.rows);
        const lines = widgetLines(view(candidate), state, canvas(200));
        expect(lines).toHaveLength(expected.length + 1);
        expect(lines[0]!.clicks.map((range) => range.click)).toEqual([{ kind: "depth" }]);
        for (const [index, row] of expected.entries()) {
          const clicks = lines[index + 1]!.clicks.map((range) => range.click);
          if (row.rows.length > 0) expect(clicks).toEqual([{ kind: "toggle", id: row.id }]);
          else if (row.detail !== null) expect(clicks).toEqual([{ kind: "detail", detail: row.detail, name: row.name }]);
          else expect(clicks).toEqual([]);
        }
      }
    }
    const rows = flatten(tree.rows);
    for (const kind of ["planner", "orchestrator", "reviewer"]) expect(rows.find((row) => row.kind === kind)!.detail).not.toBeNull();
    expect(rows.find((row) => row.kind === "task" && row.mark === "working")!.detail).not.toBeNull();
    expect(rows.find((row) => row.kind === "why")!.detail).toBeNull();
    expect(rows.find((row) => row.kind === "task" && row.status === "pending")!.detail).toBeNull();

    const toggle: WidgetClick = { kind: "toggle", id: "group:factory" };
    const toggledIn = clicked(initialWidgetState(), toggle);
    expect([...toggledIn.toggled]).toEqual(["group:factory"]);
    expect([...clicked(toggledIn, toggle).toggled]).toEqual([]);
    const depths = [clicked(toggledIn, { kind: "depth" })];
    depths.push(clicked(depths[0]!, { kind: "depth" }), clicked(clicked(depths[0]!, { kind: "depth" }), { kind: "depth" }));
    expect(depths.map((state) => state.depth)).toEqual(["all", "none", "default"]);
    expect(depths[0]!.toggled.size).toBe(0);
  });

  test("an empty view draws nothing, or the header alone while cards wait", () => {
    const empty = factoryTree({ waves: [], planners: [], planned: [], others: [], pending: [], brainstorm: null }, NOW);
    expect(widgetLines(view(empty, 0), initialWidgetState(), canvas(120))).toEqual([]);
    const lines = widgetLines(view(empty, 2), initialWidgetState(), canvas(120));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.clicks.map((range) => range.click)).toEqual([{ kind: "depth" }]);
  });
});

describe("the Agents section", () => {
  const agents = agentTable([], [], [
    agent({ id: "orchestrator:w", type: "orchestrator", started: "2025-01-02T10:00:00.000Z", time: 90_000, status: "orchestrating", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 2 } }),
    agent({ id: "coder:a", type: "coder", started: "2025-01-02T10:01:00.000Z", time: 30_000, status: "running", usage: null, wave: "factory/w1" }),
    agent({ id: "scout:s", type: "scout", started: "2025-01-02T10:02:00.000Z", time: 30_000, status: "done", wave: null, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0.5 } }),
    agent({ id: "coder:b", type: "coder", started: "2025-01-02T10:03:00.000Z", time: 10_000, status: "done", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0.5 } }),
  ]);
  const tree = factoryTree({ waves: [waveLook()], planners: [], planned: [], others: [], pending: [], brainstorm: null }, NOW);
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
    const waveColumn = table[0]!.indexOf("wave");
    const scoutLine = table[1 + agents.rows.findIndex((row) => row.id === "scout:s")]!;
    expect(scoutLine.slice(waveColumn).split(/\s+/)[0]).toBe("-");
    const costEnd = table[0]!.indexOf("cost") + "cost".length;
    const coderLine = table[1 + agents.rows.findIndex((row) => row.id === "coder:a")]!;
    expect(coderLine.slice(costEnd - 4, costEnd).trim()).toBe("");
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

describe("widgetLines: the header line's text and clicks", () => {
  const clickAt = (line: { clicks: { from: number; to: number; click: WidgetClick }[] }, column: number) => line.clicks.find(({ from, to }) => column >= from && column < to)?.click;
  const pendingKinds = (line: { clicks: { click: WidgetClick }[] }) => line.clicks.filter(({ click }) => click.kind === "pending" || click.kind === "flush");
  const withPending = (goals: number): FactoryTree => {
    const tree = sampleTree();
    return { ...tree, header: { ...tree.header, pending: { goals, plans: goals > 0 ? ["p"] : [] } } };
  };

  test("a wide canvas: count and flush act, the rest of the line cycles the depth", () => {
    const header = widgetLines(view(withPending(2)), ALL, canvas(200))[0]!;
    const countColumn = header.text.indexOf("2 goals pending") + 3;
    const flushColumn = header.text.indexOf("flush") + 2;
    expect(clickAt(header, countColumn)).toEqual({ kind: "pending", plans: ["p"] });
    expect(clickAt(header, flushColumn)).toEqual({ kind: "flush", plans: ["p"] });
    expect(clickAt(header, header.text.indexOf("Factory"))).toEqual({ kind: "depth" });
  });

  test.each([
    ["a canvas too narrow for the segments", 2, 40],
    ["no goals pending", 0, 200],
  ])("%s: no pending or flush range", (_case, goals, width) => {
    const header = widgetLines(view(withPending(goals)), ALL, canvas(width))[0]!;
    expect(pendingKinds(header)).toEqual([]);
    expect(header.clicks.length).toBeGreaterThan(0);
  });
});
