/**
 * Fixture views for the tests of the agent view and the cards: one full view per action, as `callAction` answers it.
 * - `answerSamples` builds the published samples of `answers.ts` through the factory's own pure functions;
 *   `scripts/answer-samples.ts` writes them to `answer-samples.ts`, so a change here needs that script run again
 * - `regeneratedShapes` keeps `answer-shapes.json`, the samples' key paths, from losing a break unless its version was raised
 * - Every sample is deterministic (fixed ids and clock) and JSON-safe
 */
import type { Item } from "memory-store";
import type { TaskView } from "../task/task-views.ts";
import { ANSWER_VERSIONS, type WaveTable, type WaveTableRow, type AgentType, type Insights, type SessionFigures, type AgentRow, type ArchitectView, type BrainstormAnswer, type BrainstormLook, type PlanAnswer, type PlanSpecification, type PlanState, type PlanView, type WavesListAnswer, type WaveView, type WorkspacesListAnswer, type WorkspaceView } from "../answers.ts";
import type { EndedFold } from "../wave/wave-record.ts";
import type { ProofView } from "../wave/gates-prove.ts";
import { brainstormGraph, type GraphAgentInput, type GraphTaskInput } from "../plan/brainstorm-graph.ts";
import { planNameOf } from "../wave/wave-store.ts";
import { planStageFields, specificationState } from "./plan-answer.ts";
import { insightsOf, type InsightWave } from "../stats/insights.ts";
import type { ToolFailure } from "../stats/tool-failures.ts";
import type { LaunchFact, RunFacts } from "../base/run-facts.ts";
import { agentTable, factoryTree, LISTED_WINDOW, type TreeInput, type TreeWave } from "./view-rows.ts";

export const TASK_ID = "4ae7325b-1111-4222-8333-944445555666";
export const WAVE_ID = "3f2a91c0-aaaa-4bbb-8ccc-dddddddddddd";
export const SESSION = "0197c0de-5555-7666-8777-888899990000";
/** A kept wave's table without agents, for fixtures whose readers ignore it. */
export const EMPTY_TABLE: WaveTable = { wave: WAVE_ID, tag: "factory/w1", plan: "", at: "2025-01-02T10:30:00.000Z", rows: [], byRole: {}, flow: { coders: null, longestChain: null, idleMs: 0 }, estimated: "" };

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
    contextHandles: { coder: `coder:${TASK_ID}`, reviewer: null },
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
    settings: { branch: "master", maxRounds: 3 },
    agents: { coder: { tier: "big", model: "anthropic/opus", thinking: null } },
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
export const waveTask = (key: string, state: WaveTask["state"], after: string[] = [], id = `${key.padEnd(8, "0").slice(0, 8)}-1111-4222-8333-944445555666`): WaveTask => ({
  key,
  title: `the ${key}`,
  after,
  stackedOn: [],
  model: "big",
  role: "coder",
  taskId: state === "pending" ? null : id,
  sessionId: state === "pending" ? null : SESSION,
  state,
  interrupted: false,
  usage: state === "pending" ? null : { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 1 },
  context: null,
  time: state === "pending" ? 0 : 480_000,
  id,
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
      table: EMPTY_TABLE,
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
  { severity: "major", file: "src/wave/wave-runner.ts", line: 309, text: "A wave whose tasks can never start\nstays building forever." },
  { severity: "minor", file: "src/task/tasks.ts", line: null, text: "tasks.start can put a task onto a wave's branch." },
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
    sessionIds: [`session-${over.id}`],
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
const LISTED_INPUT: TreeInput = { waves: LISTED, plans: [planView()], maps: {}, planIdentities: { [PLAN]: { key: PLAN, name: PLAN_NAME } }, others: [], ended: [], unknown: [], brainstorm: null, workspaces: [], window: LISTED_WINDOW, at: NOW };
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
    specification: brainstormLog({ ...specification, plan_name: PLAN_NAME, repo: "", estimate: "two days" }),
    point: brainstormLog(),
    feedback: brainstormLog(),
  };
  return { repo, store: "app/brainstorm", logs };
}

/** The building wave's timeline: its done task merged, an agent's last fact a minute after it started, the cache split shown. */
function brainstormSample(look: BrainstormLook): BrainstormAnswer {
  const [building] = LISTED;
  const taskInput = ({ id, title, state }: WaveTask): GraphTaskInput => {
    if (state === "pending") return { id, title, state, span: null };
    const span = { start: "2025-01-02T10:01:00.000Z", end: state === "done" ? "2025-01-02T10:21:00.000Z" : null };
    return state === "done" ? { id, title, state, span, commit: { hash: "0ab12cd", title } } : { id, title, state, span };
  };
  const tasks = building.view.tasks.map(taskInput);
  const span = { start: building.view.createdAt, end: null };
  const waves = [{ id: building.view.id, tag: building.view.tag, title: building.view.title, planName: PLAN_NAME, stage: building.view.stage, specifications: [SPECIFICATION.id], span, tasks }];
  const lastFact = "2025-01-02T10:02:00.000Z";
  const waveAgents: GraphAgentInput[] = building.agents.map((run) => ({ run, lastFact, parentId: run.type === "coder" ? run.id.slice(run.id.indexOf(":") + 1) : building.view.id }));
  const cachedUsage = { input: 10, output: 10, cacheRead: 4000, cacheWrite: 1200, cost: 1.5 };
  const planAgents: GraphAgentInput[] = planView().agents.map((run) => ({ run: { ...run, usage: cachedUsage }, lastFact: "2025-01-02T09:55:00.000Z", planName: PLAN_NAME }));
  const graph = brainstormGraph({ logs: look.logs, plans: [{ planName: PLAN_NAME, status: "building" }], waves, tasks: [], agents: [...waveAgents, ...planAgents] });
  return { ...look, version: ANSWER_VERSIONS["brainstorm.get"], graph };
}

function wavesListSample(look: BrainstormLook): WavesListAnswer {
  // The tree holds no workspace row: the committed shapes of `tree.now[]` come from wave rows.
  const input: TreeInput = { ...LISTED_INPUT, brainstorm: look };
  return { version: ANSWER_VERSIONS["waves.list"], waves: LISTED.map((listed) => listed.view), orchestrators: [], plans: [...input.plans], tree: factoryTree(input, NOW), agents: agentTable(input, NOW), brainstorm: brainstormSample(look), workspaces: workspacesListSample().workspaces };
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
  return { version: ANSWER_VERSIONS["plans.get"], plan: PLAN, ...planStageFields(plan), specifications, waves, unknown: [] };
}

/** A table row with session figures; `rounds`: a coder's rounds after its first. */
function tableRow(role: AgentType, id: string, wallMs: number, output: number, cost: number, rounds?: number): WaveTableRow {
  const figures: SessionFigures = {
    output: { total: output, reasoning: output / 4, toolArguments: output / 4, text: output / 2 },
    input: { total: output * 10, cacheRead: output * 8, cacheWrite: output, uncached: output },
    tools: { read: { calls: 3, outTokens: 30, inTokens: 900 } },
    failedCalls: 1,
    probes: 2,
    turns: 4,
    peakContext: output * 5,
    waitingMs: 0,
  };
  const coder = rounds === undefined ? {} : { coder: { outputBeforeFirstChange: output / 2, linesChanged: 40, linesPerThousandOutput: 40_000 / output, rounds: Array.from({ length: rounds }, (_, index) => ({ round: index + 2, trigger: "review" as const })) } };
  return { role, name: id, id, tier: "big", model: "test/big", figures, wallMs, cost, ...coder };
}

/** A merged wave of `PLAN`: an orchestrator, a reviewer, a coder per task and five scouts, the last one far slower. */
function insightWave(id: string, tag: string, began: string, ended: string, keys: readonly string[], specifications: readonly string[]): InsightWave {
  const taskIds = keys.map((key) => `${key}0000-1111-4222-8333-944445555666`);
  const coders = taskIds.map((taskId, index) => tableRow("coder", `coder:${taskId}`, 600_000 * (index + 1), 20_000, 2.5, index));
  const scoutTimes = [60_000, 90_000, 120_000, 150_000, 900_000];
  const scouts = scoutTimes.map((time, index) => tableRow("scout", `scout:${id.slice(0, 8)}-${index}`, time, 1000, 0.1));
  const rows = [tableRow("orchestrator", `orchestrator:${id}`, 1_200_000, 8000, 1.2), tableRow("reviewer", `reviewer:${id}`, 300_000, 3000, 0.8), ...coders, ...scouts];
  // The scouts work for the first task; the orchestrator and reviewer for none.
  const runs = rows.map(({ id: agent, role, wallMs, cost }, index) => {
    const coderIndex = coders.findIndex((coder) => coder.id === agent);
    const task = coderIndex !== -1 ? taskIds[coderIndex] : role === "scout" ? taskIds[0] : null;
    return { id: agent, type: role, task, started: began, time: wallMs, usage: { input: index, output: index, cacheRead: 0, cacheWrite: 0, cost: cost ?? 0 } };
  });
  const tasks = keys.map((key, index) => ({ key, id: taskIds[index], state: "done" as const, time: 600_000 * (index + 1) }));
  const table: WaveTable = { ...EMPTY_TABLE, wave: id, tag, plan: PLAN, at: ended, rows, estimated: "Estimated: tool argument and result tokens are characters divided by 4." };
  return { id, tag, plan: PLAN, began, ended, table, runs, tasks, titles: Object.fromEntries(keys.map((key) => [key, `feat: ${key}`])), specifications };
}

const CODER_SESSION = "0197c0de-6666-7666-8777-888899990000";

function launchFact(at: string, agent: string, role: AgentType, session: string, chars: LaunchFact["chars"]): LaunchFact {
  return { at, agent, role, wave: WAVE_ID, plan: PLAN, model: "test/big", provider: "test", chars, session, tier: "big", thinking: "medium", release: null, parts: [], prices: null };
}

/**
 * Run facts of `factory/w1` only (`factory/w0` predates them), 10:00 to 10:30: the orchestrator works throughout, the
 * coder waits 1 min for a slot, works 10:05-10:25 under one rate-limit incident, its gate queues 1 min and runs 1 min,
 * the landing takes 2 min.
 */
function insightRunFacts(): RunFacts {
  const coder = "coder:record0000-1111-4222-8333-944445555666";
  const rateLimit = { at: "2025-01-02T10:10:00.000Z", agent: coder, role: "coder" as const, wave: WAVE_ID, plan: PLAN, model: "test/big", provider: "test", message: "429 Too Many Requests", latencyMs: null };
  return {
    coveredWaves: [WAVE_ID],
    launches: [
      launchFact("2025-01-02T10:00:00.000Z", `orchestrator:${WAVE_ID}`, "orchestrator", SESSION, { systemPrompt: 12_000, brief: 4000, map: 6000, contracts: 3000, other: 1000 }),
      launchFact("2025-01-02T10:05:00.000Z", coder, "coder", CODER_SESSION, { systemPrompt: 10_000, brief: 2000, map: 5000, contracts: 3000, other: 0 }),
    ],
    spans: [
      { wave: WAVE_ID, kind: "agent", agent: `orchestrator:${WAVE_ID}`, startedAt: "2025-01-02T10:00:00.000Z", endedAt: "2025-01-02T10:30:00.000Z" },
      { wave: WAVE_ID, kind: "slot_wait", agent: coder, startedAt: "2025-01-02T10:04:00.000Z", endedAt: "2025-01-02T10:05:00.000Z" },
      { wave: WAVE_ID, kind: "agent", agent: coder, startedAt: "2025-01-02T10:05:00.000Z", endedAt: "2025-01-02T10:25:00.000Z" },
      { wave: WAVE_ID, kind: "landing", agent: null, startedAt: "2025-01-02T10:27:00.000Z", endedAt: "2025-01-02T10:29:00.000Z" },
    ],
    gates: [
      {
        kind: "task", wave: WAVE_ID, plan: PLAN, task: "record",
        queuedAt: "2025-01-02T10:24:00.000Z", startedAt: "2025-01-02T10:25:00.000Z", endedAt: "2025-01-02T10:26:00.000Z",
        steps: [{ name: "bun run types", durationMs: 40_000, exit: 0 }, { name: "bun scripts/changed-tests.ts", durationMs: 20_000, exit: 0 }],
        passed: true, tests: { run: 12, failed: 0 }, flaky: [],
      },
    ],
    providerEvents: [{ ...rateLimit, kind: "stop_reason" }, { ...rateLimit, kind: "rate_limit" }],
    specInputs: [{ plan: PLAN, at: "2025-01-02T09:55:00.000Z", repo: { sourceFiles: 120, sourceChars: 480_000, map: { unexplored: 10, stale: 5, check: 3, current: 102 } }, specifications: [{ id: SPECIFICATION.id, requirements: 1, textChars: 900, estimate: "one wave" }] }],
    merges: [],
    waves: [{ at: "2025-01-02T10:00:00.000Z", wave: WAVE_ID, plan: PLAN, repo: "/home/me/git/app", base: "master", factoryYaml: null }],
    contextChanges: [],
  };
}

/** `insights` over all waves: two merged waves of `PLAN`, which landed; the first serves `SPECIFICATION` and has run facts. */
function insightsSample(): Insights {
  const waves = [
    insightWave(WAVE_ID, "factory/w1", "2025-01-02T10:00:00.000Z", "2025-01-02T10:30:00.000Z", ["record", "store"], [SPECIFICATION.id]),
    insightWave("77b0c2e1-0000-4000-8000-000000000000", "factory/w0", "2025-01-02T09:00:00.000Z", "2025-01-02T09:40:00.000Z", ["fold"], []),
  ];
  const failures: ToolFailure[] = [
    { at: "2025-01-02T10:12:00.000Z", role: "coder", agent: CODER_SESSION, tool: "edit", action: null, error: "oldText not found" },
    { at: "2025-01-02T10:13:00.000Z", role: "coder", agent: CODER_SESSION, tool: "bash", action: null, error: "(no output)\n\nCommand exited with code 1" },
  ];
  return insightsOf({ scope: "all", waves, landings: [{ plan: PLAN, landedAt: "2025-01-02T10:45:00.000Z" }], at: NOW, facts: insightRunFacts(), failures });
}

const WORKSPACE: WorkspaceView = {
  id: "5b1e0c7a-2222-4333-8444-955556666777",
  repo: "app",
  title: "Fix the login form",
  owner: "thread-42",
  branch: "workspace-5b1e0c7a",
  target: "master",
  path: "/home/me/.pi/agent/factory/pi-slots/app/2",
  state: "open",
  base: "9c4f1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b",
  behind: 2,
  conflict: null,
  lastLand: { ok: false, reason: "gates", detail: "bun run types: src/login.ts(12,3): error TS2322" },
  review: { state: "done", verdict: "changes", findings: ["src/login.ts:12 major: the password is logged"] },
  createdAt: "2025-01-02T09:00:00.000Z",
  lastActiveAt: "2025-01-02T10:20:00.000Z",
  releasesAt: "2025-01-09T10:20:00.000Z",
  cost: 0.42,
};

/** An open workspace refused at its gates, its fields apart from `over`. */
export function workspace(over: Partial<WorkspaceView> = {}): WorkspaceView {
  return { ...WORKSPACE, ...over };
}

/** `workspaces.get` of a workspace that landed and was released. */
const workspaceSample = (): WorkspaceView => ({
  ...WORKSPACE,
  path: null,
  state: "landed",
  behind: 0,
  lastLand: { ok: true, commit: "1d2e3f4a5b6c7d8e9f00112233445566778899aa" },
  review: null,
  releasesAt: null,
});

/** `workspaces.list`: one open workspace refused at its gates, one in conflict whose review runs. */
const workspacesListSample = (): WorkspacesListAnswer => ({
  version: ANSWER_VERSIONS["workspaces.get"],
  workspaces: [
    WORKSPACE,
    {
      ...WORKSPACE,
      id: "6c2f1d8b-3333-4444-8555-a66667777888",
      title: "Add the export button",
      owner: null,
      branch: "workspace-6c2f1d8b",
      path: "/home/me/.pi/agent/factory/pi-slots/app/3",
      state: "conflict",
      conflict: { files: ["src/export.ts"], target: "master" },
      lastLand: null,
      review: { state: "running" },
    },
  ],
});

type AnswerSamples = {
  "waves.list": WavesListAnswer;
  "brainstorm.get": BrainstormAnswer;
  "plans.get": PlanAnswer;
  insights: Insights;
  "workspaces.get": WorkspaceView;
  "workspaces.list": WorkspacesListAnswer;
};

/** One full answer of each published action, over one fixture brainstorm, plan, waves and workspaces. */
export function answerSamples(): AnswerSamples {
  const look = brainstormLook();
  return {
    "waves.list": wavesListSample(look),
    "brainstorm.get": brainstormSample(look),
    "plans.get": planSample(),
    insights: insightsSample(),
    "workspaces.get": workspaceSample(),
    "workspaces.list": workspacesListSample(),
  };
}

/** An answer's shape: its version and each key path (`waves[].tasks[].key`) to the JSON types seen there, sorted and joined by `|`. */
export type AnswerShape = { version: number; paths: Record<string, string> };
/** The shape file `answer-shapes.json`: one shape per action. */
export type AnswerShapes = Record<string, AnswerShape>;

const jsonType = (value: unknown): string => (value === null ? "null" : Array.isArray(value) ? "array" : typeof value);

const sortedByKey = <T>(record: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));

/** Every key path of a JSON answer to its types; the elements of an array merge into one shape under `[]`. */
export function answerPaths(answer: unknown): Record<string, string> {
  const typesByPath = new Map<string, Set<string>>();
  const visit = (value: unknown, path: string) => {
    if (path !== "") typesByPath.set(path, (typesByPath.get(path) ?? new Set()).add(jsonType(value)));
    if (Array.isArray(value)) for (const element of value) visit(element, `${path}[]`);
    else if (value !== null && typeof value === "object") for (const [key, child] of Object.entries(value)) visit(child, path === "" ? key : `${path}.${key}`);
  };
  visit(answer, "");
  return sortedByKey(Object.fromEntries([...typesByPath].map(([path, types]) => [path, [...types].sort().join("|")])));
}

/** The shape of each published sample, as JSON carries it; a `workspaces.get` view carries no version of its own. */
export function sampleShapes(samples: AnswerSamples): AnswerShapes {
  const published = JSON.parse(JSON.stringify(samples)) as AnswerSamples;
  const versionOf = (answer: AnswerSamples[keyof AnswerSamples]): number => ("version" in answer ? answer.version : ANSWER_VERSIONS["workspaces.get"]);
  return sortedByKey(Object.fromEntries(Object.entries(published).map(([action, answer]) => [action, { version: versionOf(answer), paths: answerPaths(answer) }])));
}

/**
 * The shape file after regenerating it from the samples' shapes (contract `answer-version`):
 * - Same version: the committed paths stay as they are, so a removed or retyped path keeps failing the check; new paths are added
 * - Raised version, or an action not committed yet: the samples' shape replaces the entry
 * - Lowered version: refused
 */
export function regeneratedShapes(committed: AnswerShapes, fresh: AnswerShapes): AnswerShapes {
  const regenerated = Object.entries(fresh).map(([action, shape]): [string, AnswerShape] => {
    const kept = committed[action];
    if (kept === undefined || shape.version > kept.version) return [action, shape];
    if (shape.version < kept.version) throw new Error(`${action}: version ${shape.version} is below the committed ${kept.version}; a version is only raised`);
    return [action, { version: kept.version, paths: sortedByKey({ ...shape.paths, ...kept.paths }) }];
  });
  return sortedByKey(Object.fromEntries(regenerated));
}
