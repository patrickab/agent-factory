/**
 * `bun architect-runner.ts <store> <origin or "">`: the architect's detached runner (`startArchitect` spawns it, holding
 * `<architectDir>/lock`; it gives the lock up at exit).
 * - Runs one turn while the store's architect is pending; a failed turn ends it, the next approval write starts it again
 * - After a done turn it runs the plan's approval (`startApprovedPlan`), which declares the waves that waited for it
 */
import { architectLockPath, architectPending, runArchitect } from "./architect.ts";
import { callFactoryTool } from "../actions/factory-tool.ts";
import { planNameOf } from "./plan-store.ts";
import { startApprovedPlan } from "./plan-approval.ts";
import { readPlanState } from "./plan-state.ts";
import { unlockFile } from "../base/lock.ts";
import { errorText } from "../base/util.ts";

async function architect(store: string, origin: string | null): Promise<void> {
  if (!(await architectPending(store))) return;
  const plan = await readPlanState(store);
  if (plan === null) throw new Error(`the store ${store} has no plan record`);
  const { card } = await callFactoryTool({ action: "plans.get", plan: store }, "supervisor", { origin: origin ?? undefined });
  const input = { plan: store, repo: plan.repo, branch: plan.branch, planDocument: card.text as string, origin };
  const error = await runArchitect(input, (text) => console.error(text));
  if (error !== null) throw new Error(`the architect failed: ${error}`);
  await startApprovedPlan(plan.brainstormRepo, planNameOf(store), { origin: origin ?? undefined, env: process.env });
}

if (import.meta.main) {
  const [store, origin] = process.argv.slice(2) as [string, string];
  const failed = await architect(store, origin || null).then(
    () => false,
    (error: unknown) => {
      console.error(`architect runner: ${errorText(error)}`);
      return true;
    },
  );
  await unlockFile(architectLockPath(store));
  process.exit(failed ? 1 : 0);
}
