/**
 * Plans: a plan's memory store with its central branch and worktree. Its one record is `run/plan.md` in the store
 * (repository, branch, worktree, target lines); nothing lives in the factory home. `waves.start` reads `planBranch`.
 */
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { card } from "./cards.ts";
import { loadTaskFiles } from "./config.ts";
import { nonEmpty, primaryOf, type CallContext, type Handler } from "./core-shared.ts";
import { findTask, TASK_HANDLERS, taskLook, type TimelineEntry } from "./core-tasks.ts";
import { lookWave, plannerView, waveReviewWorktree, waveTaskViews } from "./core-waves.ts";
import { waveFeedback } from "./feedback.ts";
import { feature, REPO, spec, WAVE_TASK_ITEM, type Handlers, type Schema } from "./feature.ts";
import { baseProof, failingProof, proofView } from "./gates-prove.ts";
import { git } from "./git.ts";
import { createWorktree, localBranchExists, targetOf } from "./launch.ts";
import { mergeTask, type MergeResult } from "./merge.ts";
import { withLock } from "./lock.ts";
import { runCommand } from "./run.ts";
import { factoryHome } from "./settings.ts";
import { apply, create, ls, memoryStoreOnPath, read } from "./store.ts";
import type { State } from "./state.ts";
import { cents, FactoryError, short } from "./util.ts";
import { listWaves, readWave, waveFinal, type WaveFile, type WaveStage } from "./waves.ts";
import { plannedStates, readExecutionPlan, type ExecutionPlan, type PlannedState, type PlannedTask } from "./execution-plan.ts";
import { goalMarkdown, readPlanFile, writePlanFile, type Goal, type PlanChange, type PlanFile } from "./plan-file.ts";
import { advancePlan, retextChangedWaves, type WaveRetext } from "./feature-planner.ts";
import { planPoints, pointRow, type Point } from "./feature-points.ts";

const PLAN_DOC = "run/plan.md";

export interface Plan {
  store: string;
  repo: string;
  branch: string;
  worktree: string;
  /** The repository's branch `plans.finish` lands on. */
  target: string;
}

/** The plan `run/plan.md` of `store` records; undefined when there is no such store or document. */
export async function readPlan(store: string): Promise<Plan | undefined> {
  if (!memoryStoreOnPath() || (await ls(store)) === null) return undefined;
  const [text] = await read(store, [PLAN_DOC]);
  const field = (name: string) => text?.match(new RegExp(`^${name}: (.+)$`, "m"))?.[1];
  const [repo, branch, worktree] = [field("repository"), field("branch"), field("worktree")];
  if (repo === undefined || branch === undefined || worktree === undefined) return undefined;
  // A plan started before run/plan.md recorded its target lands on the repository's branch.
  const target = field("target") ?? (await targetOf(repo, undefined, { config: false }));
  return { store, repo, branch, worktree, target };
}

/** The central branch `run/plan.md` of `store` names; undefined when there is no such store or document. */
export async function planBranch(store: string): Promise<string | undefined> {
  return (await readPlan(store))?.branch;
}

const startPlan: Handler = async (params, { cwd }) => {
  const name = nonEmpty(params.name);
  if (name === undefined) throw new FactoryError("invalid", "plans.start needs a name");
  if (name === "map") throw new FactoryError("invalid", "plans.start: the name map is the repository's map; choose another name");
  const repo = await primaryOf(params.repo as string, cwd);
  const store = `${basename(repo)}/${name}`;
  const branch = nonEmpty(params.branch) ?? name;
  if ((await ls(store)) !== null) throw new FactoryError("refused", `plans.start: the store ${store} exists already; choose another name`);
  if (await localBranchExists(repo, branch)) throw new FactoryError("refused", `plans.start: ${repo} has a branch ${branch} already; give another branch`);
  const target = await targetOf(repo, nonEmpty(params.target));
  const worktree = await createWorktree(runCommand, repo, branch, target);
  try {
    await create(store, ["run"]);
    await apply(store, [{ op: "write_doc", path: PLAN_DOC, text: `repository: ${repo}\nbranch: ${branch}\nworktree: ${worktree}\ntarget: ${target}\n` }]);
  } catch (error) {
    // Leave no branch behind: a retry would be refused because it exists.
    await runCommand(["git", "worktree", "remove", "--force", worktree], { cwd: repo });
    await runCommand(["git", "branch", "-D", branch], { cwd: repo });
    throw error;
  }
  return { store, repo, branch, worktree, target } satisfies Plan;
};

/**
 * Lands the central branch into the plan's target branch with the waves' landing (`mergeTask`): its tip proven green
 * first (`baseProof`), so the merge gates run only when the rebase moved it. Then removes the waves' review worktrees.
 */
const finishPlan: Handler = async (params, context) => {
  const store = nonEmpty(params.plan);
  const plan = store === undefined ? undefined : await readPlan(store);
  if (plan === undefined) throw new FactoryError("not_found", `plans.finish: ${store ?? "(none)"} is no plan store with ${PLAN_DOC}; give the store plans.start answered`);
  // Waves of one plan ending together each call plans.finish from their own runner: one landing at a time, across processes.
  const lock = join(factoryHome(), "locks", `plan-${plan.store.replaceAll("/", "-")}`);
  return withLock(lock, `plan ${plan.store} is being landed`, Infinity, () => landPlan(plan, context));
};

/** `alreadyLanded` when the target holds the central tip: an earlier caller landed it, nothing runs again. */
async function landPlan(plan: Plan, { env, origin }: CallContext) {
  const waves = (await listWaves(plan.repo)).filter((wave) => wave.declaration.plan === plan.store);
  const open = waves.filter((wave) => !waveFinal(wave.fold.stage)).map((wave) => wave.declaration.tag);
  if (open.length > 0) throw new FactoryError("refused", `plans.finish: the waves ${open.join(", ")} are not merged or cancelled; wait for them or cancel them`);

  const target = await targetOf(plan.repo, plan.target);
  const tip = await git(runCommand, plan.repo, ["rev-parse", `refs/heads/${plan.branch}`]);
  const isLanded = (await runCommand(["git", "merge-base", "--is-ancestor", tip, `refs/heads/${target}`], { cwd: plan.repo })).exitCode === 0;
  if (isLanded) return { store: plan.store, branch: plan.branch, target, commit: tip, stashConflicts: [], keptWorktrees: [], alreadyLanded: true };
  const proofId = await baseProof(plan.repo, plan.branch, tip, origin ?? null, env ?? process.env);
  // baseProof answers a passed proof of the tip or a running one; a failed one is never reused, so a new proof runs.
  if (proofId !== null && (await proofView(proofId)).state === "running") {
    const failed = (await failingProof(plan.repo, tip))?.failing;
    const running = `proof ${proofId.slice(0, 8)} of ${plan.branch} runs; call plans.finish again once it passed`;
    if (failed) throw new FactoryError("failed", `plans.finish: the last proof of ${plan.branch} failed at ${failed.step}: ${failed.tail} (full output ${failed.log}); ${running}`);
    throw new FactoryError("refused", `plans.finish: ${running}`);
  }

  const { config } = await loadTaskFiles(runCommand, plan.worktree, tip);
  const settings = { branch: target, merge: "auto" as const, maxRounds: 1, review: true, models: {} };
  const task = { title: `merge plan ${plan.store}`, request: "", settings, branch: plan.branch, mainBranch: target, baseSha: tip };
  const { result } = await mergeTask({ exec: runCommand, cleanup: runCommand, root: plan.worktree, round: 0, task, config, intent: () => undefined, asIs: true, gated: tip });
  if (result.kind !== "merged") throw new FactoryError("failed", `plans.finish: ${plan.branch} did not land on ${target}: ${landingFailure(result)}`);

  const keptWorktrees: string[] = [];
  for (const { declaration } of waves) {
    const path = waveReviewWorktree(declaration);
    if (!existsSync(path)) continue;
    const removal = await runCommand(["git", "worktree", "remove", path], { cwd: plan.repo });
    if (removal.exitCode !== 0) keptWorktrees.push(path);
  }
  return { store: plan.store, branch: plan.branch, target, commit: result.merge.commit, stashConflicts: result.merge.stashConflicts ?? [], keptWorktrees, alreadyLanded: false };
}

/** The plan of the store `params.plan` and its waves, oldest first; `not_found` when the store is no plan. */
async function planWaves(action: string, params: Record<string, unknown>): Promise<{ plan: Plan; waves: WaveFile[] }> {
  const store = nonEmpty(params.plan);
  const plan = store === undefined ? undefined : await readPlan(store);
  if (plan === undefined) throw new FactoryError("not_found", `${action}: ${store ?? "(none)"} is no plan store with ${PLAN_DOC}; give the store plans.start answered`);
  const waves = (await listWaves(plan.repo)).filter((wave) => wave.declaration.plan === plan.store);
  return { plan, waves };
}

/** `waves`: the tags of the plan's waves that name the goal, oldest first. `cost`: the sum of their cost. */
type GoalState = { cost: number; waves: string[] };
type WaveTaskState = { key: string; title: string; state: State | "pending"; commit: string | null; files: string[] };
type WaveState = { id: string; tag: string; title: string; stage: WaveStage; goals: string[]; cost: number; tasks: WaveTaskState[] };

/** The ids of `declared` that the plan file has: an id removed from the file since serves no goal. */
function servedGoals(declared: string[] | undefined, file: PlanFile | null): string[] {
  const known = new Set(file?.goals.map((goal) => goal.id));
  return (declared ?? []).filter((id) => known.has(id));
}

/** A wave counts whole in every goal it serves, so the goals' costs need not add up to the plan's total. */
function goalState(goal: Goal, waves: readonly { tag: string; cost: number; goals: string[] }[]): GoalState {
  const serving = waves.filter((wave) => wave.goals.includes(goal.id));
  return { cost: cents(serving.reduce((sum, wave) => sum + wave.cost, 0)), waves: serving.map((wave) => wave.tag) };
}

/** The plan file's goals with their state and every wave of the plan with its tasks, computed from the waves' logs. */
const getPlan: Handler = async (params) => {
  const { plan, waves } = await planWaves("plans.get", params);
  const file = await readPlanFile(plan.store);
  const states = await Promise.all(
    waves.map(async ({ declaration, fold }): Promise<WaveState> => {
      const { view } = await lookWave(declaration.id);
      const { views } = await waveTaskViews(fold);
      const declaredFiles = new Map(fold.tasks.map((task) => [task.key, task.files ?? []]));
      const tasks = view.tasks.map(({ key, title, state }) => ({ key, title, state, commit: views.get(key)?.merged ?? null, files: declaredFiles.get(key) ?? [] }));
      return { id: declaration.id, tag: declaration.tag, title: declaration.title, stage: view.stage, goals: servedGoals(declaration.goals, file), cost: view.usage?.cost ?? 0, tasks };
    }),
  );
  const goals = (file?.goals ?? []).map((goal) => ({ ...goal, ...goalState(goal, states) }));
  const executionPlan = await readExecutionPlan(plan.store);
  const execution = executionPlan === null ? null : { at: executionPlan.at, by: executionPlan.by, waves: await plannedStates(plan.store) };
  return { store: plan.store, at: file?.at ?? null, goals, waves: states, execution };
};

type PlanState = { store: string; at: string | null; goals: (Goal & GoalState)[]; waves: WaveState[]; execution: { at: string; by: ExecutionPlan["by"]; waves: PlannedState[] } | null };

function waveMarkdown(wave: WaveState): string[] {
  const taskLine = (task: WaveTaskState) => {
    const files = task.files.length > 0 ? ` (${task.files.join(", ")})` : "";
    return `  - ${task.key}: ${task.state}${task.commit === null ? "" : ` ${short(task.commit)}`}, ${task.title}${files}`;
  };
  return [`- ${wave.tag}: ${wave.stage}, $${wave.cost}`, ...wave.tasks.map(taskLine)];
}

/** The plan as one markdown document: per goal what was asked, then where it stands. */
function planMarkdown(state: PlanState): string {
  const section = (heading: string, lines: string[] | undefined) => (lines === undefined || lines.length === 0 ? [] : [`### ${heading}`, ...lines, ""]);
  const goalStateMarkdown = (goal: Goal & GoalState) => [
    goalMarkdown(goal),
    ...section("Written tasks", goal.tasks?.map((task) => `- ${task.key}: ${task.title}`)),
    "### State",
    `cost: $${goal.cost}`,
    ...state.waves.filter((wave) => goal.waves.includes(wave.tag)).flatMap(waveMarkdown),
    "",
  ];
  const unserved = state.waves.filter((wave) => wave.goals.length === 0);
  const unservedMarkdown = unserved.length === 0 ? [] : ["## Waves serving no goal", "", ...unserved.flatMap(waveMarkdown)];
  const executionMarkdown = state.execution === null ? [] : ["## Execution plan", "", ...state.execution.waves.flatMap(plannedMarkdown)];
  return [...state.goals.flatMap(goalStateMarkdown), ...unservedMarkdown, ...executionMarkdown].join("\n").trimEnd();
}

function plannedTaskLine(task: string | PlannedTask): string {
  if (typeof task === "string") return `  - ${task}: written task`;
  const files = task.files === undefined || task.files.length === 0 ? "" : ` (${task.files.join(", ")})`;
  return `  - ${task.key}: ${task.title}${files}`;
}

function plannedMarkdown(entry: PlannedState): string[] {
  const where = entry.wave === null ? entry.state : `${entry.state} (${entry.wave})`;
  const list = (items: string[]) => (items.length === 0 ? "none" : items.join(", "));
  return [
    `### ${entry.tag}: ${entry.title}`,
    `- state: ${where}`,
    `- goals: ${entry.goals.join(", ")}`,
    `- after: ${list(entry.after)}${entry.waits.length === 0 ? "" : `, waits for ${entry.waits.join(", ")}`}`,
    `- orchestrator: ${entry.orchestrated ? "yes" : "no, tasks only"}`,
    ...(entry.thinking === undefined ? [] : [`- thinking: ${entry.thinking}`]),
    entry.tasks.length === 0 ? "- tasks: none" : "- tasks:",
    ...entry.tasks.map(plannedTaskLine),
    `- reading: ${list(entry.reading)}`,
    "",
    entry.scope,
    "",
  ];
}

function goalRow(goal: { id: string; title: string } & GoalState, stages: Map<string, WaveStage> = new Map()) {
  const waves = goal.waves.map((tag) => (stages.has(tag) ? `${tag} (${stages.get(tag)})` : tag));
  return { label: goal.id, text: `${goal.title}: $${goal.cost}${waves.length > 0 ? `, ${waves.join(", ")}` : ""}` };
}

/** Read-only numbers of every wave and task of the plan, from what `waves.get` and `tasks.get` compute. */
const reportPlan: Handler = async (params) => {
  const { plan, waves } = await planWaves("plans.report", params);
  const file = await readPlanFile(plan.store);
  const reports = await Promise.all(
    waves.map(async ({ declaration }) => {
      const { view, orchestratorUsage } = await lookWave(declaration.id);
      const { fold } = await readWave(declaration.id);
      type Review = { round: number; verdict: string; findings: { file: string }[] };
      const cited = (review: Review, task: string | null) => ({ task, round: review.round, files: [...new Set(review.findings.map((finding) => finding.file))] });
      const rejectedTaskReviews = fold.taskReviews.filter((review) => review.verdict === "rejected").map((review) => cited(review, review.key));
      const rejectedWaveReviews = fold.reviews.filter((review) => review.verdict === "rejected").map((review) => cited(review, null));
      const rejections = [...rejectedTaskReviews, ...rejectedWaveReviews];
      const startedTasks = fold.tasks.flatMap((task) => (task.taskId === null ? [] : [task]));
      const tasks = await Promise.all(
        startedTasks.map(async ({ key, taskId }) => {
          const { view: task, usage, spent } = await taskLook(await findTask(taskId));
          const { entries } = (await TASK_HANDLERS["tasks.timeline"]({ id: taskId })) as { entries: TimelineEntry[] };
          const questions = entries.filter((entry) => entry.kind === "question").length;
          return { key, cost: usage?.cost ?? 0, rounds: task.round, timeMs: spent, questions, timeouts: task.timeouts?.length ?? 0, flaky: task.flaky };
        }),
      );
      const flaky = [...new Set([...view.gates.flatMap((gate) => gate.flaky ?? []), ...tasks.flatMap((task) => task.flaky)])];
      const feedback = (await waveFeedback(declaration.plan, declaration.id)).length;
      const orchestratorCost = orchestratorUsage?.cost ?? 0;
      return { tag: declaration.tag, goals: servedGoals(declaration.goals, file), stage: view.stage, cost: view.usage?.cost ?? 0, orchestratorCost, timeMs: view.time, rejections, timeouts: view.timeouts.length, flaky, feedback, tasks };
    }),
  );
  // Each wave's cost holds its own orchestrator session; `orchestrator` names their sum.
  const orchestrator = cents(reports.reduce((sum, wave) => sum + wave.orchestratorCost, 0));
  const waveReports = reports.map(({ orchestratorCost: _orchestratorCost, ...wave }) => wave);
  const points = await planPoints(plan.store);
  const open = points.filter((point) => point.state === "open");
  // The planner's turns and scouts belong to no wave: counted once beside them.
  const plannerCost = (await plannerView(plan.store))?.usage?.cost ?? 0;
  return {
    store: plan.store,
    cost: cents(waveReports.reduce((sum, wave) => sum + wave.cost, plannerCost)),
    orchestrator: { cost: orchestrator },
    planner: { cost: plannerCost },
    goals: (file?.goals ?? []).map((goal) => ({ id: goal.id, title: goal.title, ...goalState(goal, waveReports) })),
    waves: waveReports,
    points: { open, closed: points.length - open.length },
  };
};

/** Stores `goals` as the plan file's new version and answers what changed against the last one. */
const writePlan: Handler = async (params, { env, origin }) => {
  const store = nonEmpty(params.plan);
  const plan = store === undefined ? undefined : await readPlan(store);
  if (plan === undefined) throw new FactoryError("not_found", `plans.write: ${store ?? "(none)"} is no plan store with ${PLAN_DOC}; give the store plans.start answered`);
  const { file, changed, changes } = await writePlanFile(plan.store, params.goals);
  const waves = changed ? await retextChangedWaves(plan.store, changes, { env, origin }) : [];
  if (changed) await advancePlan(plan.store, { env, origin });
  return { store: plan.store, at: file.at, goals: file.goals.map((goal) => goal.id), changed, changes, waves };
};

const BULLETS: Schema = { type: "array", items: { type: "string", minLength: 1 } };
const { replaces: _replaces, ...WRITTEN_TASK_PROPERTIES } = WAVE_TASK_ITEM.properties as Record<string, Schema>;
const GOAL: Schema = {
  type: "object",
  required: ["id", "title", "requirements"],
  properties: {
    id: { type: "string", description: "A-Z a-z 0-9 . _ -, unique in the plan file" },
    title: { type: "string", minLength: 1 },
    today: { ...BULLETS, description: "What exists today and why the goal matters" },
    requirements: { ...BULLETS, description: "At least one" },
    constraints: BULLETS,
    tasks: { type: "array", items: { ...WAVE_TASK_ITEM, properties: WRITTEN_TASK_PROPERTIES }, description: "Tasks you wrote yourself, placed into a wave as they are; keys unique and after within the plan file" },
  },
};

function changeRow(change: PlanChange) {
  const goal = (change.new ?? change.old) as { title: string };
  const kind = change.old === null ? "added" : change.new === null ? "removed" : "changed";
  return { label: change.goal, text: `${kind}: ${goal.title}` };
}

function landingFailure(result: Exclude<MergeResult, { kind: "merged" }>): string {
  switch (result.kind) {
    case "conflict":
      return `the rebase conflicts on ${result.files.join(", ")}; resolve it in the central worktree`;
    case "gate_failed":
      return `the merge gate ${result.gate.argv.join(" ")} failed`;
    case "dirty":
      return "the central worktree holds uncommitted changes; commit or remove them";
    case "failed":
      return `${result.merge.error}`;
  }
}

export const PLANS = feature({
  name: "plans",
  actions: {
    "plans.start": spec(
      "Start a plan: the memory store <repository's dir name>/<name> (map, run), the central branch off the target branch and its worktree, recorded in the store's run/plan.md. waves.start with this plan targets the central branch. Refused when the store or the branch exists. Answers {store, repo, branch, worktree}",
      { repo: REPO, name: { type: "string", description: "The plan's name: the store's last segment and the default branch" }, branch: { type: "string", description: "The central branch. Default: name" }, target: { type: "string", description: "The repository's branch the plan branches off and lands on. Default: the branch of the repository's settings" } },
      ["repo", "name"],
      true,
      (_params, plan: Plan) =>
        card("action", "quiet", `started plan ${plan.store}`, {
          rows: [
            { label: "branch", text: plan.branch },
            { label: "worktree", text: plan.worktree },
          ],
        }),
    ),
    "plans.finish": spec(
      "Finish a plan once the owner approved its merge: refused while a wave of the plan is not merged or cancelled. Proves the central tip green (refused while the proof runs; a failed proof is answered with its gate and log and proven again), lands the central branch on the plan's target branch (rebase onto a moved target, autostash of a dirty checkout) and removes the review worktrees of the plan's waves; the store and the central worktree stay. Answers {store, branch, target, commit, stashConflicts, keptWorktrees, alreadyLanded}; alreadyLanded: the target held the tip, nothing ran",
      { plan: { type: "string", description: "The plan's store, as plans.start answered" } },
      ["plan"],
      true,
      (_params, finished: { store: string; branch: string; target: string; commit: string }) =>
        card("action", "quiet", `finished plan ${finished.store}`, {
          rows: [
            { label: "landed", text: `${finished.branch} on ${finished.target}` },
            { label: "commit", text: finished.commit },
          ],
        }),
    ),
    "plans.get": spec(
      "The plan by goal, read-only: the plan file's goals in order, each with what was written and its state (the tags of the waves naming it, oldest first, and their summed cost; a wave serving several goals counts whole in each), and every wave of the plan once with its stage, cost (its orchestrator's turns included), goals and tasks (key, title, state, commit of its last merge, declared files), and the execution plan: its entries in order with their state (planned or their wave's stage and id, the tags they wait for). Answers {store, at, goals, waves, execution: {at, by, waves} | null}; without a plan file at null and goals []",
      { plan: { type: "string", description: "The plan's store, as plans.start answered" } },
      ["plan"],
      false,
      (_params, state: PlanState) => {
        const stages = new Map(state.waves.map((wave) => [wave.tag, wave.stage]));
        const unserved = state.waves.filter((wave) => wave.goals.length === 0).map((wave) => ({ label: wave.tag, text: `${wave.stage}, $${wave.cost}, serves no goal` }));
        const planned = (state.execution?.waves ?? []).filter((entry) => entry.state === "planned").map((entry) => ({ label: entry.tag, text: `planned: ${entry.title}${entry.waits.length === 0 ? "" : `, waits for ${entry.waits.join(", ")}`}` }));
        return card("action", "quiet", `plan ${state.store}`, { rows: [...state.goals.map((goal) => goalRow(goal, stages)), ...unserved, ...planned], text: planMarkdown(state) });
      },
    ),
    "plans.report": spec(
      "Read-only numbers of a plan for the retro, by goal and per wave and task: per goal of the plan file its waves and their summed cost (a wave serving several goals counts whole in each, so the goals need not add up to the total); cost (the orchestrator's turns in the waves they served), rounds, time per stage, questions asked, rejections with the files their findings cite, timeouts, flaky test names, count of feedback entries; and the plan's open points with kind, place, wave and task. Answers {store, cost (the plan's total, every wave and the planner once), orchestrator {cost}, planner {cost} (its turns and its scouts), goals {id, title, cost, waves}[], waves (each with its goals), points {open, closed}}",
      { plan: { type: "string", description: "The plan's store, as plans.start answered" } },
      ["plan"],
      false,
      (
        _params,
        report: {
          store: string;
          cost: number;
          orchestrator: { cost: number };
          planner: { cost: number };
          goals: ({ id: string; title: string } & GoalState)[];
          waves: { tag: string; cost: number; goals: string[]; tasks: unknown[] }[];
          points: { open: Point[]; closed: number };
        },
      ) =>
        card("action", "quiet", `report of plan ${report.store}: $${report.cost}`, {
          rows: [
            { label: "orchestrator", text: `$${report.orchestrator.cost}` },
            { label: "planner", text: `$${report.planner.cost}` },
            ...report.goals.map((goal) => goalRow(goal)),
            ...report.waves.filter((wave) => wave.goals.length === 0).map((wave) => ({ label: wave.tag, text: `$${wave.cost}, ${wave.tasks.length} tasks` })),
            ...report.points.open.map(pointRow),
            ...(report.points.closed === 0 ? [] : [{ label: "closed points", text: String(report.points.closed) }]),
          ],
        }),
    ),
    "plans.write": spec(
      "Write the plan file: the whole list of the plan's goals in order (never a part), each with id, title, today, requirements, constraints and the tasks you wrote yourself. Every write is kept as a version; goals equal to the last version store nothing. Answers {store, at, goals (the ids in order), changed, changes: {goal, old, new}[], waves: {tag, updated, why?}[]}: per added, changed or removed goal the whole goal before and after (null: absent). A write that changed the file gives every started wave of the execution plan serving a changed goal its new goal text (an orchestrated one returns to its orchestrator) and answers each in waves, why when left as it is (reviewing, merging, none of its goals left); hand-declared waves keep their texts; then waves that can start are declared",
      { plan: { type: "string", description: "The plan's store, as plans.start answered" }, goals: { type: "array", items: GOAL, description: "The whole plan file, goals in order" } },
      ["plan", "goals"],
      true,
      (_params, written: { store: string; changed: boolean; changes: PlanChange[]; waves: WaveRetext[] }) =>
        card("action", "quiet", `wrote the plan file of ${written.store}`, {
          rows: [
            ...(written.changes.length > 0 ? written.changes.map(changeRow) : [{ label: "changes", text: written.changed ? "goals reordered" : "none" }]),
            ...written.waves.map((wave) => ({ label: wave.tag, text: wave.updated ? "goal text updated" : `left as it is: ${wave.why}` })),
          ],
        }),
    ),
  },
  get handlers(): Handlers {
    return { "plans.get": getPlan, "plans.write": writePlan, "plans.start": startPlan, "plans.finish": finishPlan, "plans.report": reportPlan };
  },
});
