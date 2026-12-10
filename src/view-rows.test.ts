/** The factory tree and the agents table (`view-rows.ts`) over the view fixtures. */
import { describe, expect, test } from "bun:test";
import type { AgentRow } from "./wave-views.ts";
import type { MapReport } from "./map-use.ts";
import { agent, NOW, planView, wave, waveFold, waveLook, waveTask } from "./view-fixtures.ts";
import { agentTable, factoryTree, type FactoryTree, type TreeInput, type TreeRow, type TreeWave } from "./view-rows.ts";
import type { BrainstormLook } from "./brainstorm.ts";
import type { WaveView } from "./waves.ts";

const MINUTE = 60_000;
const minutesBeforeNow = (minutes: number) => new Date(Date.parse(NOW) - minutes * MINUTE).toISOString();
const usage = (cost: number) => ({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost });
const waveId = (n: number) => `${n}0000000-aaaa-4bbb-8ccc-dddddddddddd`;

/** A wave `tag` with only the view fields the tree reads set apart from the fixture's. */
function look(n: number, tag: string, over: Partial<ReturnType<typeof wave>> = {}, times: Partial<TreeWave> = {}): TreeWave {
  const tasks = [waveTask(`${n}rec`, "done"), waveTask(`${n}act`, "running", [`${n}rec`]), waveTask(`${n}doc`, "pending", [`${n}act`])];
  return { view: wave({ id: waveId(n), tag, createdAt: minutesBeforeNow(60 - n), tasks, ...over }), agents: [], runs: [], unknown: [], began: minutesBeforeNow(60 - n), ended: null, ...times };
}

function allRows(rows: readonly TreeRow[]): TreeRow[] {
  return rows.flatMap((row) => [row, ...allRows(row.rows)]);
}

const empty: TreeInput = { waves: [], ended: [], unknown: [], plans: [], maps: {}, others: [], brainstorm: null };
const GROUPS = ["now", "plans", "history"] as const;

/** Every row of every group. */
function treeRows(tree: FactoryTree): TreeRow[] {
  return allRows(GROUPS.flatMap((group) => tree[group]));
}

/** The ids of the top rows that hold the row `id`, group by group. */
function placesOf(tree: FactoryTree, id: string): string[] {
  return GROUPS.flatMap((group) => tree[group].filter((top) => allRows([top]).some((row) => row.id === `${group}/${id}`)).map((top) => top.id));
}

const mapReport = (n: number): MapReport => ({ pagesDelivered: n, pagesCurrent: n, confirms: n, replacements: n, refusedWrites: n, pagesCited: n, orchestratorReadsBeforeFirstTask: [] });
const outsideTask = (id: string, status: string) => agent({ id: `coder:${id}`, type: "coder", wave: null, status, active: status === "running", description: "fix(views): a task" });

describe("factoryTree groups", () => {
  const W = waveId(1);
  const lookOf = (over: Partial<WaveView>, ended: string | null = null) => ({ ...look(1, "t/w", over), ended });
  const cases: [string, Partial<TreeInput>, string, string[]][] = [
    ["a building wave without a plan", { waves: [lookOf({})] }, `wave:${W}`, [`now/wave:${W}`, `plans/wave:${W}`]],
    ["a queued wave without a plan", { waves: [lookOf({ stage: "queued" })] }, `wave:${W}`, [`plans/wave:${W}`]],
    ["a merged looked wave without a plan", { waves: [lookOf({ stage: "merged" }, minutesBeforeNow(5))] }, `wave:${W}`, [`history/wave:${W}`]],
    ["a cancelled wave known by its fold", { ended: [waveFold({ id: W, stage: "cancelled" })] }, `wave:${W}`, [`history/wave:${W}`]],
    ["a blocked wave of a plan", { waves: [lookOf({ stage: "blocked", attention: true, plan: "app/p" })] }, `wave:${W}`, [`now/wave:${W}`, "plans/plan:p"]],
    ["a queued wave of a plan", { waves: [lookOf({ stage: "queued", plan: "app/p" })] }, `wave:${W}`, ["plans/plan:p"]],
    ["a merged fold of a plan", { ended: [waveFold({ id: W, plan: "app/p" })] }, `wave:${W}`, ["history/plan:p"]],
    ["a running task outside a wave", { others: [outsideTask("t", "running")] }, "coder:t", ["now/coder:t"]],
    ["a blocked task outside a wave", { others: [outsideTask("t", "blocked")] }, "coder:t", ["now/coder:t"]],
    ["a done task outside a wave", { others: [outsideTask("t", "done")] }, "coder:t", ["history/coder:t"]],
    ["a cancelled task outside a wave", { others: [outsideTask("t", "cancelled")] }, "coder:t", ["history/coder:t"]],
  ];
  test.each(cases)("%s", (_name, input, id, places) => {
    expect(placesOf(factoryTree({ ...empty, ...input }, NOW), id)).toEqual(places);
  });

  test("row ids are unique across groups and the same at every read", () => {
    const input = cases.reduce<TreeInput>((all, [, part], index) => {
      // Ids as distinct as real waves' and tasks' are; the cases share the fixture's.
      const tasksOf = (view: WaveView) => view.tasks.map((task) => ({ ...task, id: `${index}-${task.id}` }));
      const renamed = (part.waves ?? []).map((item) => ({ ...item, view: { ...item.view, id: waveId(index + 1), tasks: tasksOf(item.view) } }));
      const folds = (part.ended ?? []).map((fold) => ({ ...fold, id: waveId(index + 1) }));
      const others = (part.others ?? []).map((row) => ({ ...row, id: `coder:t${index}` }));
      return { ...all, waves: [...all.waves, ...renamed], ended: [...all.ended, ...folds], others: [...all.others, ...others] };
    }, { ...empty, plans: [planView({ plan: "app/p" })] });
    const ids = treeRows(factoryTree(input, NOW)).map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => GROUPS.some((group) => id.startsWith(`${group}/`)))).toBe(true);
    expect(treeRows(factoryTree(input, NOW)).map((row) => row.id)).toEqual(ids);
  });

  test("a plan row of two stores sums specifications, repositories, cost, duration and map numbers", () => {
    const merged = look(1, "p/a", { stage: "merged", plan: "app/p", specifications: ["s1", "s2"] }, { runs: [agent({ id: "coder:1rec", type: "coder", usage: usage(2) })], began: minutesBeforeNow(60), ended: minutesBeforeNow(30) });
    const cancelled = waveFold({ id: waveId(2), repo: "/home/me/git/bot", plan: "bot/p", stage: "cancelled", specifications: ["s2", "s3"], createdAt: minutesBeforeNow(70), spent: { since: minutesBeforeNow(10), ms: {} }, kept: { runs: [agent({ id: "reviewer:2", type: "reviewer", usage: usage(1) })], tasks: [], began: minutesBeforeNow(70), ended: minutesBeforeNow(10) } });
    const architect = planView({ plan: "bot/p", usage: usage(1.5) });
    const maps = { "app/p": mapReport(1), "bot/p": mapReport(2), "other/p": mapReport(4) };
    const tree = factoryTree({ ...empty, waves: [merged], ended: [cancelled], plans: [architect], maps }, NOW);

    expect(tree.history).toHaveLength(1);
    const [planRow] = tree.history;
    expect(planRow).toMatchObject({ id: "history/plan:p", kind: "plan", name: "p", description: "app, bot", count: { done: 2, total: 3, of: "specifications" }, cost: 4.5, time: 60 * MINUTE, open: false, mark: "done" });
    expect(planRow!.map).toEqual({ pagesDelivered: 3, pagesCurrent: 3, pagesCited: 3, confirms: 3, replacements: 3, refusedWrites: 3 });
    expect(planRow!.rows.map((row) => row.kind)).toEqual(["architect", "wave", "wave"]);
  });

  test("the header's per-task numbers span the done tasks of the newest 10 ended plans", () => {
    // Plan k: one fold with one done task of k/2 minutes and $k, $k+1 all in; the plan lasts k minutes, ends k minutes after the first.
    const plan = (k: number) => {
      const runs = [agent({ id: `coder:t${k}`, type: "coder", task: `t${k}`, usage: usage(k) }), agent({ id: `reviewer:${k}`, type: "reviewer", usage: usage(1) })];
      const tasks = [{ key: "t", id: `t${k}`, role: "coder" as const, state: "done" as const, time: (k / 2) * MINUTE }];
      return waveFold({ id: waveId(k), plan: `app/p${k}`, createdAt: minutesBeforeNow(60), spent: { since: minutesBeforeNow(60 - k), ms: {} }, kept: { runs, tasks, began: minutesBeforeNow(60), ended: minutesBeforeNow(60 - k) } });
    };
    const ended = Array.from({ length: 12 }, (_, index) => plan(index + 1));
    const outside = agent({ id: "coder:outside", type: "coder", wave: null, active: true, status: "running", usage: usage(0.5) });
    // The newest 10 are plans 3..12: their mean k is 7.5.
    expect(factoryTree({ ...empty, ended, others: [outside] }, NOW).header).toEqual({ active: 1, cost: 90.5, costPerTask: 7.5, timePerTask: 3.75 * MINUTE, allInCostPerTask: 8.5, planTimePerTask: 7.5 * MINUTE, averagedPlans: 10 });
    expect(factoryTree(empty, NOW)).toEqual({ header: { active: 0, cost: null, costPerTask: null, timePerTask: null, allInCostPerTask: null, planTimePerTask: null, averagedPlans: 0 }, now: [], plans: [], history: [], unknown: [] });
  });

  test("a wave row names its repository and splits its title; in now it tells its step and plan", () => {
    const building = look(1, "p/a", { plan: "app/p", title: "feat(views)!: three groups" });
    const [nowRow] = factoryTree({ ...empty, waves: [{ ...building, agents: waveLook({ view: building.view }).agents }] }, NOW).now;
    expect(nowRow).toMatchObject({ name: "app", prefix: "feat(views)!", description: "three groups", facts: ["p"] });
    expect(nowRow!.step).toContain("1act");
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
    const [waveRow] = factoryTree({ waves: [waveLook({ view, agents })], plans: [], maps: {}, others: [], ended: [], unknown: [], brainstorm: null }, NOW).now;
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
    const [waveRow] = factoryTree({ waves: [{ ...base, agents }], plans: [], maps: {}, others: [], ended: [], unknown: [], brainstorm: null }, NOW).now;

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
    const [waveRow] = factoryTree({ waves: [waveLook({ view, began: minutesBeforeNow(5) })], plans: [], maps: {}, others: [], ended: [], unknown: [], brainstorm: null }, NOW).now;
    const facts = waveRow!.rows.filter((row) => row.kind === "task").map((row) => row.facts);
    expect(facts).toEqual([["stacked on record"], [], ["after actions"]]);
  });

  test("now and plans: what needs the supervisor first, then oldest first", () => {
    const waves = [look(1, "m/b"), look(2, "m/q", { stage: "queued" }, { began: null }), look(4, "m/a", { stage: "blocked", attention: true })];
    const tree = factoryTree({ ...empty, waves }, NOW);
    expect(tree.now.map((row) => row.id)).toEqual([`now/wave:${waveId(4)}`, `now/wave:${waveId(1)}`]);
    expect(tree.plans.map((row) => row.id)).toEqual([`plans/wave:${waveId(4)}`, `plans/wave:${waveId(1)}`, `plans/wave:${waveId(2)}`]);
    expect(treeRows(tree).filter((row) => row.kind !== "why" && row.type === null)).toEqual([]);
  });

});

test("agentTable lists every agent by started with a foot per type in order of first appearance", () => {
  const coder = (id: string, minutes: number, cost: number) => agent({ id: `coder:${id}`, type: "coder", started: minutesBeforeNow(minutes), usage: usage(cost), time: MINUTE });
  const first = { agents: [agent({ id: "orchestrator:1", type: "orchestrator", started: minutesBeforeNow(50) }), coder("a", 20, 1)] };
  const second = { agents: [coder("b", 40, 2)] };
  const plan = planView({ agents: [agent({ id: "architect:p", type: "architect", wave: null, started: minutesBeforeNow(55) })] });
  const others = [agent({ id: "coder:outside", type: "coder", wave: null, started: minutesBeforeNow(10), usage: usage(0.5), time: MINUTE }), agent({ id: "scout:outside", type: "scout", wave: null, started: minutesBeforeNow(5) })];

  const table = agentTable([first, second], [plan], others, []);
  expect(table.rows.map((row) => [row.id, row.wave === null])).toEqual([
    ["architect:p", true],
    ["orchestrator:1", false],
    ["coder:b", false],
    ["coder:a", false],
    ["coder:outside", true],
    ["scout:outside", true],
  ]);
  expect(table.foot).toEqual([
    { type: "architect", count: 1, cost: 1.5, time: MINUTE },
    { type: "orchestrator", count: 1, cost: 1.5, time: MINUTE },
    { type: "coder", count: 3, cost: 3.5, time: 3 * MINUTE },
    { type: "scout", count: 1, cost: 1.5, time: MINUTE },
  ]);
});

test("factoryTree shows a session's brainstorm as one closed first row of its record graph, a node under each parent", () => {
  const item = (id: string, fields: Record<string, unknown>) => ({ id, seq: 1, at: NOW, by: "user", ...fields });
  const log = (items: ReturnType<typeof item>[]) => ({ seq: items.length, items });
  const brainstorm: BrainstormLook = {
    repo: "/repo",
    store: "repo/brainstorm",
    logs: {
      idea: log([item("idea-1", { title: "one" }), item("idea-2", { title: "two" }), item("idea-3", { title: "three" })]),
      question: log([
        item("question-1", { title: "q1", from: ["idea-1"] }),
        item("question-2", { title: "q2", from: ["idea-1"] }),
        item("question-3", { title: "q3", from: [] }),
      ]),
      decision: log([
        item("decision-1", { title: "d1", from: ["question-2"] }),
        item("decision-2", { title: "d2", from: ["idea-2"] }),
        item("decision-3", { title: "d3", from: [] }),
      ]),
      plan: log([item("plan-1", { plan_name: "p1", approved: "yes" })]),
      point: log([]),
      feedback: log([]),
      specification: log([
        item("specification-1", { title: "s1", plan_name: "p1", from: ["idea-1", "idea-2"] }),
        item("specification-2", { title: "s2", plan_name: "p2", from: ["idea-1"] }),
      ]),
    },
  };
  const [brainstormRow] = factoryTree({ ...empty, brainstorm }, NOW).plans;
  expect(brainstormRow).toMatchObject({ id: "plans/brainstorm", kind: "brainstorm", open: false, description: "3 ideas · 3 questions (2 open) · 3 decisions · 1 plans · 2 specifications" });
  type Shape = [string, string, Shape[]];
  const shape = (row: TreeRow): Shape => [row.id, row.status, row.rows.map(shape)];
  const i1 = "plans/brainstorm/idea-1";
  const i2 = "plans/brainstorm/idea-2";
  expect(brainstormRow.rows.map(shape)).toEqual([
    [i1, "open", [
      [`${i1}/question-1`, "open", []],
      [`${i1}/question-2`, "answered", [[`${i1}/question-2/decision-1`, "decided", []]]],
      [`${i1}/specification-1`, "planned", []],
      [`${i1}/specification-2`, "planned", []],
    ]],
    [i2, "planned", [[`${i2}/decision-2`, "decided", []], [`${i2}/specification-1`, "planned", []]]],
    ["plans/brainstorm/idea-3", "decided", []],
    ["plans/brainstorm/question-3", "open", []],
    ["plans/brainstorm/decision-3", "decided", []],
    ["plans/brainstorm/plan-1", "planned", [["plans/brainstorm/plan-1/specification-1", "planned", []]]],
  ]);
  const rows = allRows([brainstormRow!]);
  const shownNames = new Set(rows.map((row) => row.name));
  const liveIds = Object.values(brainstorm.logs).flatMap((brainstormLog) => brainstormLog.items.map((brainstormItem) => brainstormItem.id));
  expect(liveIds.filter((id) => !shownNames.has(id))).toEqual([]);
  expect(rows.some((row) => (row.kind as string) === "brainstorm-group")).toBe(false);
  expect(treeRows(factoryTree(empty, NOW)).some((row) => row.kind === "brainstorm")).toBe(false);
});
