/**
 * The planner of a plan: a read-only Pi child (`runRoleChild`, role `planner`) that reads the plan, curates the
 * repository's map (`map_read`, `map_move`, `map_retire`), sends scouts and stores the execution plan with `plan_done`
 * (`pi/reviewer-tool.ts`, switched by `PLANNER_PLAN_ENV`).
 * - Its records live in `<factory home>/planners/<store URI-encoded>/`: `log.jsonl` (turns and their ends), one
 *   directory per turn (its fresh Pi session and `brief.md`) and `lock`, the runner's pid lock
 * - A turn runs in a detached worktree of its own at the central branch's tip, removed after the turn: `runRoleChild`
 *   resets a changed worktree, and the plan's central worktree moves with every merged wave
 * - Imported by `core-scouts.ts` and the role child's extension: no feature module, no action registry
 */
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { CONTRACT_DIR, readContract } from "./contracts.ts";
import { ls } from "./store.ts";
import { freeSlotLine, scoutsSection } from "./orchestrator.ts";
import { git } from "./git.ts";
import { worktreePath } from "./launch.ts";
import { lockFile, startRunner } from "./lock.ts";
import { changesMarkdown, planFileChanges, readPlanFile, type PlanChange } from "./plan-file.ts";
import { findBrainstorm } from "./brainstorm.ts";
import { runRoleChild } from "./review.ts";
import { runCommand, type Exec } from "./run.ts";
import { mapPart } from "./repo-map.ts";
import { compose } from "./context-launcher.ts";
import { factoryHome, loadSettings, resolveSettings, roleTier } from "./settings.ts";
import type { RunnerEnv } from "./spawn.ts";
import { jsonLines } from "./util.ts";
import { Log, record } from "./records.ts";
import type { AgentLaunch } from "./state.ts";
import { listWaves, milestoneEnded, tagPrefix, waveFinal, type WaveFile, type WaveStage } from "./waves.ts";

/** Set on the planner's child: the store of the plan it plans. */
export const PLANNER_PLAN_ENV = "FACTORY_PLANNER_PLAN";
export const PLANNER_REPO_ENV = "FACTORY_PLANNER_REPO";
export const PLAN_DONE_TOOL = "plan_done";
const PLANNER_TOOLS = `read,grep,find,ls,scout,map_read,map_move,map_retire,${PLAN_DONE_TOOL}`;
// `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is not this directory.
const PLANNER_RUNNER_PATH = join(import.meta.dirname, "planner-runner.ts");

export type PlannerCause =
  | { kind: "plan_file"; changes: PlanChange[] }
  | { kind: "milestone"; milestones: { prefix: string; waves: { tag: string; stage: WaveStage }[] }[]; changes: PlanChange[] }
  | { kind: "asked" };
export type PlannerTurnState = "running" | "done" | "failed" | "interrupted";
export type PlannerEvent =
  | { at: string; kind: "launch"; id: string; agent: AgentLaunch }
  | { at: string; kind: "turn"; id: string; cause: PlannerCause; planFileAt: string; origin: string | null }
  | { at: string; kind: "end"; id: string; state: "done" | "failed"; error?: string; undeclared?: { tag: string; error: string }[] };

/**
 * What a turn needs of the plan: its record's repository and central branch, and the plan document (`plans.get`'s text).
 * `changedFiles`: for a milestone turn, the files the plan's branch changed since it left its target.
 */
export type PlannerTurnInput = { store: string; repo: string; branch: string; planDocument: string; turn: string; cause: PlannerCause; changedFiles?: string[] };

type Distribute<T> = T extends unknown ? Omit<T, "at"> : never;

export const plannersRoot = () => join(factoryHome(), "planners");

export function plannerDir(store: string): string {
  return join(plannersRoot(), encodeURIComponent(store));
}

export const plannerLockPath = (dir: string) => join(dir, "lock");
const plannerTurn = record("planner_turn", { describe: "a planner turn's start and end", fields: {} });

const plannerLog = (store: string) => new Log(plannerTurn, join(plannerDir(store), "log.jsonl"), {});

export async function readPlannerLog(store: string): Promise<PlannerEvent[]> {
  const actions = await plannerLog(store).since(0);
  return actions.map((action) => ({ at: action.at, ...action.data }) as PlannerEvent);
}

export async function appendPlannerEvent(store: string, event: Distribute<PlannerEvent>): Promise<void> {
  await plannerLog(store).event(event, "factory");
}

/** When the milestone of `waves` (one tag prefix) ended: its latest final stage event; null while it has not. */
function milestoneEndedAt(waves: WaveFile[]): string | null {
  if (!milestoneEnded(waves.map((wave) => wave.fold.stage))) return null;
  const finalAts = waves.flatMap((wave) => wave.events.flatMap((event) => (event.kind === "stage" && waveFinal(event.stage) ? [event.at] : [])));
  return finalAts.sort().at(-1) ?? null;
}

/** Every milestone of the plan's waves that ended after `since`. */
async function endedMilestones(store: string, since: string): Promise<Extract<PlannerCause, { kind: "milestone" }>["milestones"]> {
  const planWaves = (await listWaves()).filter((wave) => wave.declaration.plan === store);
  const milestones = [...Map.groupBy(planWaves, (wave) => tagPrefix(wave.declaration.tag))].flatMap(([prefix, waves]) => {
    const endedAt = milestoneEndedAt(waves);
    if (endedAt === null || endedAt <= since) return [];
    return [{ prefix, waves: waves.map((wave) => ({ tag: wave.declaration.tag, stage: wave.fold.stage })) }];
  });
  return milestones;
}

// DECISION GATE: Whether a planner turn is due: factory, from the plan file's changes, ended milestones and the last turn
/** The cause of the turn the planner is due, from state against its last turn (whatever its state); null: none. */
export async function plannerDue(store: string): Promise<PlannerCause | null> {
  const file = await readPlanFile(store);
  if (file === null) return null;
  const lastTurn = (await readPlannerLog(store)).findLast((event) => event.kind === "turn");
  if (lastTurn === undefined) return { kind: "plan_file", changes: await planFileChanges(store, "") };
  const isFileChanged = file.at > lastTurn.planFileAt;
  const changes = isFileChanged ? await planFileChanges(store, lastTurn.planFileAt) : [];
  // A milestone wins over plan_file: its turn must still run rewriteStaleMap, and it carries the changes.
  const milestones = await endedMilestones(store, lastTurn.at);
  if (milestones.length > 0) return { kind: "milestone", milestones, changes };
  return isFileChanged ? { kind: "plan_file", changes } : null;
}

// DECISION GATE: Whether the planner's runner starts: factory, from its lock; `asked` forces a first turn
/** Starts the planner's runner unless one lives; true when it started. `asked`: its first turn runs whatever is due. */
export async function startPlanner(store: string, context: { origin?: string; env?: RunnerEnv }, asked = false): Promise<boolean> {
  const dir = plannerDir(store);
  await mkdir(dir, { recursive: true });
  const lock = plannerLockPath(dir);
  const isTaken = await lockFile(lock, `the planner of ${store} is busy`).then(
    () => true,
    () => false,
  );
  if (!isTaken) return false;
  const argv = [PLANNER_RUNNER_PATH, dir, context.origin ?? "", asked ? "asked" : ""];
  await startRunner({ lock, argv, env: context.env ?? process.env, log: join(dir, "runner.log"), cwd: import.meta.dirname });
  return true;
}

function causeSection(cause: PlannerCause, changedFiles: string[] = []): string[] {
  if (cause.kind === "asked") return ["The supervisor asked for a turn."];
  if (cause.kind === "milestone") {
    const changed = changedFiles.length === 0 ? ["The plan's branch changed no file since it left its target."] : [
      `The plan's branch changed these files since it left its target: ${changedFiles.join(", ")}.`,
      "Scouts were sent for map facts they made stale, if any; they are listed under the plan's scouts.",
    ];
    const ended = cause.milestones.flatMap((milestone) => [`The milestone ${milestone.prefix} ended:`, ...milestone.waves.map((wave) => `- ${wave.tag}: ${wave.stage}`), ""]);
    return [...ended, ...changesLines(cause.changes), ...changed];
  }
  return changesLines(cause.changes);
}

function changesLines(changes: PlanChange[]): string[] {
  const markdown = changesMarkdown(changes);
  return markdown === "" ? [] : markdown.split("\n");
}

/** What each open wave of the plan holds now: its orchestrator's goal, else its request. */
async function startedWavesSection(store: string): Promise<string[]> {
  const open = (await listWaves()).filter((wave) => wave.declaration.plan === store && !waveFinal(wave.fold.stage));
  if (open.length === 0) return ["(none)"];
  return open.flatMap(({ fold }) => {
    const heading = fold.goal === undefined ? `### ${fold.tag} (${fold.stage}, no orchestrator)` : `### ${fold.tag} (${fold.stage})`;
    return [heading, "", fold.goal ?? fold.request, ""];
  });
}

/** Each contract of the plan store by name with the first line of its first fact (a memory's bullet dropped). */
async function contractListingSection(store: string): Promise<string[]> {
  const entries = await ls(store, CONTRACT_DIR);
  const names = [...(entries?.dirs ?? []), ...(entries?.facts ?? [])].map((path) => basename(path, ".md"));
  if (names.length === 0) return ["(none)"];
  return Promise.all(names.sort().map(async (name) => {
    const [firstFact = ""] = (await readContract(store, name)).values();
    const title = firstFact.split("\n")[0]!.replace(/^- /, "");
    return `- ${name}: ${title}`;
  }));
}

/** The name of the planner's one brainstorm tool; the launch allowlist and the child's registration both read it. */
export const PLANNER_BRAINSTORM_TOOL = "brainstorm";

/** The planner's brainstorm tool, empty when the repository has no brainstorm. */
const brainstormToolNames = (repo: string): string[] => (findBrainstorm(repo) ? [PLANNER_BRAINSTORM_TOOL] : []);

function brainstormSection(repo: string): string[] {
  if (brainstormToolNames(repo).length === 0) return [];
  return [`The repository's specifications and decisions are read with the \`${PLANNER_BRAINSTORM_TOOL}\` tool (record specification or decision, op list).`, ""];
}

async function plannerBrief(input: PlannerTurnInput, worktree: string): Promise<string> {
  const lines = (section: string[]): string => section.join("\n").trim();
  const context = await compose("planner", {
    root: worktree,
    brainstorm: lines(brainstormSection(input.repo)),
    map: await mapPart(worktree, []),
    plan: input.planDocument,
    startedWaves: lines(await startedWavesSection(input.store)),
    contractListing: lines(await contractListingSection(input.store)),
    header: `# Planning the plan ${input.store}\n\nThe code is in ${worktree} (the plan's central branch, read only). This turn plans the waves not started.`,
    why: lines(causeSection(input.cause, input.changedFiles)),
    scouts: lines(await scoutsSection(input.store)),
    capacity: await freeSlotLine(),
    instruction: `First curate the map and make sure it covers the plan: merge files on one subject (map_move), retire facts that no longer hold (map_retire), scout the stale facts the plan needs and what it lacks. Then end the turn with ${PLAN_DONE_TOOL}.`,
  });
  return context.first;
}

type PlannerOutputEvent = { type?: string; toolName?: string; isError?: boolean };

const isPlanStored = (stdout: string) => jsonLines<PlannerOutputEvent>(stdout).some((event) => event.type === "tool_execution_end" && event.toolName === PLAN_DONE_TOOL && !event.isError);

/** Why the child's run planned nothing, null when it stored a plan. */
function failure(child: { exitCode: number | null; stdout: string }, edited: string[]): string | null {
  if (child.exitCode !== 0) return `the planner exited with ${child.exitCode}`;
  if (edited.length > 0) return `the planner changed its worktree (${edited.join(", ")})`;
  if (!isPlanStored(child.stdout)) return `the planner ended without ${PLAN_DONE_TOOL}`;
  return null;
}

/** One planner turn in a fresh session holding an agent slot; answers why it failed, null when it stored a plan. */
export async function runPlannerTurn(exec: Exec, input: PlannerTurnInput, log: (text: string) => void): Promise<string | null> {
  const dir = join(plannerDir(input.store), input.turn);
  const worktree = worktreePath(input.repo, `planner-${input.turn.slice(0, 8)}`);
  try {
    await mkdir(dir, { recursive: true });
    await git(runCommand, input.repo, ["worktree", "add", "--quiet", "--detach", worktree, input.branch]);
    const briefFile = join(dir, "brief.md");
    await writeFile(briefFile, await plannerBrief(input, worktree));
    // DECISION GATE: Planner tier and thinking: factory, from the repo's `planner` role tier; thinking fixed at high
    const settings = resolveSettings([await loadSettings(input.repo)]);
    const tier = roleTier(settings, "planner");
    const agent: AgentLaunch = { tier, model: settings.models[tier], thinking: "high" };
    const env = { PI_CACHE_RETENTION: "short", [PLANNER_PLAN_ENV]: input.store, [PLANNER_REPO_ENV]: input.repo };
    const prompt = `The plan needs your planning: its brief is in ${briefFile}, read it with the read tool.`;
    const launch = { cwd: worktree, worktree, dir, tools: [PLANNER_TOOLS, ...brainstormToolNames(input.repo)].join(","), agent, rolePrompt: undefined, prompt, env, log, cancelled: () => false, takesAgentSlot: true };
    await appendPlannerEvent(input.store, { kind: "launch", id: input.turn, agent });
    const run = await runRoleChild(exec, "planner", launch);
    if (run === null) return "the planner got no agent slot";
    return failure(run.child, run.edited);
  } finally {
    await runCommand(["git", "worktree", "remove", "--force", worktree], { cwd: input.repo });
  }
}
