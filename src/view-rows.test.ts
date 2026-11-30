/** The factory tree and the agents table (`view-rows.ts`) over the view fixtures. */
import { describe, expect, test } from "bun:test";
import type { AgentRow } from "./wave-views.ts";
import { agent, NOW, PLAN, plannerView, wave, waveLook, waveTask } from "./view-fixtures.ts";
import { agentTable, factoryTree, type TreeRow, type TreeWave } from "./view-rows.ts";
import type { ChainLook } from "./chain.ts";

const MINUTE = 60_000;
const minutesBeforeNow = (minutes: number) => new Date(Date.parse(NOW) - minutes * MINUTE).toISOString();
const usage = (cost: number) => ({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost });
const waveId = (n: number) => `${n}0000000-aaaa-4bbb-8ccc-dddddddddddd`;

/** A wave `tag` with only the view fields the tree reads set apart from the fixture's. */
function look(n: number, tag: string, over: Partial<ReturnType<typeof wave>> = {}, times: Partial<TreeWave> = {}): TreeWave {
  const tasks = [waveTask(`${n}rec`, "done"), waveTask(`${n}act`, "running", [`${n}rec`]), waveTask(`${n}doc`, "pending", [`${n}act`])];
  return { view: wave({ id: waveId(n), tag, createdAt: minutesBeforeNow(60 - n), tasks, ...over }), agents: [], began: minutesBeforeNow(60 - n), ended: null, ...times };
}

function allRows(rows: readonly TreeRow[]): TreeRow[] {
  return rows.flatMap((row) => [row, ...allRows(row.rows)]);
}

describe("factoryTree planners", () => {
  test("a finished plan's planner stands under the finished row, an open plan's at the top", () => {
    const done = look(1, "m/a", { stage: "merged", plan: "x/done", counts: { total: 1, done: 1 } });
    const open = look(2, "n/b", { plan: "x/open", counts: { total: 1, done: 0 } });
    const planners = [plannerView({ plan: "x/done" }), plannerView({ plan: "x/open" })];
    const { rows } = factoryTree({ waves: [done, open], planners, planned: [], others: [], pending: [], chain: null }, NOW);
    expect(rows.filter((row) => row.kind === "planner").map((row) => row.id)).toEqual(["planner:x/open"]);
    expect(rows.find((row) => row.kind === "finished")!.rows[0]!.id).toBe("planner:x/done");
  });
});

describe("factoryTree header", () => {
  const outside = agent({ id: "coder:outside", type: "coder", wave: null, active: true, usage: usage(0.5) });
  const overlapping = [
    look(1, "m/a", { stage: "merged", counts: { total: 2, done: 2 }, usage: usage(3) }, { began: minutesBeforeNow(60), ended: minutesBeforeNow(30) }),
    look(2, "m/b", { counts: { total: 2, done: 1 }, usage: usage(4) }, { began: minutesBeforeNow(40), ended: null }),
  ];
  const withoutDoneTask = overlapping.map((item) => ({ ...item, view: { ...item.view, counts: { ...item.view.counts, done: 0 } } }));
  const planner = plannerView({ usage: usage(2) });
  test.each([
    ["three done tasks", overlapping, { time: 60 * MINUTE, count: { done: 1, total: 2, of: "waves" }, cost: 9.5, active: 1, tasks: 3, costPerTask: 3.17, timePerTask: 20 * MINUTE }],
    ["no done task", withoutDoneTask, { time: 60 * MINUTE, count: { done: 1, total: 2, of: "waves" }, cost: 9.5, active: 1, tasks: 0, costPerTask: null, timePerTask: null }],
  ] as const)("%s", (_name, waves, header) => {
    expect(factoryTree({ waves, planners: [planner], planned: [], others: [outside], pending: [], chain: null }, NOW).header).toEqual({ ...header, pending: { goals: 0, plans: [] } });
  });

  test("nothing at all", () => {
    const tree = factoryTree({ waves: [], planners: [], planned: [], others: [], pending: [], chain: null }, NOW);
    expect(tree).toEqual({ header: { time: 0, count: { done: 0, total: 0, of: "waves" }, cost: 0, active: 0, tasks: 0, costPerTask: null, timePerTask: null, pending: { goals: 0, plans: [] } }, rows: [] });
  });
});

describe("factoryTree header pending", () => {
  test.each([
    ["plans with and without pending goals", [{ plan: "p/a", goals: 2 }, { plan: "p/b", goals: 0 }, { plan: "p/c", goals: 1 }], { goals: 3, plans: ["p/a", "p/c"] }],
    ["no plan", [], { goals: 0, plans: [] }],
  ])("%s", (_name, pending, expected) => {
    expect(factoryTree({ waves: [], planners: [], planned: [], others: [], pending, chain: null }, NOW).header.pending).toEqual(expected);
  });
});

describe("factoryTree rows", () => {
  test("a wave's rows: orchestrator, reviewer, open tasks in order, live scouts, then the finished tasks folded", () => {
    const view = wave({ tasks: [waveTask("record", "done"), waveTask("actions", "running", ["record"]), waveTask("docs", "pending", ["actions"])] });
    const base = waveLook({ view, began: minutesBeforeNow(45) });
    const finishedScout = agent({ id: "scout:finished", type: "scout", status: "done", started: minutesBeforeNow(1) });
    const running = base.agents.find((candidate) => candidate.id === `coder:${view.tasks[1]!.id}`)!;
    const coder = { ...running, time: 7 * MINUTE, context: 1234, tier: "small", status: "running", usage: usage(0.75) } satisfies AgentRow;
    const agents = [...base.agents.map((candidate) => (candidate.id === coder.id ? coder : candidate)), finishedScout];
    const [waveRow] = factoryTree({ waves: [{ ...base, agents }], planners: [], planned: [], others: [], pending: [], chain: null }, NOW).rows;

    expect(waveRow).toMatchObject({ type: "wave", count: { done: 1, total: 3, of: "tasks" }, context: null, tier: null, time: 45 * MINUTE });
    const rows = waveRow!.rows;
    expect(rows.map((row) => [row.kind, row.name])).toEqual([
      ["orchestrator", "orchestrator"],
      ["reviewer", "reviewer"],
      ["task", "actions"],
      ["task", "docs"],
      ["scout", "scout"],
      ["finished", ""],
    ]);
    const [orchestrator, reviewer, runningTask, pendingTask, , finished] = rows;
    expect(orchestrator!.detail).toEqual({ kind: "orchestrator", id: view.id });
    expect(reviewer!.detail).toEqual({ kind: "reviewer", id: view.id });
    expect(runningTask).toMatchObject({ type: "coder", time: 7 * MINUTE, cost: 0.75, context: 1234, tier: "small", status: "running", detail: { kind: "task", id: view.tasks[1]!.id } });
    expect(pendingTask).toMatchObject({ time: null, cost: null, detail: null, status: "pending" });
    const doneCoder = agents.find((candidate) => candidate.id === `coder:${view.tasks[0]!.id}`)!;
    expect(finished).toMatchObject({ open: false, cost: doneCoder.usage!.cost, rows: [{ name: "record" }] });
  });

  test("a started task's row names the tasks it is stacked on; a pending one keeps its after fact", () => {
    const view = wave({ tasks: [{ ...waveTask("actions", "running"), stackedOn: ["record"] }, waveTask("views", "running"), waveTask("docs", "pending", ["actions"])] });
    const [waveRow] = factoryTree({ waves: [waveLook({ view, began: minutesBeforeNow(5) })], planners: [], planned: [], others: [], pending: [], chain: null }, NOW).rows;
    const facts = waveRow!.rows.filter((row) => row.kind === "task").map((row) => row.facts);
    expect(facts).toEqual([["stacked on record"], [], ["after actions"]]);
  });

  test("a milestone: what needs the supervisor, open waves oldest first, planned entries, then the finished ones; a single wave has no milestone row", () => {
    const merged = look(3, "m/c", { stage: "merged", counts: { total: 2, done: 2 }, usage: usage(2) }, { began: minutesBeforeNow(50), ended: minutesBeforeNow(40) });
    const waves = [
      look(1, "m/b", { usage: usage(1) }, { began: minutesBeforeNow(30) }),
      look(2, "m/q", { stage: "queued", usage: null }, { began: null }),
      merged,
      look(4, "m/a", { stage: "blocked", attention: true, usage: usage(4) }, { began: minutesBeforeNow(20) }),
      look(5, "n/x"),
    ];
    const planned = [{ tag: "m/d", title: "feat: d", waits: ["m/b"], at: minutesBeforeNow(10) }];
    const { rows } = factoryTree({ waves, planners: [], planned, others: [], pending: [], chain: null }, NOW);

    const milestone = rows.find((row) => row.id === "group:m")!;
    expect(milestone.rows.map((row) => row.name)).toEqual(["a", "b", "q", "d", ""]);
    expect(milestone).toMatchObject({ type: "milestone", count: { done: 1, total: 5, of: "waves" }, cost: 7, time: 40 * MINUTE });
    const [, , queued, plannedRow, finished] = milestone.rows;
    expect(queued!.time).toBe(Date.parse(NOW) - Date.parse(waves[1]!.view.createdAt));
    expect(plannedRow).toMatchObject({ kind: "planned", type: "wave", time: 10 * MINUTE, cost: null, rows: [] });
    expect(finished).toMatchObject({ open: false, count: { done: 2, total: 2, of: "tasks" }, cost: 2 });
    expect(rows.find((row) => row.name === "n/x")).toMatchObject({ kind: "wave" });
    const every = allRows(rows);
    expect(every.filter((row) => row.kind !== "why" && row.type === null)).toEqual([]);
    expect(new Set(every.map((row) => row.id)).size).toBe(every.length);
  });

  test.each([
    ["running", plannerView({ plan: "store/running", doing: "asked", turns: [{ ...plannerView().turns[0]!, state: "running" }], agents: [agent({ id: "planner:store/running", type: "planner", wave: null, active: true, status: "running", time: 2 * MINUTE, usage: usage(0.5) })] }), null],
    ["done twice", plannerView({ turns: [plannerView().turns[0]!, { ...plannerView().turns[0]!, id: "turn-2", at: minutesBeforeNow(5) }] }), minutesBeforeNow(5)],
  ] as const)("a planner whose turn is %s stands above the waves with its own numbers", (_name, planner, at) => {
    const other = plannerView({ plan: "store/other" });
    const { rows } = factoryTree({ waves: [look(1, "m/w"), look(2, "n/w")], planners: [planner, other], planned: [], others: [], pending: [], chain: null }, NOW);
    const own = planner.agents.find((candidate) => candidate.type === "planner")!;
    expect(rows.slice(0, 2).map((row) => row.kind)).toEqual(["planner", "planner"]);
    expect(rows[0]).toMatchObject({ type: "planner", detail: { kind: "planner", id: planner.plan }, cost: own.usage!.cost, time: own.time, context: planner.context, at });
    expect(rows[0]!.cost).not.toBe(planner.usage!.cost);
  });
});

test("agentTable lists every agent by started with a foot per type in order of first appearance", () => {
  const coder = (id: string, minutes: number, cost: number) => agent({ id: `coder:${id}`, type: "coder", started: minutesBeforeNow(minutes), usage: usage(cost), time: MINUTE });
  const first = { agents: [agent({ id: "orchestrator:1", type: "orchestrator", started: minutesBeforeNow(50) }), coder("a", 20, 1)] };
  const second = { agents: [coder("b", 40, 2)] };
  const planner = plannerView({ agents: [agent({ id: "planner:p", type: "planner", wave: null, started: minutesBeforeNow(55) })] });
  const others = [agent({ id: "coder:outside", type: "coder", wave: null, started: minutesBeforeNow(10), usage: usage(0.5), time: MINUTE }), agent({ id: "scout:outside", type: "scout", wave: null, started: minutesBeforeNow(5) })];

  const table = agentTable([first, second], [planner], others);
  expect(table.rows.map((row) => [row.id, row.wave === null])).toEqual([
    ["planner:p", true],
    ["orchestrator:1", false],
    ["coder:b", false],
    ["coder:a", false],
    ["coder:outside", true],
    ["scout:outside", true],
  ]);
  expect(table.foot).toEqual([
    { type: "planner", count: 1, cost: 1.5, time: MINUTE },
    { type: "orchestrator", count: 1, cost: 1.5, time: MINUTE },
    { type: "coder", count: 3, cost: 3.5, time: 3 * MINUTE },
    { type: "scout", count: 1, cost: 1.5, time: MINUTE },
  ]);
});

test("factoryTree shows a session's chain as one closed first row of its groups, items by the look's order", () => {
  const item = (id: string, fields: Record<string, unknown>) => ({ id, seq: 1, at: NOW, by: "user", ...fields });
  const log = (items: ReturnType<typeof item>[]) => ({ seq: items.length, items });
  const chain: ChainLook = {
    repo: "/repo",
    store: "repo/chain",
    logs: {
      idea: log([item("idea-2", { title: "high", priority: 5 }), item("idea-1", { title: "low", priority: 1 })]),
      question: log([item("question-1", { title: "open one", state: "open" }), item("question-2", { title: "answered one", state: "answered" })]),
      decision: log([item("decision-1", { title: "settled" })]),
      plan: log([item("plan-1", { plan_name: "p1", approved: "yes" })]),
      specification: log([item("specification-1", { title: "spec", plan_name: "p1" }), item("specification-2", { title: "orphan", plan_name: "gone" })]),
    },
  };
  const empty = { waves: [], planners: [], planned: [], others: [], pending: [] };
  const [chainRow] = factoryTree({ ...empty, chain }, NOW).rows;
  expect(chainRow).toMatchObject({ id: "chain", kind: "chain", open: false, description: "2 ideas · 2 questions (1 open) · 1 decisions · 1 plans · 2 specifications" });
  const groups = chainRow.rows.map((group) => ({ id: group.id, kind: group.kind, description: group.description, items: group.rows.map((row) => [row.id, row.kind, row.description, row.status]) }));
  expect(groups).toEqual([
    { id: "chain/idea", kind: "chain-group", description: "2", items: [["chain/idea-2", "chain-item", "high", ""], ["chain/idea-1", "chain-item", "low", ""]] },
    { id: "chain/question", kind: "chain-group", description: "2", items: [["chain/question-1", "chain-item", "open one", "open"], ["chain/question-2", "chain-item", "answered one", "answered"]] },
    { id: "chain/decision", kind: "chain-group", description: "1", items: [["chain/decision-1", "chain-item", "settled", ""]] },
    { id: "chain/plan", kind: "chain-group", description: "1", items: [["chain/plan-1", "chain-item", "p1", "approved"]] },
    { id: "chain/specification", kind: "chain-group", description: "1", items: [["chain/specification-2", "chain-item", "orphan", ""]] },
  ]);
  const planRow = chainRow.rows[3].rows[0];
  expect(planRow.open).toBe(false);
  expect(planRow.rows.map((row) => [row.id, row.kind, row.description])).toEqual([["chain/specification-1", "chain-item", "spec"]]);
  expect(allRows(factoryTree({ ...empty, chain: null }, NOW).rows).some((row) => row.kind === "chain")).toBe(false);
});
