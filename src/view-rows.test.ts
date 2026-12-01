/** The factory tree and the agents table (`view-rows.ts`) over the view fixtures. */
import { describe, expect, test } from "bun:test";
import type { AgentRow } from "./wave-views.ts";
import { agent, NOW, PLAN, plannerView, wave, waveLook, waveTask } from "./view-fixtures.ts";
import { agentTable, factoryTree, type TreeRow, type TreeWave } from "./view-rows.ts";
import type { BrainstormLook } from "./brainstorm.ts";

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
    const { rows } = factoryTree({ waves: [done, open], planners, planned: [], others: [], pending: [], brainstorm: null }, NOW);
    expect(rows.filter((row) => row.kind === "planner").map((row) => row.id)).toEqual(["planner:x/open"]);
    expect(rows.find((row) => row.kind === "finished")!.rows[0]!.id).toBe("planner:x/done");
  });

  test("an architect's row stands right after its planner's row, at the top or under the finished row", () => {
    const done = look(1, "m/a", { stage: "merged", plan: "x/done", counts: { total: 1, done: 1 } });
    const open = look(2, "n/b", { plan: "x/open", counts: { total: 1, done: 0 } });
    const withArchitect = (plan: string, state: "done" | "failed") => {
      const base = plannerView({ plan });
      const turn = { id: "arch-1", at: base.turns[0]!.at, origin: null, state, error: state === "failed" ? "no architect_done" : null };
      const architectAgent = agent({ id: `architect:${plan}`, type: "architect", wave: null, started: turn.at, status: state, description: turn.error ?? state });
      return plannerView({ plan, architect: { agent: { tier: "big", model: "test/big", thinking: null }, usage: usage(0.25), context: 100, firstTurn: null, time: 1000, turns: [turn] }, agents: [...base.agents, architectAgent] });
    };
    const planners = [withArchitect("x/done", "failed"), withArchitect("x/open", "done")];
    const { rows } = factoryTree({ waves: [done, open], planners, planned: [], others: [], pending: [], brainstorm: null }, NOW);
    const finished = rows.find((row) => row.kind === "finished")!;
    const planRows = (list: TreeRow[]) => list.filter((row) => row.kind === "planner" || row.kind === "architect").map((row) => [row.id, row.mark, row.detail]);
    expect(planRows(rows)).toEqual([
      ["planner:x/open", "waiting", { kind: "planner", id: "x/open" }],
      ["architect:x/open", "done", { kind: "architect", id: "x/open" }],
    ]);
    expect(planRows(finished.rows.slice(0, 2))).toEqual([
      ["planner:x/done", "waiting", { kind: "planner", id: "x/done" }],
      ["architect:x/done", "attention", { kind: "architect", id: "x/done" }],
    ]);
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
    expect(factoryTree({ waves, planners: [planner], planned: [], others: [outside], pending: [], brainstorm: null }, NOW).header).toEqual({ ...header, pending: { goals: 0, plans: [] } });
  });

  test("nothing at all", () => {
    const tree = factoryTree({ waves: [], planners: [], planned: [], others: [], pending: [], brainstorm: null }, NOW);
    expect(tree).toEqual({ header: { time: 0, count: { done: 0, total: 0, of: "waves" }, cost: 0, active: 0, tasks: 0, costPerTask: null, timePerTask: null, pending: { goals: 0, plans: [] } }, rows: [] });
  });
});

describe("factoryTree header pending", () => {
  test.each([
    ["plans with and without pending goals", [{ plan: "p/a", goals: 2 }, { plan: "p/b", goals: 0 }, { plan: "p/c", goals: 1 }], { goals: 3, plans: ["p/a", "p/c"] }],
    ["no plan", [], { goals: 0, plans: [] }],
  ])("%s", (_name, pending, expected) => {
    expect(factoryTree({ waves: [], planners: [], planned: [], others: [], pending, brainstorm: null }, NOW).header.pending).toEqual(expected);
  });
});

describe("factoryTree rows", () => {
  test("a documenter task's row is typed by its role and finds its agent by the role", () => {
    const documenter = { ...waveTask("guide", "running"), role: "documenter" as const };
    const pendingDocumenter = { ...waveTask("readme", "pending"), role: "documenter" as const };
    const coderTask = waveTask("code", "running");
    const view = wave({ tasks: [documenter, pendingDocumenter, coderTask] });
    const agents = [
      agent({ id: `documenter:${documenter.id}`, type: "documenter", agent: { tier: "small", model: "test/small", thinking: null }, status: "running" }),
      agent({ id: `coder:${coderTask.id}`, type: "coder", agent: { tier: "big", model: "test/big", thinking: null }, status: "running" }),
    ];
    const [waveRow] = factoryTree({ waves: [waveLook({ view, agents })], planners: [], planned: [], others: [], pending: [], brainstorm: null }, NOW).rows;
    const byName = new Map(waveRow!.rows.map((row) => [row.name, row]));

    expect(byName.get("guide")).toMatchObject({ type: "documenter", tier: "small", status: "running" });
    expect(byName.get("readme")).toMatchObject({ type: "documenter", tier: null, status: "pending" });
    expect(byName.get("code")).toMatchObject({ type: "coder", tier: "big" });
  });

  test("a wave's rows: orchestrator, reviewer, open tasks in order, live scouts, then the finished tasks folded", () => {
    const view = wave({ tasks: [waveTask("record", "done"), waveTask("actions", "running", ["record"]), waveTask("docs", "pending", ["actions"])] });
    const base = waveLook({ view, began: minutesBeforeNow(45) });
    const finishedScout = agent({ id: "scout:finished", type: "scout", status: "done", started: minutesBeforeNow(1) });
    const running = base.agents.find((candidate) => candidate.id === `coder:${view.tasks[1]!.id}`)!;
    const coder = { ...running, time: 7 * MINUTE, context: 1234, agent: { tier: "small", model: "test/small", thinking: null }, status: "running", usage: usage(0.75) } satisfies AgentRow;
    const agents = [...base.agents.map((candidate) => (candidate.id === coder.id ? coder : candidate)), finishedScout];
    const [waveRow] = factoryTree({ waves: [{ ...base, agents }], planners: [], planned: [], others: [], pending: [], brainstorm: null }, NOW).rows;

    expect(waveRow).toMatchObject({ type: "wave", count: { done: 1, total: 3, of: "tasks" }, context: null, tier: null, time: 45 * MINUTE });
    const rows = waveRow!.rows;
    expect(rows.map((row) => [row.kind, row.name])).toEqual([
      ["orchestrator", "orchestrator"],
      ["reviewer", "reviewer"],
      ["task", "actions"],
      ["task", "docs"],
      ["scout", "scout"],
      ["finished", "Finished"],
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
    const [waveRow] = factoryTree({ waves: [waveLook({ view, began: minutesBeforeNow(5) })], planners: [], planned: [], others: [], pending: [], brainstorm: null }, NOW).rows;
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
    const { rows } = factoryTree({ waves, planners: [], planned, others: [], pending: [], brainstorm: null }, NOW);

    const milestone = rows.find((row) => row.id === "group:m")!;
    expect(milestone.rows.map((row) => row.name)).toEqual(["a", "b", "q", "d", "Finished"]);
    expect(milestone).toMatchObject({ type: "milestone", count: { done: 1, total: 5, of: "waves" }, cost: 7, time: 40 * MINUTE });
    const [, , queued, plannedRow, finished] = milestone.rows;
    expect(queued!.time).toBe(Date.parse(NOW) - Date.parse(waves[1]!.view.createdAt));
    expect(plannedRow).toMatchObject({ kind: "planned", type: "wave", time: 10 * MINUTE, cost: null, rows: [] });
    expect(finished).toMatchObject({ open: false, name: "Finished", description: "1", count: { done: 2, total: 2, of: "tasks" }, cost: 2 });
    const top = factoryTree({ waves: [merged, look(6, "x/y", { stage: "merged", counts: { total: 1, done: 1 }, usage: usage(3) })], planners: [], planned: [], others: [], pending: [], brainstorm: null }, NOW);
    expect(top.rows.find((row) => row.kind === "finished")).toMatchObject({ id: "finished:", name: "Finished", description: "2", count: { done: 3, total: 3, of: "tasks" }, cost: null });
    expect(top.header.cost).toBe(5);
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
    const { rows } = factoryTree({ waves: [look(1, "m/w"), look(2, "n/w")], planners: [planner, other], planned: [], others: [], pending: [], brainstorm: null }, NOW);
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

test("factoryTree shows a session's brainstorm as one closed first row of its linked tree", () => {
  const item = (id: string, fields: Record<string, unknown>) => ({ id, seq: 1, at: NOW, by: "user", ...fields });
  const log = (items: ReturnType<typeof item>[]) => ({ seq: items.length, items });
  const brainstorm: BrainstormLook = {
    repo: "/repo",
    store: "repo/brainstorm",
    logs: {
      idea: log([item("idea-1", { title: "one" }), item("idea-2", { title: "two" }), item("idea-3", { title: "three" })]),
      question: log([
        item("question-1", { title: "q1", idea: ["idea-1"], state: "open" }),
        item("question-2", { title: "q2", idea: ["idea-1"], state: "answered" }),
        item("question-3", { title: "q3", idea: [], state: "open" }),
      ]),
      decision: log([
        item("decision-1", { title: "d1", ideas: [], closes_questions: ["question-2"] }),
        item("decision-2", { title: "d2", ideas: ["idea-2"], closes_questions: [] }),
        item("decision-3", { title: "d3", ideas: [], closes_questions: [] }),
      ]),
      plan: log([item("plan-1", { plan_name: "p1", approved: "yes" })]),
      specification: log([
        item("specification-1", { title: "s1", plan_name: "p1", ideas: ["idea-1", "idea-2"] }),
        item("specification-2", { title: "s2", plan_name: "p2", ideas: ["idea-1"] }),
      ]),
    },
  };
  const empty = { waves: [], planners: [], planned: [], others: [], pending: [] };
  const [brainstormRow] = factoryTree({ ...empty, brainstorm }, NOW).rows;
  expect(brainstormRow).toMatchObject({ id: "brainstorm", kind: "brainstorm", open: false, description: "3 ideas · 3 questions (2 open) · 3 decisions · 1 plans · 2 specifications" });
  type Shape = [string, string, Shape[]];
  const shape = (row: TreeRow): Shape => [row.id, row.status, row.rows.map(shape)];
  const s1 = "brainstorm/plan-1/specification-1";
  const s2 = "brainstorm/p2/specification-2";
  expect(brainstormRow.rows.map(shape)).toEqual([
    ["brainstorm/plan-1", "approved", [[s1, "", [
      [`${s1}/idea-1`, "1 open", [[`${s1}/idea-1/question-1`, "open", []], [`${s1}/idea-1/question-2`, "answered", []], [`${s1}/idea-1/decision-1`, "", []]]],
      [`${s1}/idea-2`, "", [[`${s1}/idea-2/decision-2`, "", []]]],
    ]]]],
    ["brainstorm/p2", "", [[s2, "", [[`${s2}/idea-1`, "1 open", [[`${s2}/idea-1/question-1`, "open", []], [`${s2}/idea-1/question-2`, "answered", []], [`${s2}/idea-1/decision-1`, "", []]]]]]]],
    ["brainstorm/idea-3", "", []],
    ["brainstorm/question-3", "open", []],
    ["brainstorm/decision-3", "", []],
  ]);
  const rows = allRows([brainstormRow]);
  const shownNames = new Set(rows.map((row) => row.name));
  const liveIds = Object.values(brainstorm.logs).flatMap((brainstormLog) => brainstormLog.items.map((brainstormItem) => brainstormItem.id));
  expect(liveIds.filter((id) => !shownNames.has(id))).toEqual([]);
  expect(rows.some((row) => (row.kind as string) === "brainstorm-group")).toBe(false);
  expect(allRows(factoryTree({ ...empty, brainstorm: null }, NOW).rows).some((row) => row.kind === "brainstorm")).toBe(false);
});

describe("factoryTree tasks outside a wave", () => {
  const task = (id: string, started: number, cost: number, active: boolean) => agent({ id: `coder:${id}`, type: "coder", started: minutesBeforeNow(started), usage: usage(cost), active, status: active ? "running" : "done" });
  const input = { waves: [], planners: [], planned: [], others: [task("t1", 10, 1.5, false), task("t2", 5, 2, true)], pending: [], brainstorm: null };

  test("one closed row with their summed cost, newest first, and the running one counts as active", () => {
    const tree = factoryTree(input, NOW);
    const row = tree.rows.find((candidate) => candidate.kind === "tasks")!;
    expect(row).toMatchObject({ name: "Tasks", description: "· 2", cost: 3.5, open: false });
    expect(row.rows.map((child) => child.id)).toEqual(["coder:t2", "coder:t1"]);
    expect(tree.header.active).toBe(1);
  });
});
