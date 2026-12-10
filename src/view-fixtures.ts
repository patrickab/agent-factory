/**
 * Fixture views for the tests of the agent view and the cards: one full view per action, as `callAction` answers it.
 * - `answerSamples` builds the published samples of `answers.ts` through the factory's own pure functions;
 *   `scripts/answer-samples.ts` writes them to `answer-samples.ts`, so a change here needs that script run again
 * - Every sample is deterministic (fixed ids and clock) and JSON-safe
 */
import type { Item } from "memory-store";
import type { TaskView } from "./core.ts";
import type { AgentRow, ArchitectView, BrainstormAnswer, BrainstormLook, PlanAnswer, PlanSpecification, PlanState, PlanView, WavesListAnswer, WaveView } from "./answers.ts";
import type { EndedFold } from "./waves.ts";
import type { ProofView } from "./gates-prove.ts";
import { brainstormGraph, type GraphAgentInput } from "./brainstorm-graph.ts";
import { planNameOf, planStageFields, specificationState } from "./feature-plans.ts";
import { agentTable, factoryTree, LISTED_WINDOW, type TreeInput, type TreeWave } from "./view-rows.ts";

export const TASK_ID = "4ae7325b-1111-4222-8333-944445555666";
export const WAVE_ID = "3f2a91c0-aaaa-4bbb-8ccc-dddddddddddd";
export const SESSION = "0197c0de-5555-7666-8777-888899990000";

export function task(over: Partial<TaskView> = {}): TaskView {
  return {
    id: TASK_ID,
    role: "coder",
    repo: "/home/me/git/app",
    branch: "feat-x",
    title: "feat(waves): declare a wave",
    createdAt: "2025-01-02T10:07:16.000Z",
    tag: "factory/w1",
    plan: "agent-factory/waves",
    wave: null,
    contextHandles: { coder: `coder:${TASK_ID}`, reviewer: `reviewer:${TASK_ID}` },
    origin: null,
    sessionId: SESSION,
    sessionPath: `/home/me/.pi/agent/sessions/${SESSION}.jsonl`,
    state: "running",
    round: 1,
    reason: "start",
    at: "2025-01-02T10:09:00.000Z",
    question: null,
    running: true,
    interrupted: false,
    settings: { branch: "master", merge: "auto", maxRounds: 3, review: true },
    agents: { coder: { tier: "big", model: "anthropic/opus", thinking: null }, reviewer: { tier: "huge", model: "openai/gpt", thinking: null } },
    rounds: [],
    usage: { input: 1200, output: 300, cacheRead: 0, cacheWrite: 0, cost: 2.1 },
    lastMessage: null,
    context: null,
    failure: null,
    review: null,
    merged: null,
    minors: [],
    notes: [],
    flaky: [],
    silentSince: null,
    actions: ["tasks.cancel", "tasks.message"],
    ...over,
  };
}

type WaveTask = WaveView["tasks"][number];
export const waveTask = (key: string, state: WaveTask["state"], after: string[] = [], taskId: string | null = `${key.padEnd(8, "0").slice(0, 8)}-1111-4222-8333-944445555666`): WaveTask => ({
  key,
  title: `the ${key}`,
  after,
  stackedOn: [],
  model: "big",
  role: "coder",
  taskId: state === "pending" ? null : taskId,
  sessionId: state === "pending" ? null : SESSION,
  state,
  interrupted: false,
  usage: state === "pending" ? null : { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 1 },
  context: null,
  time: state === "pending" ? 0 : 480_000,
  id: taskId ?? `${key.padEnd(8, "0").slice(0, 8)}-1111-4222-8333-944445555666`,
  merged: null,
});

export function wave(over: Partial<WaveView> = {}): WaveView {
  return {
    id: WAVE_ID,
    repo: "/home/me/git/app",
    tag: "factory/w1",
    plan: null,
    title: "the wave mechanism",
    request: "Review the wave mechanism as a whole: SECRET-REQUEST",
    branch: "master-factory-w1",
    after: [],
    target: "master",
    origin: SESSION,
    createdAt: "2025-01-02T10:00:00.000Z",
    stage: "building",
    stages: ["building"],
    stackedOn: [],
    scouts: [],
    reason: null,
    detail: null,
    running: true,
    interrupted: false,
    stuck: false,
    attention: false,
    tasks: [waveTask("record", "done"), waveTask("actions", "running", ["record"]), waveTask("docs", "pending", ["actions"])],
    counts: { total: 3, done: 1 },
    reviews: [],
    gates: [],
    merge: null,
    points: null,
    minors: [],
    notes: [],
    updates: [],
    usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, cost: 18.4 },
    time: { coding: 2_460_000, gates: 360_000, review: 0, merge: 0, waiting: 0, total: 2_700_000 },
    timeouts: [],
    silentSince: null,
    actions: ["waves.add", "waves.cancel"],
    ...over,
  };
}

const FOLD_TASK_ID = `record00-1111-4222-8333-944445555666`;

/** An ended wave as its fold keeps it: merged at `spent.since`, with its kept record of one done task and its coder. */
export function waveFold(over: Partial<EndedFold> = {}): EndedFold {
  return {
    id: WAVE_ID,
    repo: "/home/me/git/app",
    tag: "factory/w1",
    plan: null,
    title: "feat(waves): the wave mechanism",
    branch: "master-factory-w1",
    target: "master",
    base: "0ab12cd",
    origin: SESSION,
    createdAt: "2025-01-02T10:00:00.000Z",
    overrides: {},
    after: [],
    started: true,
    stage: "merged",
    reason: null,
    detail: null,
    tasks: [],
    reviews: [],
    gates: [],
    merge: null,
    points: null,
    updates: [],
    conflicts: [],
    taskReviews: [],
    fixes: 0,
    orchestration: null,
    reviewBegan: true,
    gatedCommit: null,
    spent: { since: "2025-01-02T10:30:00.000Z", ms: {} },
    timeouts: [],
    kept: {
      runs: [{ id: `coder:${FOLD_TASK_ID}`, type: "coder", origin: SESSION, plan: null, wave: WAVE_ID, task: FOLD_TASK_ID, started: "2025-01-02T10:01:00.000Z", time: 1_800_000, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 1 }, firstTurn: null, active: false }],
      tasks: [{ key: "record", id: FOLD_TASK_ID, role: "coder", state: "done", time: 1_200_000 }],
      began: "2025-01-02T10:00:00.000Z",
      ended: "2025-01-02T10:30:00.000Z",
    },
    ...over,
  };
}

export const review = (verdict: "approved" | "rejected" | "failed", findings: WaveView["reviews"][number]["findings"] = []): WaveView["reviews"][number] => ({
  round: 2,
  at: "2025-01-02T11:00:00.000Z",
  sessionId: SESSION,
  agent: { tier: "big", model: "openai/gpt", thinking: null },
  verdict,
  status: verdict === "failed" ? "malformed" : "ok",
  findings,
  usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0.9 },
  wallMs: 360_000,
});

export const FINDINGS: WaveView["reviews"][number]["findings"] = [
  { severity: "major", file: "src/wave-runner.ts", line: 309, text: "A wave whose tasks can never start\nstays building forever." },
  { severity: "minor", file: "src/tasks.ts", line: null, text: "tasks.start can put a task onto a wave's branch." },
];

const PROOF_ID = "9c1d2e3f-aaaa-4bbb-8ccc-dddddddddddd";

export function proof(over: Partial<ProofView> = {}): ProofView {
  return {
    id: PROOF_ID,
    repo: "/home/me/git/app",
    branch: "master",
    commit: "0ab12cd0ab12cd0ab12cd0ab12cd0ab12cd0ab12",
    origin: SESSION,
    createdAt: "2025-01-02T10:00:00.000Z",
    state: "failing",
    steps: [
      { command: "bun run types", passed: true, wallMs: 4000, flaky: [] },
      { command: "bun test", passed: false, wallMs: 60_000, flaky: [] },
    ],
    flaky: [],
    failing: { step: "bun test", tail: "(fail) the wave merges\n1 fail", log: "/home/me/.pi/agent/factory/proofs/x.failing.log" },
    endedAt: "2025-01-02T10:01:00.000Z",
    running: false,
    interrupted: false,
    ...over,
  };
}

export const SCOUT = {
  id: "5c0a1234-0000-4000-8000-000000000001",
  caller: { kind: "task", id: TASK_ID },
  repo: "/home/u/repo",
  concern: "how a.txt is made",
  questions: [],
  mapStore: "repo",
  plan: "repo/plan",
  writes: ["src"],
  commit: "abc123",
  agent: { tier: "small", model: "a/b", thinking: null },
  createdAt: "2026-01-01T00:00:00.000Z",
  state: "done",
  error: null,
  running: false,
  interrupted: false,
  usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0.25 },
  report: "MISSING\n1. nothing\n\nDECISIONS\n- none\n\nKEY FACTS\n- a.txt:1 holds a\n\nMEMORY\n- map/a/b",
  reportPath: "/home/u/.pi/agent/factory/scouts/x/report.md",
  written: ["src"],
  contextHandle: "scout:5c0a1234-0000-4000-8000-000000000001",
};

export const PLAN = "agent-factory/waves";
export const NOW = "2025-01-02T11:00:00.000Z";

export function agent(over: Partial<AgentRow> & Pick<AgentRow, "id" | "type">): AgentRow {
  return {
    origin: SESSION,
    plan: null,
    wave: WAVE_ID,
    task: null,
    started: "2025-01-02T10:01:00.000Z",
    time: 60_000,
    agent: { tier: "big", model: "test/big", thinking: null },
    tag: "factory/w1",
    usage: { input: 100, output: 2000, cacheRead: 300, cacheWrite: 0, cost: 1.5 },
    context: 4000,
    cacheHit: 0.75,
    firstTurn: null,
    status: "idle",
    active: false,
    name: over.type,
    description: "idle",
    ...over,
  };
}

/** A wave's look as the tree reads it: the default wave with an agent of each type (orchestrator, reviewer, a coder per started task, a scout). */
export function waveLook(over: Partial<TreeWave> = {}): TreeWave {
  const view = over.view ?? wave();
  const coders = view.tasks.filter((row) => row.state !== "pending").map((row) => agent({ id: `coder:${row.id}`, type: "coder", wave: view.id, task: row.id, tag: view.tag, status: row.state, active: row.state === "running", name: row.key, description: row.title }));
  const place = { wave: view.id, tag: view.tag };
  const agents = over.agents ?? [
    agent({ id: `orchestrator:${view.id}`, type: "orchestrator", ...place, started: view.createdAt, status: "orchestrating", active: true, description: "orchestrating" }),
    agent({ id: `reviewer:${view.id}`, type: "reviewer", ...place }),
    ...coders,
    agent({ id: "scout:5c0a1234-0000-4000-8000-000000000001", type: "scout", ...place, status: "running", active: true, description: "how a.txt is made" }),
  ];
  return {
    view,
    agents,
    runs: agents,
    unknown: [],
    began: view.createdAt,
    ended: null,
    ...over,
  };
}

/** A plan whose architect's one turn ended done; `usage` holds the architect's cost. */
export function planView(over: Partial<PlanView> = {}): PlanView {
  const at = "2025-01-02T09:50:00.000Z";
  const usage = { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, cost: 1.5 };
  const architect: ArchitectView = { agent: { tier: "big", model: "test/big", thinking: null }, usage, context: 9000, firstTurn: null, time: 300_000, turns: [{ id: "turn-1", at, origin: SESSION, state: "done", error: null, specifications: [] }] };
  return {
    plan: PLAN,
    architect,
    usage,
    agents: [agent({ id: `architect:${PLAN}`, type: "architect", origin: null, plan: PLAN, wave: null, tag: null, started: at, time: 300_000, status: "done", description: "done", usage })],
    ...over,
  };
}

const LISTED = [waveLook({ view: wave({ plan: PLAN }) }), waveLook({ view: wave({ id: "77b0c2e1-0000-4000-8000-000000000000", tag: "factory/w0", stage: "merged" }), agents: [], ended: "2025-01-02T10:30:00.000Z" })];

const PLAN_NAME = planNameOf(PLAN);
const LISTED_INPUT: TreeInput = { waves: LISTED, plans: [planView()], maps: {}, planIdentities: { [PLAN]: { key: PLAN, name: PLAN_NAME } }, others: [], ended: [], unknown: [], brainstorm: null, window: LISTED_WINDOW };
const SPECIFICATION: PlanSpecification = {
  id: "specification-1",
  title: "feat(waves): declare a wave",
  repo: "/home/me/git/app",
  today: ["Every task merges on its own."],
  requirements: ["A wave's tasks merge once, reviewed together."],
  constraints: ["No second way onto a branch."],
  from: ["decision-1"],
};

const brainstormLog = (...fields: ({ id: string } & Record<string, unknown>)[]) => ({
  seq: fields.length,
  items: fields.map((field, index) => ({ seq: index + 1, at: "2025-01-02T09:00:00.000Z", by: "user", priority: 0, from: [], ...field }) as Item),
});

/** A brainstorm whose idea leads by a question and its decision to the approved plan of `PLAN` and its one specification. */
function brainstormLook(): BrainstormLook {
  const { repo, ...specification } = SPECIFICATION;
  const logs = {
    idea: brainstormLog({ id: "idea-1", title: "waves", text: "Tasks that belong together merge together.", parked: "no" }),
    question: brainstormLog({ id: "question-1", title: "Who merges a wave?", text: "Each task, or the wave once?", from: ["idea-1"] }),
    decision: brainstormLog({ id: "decision-1", title: "The wave merges once", text: "One review and one merge per wave.", from: ["question-1"] }),
    plan: brainstormLog({ id: "plan-1", plan_name: PLAN_NAME, approved: "yes", architect: "no", factory_plans: [PLAN], from: ["decision-1"] }),
    specification: brainstormLog({ ...specification, plan_name: PLAN_NAME, repo: "" }),
    point: brainstormLog(),
    feedback: brainstormLog(),
  };
  return { repo, store: "app/brainstorm", logs };
}

function brainstormSample(look: BrainstormLook): BrainstormAnswer {
  const [building] = LISTED;
  const tasks = building.view.tasks.map(({ id, title, state }) => ({ id, title, state }));
  const waves = [{ id: building.view.id, tag: building.view.tag, title: building.view.title, planName: PLAN_NAME, stage: building.view.stage, specifications: [SPECIFICATION.id], tasks }];
  const waveAgents: GraphAgentInput[] = building.agents.map((run) => ({ run, parentId: run.type === "coder" ? run.id.slice(run.id.indexOf(":") + 1) : building.view.id }));
  const planAgents: GraphAgentInput[] = planView().agents.map((run) => ({ run, planName: PLAN_NAME }));
  const graph = brainstormGraph({ logs: look.logs, plans: [{ planName: PLAN_NAME, status: "building" }], waves, tasks: [], agents: [...waveAgents, ...planAgents] });
  return { ...look, graph };
}

function wavesListSample(look: BrainstormLook): WavesListAnswer {
  const input: TreeInput = { ...LISTED_INPUT, brainstorm: look };
  return { waves: LISTED.map((listed) => listed.view), orchestrators: [], plans: [...input.plans], tree: factoryTree(input, NOW), agents: agentTable(input, NOW), brainstorm: brainstormSample(look) };
}

function planSample(): PlanAnswer {
  const plan: PlanState = { plan: PLAN, planName: PLAN_NAME, repo: "/home/me/git/app", branch: "master-waves", worktree: "/home/me/.pi/agent/factory/plans/waves", target: "master", brainstormRepo: "/home/me/git/app", origin: SESSION, stage: "open", landed: null, landingFailure: null, minorsWaves: [] };
  const waves = LISTED.map(({ view }, index) => ({
    id: view.id,
    tag: view.tag,
    title: view.title,
    stage: view.stage,
    specifications: index === 0 ? [SPECIFICATION.id] : [],
    cost: view.usage?.cost ?? null,
    tasks: view.tasks.map(({ key, title, state, merged }) => ({ key, title, state, commit: merged, files: [`src/${key}.ts`] })),
  }));
  const specifications = [{ ...SPECIFICATION, ...specificationState(SPECIFICATION, waves) }];
  return { plan: PLAN, ...planStageFields(plan), specifications, waves, unknown: [] };
}

type AnswerSamples = { "waves.list": WavesListAnswer; "brainstorm.get": BrainstormAnswer; "plans.get": PlanAnswer };

/** One full answer of `waves.list`, `brainstorm.get` and `plans.get` each, over one fixture brainstorm, plan and waves. */
export function answerSamples(): AnswerSamples {
  const look = brainstormLook();
  return { "waves.list": wavesListSample(look), "brainstorm.get": brainstormSample(look), "plans.get": planSample() };
}

export const FIXTURES: Record<string, { params: unknown; result: unknown }> = {
  "models.get": { params: {}, result: { models: ["anthropic/opus", "openai/gpt"] } },
  "models.set": { params: { models: ["anthropic/opus"] }, result: { models: ["anthropic/opus"] } },
  "repos.list": { params: {}, result: { repos: ["/home/me/git/app", "/home/me/git/bot"] } },
  "repos.add": { params: { repo: "/home/me/git/app" }, result: { repo: "/home/me/git/app", repos: ["/home/me/git/app"] } },
  "branches.list": { params: { repo: "." }, result: { branches: [{ name: "master" }, { name: "waves" }] } },
  "settings.get": {
    params: { repo: "." },
    result: {
      stored: { merge: "review", models: { big: "anthropic/opus" } },
      resolved: {
        branch: "master",
        merge: "review",
        maxRounds: 3,
        review: true,
        models: { small: "anthropic/sonnet", big: "anthropic/opus", reviewer: "openai/gpt" },
        preview: false,
      },
      defaults: {
        branch: "master",
        merge: "auto",
        maxRounds: 3,
        review: true,
        models: { small: "anthropic/sonnet", big: "openai/gpt", reviewer: "openai/gpt" },
        preview: false,
      },
    },
  },
  "settings.set": {
    params: { repo: ".", settings: { merge: "review" } },
    result: { stored: { merge: "review" }, resolved: { merge: "review", maxRounds: 3 }, defaults: {} },
  },
  "config.get": { params: { repo: "." }, result: { exists: true, text: "gates:\n  - [bun, run, types]\n", draft: null, source: [] } },
  "config.write": { params: { repo: ".", text: "gates: []" }, result: { path: "/home/me/git/app/factory.yaml" } },
  "tasks.list": { params: {}, result: { tasks: [task(), task({ id: "7cf4e91e-0000-4000-8000-000000000000", state: "done", reason: "merged" })] } },
  "tasks.get": { params: { id: "4ae7" }, result: task() },
  "contexts.get": {
    params: { agent: `coder:${TASK_ID}` },
    result: {
      agent: `coder:${TASK_ID}`,
      contexts: [{ role: "coder", at: "2025-01-02T10:07:16.000Z", cacheShare: 0.5, parts: [{ name: "CODER_RULES", source: "src/prompts.ts", stable: true, chars: 8, tokens: 2, text: "# Coder\n" }] }],
    },
  },
  "tasks.diff": {
    params: { id: "4ae7" },
    result: { base: "0ab12cd", diff: "diff --git a/src/x.ts b/src/x.ts\n+secret patch", files: [{ path: "src/x.ts", added: 10, removed: 2 }, { path: "src/x.test.ts", added: 30, removed: 0 }] },
  },
  "tasks.start": { params: { repo: ".", title: "t", request: "SECRET-REQUEST" }, result: task({ round: 0 }) },
  "tasks.wait": { params: { tag: "factory" }, result: { tasks: [task({ state: "done", reason: "merged", running: false })], waves: [wave({ stage: "merged", running: false })], attention: [], timedOut: false } },
  "tasks.approve": { params: { id: "4ae7" }, result: task({ state: "merging" }) },
  "tasks.retry": { params: { id: "4ae7" }, result: task({ round: 3 }) },
  "tasks.cancel": { params: { id: "4ae7" }, result: task({ state: "cancelled", running: false, reason: "cancelled" }) },
  "tasks.remove": { params: { id: "4ae7" }, result: { removed: TASK_ID, dropped: "1 unmerged commit" } },
  "tasks.message": { params: { id: "4ae7", text: "SECRET-REQUEST" }, result: task() },
  "waves.start": { params: { repo: ".", tag: "factory/w1", title: "t", request: "SECRET-REQUEST", tasks: [] }, result: { wave: wave() } },
  "waves.add": { params: { id: "3f2a", tasks: [{ key: "fix", title: "fix", request: "SECRET-REQUEST" }] }, result: { wave: wave({ tasks: [...wave().tasks, waveTask("fix", "running")] }) } },
  "waves.get": { params: { id: "3f2a" }, result: { wave: wave() } },
  "waves.list": { params: {}, result: answerSamples()["waves.list"] },
  "waves.retry": { params: { id: "3f2a" }, result: { wave: wave({ stage: "reviewing" }) } },
  "waves.cancel": { params: { id: "3f2a" }, result: { wave: wave({ stage: "cancelled", running: false }) } },
  "waves.remove": { params: { id: "3f2a" }, result: { removed: WAVE_ID } },
  "scouts.start": { params: { concern: "how a.txt is made", writes: ["src"], wait: true }, result: { scout: SCOUT, timedOut: false } },
  "scouts.get": { params: { id: "5c0a" }, result: { scout: { ...SCOUT, state: "running", report: null, reportPath: null, written: ["src"] } } },
  "gates.prove": { params: { repo: "." }, result: { proof: proof({ state: "running", running: true, failing: null, steps: [], flaky: [], endedAt: null }) } },
  "contracts.apply": {
    params: { plan: "team/plan", name: "api", op: { op: "update", path: "answer", text: "t" } },
    result: {
      plan: "team/plan",
      name: "api",
      changed: ["run/contract/api/answer"],
      notified: [{ wave: WAVE_ID, tag: "factory/w1", key: "record", task: "4ae7325b-1111-4000-8000-000000000000" }],
      kept: [],
      done: [{ wave: WAVE_ID, tag: "factory/w1", key: "docs", task: "4ae7325b-2222-4000-8000-000000000000" }],
    },
  },
  "tasks.update": { params: { id: "4ae7325b", request: "SECRET-REQUEST" }, result: { wave: wave(), key: "docs", changed: true } },
  "waves.update": { params: { id: WAVE_ID, request: "SECRET-REQUEST" }, result: { wave: wave(), changed: true } },
  "decisions.list": {
    params: {},
    result: {
      decisions: [
        { at: "2025-01-02T10:10:00.000Z", key: "call-1", answers: `task:${TASK_ID}:waiting_answer:1@2025-01-02T10:09:00.000Z`, card: { v: 1, kind: "decision", tone: "quiet", title: "sent to task 4ae7325b" } },
        { at: "2025-01-02T10:11:00.000Z", card: { v: 1, kind: "decision", tone: "quiet", title: "updated wave factory/w1" } },
      ],
    },
  },
};
