/**
 * The role figures of a wave's table (contract agent-table) that come from the wave's records and git, one function per
 * role. Nothing is stored for them: each is read from what exists.
 * - The figures that need session figures (`outputBeforeFirstChange`, `linesPerThousandOutput`, `beforeFirstTask`) are
 *   the table's assembly's (`wave-table.ts`), which calls these
 * - A relay turn changed the plan when it made a `factory` or `contract_write` call, whatever the call did
 * - A rejected task review's finding led to a change when the task's next `task_review` tree differs from its tree in the
 *   finding's file
 */
import type { CoderFigures, OrchestratorFigures, ReviewerFigures, ScoutFigures, Severity, Usage } from "../answers.ts";
import { diffFileCountsIfPresent } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import type { TaskView } from "../task/task-views.ts";
import type { ScoutView } from "../agents/scouts.ts";
import { isWavesAddCall, type WaveOrchestrator } from "./orchestrator-session.ts";
import { orchestratorTurnAt, type WaveFile, type WaveFold, type WaveTaskReview } from "./wave-record.ts";

/** The tools whose call in a relay turn counts as changing the plan. */
const PLAN_CHANGING_TOOLS = ["factory", "contract_write"];
/** The severities whose findings a rejection asks the coder to act on. */
const CHANGE_SEVERITIES: readonly Severity[] = ["blocker", "major"];

/** Input of every kind plus output. */
function usageTokens(usage: Usage): number {
  return usage.input + usage.cacheRead + usage.cacheWrite + usage.output;
}

/** A coder's (or documenter's) lines changed by its merged commit and its rounds after the first. */
export async function coderFigures(task: Pick<TaskView, "repo" | "merged" | "rounds">): Promise<Pick<CoderFigures, "linesChanged" | "rounds">> {
  const rounds = task.rounds.slice(1).map(({ round, trigger }) => ({ round, trigger }));
  if (task.merged === null) return { linesChanged: null, rounds };
  const files = await diffFileCountsIfPresent(runCommand, task.repo, `${task.merged}^`, task.merged);
  if (files === null) return { linesChanged: null, rounds };
  const linesChanged = files.reduce((total, file) => total + file.added + file.removed, 0);
  return { linesChanged, rounds };
}

/** The orchestrator's tasks cut by its `waves.add` calls, their longest `after` chain and its relay turns by outcome. */
export function orchestratorFigures(wave: Pick<WaveFile, "fold" | "events">, turns: WaveOrchestrator["turns"]): Pick<OrchestratorFigures, "tasksCut" | "longestChain" | "relays"> {
  const addedKeys = new Set(turns.flatMap((turn) => turn.calls.filter(isWavesAddCall).flatMap((call) => (call.arguments.tasks as Record<string, unknown>[]).map((task) => String(task.key)))));
  const cutTasks = wave.fold.tasks.filter((task) => addedKeys.has(task.key));
  const relayTurns = turns.filter((turn) => orchestratorTurnAt(wave.events, turn.began) === "relaying");
  const changed = relayTurns.filter((turn) => turn.calls.some((call) => PLAN_CHANGING_TOOLS.includes(call.name))).length;
  return { tasksCut: cutTasks.length, longestChain: longestAfterChain(cutTasks), relays: { changed, acknowledged: relayTurns.length - changed } };
}

/** The most tasks on one `after` chain among `tasks`, counting only waits on tasks among them; 0 for none. */
function longestAfterChain(tasks: readonly Pick<WaveFold["tasks"][number], "key" | "after">[]): number {
  const afterByKey = new Map(tasks.map((task) => [task.key, task.after]));
  const depthByKey = new Map<string, number>();
  const depth = (key: string): number => {
    const known = depthByKey.get(key);
    if (known !== undefined) return known;
    const waitedOn = (afterByKey.get(key) ?? []).filter((after) => afterByKey.has(after));
    const own = 1 + Math.max(0, ...waitedOn.map(depth));
    depthByKey.set(key, own);
    return own;
  };
  return Math.max(0, ...tasks.map((task) => depth(task.key)));
}

/** The reviewer's findings, verdicts and tokens over the wave's task and wave reviews; `repo` holds their trees. */
export async function reviewerFigures(repo: string, fold: Pick<WaveFold, "reviews" | "taskReviews">): Promise<ReviewerFigures> {
  const reviews = [...fold.taskReviews, ...fold.reviews];
  const findings: Record<Severity, number> = { blocker: 0, major: 0, minor: 0 };
  const verdicts = { approved: 0, rejected: 0, failed: 0 };
  for (const review of reviews) {
    verdicts[review.verdict] += 1;
    for (const finding of review.findings) findings[finding.severity] += 1;
  }
  const tokens = reviews.reduce((total, review) => total + usageTokens(review.usage), 0);
  const tokensPerReview = reviews.length === 0 ? null : tokens / reviews.length;
  return { findings, reviews: verdicts, tokensPerReview, changeFindings: await changeFindings(repo, fold.taskReviews) };
}

/** Blocker and major findings of rejected task reviews, and those whose file the task's next review's tree changed; `ledToChange` is null when a tree is gone. */
async function changeFindings(repo: string, taskReviews: readonly WaveTaskReview[]): Promise<ReviewerFigures["changeFindings"]> {
  let total = 0;
  let ledToChange: number | null = 0;
  for (const [index, review] of taskReviews.entries()) {
    if (review.verdict !== "rejected") continue;
    const actionable = review.findings.filter((finding) => CHANGE_SEVERITIES.includes(finding.severity));
    total += actionable.length;
    const next = taskReviews.slice(index + 1).find((later) => later.key === review.key);
    if (next === undefined || actionable.length === 0) continue;
    const changes = await diffFileCountsIfPresent(runCommand, repo, review.tree, next.tree);
    if (changes === null) {
      ledToChange = null;
      continue;
    }
    const changedPaths = new Set(changes.map((file) => file.path));
    if (ledToChange !== null) ledToChange += actionable.filter((finding) => changedPaths.has(finding.file)).length;
  }
  return { total, ledToChange };
}

/** A scout's tokens for its one report; null without a report or a known usage. */
export function scoutFigures(scout: Pick<ScoutView, "report" | "usage">): ScoutFigures {
  const tokensPerReport = scout.report === null || scout.usage === null ? null : usageTokens(scout.usage);
  return { tokensPerReport };
}
