/**
 * The planner of a plan: a read-only Pi child (`runRoleChild`, role `planner`) that reads the plan and the map, sends
 * scouts and stores the execution plan with `plan_done` (`pi/reviewer-tool.ts`, switched by `PLANNER_PLAN_ENV`).
 * - Its records live in `<factory home>/planners/<store URI-encoded>/`: `log.jsonl` (turns and their ends), one
 *   directory per turn (its fresh Pi session and `brief.md`) and `lock`, the runner's pid lock
 * - A turn runs in a detached worktree of its own at the central branch's tip, removed after the turn: `runRoleChild`
 *   resets a changed worktree, and the plan's central worktree moves with every merged wave
 * - Imported by `core-scouts.ts` and the role child's extension: no feature module, no action registry
 */
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { scoutsSection } from "./orchestrator.ts";
import { git } from "./git.ts";
import { worktreePath } from "./launch.ts";
import { lockFile, startRunner } from "./lock.ts";
import { goalMarkdown, planFileChanges, readPlanFile, type PlanChange } from "./plan-file.ts";
import { runRoleChild } from "./review.ts";
import { runCommand, type Exec } from "./run.ts";
import { markStaleFacts } from "./scout-map.ts";
import { factoryHome, loadSettings, resolveSettings, roleModel } from "./settings.ts";
import type { RunnerEnv } from "./spawn.ts";
import { ls, memoryStoreRoot } from "./store.ts";
import { AGENT_HELD_ENV, slotPool, takeSlot } from "./test-slots.ts";
import { jsonLines, readJsonl } from "./util.ts";
import { listWaves, milestoneEnded, tagPrefix, waveFinal, type WaveFile, type WaveStage } from "./waves.ts";

/** Set on the planner's child: the store of the plan it plans. */
export const PLANNER_PLAN_ENV = "FACTORY_PLANNER_PLAN";
export const PLAN_DONE_TOOL = "plan_done";
const PLANNER_TOOLS = `read,grep,find,ls,scout,${PLAN_DONE_TOOL}`;
// `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is not this directory.
const PLANNER_RUNNER_PATH = join(import.meta.dirname, "planner-runner.ts");

export type PlannerCause =
  | { kind: "plan_file"; changes: PlanChange[] }
  | { kind: "milestone"; prefix: string; waves: { tag: string; stage: WaveStage }[] }
  | { kind: "asked" };
export type PlannerTurnState = "running" | "done" | "failed" | "interrupted";
export type PlannerEvent =
  | { at: string; kind: "turn"; id: string; cause: PlannerCause; planFileAt: string; origin: string | null }
  | { at: string; kind: "end"; id: string; state: "done" | "failed"; error?: string; undeclared?: { tag: string; error: string }[] };

/** What a turn needs of the plan: its record's repository and central branch, and the plan document (`plans.get`'s text). */
export type PlannerTurnInput = { store: string; repo: string; branch: string; planDocument: string; turn: string; cause: PlannerCause };

type Distribute<T> = T extends unknown ? Omit<T, "at"> : never;

export const plannersRoot = () => join(factoryHome(), "planners");

export function plannerDir(store: string): string {
  return join(plannersRoot(), encodeURIComponent(store));
}

export const plannerLockPath = (dir: string) => join(dir, "lock");
const plannerLogPath = (dir: string) => join(dir, "log.jsonl");

export async function readPlannerLog(store: string): Promise<PlannerEvent[]> {
  return readJsonl<PlannerEvent>(plannerLogPath(plannerDir(store)));
}

export async function appendPlannerEvent(store: string, event: Distribute<PlannerEvent>): Promise<void> {
  const dir = plannerDir(store);
  await mkdir(dir, { recursive: true });
  await appendFile(plannerLogPath(dir), `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
}

/** When the milestone of `waves` (one tag prefix) ended: its latest final stage event; null while it has not. */
function milestoneEndedAt(waves: WaveFile[]): string | null {
  if (!milestoneEnded(waves.map((wave) => wave.fold.stage))) return null;
  const finalAts = waves.flatMap((wave) => wave.events.flatMap((event) => (event.kind === "stage" && waveFinal(event.stage) ? [event.at] : [])));
  return finalAts.sort().at(-1) ?? null;
}

/** The milestone of the plan's waves that ended after `since`, null when none did. */
async function endedMilestone(store: string, since: string): Promise<PlannerCause | null> {
  const planWaves = (await listWaves()).filter((wave) => wave.declaration.plan === store);
  const milestones = Map.groupBy(planWaves, (wave) => tagPrefix(wave.declaration.tag));
  for (const [prefix, waves] of milestones) {
    const endedAt = milestoneEndedAt(waves);
    if (endedAt === null || endedAt <= since) continue;
    return { kind: "milestone", prefix, waves: waves.map((wave) => ({ tag: wave.declaration.tag, stage: wave.fold.stage })) };
  }
  return null;
}

/** The cause of the turn the planner is due, from state against its last turn (whatever its state); null: none. */
export async function plannerDue(store: string): Promise<PlannerCause | null> {
  const file = await readPlanFile(store);
  if (file === null) return null;
  const lastTurn = (await readPlannerLog(store)).findLast((event) => event.kind === "turn");
  if (lastTurn === undefined) return { kind: "plan_file", changes: await planFileChanges(store, "") };
  if (file.at > lastTurn.planFileAt) return { kind: "plan_file", changes: await planFileChanges(store, lastTurn.planFileAt) };
  return endedMilestone(store, lastTurn.at);
}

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

function causeSection(cause: PlannerCause): string[] {
  if (cause.kind === "asked") return ["The supervisor asked for a turn."];
  if (cause.kind === "milestone") return [`The milestone ${cause.prefix} ended:`, ...cause.waves.map((wave) => `- ${wave.tag}: ${wave.stage}`)];
  return cause.changes.flatMap((change) => {
    const how = change.old === null ? "added" : change.new === null ? "removed" : "changed";
    const before = change.old === null ? [] : ["Before:", "", goalMarkdown(change.old), ""];
    const after = change.new === null ? [] : ["After:", "", goalMarkdown(change.new), ""];
    return [`### Goal ${change.goal}: ${how}`, "", ...before, ...after];
  });
}

async function mapSection(store: string, worktree: string): Promise<string[]> {
  const map = await ls(store, "map", worktree);
  const tip = await git(runCommand, worktree, ["rev-parse", "HEAD"]);
  const listing = map === null ? "" : await markStaleFacts(map.text, store, worktree, tip, true);
  return [listing.trim() || "(empty)", "", `Each fact is a file in ${join(memoryStoreRoot(), store, "map")}.`];
}

async function plannerBrief(input: PlannerTurnInput, worktree: string): Promise<string> {
  return [
    `# Planning the plan ${input.store}`,
    "",
    `The code is in ${worktree} (the plan's central branch, read only). This turn plans the waves not started.`,
    "",
    "## Why you get this turn",
    "",
    ...causeSection(input.cause),
    "",
    "## The plan",
    "",
    input.planDocument,
    "",
    "## The map (facts marked [stale] cite files changed since)",
    "",
    ...(await mapSection(input.store, worktree)),
    "",
    "## The plan's scouts",
    "",
    ...(await scoutsSection(input.store)),
    "",
    `Make sure the map covers the plan (scout what it lacks), then end the turn with ${PLAN_DONE_TOOL}.`,
  ].join("\n");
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
  const release = await takeSlot(slotPool("agent"));
  if (release === null) return "the planner got no agent slot";
  const dir = join(plannerDir(input.store), input.turn);
  const worktree = worktreePath(input.repo, `planner-${input.turn.slice(0, 8)}`);
  try {
    await mkdir(dir, { recursive: true });
    await git(runCommand, input.repo, ["worktree", "add", "--quiet", "--detach", worktree, input.branch]);
    const briefFile = join(dir, "brief.md");
    await writeFile(briefFile, await plannerBrief(input, worktree));
    const model = roleModel(resolveSettings([await loadSettings(input.repo)], ""), "planner");
    const env = { PI_CACHE_RETENTION: "short", [PLANNER_PLAN_ENV]: input.store, [AGENT_HELD_ENV]: "1" };
    const prompt = `The plan needs your planning: its brief is in ${briefFile}, read it with the read tool.`;
    const launch = { cwd: worktree, worktree, dir, tools: PLANNER_TOOLS, model, thinking: "high" as const, rolePrompt: undefined, prompt, env, log };
    const { child, edited } = await runRoleChild(exec, "planner", launch);
    return failure(child, edited);
  } finally {
    await runCommand(["git", "worktree", "remove", "--force", worktree], { cwd: input.repo });
    await release();
  }
}
