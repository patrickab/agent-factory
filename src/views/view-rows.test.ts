/** The factory tree and the agents table (`view-rows.ts`) over the view fixtures. */
import { describe, expect, test } from "bun:test";
import type { AgentRow, BrainstormLook, FactoryTree, TreeRow, WaveView, WorkspaceView } from "../answers.ts";
import type { MapReport } from "../agents/map-use.ts";
import { agent, EMPTY_TABLE, NOW, PLAN, planView, wave, waveFold, waveLook, waveTask, workspace } from "./view-fixtures.ts";
import { agentTable, factoryTree, LISTED_WINDOW, type PlanIdentity, type TreeInput, type TreeWave } from "./view-rows.ts";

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

/** The identity of a store no plan record claims. */
const ownPlan = (store: string): PlanIdentity => ({ key: store, name: store.slice(store.indexOf("/") + 1) });
const PLAN_STORES = [PLAN, "app/p", "bot/p", ...Array.from({ length: 12 }, (_, index) => `app/p${index + 1}`)];
const OWN_PLANS = Object.fromEntries(PLAN_STORES.map((store) => [store, ownPlan(store)]));
const empty: TreeInput = { waves: [], ended: [], unknown: [], plans: [], maps: {}, planIdentities: OWN_PLANS, others: [], brainstorm: null, workspaces: [], window: LISTED_WINDOW, at: NOW };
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
    ["a blocked wave of a plan", { waves: [lookOf({ stage: "blocked", attention: true, plan: "app/p" })] }, `wave:${W}`, [`now/wave:${W}`, "plans/plan:app/p"]],
    ["a queued wave of a plan", { waves: [lookOf({ stage: "queued", plan: "app/p" })] }, `wave:${W}`, ["plans/plan:app/p"]],
    ["a merged fold of a plan", { ended: [waveFold({ id: W, plan: "app/p" })] }, `wave:${W}`, ["history/plan:app/p"]],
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

  test("plans group by the identity of their stores, whatever the stores' names", () => {
    const appWave = look(1, "p/a", { plan: "app/p" });
    const botWave = look(2, "p/b", { plan: "bot/p" });
    const planRows = (planIdentities: TreeInput["planIdentities"]) => factoryTree({ ...empty, waves: [appWave, botWave], planIdentities }, NOW).plans.map((row) => [row.id, row.name, row.rows.length]);
    const trace: PlanIdentity = { key: "brain/trace", name: "trace" };

    expect(planRows(OWN_PLANS)).toEqual([["plans/plan:app/p", "p", 1], ["plans/plan:bot/p", "p", 1]]);
    expect(planRows({ "app/p": trace, "bot/p": trace })).toEqual([["plans/plan:brain/trace", "trace", 2]]);
  });

  test("a plan row of two stores sums specifications, repositories, cost, duration and map numbers", () => {
    const merged = look(1, "p/a", { stage: "merged", plan: "app/p", specifications: ["s1", "s2"] }, { runs: [agent({ id: "coder:1rec", type: "coder", usage: usage(2) })], began: minutesBeforeNow(60), ended: minutesBeforeNow(30) });
    const cancelled = waveFold({ id: waveId(2), repo: "/home/me/git/bot", plan: "bot/p", stage: "cancelled", specifications: ["s2", "s3"], createdAt: minutesBeforeNow(70), spent: { since: minutesBeforeNow(10), ms: {} }, kept: { runs: [agent({ id: "reviewer:2", type: "reviewer", usage: usage(1) })], tasks: [], began: minutesBeforeNow(70), ended: minutesBeforeNow(10), table: EMPTY_TABLE } });
    const architect = planView({ plan: "bot/p", usage: usage(1.5) });
    const maps = { "app/p": mapReport(1), "bot/p": mapReport(2), "other/p": mapReport(4) };
    const brainstormPlan: PlanIdentity = { key: "brain/p", name: "p" };
    const planIdentities = { "app/p": brainstormPlan, "bot/p": brainstormPlan };
    const tree = factoryTree({ ...empty, waves: [merged], ended: [cancelled], plans: [architect], maps, planIdentities }, NOW);

    expect(tree.history).toHaveLength(1);
    const [planRow] = tree.history;
    expect(planRow).toMatchObject({ id: "history/plan:brain/p", kind: "plan", name: "p", description: "app, bot", count: { done: 2, total: 2, of: "specifications" }, cost: 4.5, time: 60 * MINUTE, open: false, mark: "done" });
    expect(planRow!.map).toEqual({ pagesDelivered: 3, pagesCurrent: 3, pagesCited: 3, confirms: 3, replacements: 3, refusedWrites: 3 });
    expect(planRow!.rows.map((row) => row.kind)).toEqual(["architect", "wave", "wave"]);
  });

  test("the header's per-task numbers span the done tasks of the newest 10 ended plans", () => {
    // Plan k: one fold with one done task of k/2 minutes and $k, $k+1 all in; the plan lasts k minutes, ends k minutes after the first.
    const plan = (k: number) => {
      const runs = [agent({ id: `coder:t${k}`, type: "coder", task: `t${k}`, usage: usage(k) }), agent({ id: `reviewer:${k}`, type: "reviewer", usage: usage(1) })];
      const tasks = [{ key: "t", id: `t${k}`, role: "coder" as const, state: "done" as const, time: (k / 2) * MINUTE }];
      return waveFold({ id: waveId(k), plan: `app/p${k}`, createdAt: minutesBeforeNow(60), spent: { since: minutesBeforeNow(60 - k), ms: {} }, kept: { runs, tasks, began: minutesBeforeNow(60), ended: minutesBeforeNow(60 - k), table: EMPTY_TABLE } });
    };
    const ended = Array.from({ length: 12 }, (_, index) => plan(index + 1));
    const outside = agent({ id: "coder:outside", type: "coder", wave: null, active: true, status: "running", usage: usage(0.5) });
    // The newest 10 are plans 3..12: their mean k is 7.5.
    const window = { kind: "plans" as const, n: 10 };
    expect(factoryTree({ ...empty, ended, others: [outside] }, NOW).header).toEqual({ active: 1, cost: 90.5, perTask: { window, plans: 10, tasks: 10, cost: 7.5, time: 3.75 * MINUTE, allInCost: 8.5, throughput: 7.5 * MINUTE } });
    const nothing = { window, plans: 0, tasks: 0, cost: null, time: null, allInCost: null, throughput: null };
    expect(factoryTree(empty, NOW)).toEqual({ header: { active: 0, cost: null, perTask: nothing }, now: [], plans: [], history: [], unknown: [] });
  });

  test("a wave row names its repository and splits its title; in now it tells its step and plan", () => {
    const building = look(1, "p/a", { plan: "app/p", title: "feat(views)!: three groups" });
    const planIdentities = { "app/p": { key: "brain/views", name: "views" } };
    const [nowRow] = factoryTree({ ...empty, waves: [{ ...building, agents: waveLook({ view: building.view }).agents }], planIdentities }, NOW).now;
    expect(nowRow).toMatchObject({ name: "app", prefix: "feat(views)!", description: "three groups", facts: ["views"] });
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
    const [waveRow] = factoryTree({ ...empty, waves: [waveLook({ view, agents })] }, NOW).now;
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
    const coder = { ...running, time: 7 * MINUTE, context: 99, agent: { tier: "small", model: "test/small", thinking: null }, status: "running", usage: { ...usage(0.75), output: 1234 } } satisfies AgentRow;
    const agents = [...base.agents.map((candidate) => (candidate.id === coder.id ? coder : candidate)), finishedScout];
    const [waveRow] = factoryTree({ ...empty, waves: [{ ...base, agents }] }, NOW).now;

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
    const [waveRow] = factoryTree({ ...empty, waves: [waveLook({ view, began: minutesBeforeNow(5) })] }, NOW).now;
    const facts = waveRow!.rows.filter((row) => row.kind === "task").map((row) => row.facts);
    expect(facts).toEqual([["stacked on record"], [], ["after actions"]]);
  });

  test("a cancelled task is listed under Finished but counted in no task figure", () => {
    const view = wave({ tasks: [waveTask("record", "done"), waveTask("dropped", "cancelled"), waveTask("actions", "running")] });
    const [waveRow] = factoryTree({ ...empty, waves: [waveLook({ view, began: minutesBeforeNow(5) })] }, NOW).now;
    const finished = waveRow!.rows.find((row) => row.kind === "finished")!;
    expect(finished).toMatchObject({ count: { done: 1, total: 1, of: "tasks" }, description: "1 tasks" });
    expect(finished.rows.map((row) => [row.name, row.mark])).toEqual([["record", "done"], ["dropped", "cancelled"]]);
  });

  test("a running agent's token column is the output of all its calls and its time runs on from the read to now", () => {
    const view = wave({ tasks: [waveTask("actions", "running"), waveTask("record", "done")] });
    const base = waveLook({ view, began: minutesBeforeNow(45) });
    const timed = (row: AgentRow) => ({ ...row, time: 7 * MINUTE, context: 99, usage: { ...usage(1), output: 680_000 } });
    const agents = base.agents.map((row) => (row.type === "coder" ? timed(row) : row));
    const input = { ...empty, waves: [{ ...base, agents }], at: minutesBeforeNow(5) };
    const rows = new Map(factoryTree(input, NOW).now[0]!.rows.flatMap((row) => [row, ...row.rows]).map((row) => [row.name, row]));
    expect(rows.get("actions")).toMatchObject({ context: 680_000, time: 12 * MINUTE });
    expect(rows.get("record")).toMatchObject({ context: 680_000, time: 7 * MINUTE });
    expect(agentTable(input, NOW).rows.find((row) => row.name === "actions")!.time).toBe(12 * MINUTE);
  });

  test("now and plans: what needs the supervisor first, then oldest first", () => {
    const waves = [look(1, "m/b"), look(2, "m/q", { stage: "queued" }, { began: null }), look(4, "m/a", { stage: "blocked", attention: true })];
    const tree = factoryTree({ ...empty, waves }, NOW);
    expect(tree.now.map((row) => row.id)).toEqual([`now/wave:${waveId(4)}`, `now/wave:${waveId(1)}`]);
    expect(tree.plans.map((row) => row.id)).toEqual([`plans/wave:${waveId(4)}`, `plans/wave:${waveId(1)}`, `plans/wave:${waveId(2)}`]);
    expect(treeRows(tree).filter((row) => row.kind !== "why" && row.type === null)).toEqual([]);
  });

  test("an open workspace is a row of now with its title, state, cost and branch; a conflict or refused landing needs attention", () => {
    const open = workspace({ id: "w-open", lastLand: null, title: "fix(login): the form" });
    const cases: [string, WorkspaceView, string][] = [
      ["open", open, "waiting"],
      ["landing", { ...open, state: "landing" }, "working"],
      ["reviewing", { ...open, state: "reviewing" }, "working"],
      ["in conflict", { ...open, state: "conflict", conflict: { files: ["src/login.ts"], target: "master" } }, "attention"],
      ["refused at its landing", { ...open, lastLand: { ok: false, reason: "gates", detail: "bun run types failed" } }, "attention"],
    ];
    for (const [name, each, mark] of cases) {
      const tree = factoryTree({ ...empty, workspaces: [each] }, NOW);
      expect(placesOf(tree, "workspace:w-open"), name).toEqual(["now/workspace:w-open"]);
      expect(tree.now[0], name).toMatchObject({ kind: "workspace", prefix: "fix(login)", description: "the form", status: each.state, mark, cost: each.cost, facts: [each.branch] });
    }
  });

  test("workspaces add their rows to now and leave the rest of the tree as it is", () => {
    const input: TreeInput = { ...empty, waves: [look(1, "m/b")], others: [outsideTask("t", "running")] };
    const withWorkspace = factoryTree({ ...input, workspaces: [workspace()] }, NOW);
    const withoutWorkspaceRows = { ...withWorkspace, now: withWorkspace.now.filter((row) => row.kind !== "workspace") };
    expect(withoutWorkspaceRows).toEqual(factoryTree(input, NOW));
  });

});

test("agentTable rows are the listed waves' agents and the plan and outside agents of the window; foot sums the rows, totals the session", () => {
  const coder = (id: string, minutes: number, cost: number) => agent({ id: `coder:${id}`, type: "coder", started: minutesBeforeNow(minutes), usage: usage(cost), time: MINUTE });
  const dayAgo = (minutes: number) => minutesBeforeNow(24 * 60 + minutes);
  const first = { ...look(1, "t/a"), agents: [agent({ id: "orchestrator:1", type: "orchestrator", started: minutesBeforeNow(50) }), coder("a", 20, 1)] };
  // A listed wave's agent counts whenever it started.
  const second = { ...look(2, "t/b"), agents: [coder("b", 25 * 60, 2)] };
  const architect = agent({ id: "architect:p", type: "architect", wave: null, started: minutesBeforeNow(55) });
  const oldScout = agent({ id: "scout:plan-old", type: "scout", wave: null, started: dayAgo(5), usage: usage(0.25) });
  const plan = planView({ agents: [architect, oldScout] });
  const outside = coder("outside", 10, 0.5);
  const oldButActive = agent({ id: "coder:old-active", type: "coder", wave: null, started: dayAgo(30), active: true, usage: usage(0.75) });
  const oldOutside = agent({ id: "coder:old", type: "coder", wave: null, started: dayAgo(1), usage: usage(4) });
  const keptReviewer = agent({ id: "reviewer:kept", type: "reviewer", usage: usage(3) });
  const ended = [waveFold({ id: waveId(3), kept: { runs: [keptReviewer], tasks: [], began: dayAgo(90), ended: dayAgo(60), table: EMPTY_TABLE } })];
  // The session's runs are the waves' `runs`, not their rows' agents: the listed waves hold none here.
  const input: TreeInput = { ...empty, waves: [first, second], plans: [plan], others: [outside, oldButActive, oldOutside], ended };

  const listed = agentTable(input, NOW);
  expect(listed.window).toEqual(LISTED_WINDOW);
  expect(listed.rows.map((row) => row.id)).toEqual(["coder:b", "coder:old-active", "architect:p", "orchestrator:1", "coder:a", "coder:outside"]);
  expect(listed.foot).toEqual([
    { type: "coder", count: 4, cost: 4.25, time: 4 * MINUTE },
    { type: "architect", count: 1, cost: 1.5, time: MINUTE },
    { type: "orchestrator", count: 1, cost: 1.5, time: MINUTE },
  ]);
  expect(listed.totals).toEqual([
    { type: "reviewer", count: 1, cost: 3, time: MINUTE },
    { type: "architect", count: 1, cost: 1.5, time: MINUTE },
    { type: "scout", count: 1, cost: 0.25, time: MINUTE },
    { type: "coder", count: 3, cost: 5.25, time: 3 * MINUTE },
  ]);
  expect(listed.totals.reduce((sum, entry) => sum + entry.cost!, 0)).toBe(factoryTree(input, NOW).header.cost!);

  const all = agentTable({ ...input, window: { kind: "all" } }, NOW);
  expect(all.rows.map((row) => row.id)).toEqual(["coder:b", "coder:old-active", "scout:plan-old", "coder:old", "architect:p", "orchestrator:1", "coder:a", "coder:outside"]);
  expect(all.totals).toEqual(listed.totals);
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
