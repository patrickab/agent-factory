/**
 * Plans: a plan's memory store with its central branch and worktree. Its one record is `run/plan.md` in the store
 * (repository, branch, worktree, target lines); nothing lives in the factory home. `waves.start` reads `planBranch`.
 */
import { basename, join } from "node:path";
import { card, notice } from "./cards.ts";
import { loadTaskFiles } from "./config.ts";
import { nonEmpty, primaryOf, type CallContext, type Handler } from "./core-shared.ts";
import { waveTaskViews } from "./core-waves.ts";
import { lookWave } from "./wave-views.ts";
import { feature, REPO, spec, WAVE_TASK_ITEM, type Handlers, type Schema } from "./feature.ts";
import { baseProof, failingProof, proofView } from "./gates-prove.ts";
import { commitDecisionsFile } from "./decisions-file.ts";
import { checkedOutBranch, git } from "./git.ts";
import { createWorktree, localBranchExists, requireTarget } from "./launch.ts";
import { startLandHook, type LandHookEnd } from "./land-hook.ts";
import { mergeTask, type MergeResult } from "./merge.ts";
import type { Notice } from "./notify.ts";
import { withLock } from "./lock.ts";
import { runCommand } from "./run.ts";
import { factoryHome } from "./settings.ts";
import { apply, create, ls, read } from "./store.ts";
import type { State } from "./state.ts";
import { cents, errorText, FactoryError, short } from "./util.ts";
import { listWaves, waveFinal, type WaveFile, type WaveStage } from "./waves.ts";
import { plannedStates, readExecutionPlan, type ExecutionPlan, type PlannedState, type PlannedTask } from "./execution-plan.ts";
import { changesMarkdown, flushPlanFile, goalMarkdown, pendingChanges, readPlanFile, writePlanFile, type Goal, type PlanChange, type PlanFile } from "./plan-file.ts";
import { advancePlan } from "./feature-planner.ts";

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
  if ((await ls(store)) === null) return undefined;
  const [text] = await read(store, [PLAN_DOC]);
  const field = (name: string) => text?.match(new RegExp(`^${name}: (.+)$`, "m"))?.[1];
  const [repo, branch, worktree, target] = [field("repository"), field("branch"), field("worktree"), field("target")];
  if (repo === undefined || branch === undefined || worktree === undefined || target === undefined) return undefined;
  return { store, repo, branch, worktree, target };
}

/** The central branch `run/plan.md` of `store` names; undefined when there is no such store or document. */
export async function planBranch(store: string): Promise<string | undefined> {
  return (await readPlan(store))?.branch;
}

const startPlan: Handler = async (params, { cwd, origin }) => {
  const name = nonEmpty(params.name);
  if (name === undefined) throw new FactoryError("invalid", "plans.start needs a name");
  if (name === "map") throw new FactoryError("invalid", "plans.start: the name map is the repository's map; choose another name");
  if (name === "brainstorm") throw new FactoryError("invalid", "plans.start: <repo dir>/brainstorm is the repository's brainstorm store; choose another name");
  const repo = await primaryOf(params.repo as string, cwd);
  const store = `${basename(repo)}/${name}`;
  const branch = nonEmpty(params.branch) ?? name;
  if ((await ls(store)) !== null) throw new FactoryError("refused", `plans.start: the store ${store} exists already; choose another name`);
  if (await localBranchExists(repo, branch)) throw new FactoryError("refused", `plans.start: ${repo} has a branch ${branch} already; give another branch`);
  const target = await checkedOutBranch(runCommand, cwd);
  await requireTarget(repo, target);
  const worktree = await createWorktree(runCommand, repo, branch, target);
  try {
    await create(store, ["run"]);
    await apply(store, [{ op: "write_doc", path: PLAN_DOC, text: `repository: ${repo}\nbranch: ${branch}\nworktree: ${worktree}\ntarget: ${target}\n${origin === undefined ? "" : `origin: ${origin}\n`}` }]);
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

async function isTipOnTarget({ repo, target }: Plan, tip: string): Promise<boolean> {
  return (await runCommand(["git", "merge-base", "--is-ancestor", tip, `refs/heads/${target}`], { cwd: repo })).exitCode === 0;
}

/** Whether the plan's central tip is on its target; false for a store without a plan. */
export async function isPlanLanded(store: string): Promise<boolean> {
  const plan = await readPlan(store);
  if (plan === undefined) return false;
  const tip = await git(runCommand, plan.repo, ["rev-parse", `refs/heads/${plan.branch}`]);
  return isTipOnTarget(plan, tip);
}

/** `alreadyLanded` when the target holds the central tip: an earlier caller landed it, nothing runs again. */
async function landPlan(plan: Plan, { env, origin }: CallContext) {
  const waves = (await listWaves(plan.repo)).filter((wave) => wave.declaration.plan === plan.store);
  const open = waves.filter((wave) => !waveFinal(wave.fold.stage)).map((wave) => wave.declaration.tag);
  if (open.length > 0) throw new FactoryError("refused", `plans.finish: the waves ${open.join(", ")} are not merged or cancelled; wait for them or cancel them`);

  const { target } = plan;
  const centralTip = () => git(runCommand, plan.repo, ["rev-parse", `refs/heads/${plan.branch}`]);
  let tip = await centralTip();
  if (await isTipOnTarget(plan, tip)) return { store: plan.store, branch: plan.branch, target, commit: tip, stashConflicts: [], alreadyLanded: true };
  if (await commitDecisionsFile(plan)) tip = await centralTip();
  const proofId = await baseProof(plan.repo, plan.branch, tip, origin ?? null, env ?? process.env);
  // baseProof answers a passed proof of the tip or a running one; a failed one is never reused, so a new proof runs.
  if (proofId !== null && (await proofView(proofId)).state === "running") {
    const failed = (await failingProof(plan.repo, tip))?.failing;
    const running = `proof ${proofId.slice(0, 8)} of ${plan.branch} runs; call plans.finish again once it passed`;
    if (failed) throw new FactoryError("failed", `plans.finish: the last proof of ${plan.branch} failed at ${failed.step}: ${failed.tail} (full output ${failed.log}); ${running}`);
    throw new FactoryError("refused", `plans.finish: ${running}`);
  }

  const { config } = await loadTaskFiles(runCommand, plan.worktree, tip);
  const settings = { branch: target, merge: "auto" as const, maxRounds: 1, review: true };
  // The plan branched off its target: its base is on the target, so the landing replays every commit of the plan.
  const baseSha = await git(runCommand, plan.repo, ["merge-base", tip, `refs/heads/${target}`]);
  const task = { title: `merge plan ${plan.store}`, request: "", settings, branch: plan.branch, mainBranch: target, baseSha };
  const { result } = await mergeTask({ exec: runCommand, cleanup: runCommand, root: plan.worktree, round: 0, task, config, intent: () => undefined, asIs: true, gated: tip, render: { origin: origin ?? null } });
  if (result.kind !== "merged") throw new FactoryError("failed", `plans.finish: ${plan.branch} did not land on ${target}: ${landingFailure(result)}`);

  // A `merged` result always carries the landed commit (`merge.ts` reads it from the target); `MergeData` types it for every outcome.
  const commit = result.merge.commit as string;
  if (config.hooks.after_land.length > 0) {
    const hook = { repo: plan.repo, branch: target, commit, plan: plan.store, origin: origin ?? null, commands: config.hooks.after_land };
    await startLandHook(hook, env ?? process.env).catch((error: unknown) => {
      throw new FactoryError("failed", `plans.finish: ${plan.branch} landed on ${target} at ${commit}, but hooks.after_land did not start: ${errorText(error)}`);
    });
  }
  return { store: plan.store, branch: plan.branch, target, commit, stashConflicts: result.merge.stashConflicts ?? [], alreadyLanded: false };
}

/** An ended `hooks.after_land` of a Pi session, told once: key `land-hook:<id>:ended`. */
function landHookNotice(hook: LandHookEnd): Notice {
  const title = `hooks.after_land of plan ${hook.plan} exited ${hook.exitCode}`;
  const tone = hook.exitCode === 0 ? "quiet" : "attention";
  const rows = [
    { label: "landed", text: `${hook.branch} at ${short(hook.commit)}` },
    { label: "log", text: hook.log },
  ];
  return notice(`land-hook:${hook.id}:ended`, hook.origin, title, () => card("action", tone, title, { text: hook.tail, rows }));
}

/** The plan of the store `params.plan` and its waves, oldest first; `not_found` when the store is no plan. */
export async function planWaves(action: string, params: Record<string, unknown>): Promise<{ plan: Plan; waves: WaveFile[] }> {
  const store = nonEmpty(params.plan);
  const plan = store === undefined ? undefined : await readPlan(store);
  if (plan === undefined) throw new FactoryError("not_found", `${action}: ${store ?? "(none)"} is no plan store with ${PLAN_DOC}; give the store plans.start answered`);
  const waves = (await listWaves(plan.repo)).filter((wave) => wave.declaration.plan === plan.store);
  return { plan, waves };
}

/** `waves`: the tags of the plan's waves that name the goal, oldest first. `cost`: the sum of their cost. */
export type GoalState = { cost: number; waves: string[] };
type WaveTaskState = { key: string; title: string; state: State | "pending"; commit: string | null; files: string[] };
type WaveState = { id: string; tag: string; title: string; stage: WaveStage; goals: string[]; cost: number; tasks: WaveTaskState[] };

/** The ids of `declared` that the plan file has: an id removed from the file since serves no goal. */
export function servedGoals(declared: string[] | undefined, file: PlanFile | null): string[] {
  const known = new Set(file?.goals.map((goal) => goal.id));
  return (declared ?? []).filter((id) => known.has(id));
}

/** A wave counts whole in every goal it serves, so the goals' costs need not add up to the plan's total. */
export function goalState(goal: Goal, waves: readonly { tag: string; cost: number; goals: string[] }[]): GoalState {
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

export function plannedMarkdown(entry: PlannedState): string[] {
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

export function goalRow(goal: { id: string; title: string } & GoalState, stages: Map<string, WaveStage> = new Map()) {
  const waves = goal.waves.map((tag) => (stages.has(tag) ? `${tag} (${stages.get(tag)})` : tag));
  return { label: goal.id, text: `${goal.title}: $${goal.cost}${waves.length > 0 ? `, ${waves.join(", ")}` : ""}` };
}

/** The plan of the store `params.plan`; `not_found` when the store is no plan. */
async function requirePlan(action: string, params: Record<string, unknown>): Promise<Plan> {
  const store = nonEmpty(params.plan);
  const plan = store === undefined ? undefined : await readPlan(store);
  if (plan === undefined) throw new FactoryError("not_found", `${action}: ${store ?? "(none)"} is no plan store with ${PLAN_DOC}; give the store plans.start answered`);
  return plan;
}

/** Stores `goals` as the plan file's new version (applied, or pending without advancing the plan) and answers what changed. */
const writePlan: Handler = async (params, { env, origin }) => {
  const plan = await requirePlan("plans.write", params);
  const isPending = params.pending === true;
  const { file, changed, changes } = await writePlanFile(plan.store, params.goals, isPending);
  if (changed && !isPending) await advancePlan(plan.store, { env, origin });
  return { store: plan.store, at: file.at, goals: file.goals.map((goal) => goal.id), changed, changes };
};

const showPending: Handler = async (params) => {
  const plan = await requirePlan("plans.pending", params);
  return { store: plan.store, changes: await pendingChanges(plan.store) };
};

/** Applies the pending changes as one version, then advances the plan as after a write. */
const flushPlan: Handler = async (params, { env, origin }) => {
  const plan = await requirePlan("plans.flush", params);
  const { file, changed, changes } = await flushPlanFile(plan.store);
  if (changed) await advancePlan(plan.store, { env, origin });
  return { store: plan.store, at: file?.at ?? null, goals: file?.goals.map((goal) => goal.id) ?? [], changed, changes };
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
    from: { ...BULLETS, description: "Ids of the brainstorm records the goal comes from" },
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
      "Start a plan: the memory store <repository's dir name>/<name> (map, run), the central branch off the target (the branch checked out in the caller's cwd, where the plan lands) and its worktree, recorded in the store's run/plan.md. waves.start with this plan targets the central branch. Refused when the store or the branch exists. Deploy order for a format change: push the branch, deploy, restart every process that writes the converted files (pi-hosts, supervisor sessions), run the one-time scripts, delete the scripts in a commit. Answers {store, repo, branch, worktree}",
      { repo: REPO, name: { type: "string", description: "The plan's name: the store's last segment and the default branch" }, branch: { type: "string", description: "The central branch. Default: name" } },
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
      "Finish a plan once the owner approved its merge: refused while a wave of the plan is not merged or cancelled. Commits the decisions of the repository's brainstorm to DECISIONS.md on the central branch when they changed, so the target carries them; proves the central tip green (refused while the proof runs; a failed proof is answered with its gate and log and proven again), lands the central branch on the plan's target branch (rebase onto a moved target, autostash of a dirty checkout); the store and the central worktree stay. Answers {store, branch, target, commit, stashConflicts, alreadyLanded}; alreadyLanded: the target held the tip, nothing ran",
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
    "plans.write": spec(
      "Write the plan file: the whole list of the plan's goals in order (never a part), each with id, title, today, requirements, constraints and the tasks you wrote yourself. Every write is kept as a version; goals equal to the last version store nothing. Answers {store, at, goals (the ids in order), changed, changes: {goal, old, new}[]}: per added, changed or removed goal the whole goal before and after (null: absent). A write changes no started wave: the planner plans the difference as a follow-up wave; then waves that can start are declared. pending: true buffers the write instead: goals stay the whole list as it shall be once flushed, nothing starts, and at, goals and changes are the pending version's (changes: every pending change against the applied goals). A write without pending is refused while changes are pending. Pending changes are applied only by plans.flush; a planner turn and a wave declaration work on the applied version",
      {
        plan: { type: "string", description: "The plan's store, as plans.start answered" },
        goals: { type: "array", items: GOAL, description: "The whole plan file, goals in order" },
        pending: { type: "boolean", description: "Buffer the write as pending changes: no planner turn, no wave declared" },
      },
      ["plan", "goals"],
      true,
      (params, written: { store: string; changed: boolean; changes: PlanChange[] }) =>
        card("action", "quiet", `${params.pending === true ? "stored pending changes to" : "wrote"} the plan file of ${written.store}`, {
          rows: written.changes.length > 0 ? written.changes.map(changeRow) : [{ label: "changes", text: written.changed ? "goals reordered" : "none" }],
        }),
    ),
    "plans.pending": spec(
      "The pending changes of the plan file, read-only: per goal a buffered plans.write with pending: true changes, the whole goal before and after (null: absent), against the applied goals. Answers {store, changes: {goal, old, new}[]}; [] when nothing is pending",
      { plan: { type: "string", description: "The plan's store, as plans.start answered" } },
      ["plan"],
      false,
      (_params, pending: { store: string; changes: PlanChange[] }) =>
        card("action", "quiet", `pending changes of ${pending.store}`, {
          rows: pending.changes.length > 0 ? pending.changes.map(changeRow) : [{ label: "changes", text: "none" }],
          text: changesMarkdown(pending.changes),
        }),
    ),
    "plans.flush": spec(
      "Apply the pending changes of the plan file as one new version, then advance the plan as after a plans.write: waves that can start are declared and the planner gets one turn on the change. Nothing pending: changed false, nothing starts. Answers {store, at, goals (the ids in order), changed, changes: {goal, old, new}[]}: the applied version after the flush (at null and goals [] without one) and the changes it applied",
      { plan: { type: "string", description: "The plan's store, as plans.start answered" } },
      ["plan"],
      true,
      (_params, flushed: { store: string; changed: boolean; changes: PlanChange[] }) =>
        card("action", "quiet", `flushed the pending changes of ${flushed.store}`, {
          rows: flushed.changes.length > 0 ? flushed.changes.map(changeRow) : [{ label: "changes", text: "none" }],
        }),
    ),
  },
  get handlers(): Handlers {
    return { "plans.get": getPlan, "plans.write": writePlan, "plans.pending": showPending, "plans.flush": flushPlan, "plans.start": startPlan, "plans.finish": finishPlan };
  },
  notices: (items) => (items as readonly LandHookEnd[]).map(landHookNotice),
});
