/**
 * One-time: sets `factory_plans` on existing brainstorm plan records.
 * Run once at the deploy, then delete this script:
 * `bun scripts/link-brainstorm-plans.ts '{"<brainstorm repo path>": {"<plan_name>": ["<factory plan store>", ...]}}'`
 */
import { findBrainstorm } from "../src/brainstorm.ts";

const links: Record<string, Record<string, string[]>> = JSON.parse(process.argv[2]);

for (const [repo, storesByPlanName] of Object.entries(links)) {
  const brainstorm = findBrainstorm(repo);
  if (brainstorm === null) throw new Error(`${repo} has no brainstorm store`);
  for (const [planName, stores] of Object.entries(storesByPlanName)) {
    const record = (await brainstorm.logs.plan.state()).find((item) => item.plan_name === planName);
    if (record === undefined) throw new Error(`${repo} has no brainstorm plan ${planName}`);
    await brainstorm.logs.plan.edit(record.id, { factory_plans: stores }, "factory", record.seq, "linked by script");
    console.log(`${repo} ${planName} -> ${stores.join(", ")}`);
  }
}
