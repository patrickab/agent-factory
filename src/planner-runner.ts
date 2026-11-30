/**
 * `bun planner-runner.ts <the planner's directory> <origin> <"asked" or "">`: the planner's detached runner
 * (`startPlanner` spawns it, holding its lock).
 * - Runs a turn while one is due (`plannerDue`; the first one `asked` when nothing is), writing an approved plan's
 *   specifications as goals and flushing the plan file's pending changes before each, so the turn plans them;
 *   each turn is followed by the architect's turn when its execution plan asks for one (`architectPending`; a failed
 *   one fails the planner's turn), then `declarePlanned` and its `end`: `done` with what could not be declared, else `failed`
 *   with why, which ends the loop
 * - Then gives up its lock and looks once more, so a trigger that came while it lived is not lost; it takes the lock
 *   again for it unless another runner did
 * - Ending with nothing due and every wave of the plan final, it pokes the plan's newest wave: its runner lands the plan
 */
import { basename } from "node:path";
import { architectPending, runArchitect } from "./architect.ts";
import { callFactoryTool } from "./factory-tool.ts";
import { flushApprovedPlan } from "./feature-brainstorm.ts";
import { declarePlanned, rewriteStaleMap } from "./feature-planner.ts";
import { readPlan } from "./feature-plans.ts";
import { lockFile, unlockFile } from "./lock.ts";
import { flushPlanFile, readPlanFile } from "./plan-file.ts";
import { appendPlannerEvent, plannerDue, plannerLockPath, runPlannerTurn, type PlannerCause } from "./planner.ts";
import { runCommand } from "./run.ts";
import { errorText, isBusy } from "./util.ts";
import { pokeWave } from "./wave-poke.ts";
import { listWaves, waveFinal } from "./waves.ts";

async function runTurn(store: string, origin: string | null, turn: string, cause: PlannerCause): Promise<string | null> {
  const plan = await readPlan(store);
  if (plan === undefined) throw new Error(`the store ${store} has no plan record`);
  const context = { origin: origin ?? undefined, env: process.env };
  const { card } = await callFactoryTool({ action: "plans.get", plan: store }, false, { origin: context.origin });
  const changedFiles = cause.kind === "milestone" ? await rewriteStaleMap(plan, process.env) : undefined;
  const input = { store, repo: plan.repo, branch: plan.branch, planDocument: card.text as string, turn, cause, changedFiles };
  const error = await runPlannerTurn(runCommand, input, (text) => console.error(text));
  if (error !== null) return error;
  // DECISION GATE: Whether the architect takes a turn before the planner's: factory, from the planner's pending architect request
  if (await architectPending(store)) {
    // plan_done changed the execution plan: the architect reads the new one.
    const { card: planned } = await callFactoryTool({ action: "plans.get", plan: store }, false, { origin: context.origin });
    const architectInput = { store, repo: plan.repo, branch: plan.branch, planDocument: planned.text as string, origin };
    const architectError = await runArchitect(runCommand, architectInput, (text) => console.error(text));
    if (architectError !== null) return architectError.startsWith("the architect") ? architectError : `the architect failed: ${architectError}`;
  }
  const { failed } = await declarePlanned(store, context);
  await appendPlannerEvent(store, { kind: "end", id: turn, state: "done", undeclared: failed });
  return null;
}

/** One turn and its `end`; true when it ended `done`. */
async function takeTurn(store: string, origin: string | null, cause: PlannerCause): Promise<boolean> {
  const turn = crypto.randomUUID();
  const planFile = await readPlanFile(store);
  if (planFile === null) throw new Error(`the plan ${store} has no plan file`);
  // The turn first: a turn that fails is recorded against its cause and not run again for it; every `end` follows its `turn`.
  await appendPlannerEvent(store, { kind: "turn", id: turn, cause, planFileAt: planFile.at, origin });
  const error = await runTurn(store, origin, turn, cause).catch((thrown: unknown) => errorText(thrown));
  if (error === null) return true;
  console.error(`planner turn ${turn}: ${error}`);
  await appendPlannerEvent(store, { kind: "end", id: turn, state: "failed", error });
  return false;
}

/** Pokes the plan's newest wave when every wave of the plan is final: its runner lands the settled plan. */
async function pokeLanding(store: string): Promise<void> {
  const planWaves = (await listWaves()).filter((wave) => wave.declaration.plan === store);
  const newest = planWaves.at(-1);
  if (newest === undefined || !planWaves.every((wave) => waveFinal(wave.fold.stage))) return;
  await pokeWave(newest.declaration.id);
}

// DECISION GATE: Whether the planner loop takes another turn: factory, from plannerDue or an `asked` start
/** The cause of the next turn, null: none; a due turn first flushes the pending plan-file changes. */
async function nextCause(store: string, isAsked: boolean): Promise<PlannerCause | null> {
  await flushApprovedPlan(store);
  const due = (await plannerDue(store)) ?? (isAsked ? { kind: "asked" as const } : null);
  if (due === null) return null;
  const { changed } = await flushPlanFile(store);
  return changed ? await plannerDue(store) : due;
}

async function plan(store: string, lock: string, origin: string | null, asked: boolean): Promise<void> {
  let cause = await nextCause(store, asked);
  for (;;) {
    while (cause !== null && (await takeTurn(store, origin, cause))) cause = await nextCause(store, false);
    await unlockFile(lock);
    cause = await nextCause(store, false);
    if (cause === null) return pokeLanding(store);
    try {
      await lockFile(lock, `the planner of ${store} is busy`);
    } catch (error) {
      if (isBusy(error)) return;
      throw error;
    }
  }
}

if (import.meta.main) {
  const [dir, origin, asked] = process.argv.slice(2) as [string, string, string];
  const store = decodeURIComponent(basename(dir));
  const lock = plannerLockPath(dir);
  const failed = await plan(store, lock, origin || null, asked === "asked").then(
    () => false,
    (error: unknown) => {
      console.error(`planner runner: ${errorText(error)}`);
      return true;
    },
  );
  await unlockFile(lock);
  process.exit(failed ? 1 : 0);
}
