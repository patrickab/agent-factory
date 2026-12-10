/**
 * Prints one real `waves.list {origin}` full view as JSON on stdout (contract waves-list-answer, the published sample):
 * other repositories' tests (gigachad-bot's panel) run it to render a real answer and check their types against it.
 * - Never touches a real home: HOME, the factory home and the memory-store root point into a temp dir, set before any
 *   factory module is imported (some read the home at import), removed at the end; `agent-worktree` is taken off PATH
 *   so plan worktrees stay in the temp dir too, and no factory role variable of the caller leaks in
 * - Seeds through the factory's own write functions plus plain Pi-shaped session files; imports no test kit, they
 *   import `bun:test` and register hooks
 * - The fixture: a brainstorm session with an open plan (a building wave: orchestrator, coder), a landed plan (an
 *   ended wave with a done, reviewed task) and a task outside a wave, so every field a renderer reads is present
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const MINUTE_MS = 60_000;
const COSTS = { orchestrator: 0.31, buildingCoder: 0.23, endedCoder: 0.37, review: 0.11, outsideTask: 0.21 };

const temp = realpathSync(mkdtempSync(join(tmpdir(), "factory-waves-list-sample-")));
for (const name of Object.keys(process.env)) if (name.startsWith("FACTORY_")) delete process.env[name];
const pathWithoutAgentWorktree = (process.env.PATH ?? "").split(delimiter).filter((dir) => !Bun.which("agent-worktree", { PATH: dir }));
Object.assign(process.env, {
  HOME: temp,
  PI_CODING_AGENT_DIR: join(temp, "agent"),
  MEMORY_STORE_ROOT: join(temp, "stores"),
  PATH: pathWithoutAgentWorktree.join(delimiter),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "sample",
  GIT_COMMITTER_NAME: "sample",
  GIT_AUTHOR_EMAIL: "sample@example.com",
  GIT_COMMITTER_EMAIL: "sample@example.com",
});

try {
  const { markBrainstormSession, openBrainstorm } = await import("../src/brainstorm.ts");
  const { callAction } = await import("../src/core.ts");
  const { createPlanStore, planNameOf } = await import("../src/feature-plans.ts");
  const { orchestratorHome } = await import("../src/orchestrator.ts");
  const { appendPlanEvent } = await import("../src/plan-state.ts");
  const { writeTask } = await import("../src/tasks.ts");
  const { waveReviewsDir } = await import("../src/wave-poke.ts");
  const { recordWaveKept } = await import("../src/wave-views.ts");
  const { appendWaveEvent, createWave } = await import("../src/waves.ts");
  type State = import("../src/answers.ts").State;
  type TaskRecord = import("../src/tasks.ts").TaskRecord;

  const now = Date.now();
  const ago = (minutes: number) => new Date(now - minutes * MINUTE_MS).toISOString();
  const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: repo, stderr: "inherit" }).stdout.toString().trim();
  const writeJsonl = (path: string, entries: readonly object[]) => {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
  };

  // Pi's session entries: a model call, the factory's task and state entries, a review handed to a task.
  const usageOf = (cost: number) => ({ input: 10, output: 1, cacheRead: 5, cacheWrite: 0, cost });
  const modelCall = (timestamp: string, cost: number) => ({ type: "message", timestamp, message: { role: "assistant", content: [{ type: "text", text: "ok" }], usage: { ...usageOf(cost), cost: { total: cost } } } });
  const agents = { coder: { tier: "big", model: "sample/coder", thinking: null }, reviewer: { tier: "huge", model: "sample/reviewer", thinking: null } };
  const taskEntry = (timestamp: string) => ({ type: "custom", customType: "factory-task", timestamp, data: { mainBranch: "main", settings: { branch: "main", merge: "auto", maxRounds: 2, review: true }, agents } });
  const stateAt = (timestamp: string, state: State) => ({ type: "custom", customType: "factory-state", timestamp, data: { state, round: 1, reason: "" } });
  const handedReview = (timestamp: string, cost: number) => ({ type: "custom", customType: "factory-review", timestamp, data: { round: 1, status: "ok", approved: true, findings: [], model: null, sessionFile: null, wallMs: 1000, usage: usageOf(cost) } });

  const repo = join(temp, "repo");
  mkdirSync(repo);
  git("init", "--quiet", "-b", "main");
  writeFileSync(join(repo, "factory.yaml"), "gates: []\n");
  git("add", "-A");
  git("commit", "--quiet", "-m", "init");

  const origin = `session-sample-${crypto.randomUUID()}`;
  const landedPlan = (await createPlanStore(repo, "plan-landed", repo, undefined)).plan;
  const openPlan = (await createPlanStore(repo, "plan-open", repo, undefined)).plan;
  const brainstorm = await openBrainstorm(repo);
  for (const store of [landedPlan, openPlan]) {
    const record = await brainstorm.logs.plan.add({ plan_name: planNameOf(store), approved: "yes" }, "user");
    await brainstorm.logs.plan.edit(record.id, { factory_plans: [store] }, "factory", record.seq);
  }
  await markBrainstormSession(origin, repo);

  const declareWave = async (tag: string, plan: string, createdAt: string) => {
    const id = crypto.randomUUID();
    await createWave({ id, repo, tag, plan, goal: "GOAL", title: `feat: ${tag}`, branch: `main-${tag.replace("/", "-")}`, target: "main", base: git("rev-parse", "main"), origin, createdAt, overrides: {} });
    return id;
  };
  const taskRecord = (key: string, wave: string | null, plan: string | null, createdAt: string): TaskRecord => ({
    id: crypto.randomUUID(), repo, branch: `task-${key}`, title: `feat: ${key}`, sessionId: `session-${crypto.randomUUID()}`, sessionDir: join(temp, "sessions"), createdAt, tag: "sample/t", plan, wave, origin, start: "",
  });
  /** Writes the task's record and its Pi session of `entries`. */
  const addTask = async (record: TaskRecord, entries: readonly object[]) => {
    await writeTask(record);
    writeJsonl(join(record.sessionDir, `${record.createdAt.replaceAll(":", "-")}_${record.sessionId}.jsonl`), entries);
  };
  /** Adds one task of key `key` to the wave, its session holding `entries`; answers its id. */
  const addWaveTask = async (wave: string, plan: string, key: string, entries: readonly object[]) => {
    const record = taskRecord(key, wave, plan, (entries[0] as { timestamp: string }).timestamp);
    await appendWaveEvent(wave, { kind: "tasks", tasks: [{ key, title: record.title, request: `do ${key}`, after: [], id: record.id }] });
    await addTask(record, entries);
    await appendWaveEvent(wave, { kind: "task", key, taskId: record.id, sessionId: record.sessionId });
    return record.id;
  };
  const stage = (wave: string, at: string, to: "building" | "merged") => appendWaveEvent(wave, { at, kind: "stage", stage: to, reason: null });

  // The open plan's building wave: its orchestrator and a running coder.
  const building = await declareWave("sample/building", openPlan, ago(60));
  const orchestrator = orchestratorHome(building);
  const orchestratorPrompt = { type: "message", timestamp: ago(59), message: { role: "user", content: [{ type: "text", text: "A wave needs orchestrating" }] } };
  writeJsonl(join(orchestrator.dir, `0_${orchestrator.sessionId}.jsonl`), [orchestratorPrompt, modelCall(ago(58), COSTS.orchestrator)]);
  await stage(building, ago(57), "building");
  await addWaveTask(building, openPlan, "a", [taskEntry(ago(56)), stateAt(ago(56), "running"), modelCall(ago(55), COSTS.buildingCoder)]);

  // The landed plan's ended wave: a done task, reviewed, and the wave's kept record.
  const ended = await declareWave("sample/ended", landedPlan, ago(120));
  await stage(ended, ago(116), "building");
  const endedTask = await addWaveTask(ended, landedPlan, "t", [taskEntry(ago(114)), stateAt(ago(114), "running"), modelCall(ago(113), COSTS.endedCoder), stateAt(ago(100), "reviewing"), handedReview(ago(99), COSTS.review), stateAt(ago(98), "done")]);
  const reviewer = { tier: "small" as const, model: "sample/reviewer", thinking: null };
  await appendWaveEvent(ended, { kind: "task_review", round: 1, at: ago(99), sessionId: ended, agent: reviewer, verdict: "approved", status: "ok", findings: [], usage: usageOf(COSTS.review), wallMs: 1000, key: "t", taskId: endedTask, tree: "tree", base: "abc", change: "change", contracts: null });
  writeJsonl(join(waveReviewsDir(ended), `0_${ended}.jsonl`), [modelCall(ago(99), COSTS.review)]);
  await stage(ended, ago(90), "merged");
  await recordWaveKept(ended);
  await appendPlanEvent(landedPlan, { kind: "landed", target: "main", commit: git("rev-parse", "main") });

  // The session's task outside a wave.
  const outside = taskRecord("outside", null, null, ago(30));
  await addTask(outside, [taskEntry(ago(30)), stateAt(ago(30), "running"), modelCall(ago(29), COSTS.outsideTask)]);

  const answer = await callAction("waves.list", { origin });
  console.log(JSON.stringify(answer, null, 2));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
