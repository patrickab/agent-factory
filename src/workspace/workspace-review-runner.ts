/**
 * `bun workspace-review-runner.ts <workspace id>`: the detached runner of one workspace review (`workspace-review.ts`
 * starts it).
 * - The factory reviewer (`runReviewer`) in a pi-slot of its own at the snapshot commit (`reviewSnapshotRef`), its diff
 *   against the workspace's base; the workspace's own worktree is never touched
 * - Its outcome goes to the record: `review` done with one line per finding (`<file>:<line> <severity>: <text>`) and
 *   the verdict by `approvedFrom`; a failed or malformed run, or a thrown error, ends done with verdict `changes` and
 *   one finding saying the review failed. Its cost goes to `costs`, the state back to `open` (`conflict` when markers remain)
 * - A stop (SIGTERM) records only its cost, a cancel while queued nothing, and both keep the snapshot ref: the job reads
 *   interrupted and the next reader resumes it on the same snapshot; the ref goes once the outcome is recorded, or when
 *   the workspace no longer reviews
 * - Its main runs through `runJob`
 */
import { join } from "node:path";
import type { Finding } from "../answers.ts";
import { compose } from "../agents/context-launcher.ts";
import { taskMap } from "../agents/context-map.ts";
import { composedPrompt, withRoleSlot } from "../agents/role-child.ts";
import { loadTaskFiles } from "../base/config.ts";
import { agentEngine } from "../base/engine.ts";
import { treeDiff, git } from "../base/git.ts";
import { runJob } from "../base/job.ts";
import { runCommand } from "../base/run.ts";
import { loadSettings, resolveSettings, roleTier } from "../base/settings.ts";
import { errorText } from "../base/util.ts";
import { saveDeadTaskWork } from "../task/merge.ts";
import { runReviewer, verdictEnding, type ReviewerRun } from "../task/reviewer.ts";
import { approvedFrom } from "../task/state.ts";
import { dropReviewSnapshot, reviewDir, reviewJob, reviewSnapshotRef } from "./workspace-review.ts";
import { findWorkspace, restingState, updateWorkspace, type WorkspaceRecord } from "./workspaces.ts";

type ReviewOutcome = { verdict: "approve" | "changes"; findings: string[]; usd: number };

const findingLine = ({ file, line, severity, text }: Finding): string => `${file}${line === null ? "" : `:${line}`} ${severity}: ${text}`;

const failedOutcome = (reason: string, usd = 0): ReviewOutcome => ({ verdict: "changes", findings: [`the review failed: ${reason}; review again`], usd });

function outcomeOf(run: ReviewerRun): ReviewOutcome {
  const usd = run.usage.cost;
  if (run.edited.length > 0) return failedOutcome(`the reviewer changed ${run.edited.join(", ")}, so its verdict is void`, usd);
  if (run.status === "malformed") return failedOutcome("the reviewer ended without a valid verdict", usd);
  if (run.status !== "ok") return failedOutcome("the reviewer's run did not end cleanly", usd);
  return { verdict: approvedFrom(run.status, run.findings) ? "approve" : "changes", findings: run.findings.map(findingLine), usd };
}

const reviewerCost = (usd: number): WorkspaceRecord["costs"][number] => ({ role: "reviewer", usd, at: new Date().toISOString() });

/** The review's end in the record, then its snapshot ref deleted; the state goes back to its resting one (`restingState`) unless the workspace was released meanwhile. */
async function endReview({ id, repo }: WorkspaceRecord, outcome: ReviewOutcome): Promise<void> {
  await updateWorkspace(id, (current) => ({
    ...current,
    state: current.state === "reviewing" ? restingState(current.conflict) : current.state,
    review: { state: "done", verdict: outcome.verdict, findings: outcome.findings },
    costs: [...current.costs, reviewerCost(outcome.usd)],
  }));
  await dropReviewSnapshot(repo, id);
}

/** The reviewer's run on the snapshot; null when stopped. */
async function review(record: WorkspaceRecord, isStopping: () => boolean): Promise<ReviewerRun | null> {
  const { repo } = record;
  const snapshot = await git(runCommand, repo, ["rev-parse", reviewSnapshotRef(record.id)]);
  const base = await git(runCommand, repo, ["merge-base", snapshot, `refs/heads/${record.target}`]);
  const diff = await treeDiff(runCommand, repo, base, snapshot);
  const { prompts } = await loadTaskFiles(runCommand, repo, base);
  // DECISION GATE: Workspace reviewer tier: factory, the repo's `reviewer` role tier; no thinking level (Pi default)
  const settings = resolveSettings([await loadSettings(repo)]);
  const tier = roleTier(settings, "reviewer");
  const agent = { tier, model: settings.models[tier], thinking: null };
  const log = (text: string) => console.error(text);
  const isThread = (await agentEngine(log)) !== null;
  const slotRequest = { repo, checkout: { commit: snapshot }, owner: { kind: "workspace" as const, id: record.id }, child: false, cancelled: isStopping, saveDeadHolderWork: saveDeadTaskWork };
  return withRoleSlot(slotRequest, async (slot, folder) => {
    const map = await taskMap(folder, diff.paths);
    const instruction = [
      `Review the workspace "${record.title}": an outside agent's work that lands on ${record.target}.`,
      `Its worktree is ${folder}: read its files there by absolute path. read_diff shows its whole change against its base, open work included; it is the only diff you get.`,
      `Only blocker and major findings ask for changes; minor ones are kept. Finish with ${verdictEnding(isThread)}.`,
    ].join("\n");
    const prompt = composedPrompt(await compose("reviewer", { root: folder, ...map.inputs, request: record.title, instruction }));
    return runReviewer({
      slot,
      dir: join(reviewDir(record.id), "session"),
      sessionId: crypto.randomUUID(),
      agentRole: "reviewer",
      handle: `reviewer:${record.id}`,
      caller: { kind: "workspace", id: record.id },
      agent,
      rolePrompt: prompts.reviewer,
      prompt: prompt.text,
      promptParts: prompt.parts,
      diff,
      changed: diff.paths,
      diffName: "workspace",
      base,
      log,
      cancelled: isStopping,
    });
  });
}

async function main(id: string): Promise<void> {
  let isStopping = false;
  process.on("SIGTERM", () => (isStopping = true));
  const record = await findWorkspace(id);
  if (record.state !== "reviewing") {
    await dropReviewSnapshot(record.repo, id);
    return;
  }
  let outcome: ReviewOutcome;
  try {
    const run = await review(record, () => isStopping);
    if (run === null) return;
    if (run.status === "aborted") {
      // The resume pays for a second run: the first one's cost is kept.
      await updateWorkspace(id, (current) => ({ ...current, costs: [...current.costs, reviewerCost(run.usage.cost)] }));
      return;
    }
    outcome = outcomeOf(run);
  } catch (error) {
    await endReview(record, failedOutcome(errorText(error)));
    throw error;
  }
  await endReview(record, outcome);
}

if (import.meta.main) {
  const id = process.argv[2];
  await runJob(reviewJob, id, () => main(id));
}
