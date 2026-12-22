/**
 * `bun workspace-land-runner.ts <workspace id>`: the detached runner of one workspace's land job (`landJob`).
 * `startLand` and `resumeLand` spawn it holding the job's lock; `runJob` gives it up once `landWorkspace` wrote the end.
 */
import { runJob } from "../base/job.ts";
import { landJob, landWorkspace } from "./workspace-land.ts";

if (import.meta.main) {
  const [id] = process.argv.slice(2) as [string];
  await runJob(landJob, id, () => landWorkspace(id, process.env));
}
