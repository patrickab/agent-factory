/**
 * Starting a wave's tasks (`startWaveTasks`), the wave runner's scheduler: which tasks may start is `wave-tasks.ts`'s,
 * this module launches them (`launchTask`) and records a `task` event for each.
 * - Only the wave's runner calls it, holding its lock: no task starts twice; an orphaned record is adopted
 * - Nothing starts before the wave's proof gate passed (`wave-proof-gate.ts`)
 * - Messages queued for a pending task (`queueMessage`) go to its session once its `task` event is in, recorded as
 *   delivered first: a restart never sends them twice
 */
import { join } from "node:path";
import { contractsForLaunch } from "./contracts.ts";
import { launchSpec } from "./wave-update.ts";
import { launchTask, messageTask as deliverMessage, type RunnerEnv, stackCommit } from "../task/launch.ts";
import { runCommand } from "../base/run.ts";
import type { StoredSettings } from "../answers.ts";
import { listTasks, type TaskRecord } from "../task/tasks.ts";
import { taskMarkdown } from "../task/task-shape.ts";
import { errorText, FactoryError, oneLine } from "../base/util.ts";
import { appendWaveEvent, appendWaveEvents, readWave, waveDir } from "./wave-store.ts";
import { passedReview, stackOf, startableKeys, startsTasks } from "./wave-tasks.ts";
import { waveTaskViews } from "./wave-views.ts";
import { conflictBranch, markersCommit } from "./wave-fixes.ts";
import { proofGate } from "./wave-proof-gate.ts";

/**
 * The scheduler: starts every pending task of the wave whose stack (`stackOf`) has passed its review, through
 * `launchTask` with the wave's branch as target; a stacked task on a `stackCommit` of its stack's reviewed changes
 * (skipped this step when they conflict), the others on the branch's tip; its tag, plan and id, and records a `task` event for each. Only the wave's runner calls
 * it, holding the runner's lock: no task starts twice. A record of this wave no `task` event names (a runner died
 * between the launch and its event) is adopted for the first pending task of its title instead of a second launch.
 * Nothing starts unless the wave is `building`. The launches run together; resolves with the started keys, or, once all
 * ended, throws (`refused` or `failed`) naming every key whose launch failed, the others recorded.
 * `signal` (the runner stops): every launch in flight is undone (`launchTask`), and it resolves with the keys started.
 * A conflict task (`conflictTask`) starts on the wave's branch moved to the target's tip it
 * recorded, its branch on a commit of the wave's change merged onto that tip with the markers left (`markersCommit`),
 * its change taken against that tip.
 */
export async function startWaveTasks(id: string, env?: RunnerEnv, signal?: AbortSignal): Promise<string[]> {
  const { declaration, fold } = await readWave(id);
  if (!startsTasks(fold.stage) || (await proofGate(fold)).state !== "passed") return [];
  const { states } = await waveTaskViews(fold);
  // The wave's resolved models and roles: stored settings changed since never reach its tasks.
  const { models, roles, maxRounds } = declaration.overrides;
  const overrides: StoredSettings = { models, roles, maxRounds };
  const named = new Set(fold.tasks.filter((task) => task.started).map((task) => task.id));
  const orphans = (await listTasks()).filter((record) => record.wave === id && !named.has(record.id));
  // Prepared one after another (a conflict task's branch move must not race a worktree branching off it), then launched together.
  const launches: { key: string; launch: () => Promise<TaskRecord> }[] = [];
  const failures: { key: string; error: unknown }[] = [];
  for (const key of startableKeys(fold, states)) {
    if (signal?.aborted) break;
    const found = fold.tasks.find((candidate) => candidate.key === key);
    if (found === undefined) continue;
    const orphan = orphans.findIndex((record) => record.id === found.id);
    if (orphan >= 0) {
      // A runner that died after the launch: its record is adopted, no second launch.
      const [record] = orphans.splice(orphan, 1);
      launches.push({ key, launch: async () => record });
      continue;
    }
    // Launched with its spec as the log holds it now (`tasks.update` may have changed it since the fold above).
    const spec = await launchSpec(id, key, found.after);
    if (spec === null) continue;
    // A conflict task: the wave's branch on the target's tip, its worktree the wave's change merged onto it.
    const conflict = fold.conflicts.find((candidate) => candidate.key === key);
    const stack = stackOf(fold, key, states);
    let base: string | undefined;
    if (conflict === undefined && stack.length > 0) {
      // startableKeys vouches that every stacked task passed its review.
      const reviews = stack.map((stackedKey) => passedReview(fold, fold.tasks.find((task) => task.key === stackedKey)!, states)!);
      const stackTip = await stackCommit(runCommand, declaration.repo, fold.branch, reviews);
      // The reviewed changes conflict: a later step tries again, at the latest once the stack is merged.
      if (stackTip === null) continue;
      base = stackTip;
    }
    let conflictStart = {};
    try {
      if (conflict !== undefined) {
        await conflictBranch(fold, conflict);
        conflictStart = { base: await markersCommit(fold, conflict), baseSha: conflict.onto };
      }
    } catch (error) {
      failures.push({ key, error });
      continue;
    }
    const contractNames = fold.contracts ?? [];
    const contractRefs = "change" in spec ? spec.contracts : [];
    const hasContracts = contractNames.length > 0 || contractRefs.length > 0;
    const readContracts = async () => (hasContracts && declaration.plan ? await contractsForLaunch(declaration.plan, contractNames, contractRefs) : undefined);
    const sessionDir = join(waveDir(id), "sessions");
    launches.push({ key, launch: async () => launchTask({ repo: declaration.repo, title: spec.title, request: taskMarkdown(spec), overrides, target: fold.branch, tier: spec.model, role: spec.role, id: spec.id, tag: declaration.tag, plan: declaration.plan, wave: id, sessionDir, origin: declaration.origin, env, signal, ...(base === undefined ? {} : { base }), ...conflictStart, contracts: await readContracts(), ...(spec.files === undefined ? {} : { files: spec.files }) }) });
  }
  const settled = await Promise.allSettled(
    launches.map(async ({ key, launch }) => {
      let record: TaskRecord;
      try {
        record = await launch();
      } catch (error) {
        failures.push({ key, error });
        return [];
      }
      await appendWaveEvent(id, { kind: "task", key, taskId: record.id, sessionId: record.sessionId });
      try {
        await deliverQueuedMessages(id, key, record, env);
      } catch (error) {
        failures.push({ key, error });
      }
      return [key];
    }),
  );
  for (const result of settled) if (result.status === "rejected") throw result.reason;
  if (failures.length > 0 && !signal?.aborted) {
    const why = `starting its task ${failures.map(({ key }) => key).join(", ")} failed: ${[...new Set(failures.map(({ error }) => oneLine(errorText(error))))].join("; ")}`;
    throw new FactoryError(failures.every(({ error }) => error instanceof FactoryError && error.code === "refused") ? "refused" : "failed", why);
  }
  return settled.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
}

/**
 * Hands the messages queued for the started task `key` to its session as follow-ups, in order. Read and marked
 * delivered under the log lock after its `task` event: no message queued later is missed (`queueMessage` refuses a
 * started task), and none is sent twice. At most once: if a delivery throws, the messages not yet handed over are lost.
 */
async function deliverQueuedMessages(waveId: string, key: string, record: TaskRecord, env: RunnerEnv | undefined): Promise<void> {
  let queued: string[] = [];
  await appendWaveEvents(waveId, (fold) => {
    queued = fold.tasks.find((task) => task.key === key)?.messages ?? [];
    return queued.length === 0 ? null : [{ kind: "update", key, delivered: queued.length }];
  });
  for (const text of queued) await deliverMessage(record, text, env);
}
