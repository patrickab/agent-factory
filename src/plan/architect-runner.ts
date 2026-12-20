/**
 * `bun architect-runner.ts <store> <origin or "">`: the architect's detached runner, the main of its job
 * (`architectJob`, `src/base/job.ts`): `startArchitect` spawns it holding the lock, `runJob` gives it up at exit.
 * - Runs one turn while the store's architect is pending; a failed turn ends it, the next approval write starts it again
 * - Hands `runArchitect` the `architect_done` check of `pi/reviewer-tool.ts`, which the plan tier may not import
 * - After a done turn it runs the plan's approval (`startApprovedPlan`), which declares the waves that waited for it
 */
import { architectJob, architectPending, runArchitect } from "./architect.ts";
import { callFactoryTool } from "../actions/factory-tool.ts";
import { planNameOf } from "../wave/wave-store.ts";
import { startApprovedPlan } from "./plan-approval.ts";
import { readPlanState } from "./plan-state.ts";
import { runJob } from "../base/job.ts";
import { recordArchitecture } from "../pi/reviewer-tool.ts";

async function architect(store: string, origin: string | null): Promise<void> {
  if (!(await architectPending(store))) return;
  const plan = await readPlanState(store);
  if (plan === null) throw new Error(`the store ${store} has no plan record`);
  const { card } = await callFactoryTool({ action: "plans.get", plan: store, full: true }, "supervisor", { origin: origin ?? undefined });
  const input = { plan: store, repo: plan.repo, branch: plan.branch, planDocument: card.text as string, origin };
  const error = await runArchitect(input, (text) => console.error(text), recordArchitecture);
  if (error !== null) throw new Error(`the architect failed: ${error}`);
  await startApprovedPlan(plan.brainstormRepo, planNameOf(store), { origin: origin ?? undefined, env: process.env });
}

if (import.meta.main) {
  const [store, origin] = process.argv.slice(2) as [string, string];
  await runJob(architectJob, store, () => architect(store, origin || null));
}
