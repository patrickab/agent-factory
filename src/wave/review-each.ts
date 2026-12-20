/**
 * Review per task: the wave's runner has the wave's reviewer judge each task resting `reviewing`, one after another
 * (`nextReview`, the runner's background review), and hands each recorded verdict to its task (`/factory reviewed`,
 * `handOverVerdicts`, at every look of the runner, independent of a review still running).
 * - The `task_review` event is recorded before the hand-over, so a runner that died after it hands it over again; the
 *   task applies a verdict only while it rests `reviewing` in that round, so a second hand-over changes nothing
 * - An approval is held until every task it is stacked on merged: a stacked task's merge rebases its own commits
 *   without its stack commit, so it must never land before them
 * - On Pi one reviewer session per wave (session id = the wave's id): model, prompt and tools stay the same at every
 *   resume, so the cached prefix holds; earlier tool results reach it as stubs and it calls the verdict tool
 * - With a t3 engine each review is a fresh thread (revoked after its run), so no earlier diff stays in its context:
 *   the prompt carries earlier verdicts and findings as text (`earlierVerdictLines`) and the contracts in full, and
 *   the thread answers with its handoff (`verdictEnding`)
 * - A review the runner's stop cut short records nothing
 * - Each run is in a pi-slot of the wave at the reviewed commit (detached) with the wave's `.deps` links, released
 *   after the run
 * - A task review whose change touches the commit's `review_preview.user_visible` runs inside its slot between the
 *   preview's start and stop (`review-preview.ts`); the fit pass never gets a preview
 * - A due review records its round's `review_wait` span (contract run-facts): from the task's `reviewing` state entry
 *   to the review's start, before the reviewer waits for its slot (that wait is the reviewer's own `slot_wait`)
 */
import { join } from "node:path";
import { compose, type ContextInputs } from "../agents/context-launcher.ts";
import { deliveredUses, taskMap } from "../agents/context-map.ts";
import { recordMapUse } from "../agents/map-use.ts";
import { loadTaskFiles } from "../base/config.ts";
import { readFile } from "node:fs/promises";
import { contractsByStability, readContract, stampOf, type ContractFacts } from "./contracts.ts";
import { proofView } from "./gates-prove.ts";
import { changeId, git, taskBase, treeDiff, type TaskDiff } from "../base/git.ts";
import { liveRunners, messageTask, type RunnerEnv } from "../task/launch.ts";
import { composedPrompt, withRoleSlot, type ComposedPrompt } from "../agents/role-child.ts";
import { gatesSection, runReviewer, STUB_PREFIX, verdictEnding, type ReviewerRun } from "../task/reviewer.ts";
import { connectEngine } from "../base/engine.ts";
import type { Exec } from "../base/run.ts";
import { sessionFile } from "../agents/agent-runs.ts";
import { sessionEntries } from "../task/session-inbox.ts";
import { recordRunFact } from "../base/run-facts.ts";
import type { Finding } from "../answers.ts";
import { approvedFrom, type StateData, type Task, followUpMessages, type GateData, rejectingLines, type ReviewData, type ReviewStatus } from "../task/state.ts";
import { tasksById, taskLogPath, type TaskRecord } from "../task/tasks.ts";
import { errorText, isBusy, NO_USAGE, oneLine } from "../base/util.ts";
import { taskMarkdown } from "../task/task-shape.ts";
import { loadSettings, resolveSettings, roleTier } from "../base/settings.ts";
import type { NewWaveEvent, WaveFold, WaveTaskReview } from "./wave-record.ts";
import { waveReviewsDir, appendWaveEvents, waveSlotDependencies } from "./wave-store.ts";
import { stackOf, type TaskStates } from "./wave-tasks.ts";
import { saveDeadTaskWork } from "../task/merge.ts";
import type { PiSlot } from "../pool/pi-slots.ts";
import { previewInstruction, recordedUiChecks, withTaskPreview, type PreviewState, type TaskPreviewRequest } from "./review-preview.ts";

/** How often one runner process hands one verdict to its task before the wave blocks (`waves.retry` starts a new process). */
const DELIVERIES = 3;
const BUSY_WAIT_MS = 200;

export interface ReviewEachDeps {
  exec: Exec;
  /** True once the runner stops or the step is cancelled: a review cut short records nothing. */
  cancelled: () => boolean;
  env?: RunnerEnv;
  log: (text: string) => void;
  /** The hand-overs of this process that did not end in `busy`, `<task id>:<round>` -> how often and why the last one failed. */
  delivered: Map<string, { tries: number; why: string | null }>;
}

/** The tests the gate proof of the wave's base found flaky: their failures are no finding against the wave. */
async function proofFlakySection(fold: WaveFold): Promise<string[]> {
  const flaky = fold.proof === undefined ? [] : (await proofView(fold.proof)).flaky;
  if (flaky.length === 0) return [];
  return ["", `## Flaky on ${fold.target} before the wave (its gate proof)`, "", ...flaky.map((name) => `- ${name}`)];
}

/**
 * The wave's contracts as prompt lines (none without contracts; a pointer in a resumed Pi session when their text is
 * unchanged since the last review) and the hash of their text (null: none).
 */
async function contractsSection(fold: WaveFold, isThread: boolean): Promise<{ lines: string[]; hash: string | null }> {
  const names = fold.contracts ?? [];
  if (fold.plan === null || names.length === 0) return { lines: [], hash: null };
  const all: ContractFacts = new Map();
  const blocks: string[] = [];
  for (const name of contractsByStability(names)) {
    const facts = await readContract(fold.plan, name);
    for (const [path, text] of [...facts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      all.set(path, text);
      blocks.push(`### ${path}\n\n${text}\n`);
    }
  }
  const hash = stampOf(all).hash;
  const reviews = fold.taskReviews;
  if (!isThread && reviews.length > 0 && reviews.at(-1)?.contracts === hash) return { lines: ["", "## The wave's contracts", "", "Unchanged since your last review: they are above."], hash };
  return { lines: ["", "## The wave's contracts (they win over the request)", "", blocks.join("\n")], hash };
}

type EarlierVerdict = { label: string; verdict: string; findings: readonly Finding[] };

/**
 * A fresh reviewer thread's view of earlier reviews, as text: each one's verdict and findings, never a diff (a
 * reviewer's context holds no diff of an earlier round).
 */
function earlierVerdictLines(reviews: readonly EarlierVerdict[]): string[] {
  if (reviews.length === 0) return [];
  return ["", "## Your earlier verdicts", "", ...reviews.flatMap(({ label, verdict, findings }) => [
    `### ${label}: ${verdict}`,
    ...findings.map((finding) => `- [${finding.severity}] ${finding.file}${finding.line === null ? "" : `:${finding.line}`}: ${finding.text}`),
    "",
  ])];
}

/** The fit pass's earlier reviews: each started task's last verdict, then the wave's earlier fit rounds. */
function fitHistory(fold: WaveFold): EarlierVerdict[] {
  const lastPerTask = fold.tasks.filter((task) => task.started).flatMap((task) => {
    const last = fold.taskReviews.filter((review) => review.key === task.key).at(-1);
    return last === undefined ? [] : [{ label: `Task ${task.key}, round ${last.round}`, ...last }];
  });
  const fitRounds = fold.reviews.map((review) => ({ label: `Wave review round ${review.round}`, ...review }));
  return [...lastPerTask, ...fitRounds];
}

/** A run of the wave's reviewer session with its verdict: only a blocker or major finding rejects. */
export type WaveReviewerRun = ReviewerRun & { verdict: "approved" | "rejected" | "failed" };

/** A task review's preview: the commit's declaration and this review's browser session and screenshot directory. */
type ReviewPreviewInput = Pick<TaskPreviewRequest, "declaration" | "taskId" | "session" | "screenshots">;

/**
 * Resumes the wave's reviewer session, in a pi-slot at `commit`, on the prompt `prompt` builds for the slot's folder,
 * with `diff` behind `read_diff`: the same directory, model and tools at every resume. `taskId` the task under review
 * (null: the wave's fit pass), its change from `base` on; `preview` runs around a task review (`withTaskPreview`).
 * Null when cut short.
 */
async function runWaveReviewer(fold: WaveFold, prompt: (folder: string, preview: PreviewState | null) => Promise<ComposedPrompt>, review: { diff: TaskDiff; changed: readonly string[]; diffName: string; commit: string; base: string }, taskId: string | null, deps: ReviewEachDeps, preview?: ReviewPreviewInput): Promise<(WaveReviewerRun & { preview: PreviewState | null }) | null> {
  const dir = waveReviewsDir(fold.id);
  // The wave's base: the same role prompt at every resume of the session.
  const { prompts } = await loadTaskFiles(deps.exec, fold.repo, fold.base);
  const values: Record<string, string> = { FACTORY_REVIEW_WAVE: fold.id };
  if (taskId !== null) values.FACTORY_REVIEW_TASK = taskId;
  if (fold.plan !== null) values.FACTORY_REVIEW_PLAN = fold.plan;
  // DECISION GATE: Wave reviewer tier: factory, the repo's `reviewer` role tier at each resume; no thinking level (Pi default)
  const settings = resolveSettings([await loadSettings(fold.repo)]);
  const tier = roleTier(settings, "reviewer");
  const agent = { tier, model: settings.models[tier], thinking: null };
  const { diff, changed, diffName, base } = review;
  const slotRequest = { repo: fold.repo, checkout: { commit: review.commit }, dependencies: waveSlotDependencies(fold), owner: { kind: "wave" as const, id: fold.id }, child: false, session: { dir, id: fold.id }, cancelled: deps.cancelled, saveDeadHolderWork: saveDeadTaskWork };
  const reviewIn = async (slot: PiSlot, folder: string, previewState: PreviewState | null) => {
    const composed = await prompt(folder, previewState);
    const previewValues = previewState?.isReady ? previewState.values : {};
    const run = await runReviewer({ slot, dir, sessionId: fold.id, agentRole: "reviewer", handle: `reviewer:${fold.id}`, caller: { kind: "wave", id: fold.id }, agent, rolePrompt: prompts.reviewer, prompt: composed.text, promptParts: composed.parts, diff, changed, diffName, base, values: { ...values, ...previewValues }, cancelled: deps.cancelled, log: deps.log });
    return { ...run, preview: previewState };
  };
  const run = await withRoleSlot(slotRequest, (slot, folder) =>
    preview === undefined ? reviewIn(slot, folder, null) : withTaskPreview({ ...preview, changed, folder }, deps, (previewState) => reviewIn(slot, folder, previewState)),
  );
  if (run === null || run.status === "aborted") return null;
  return { ...run, verdict: run.status !== "ok" ? "failed" : approvedFrom(run.status, run.findings) ? "approved" : "rejected" };
}

/**
 * The wave reviewer's first message in `folder` (the reviewed tree): the map of the `reviewed` paths before `inputs`;
 * its delivered overviews are recorded in the wave's plan.
 */
async function reviewerPrompt(role: "reviewer" | "reviewer-fit", fold: WaveFold, folder: string, reviewed: readonly string[], inputs: Omit<ContextInputs, "root">): Promise<ComposedPrompt> {
  const map = await taskMap(folder, reviewed);
  const context = await compose(role, { root: folder, ...map.inputs, ...inputs });
  await recordMapUse(fold.plan, deliveredUses(map.delivered, "reviewer", fold.id));
  return composedPrompt(context);
}

/**
 * Runs the reviewer on the task `key` in its `round` and answers the `task_review` event; null when cut short. A
 * change an earlier round's review approved (same patch id, e.g. only rebased) is approved again without a reviewer.
 */
async function reviewTask(fold: WaveFold, key: string, record: TaskRecord, round: number, deps: ReviewEachDeps): Promise<NewWaveEvent | null> {
  const spec = fold.tasks.find((task) => task.key === key);
  if (spec === undefined) return null;
  const { exec } = deps;
  const entries = (await sessionEntries(await sessionFile({ dir: record.sessionDir, id: record.sessionId }))) as { type: string; customType?: string; data?: GateData }[];
  const taskEntry = entries.find((entry) => entry.customType === "factory-task")?.data as Pick<Task, "baseSha"> | undefined;
  const commit = await git(exec, fold.repo, ["rev-parse", `refs/heads/${record.branch}`]);
  const base = await taskBase(exec, fold.repo, { mainBranch: fold.branch, baseSha: taskEntry?.baseSha ?? "" }, commit);
  const tree = await git(exec, fold.repo, ["rev-parse", `${commit}^{tree}`]);
  const change = await changeId(exec, fold.repo, base, tree);
  const reviews = fold.taskReviews.filter((review) => review.taskId === record.id && review.round < round);
  const approved = reviews.find((review) => review.verdict === "approved" && review.change === change);
  if (approved !== undefined) {
    deps.log(`task ${key} round ${round}: its change is the one approved in round ${approved.round}`);
    const { contracts, sessionId, agent, status, findings, uiChecks } = approved;
    return { kind: "task_review", key, taskId: record.id, round, tree, base, change, contracts, sessionId, agent, verdict: "approved", status, findings, uiChecks, usage: NO_USAGE, wallMs: 0 };
  }
  const previous = reviews.at(-1);
  const since = previous !== undefined && previous.base === base ? previous : null;
  const diff = await treeDiff(exec, fold.repo, since?.tree ?? base, tree);
  // A finding's `unchanged` claim is checked against the task's whole change, not the incremental diff.
  const changed = since === null ? diff.paths : (await git(exec, fold.repo, ["diff", "--name-only", base, tree])).split("\n").filter((path) => path !== "");
  const isThread = (await connectEngine(deps.log)) !== null;
  const contracts = await contractsSection(fold, isThread);
  const followUps = followUpMessages(entries);
  // The gates of the task's last gated round: the state under review passed them.
  const gates = entries.filter((entry) => entry.customType === "factory-gate").map((entry) => entry.data!);
  const lastGates = gates.filter((gate) => gate.round === gates.at(-1)?.round);
  const text = (lines: string[]): string => lines.join("\n").trim();
  const earlier = isThread
    ? ["This review starts afresh: judge this task from read_diff and its files.", ...earlierVerdictLines(reviews.map((review) => ({ label: `Round ${review.round}`, ...review })))]
    : [`Earlier tool results in this session are stubs starting with ${STUB_PREFIX}: judge this task from read_diff and its files. Your own earlier verdicts on it stay above.`];
  const prompt = async (folder: string, preview: PreviewState | null) => reviewerPrompt("reviewer", fold, folder, changed, {
    contracts: text(contracts.lines),
    request: taskMarkdown(spec),
    followUps: followUps.map((message, index) => `### Message ${index + 1}\n\n${message}`).join("\n\n"),
    gates: text(gatesSection(lastGates)),
    flaky: text(await proofFlakySection(fold)),
    instruction: text([
      `Review task ${key} "${spec.title}", round ${round}, of the wave "${fold.title}" (it merges into ${fold.branch}).`,
      `Its worktree is ${folder}: read its files there by absolute path. read_diff shows ${since === null ? "its whole change against its base" : `what changed since the tree you judged in its round ${since.round}`}; it is the only diff you get.`,
      ...earlier,
      ...previewInstruction(preview),
      `Only blocker and major findings send the task back to its coder; minor ones are kept and never start a round. Finish with ${verdictEnding(isThread)}.`,
    ]),
  });
  deps.log(`review of task ${key}, round ${round}`);
  const reviewName = `${key}-round-${round}`;
  const { config } = await loadTaskFiles(exec, fold.repo, commit);
  const previewInput = { declaration: config.review_preview, taskId: record.id, session: `review-${record.id}-${round}`, screenshots: join(waveReviewsDir(fold.id), "screenshots", reviewName) };
  const run = await runWaveReviewer(fold, prompt, { diff, changed, diffName: reviewName, commit, base }, record.id, deps, previewInput);
  if (run === null) return null;
  const { sessionId, agent, verdict, status, findings, usage, wallMs } = run;
  const tests = "tests" in spec ? spec.tests : [];
  const uiProves = tests.filter((test) => test.kind === "ui").map((test) => test.proves);
  const uiChecks = recordedUiChecks(run.preview, uiProves, run.uiChecks);
  return { kind: "task_review", key, taskId: record.id, round, tree, base, change, contracts: contracts.hash, sessionId, agent, verdict, status, findings, uiChecks, usage, wallMs };
}

/**
 * The end of a wave's review: one pass of the wave's reviewer session on how its tasks fit together, the wave's
 * whole change (`diff`, against the target) behind `read_diff`. Null when cut short.
 */
export async function reviewFit(fold: WaveFold, input: { root: string; round: number; diff: TaskDiff; gates: GateData[] }, deps: ReviewEachDeps): Promise<WaveReviewerRun | null> {
  const isThread = (await connectEngine(deps.log)) !== null;
  const contracts = await contractsSection(fold, isThread);
  const text = (lines: string[]): string => lines.join("\n").trim();
  const earlier = isThread
    ? ["You judged each task on its own in reviews before this one; their last verdicts and the earlier wave review rounds follow.", ...earlierVerdictLines(fitHistory(fold))]
    : [`You judged each task on its own above (earlier tool results are stubs starting with ${STUB_PREFIX}).`];
  const prompt = async (folder: string) => reviewerPrompt("reviewer-fit", fold, folder, input.diff.paths, {
    contracts: text(contracts.lines),
    goal: fold.goal,
    request: fold.request,
    tasks: fold.tasks.filter((task) => task.started).map((task) => `- ${task.key}: ${task.title}`).join("\n"),
    gates: text(gatesSection(input.gates)),
    flaky: text(await proofFlakySection(fold)),
    instruction: text([
      `Review how the tasks of the wave "${fold.title}" fit together (wave review round ${input.round}): every task is done and merged into ${fold.branch}, the wave is rebased onto ${fold.target} and its merge_gates passed.`,
      `Its review folder is ${folder}: read its files there by absolute path. read_diff shows the wave's whole change against ${fold.target}; it is the only diff you get.`,
      ...earlier,
      `Judge now only what lies between the tasks: interfaces that do not match, the same thing built twice, one task undoing another, a piece of the goal or request no task covered.`,
      `Only blocker and major findings count; the factory turns them into one fix: task of the wave. Finish with ${verdictEnding(isThread)}.`,
    ]),
  });
  deps.log(`fit pass, wave review round ${input.round}`);
  // A role folder never has a branch checked out: the fit pass runs in a slot of its own at the review folder's HEAD.
  const commit = await git(deps.exec, input.root, ["rev-parse", "HEAD"]);
  return runWaveReviewer(fold, prompt, { diff: input.diff, changed: input.diff.paths, diffName: `wave-round-${input.round}`, commit, base: input.diff.base }, null, deps);
}

/** The `fix:` task of a fit pass's blocker and major findings. */
export function fitFix(round: number, findings: readonly Finding[]): { title: string; request: string } {
  return {
    title: `fix: how the wave's tasks fit together (wave review round ${round})`,
    request: [`The wave's reviewer, judging how the wave's tasks fit together, found:`, "", rejectingLines(findings), "", "Fix them on the wave's branch; your change is reviewed like every task's."].join("\n"),
  };
}

/** The `/factory reviewed` command of a recorded review. */
export function reviewedCommand(review: WaveTaskReview, sessionFilePath: string | null): string {
  const data: ReviewData = {
    round: review.round,
    status: review.status as ReviewStatus,
    approved: review.verdict === "approved",
    findings: review.findings,
    uiChecks: review.uiChecks,
    model: review.agent.model,
    sessionFile: sessionFilePath,
    usage: review.usage,
    wallMs: review.wallMs,
  };
  return `/factory reviewed ${JSON.stringify({ round: review.round, review: data })}`;
}

/** A started task resting `reviewing` in `round`, its runner ended; `since`: when it was handed to review. */
type RestingTask = { key: string; record: TaskRecord; round: number; since: string };

/** The started tasks resting `reviewing`, in declaration order; one whose runner still ends pokes the wave once it rests. */
async function restingTasks(fold: WaveFold, states: TaskStates): Promise<RestingTask[]> {
  const waiting = fold.tasks.filter((task) => task.started && states.get(task.key) === "reviewing");
  if (waiting.length === 0) return [];
  const records = await tasksById();
  const resting: RestingTask[] = [];
  for (const task of waiting) {
    const record = records.get(task.id);
    if (record === undefined) continue;
    const states = await sessionEntries(await sessionFile({ dir: record.sessionDir, id: record.sessionId }), "factory-state");
    const last = states.at(-1);
    const state = last?.data as StateData | undefined;
    if (state?.state !== "reviewing") continue;
    if ((await liveRunners(record)).length > 0) continue;
    resting.push({ key: task.key, record, round: state.round, since: String(last?.timestamp) });
  }
  return resting;
}

const recordedReview = (fold: Pick<WaveFold, "taskReviews">, { record, round }: RestingTask) => fold.taskReviews.find((review) => review.taskId === record.id && review.round === round);

/**
 * The review of the first task resting `reviewing` whose round has no recorded verdict, null when none waits. The
 * review records its verdict and answers true, false when cut short.
 */
export async function nextReview(fold: WaveFold, states: TaskStates, deps: ReviewEachDeps): Promise<(() => Promise<boolean>) | null> {
  const due = (await restingTasks(fold, states)).find((task) => recordedReview(fold, task) === undefined);
  if (due === undefined) return null;
  return async () => {
    const coder = `${due.record.role ?? "coder"}:${due.record.id}`;
    await recordRunFact({ fact: "span", wave: fold.id, kind: "review_wait", agent: coder, startedAt: due.since, endedAt: new Date().toISOString() });
    const event = await reviewTask(fold, due.key, due.record, due.round, deps);
    if (event === null) return false;
    await appendWaveEvents(fold.id, (now) => (recordedReview(now, due) === undefined ? [event] : null));
    return true;
  };
}

/**
 * Hands each task resting `reviewing` its recorded verdict when it may receive it: a rejection at once, an approval
 * once every task it is stacked on merged. True when it handed one over (or found its task's lock busy: look again),
 * else the detail that blocks the wave: a verdict whose hand-overs ran out of tries.
 */
export async function handOverVerdicts(fold: WaveFold, states: TaskStates, deps: ReviewEachDeps): Promise<boolean | string> {
  let isHandedOver = false;
  for (const task of await restingTasks(fold, states)) {
    const review = recordedReview(fold, task);
    if (review === undefined) continue;
    const blocked = await handOver(fold, states, task, review, deps);
    if (typeof blocked === "string") return blocked;
    isHandedOver ||= blocked;
  }
  return isHandedOver;
}

/** One hand-over of `review` to its task, unless held for its stack: whether it tried, or the detail that blocks the wave. */
async function handOver(fold: WaveFold, states: TaskStates, { key, record, round }: RestingTask, review: WaveTaskReview, deps: ReviewEachDeps): Promise<boolean | string> {
  const stack = review.verdict === "approved" ? stackOf(fold, key, states) : [];
  if (stack.length > 0) {
    deps.log(`task ${key} round ${round}: approved, held until ${stack.join(", ")} merged`);
    return false;
  }
  const handled = `${record.id}:${round}`;
  const sent = deps.delivered.get(handled) ?? { tries: 0, why: null };
  if (sent.tries >= DELIVERIES) {
    const why = sent.why ?? (await readFile(taskLogPath(record.id), "utf8").catch(() => "")).trim().split("\n").at(-1) ?? "";
    return `the verdict for task ${key} (round ${round}) could not be handed over after ${DELIVERIES} tries (${oneLine(why) || "no reason"}); waves.retry tries again`;
  }
  const file = await sessionFile({ dir: waveReviewsDir(fold.id), id: fold.id });
  // `busy`: the task's last runner has not released its lock yet; no try used up. A runner that started and ended
  // with the task still reviewing is one, found at the next look.
  let why: string | null = null;
  let busy = false;
  await messageTask(record, reviewedCommand(review, file), deps.env).catch((error: unknown) => {
    busy = isBusy(error);
    why = oneLine(errorText(error));
    deps.log(`handing task ${key} its verdict: ${why}`);
  });
  if (busy) await Bun.sleep(BUSY_WAIT_MS);
  else deps.delivered.set(handled, { tries: sent.tries + 1, why });
  deps.log(`task ${key} round ${round}: ${review.verdict}`);
  return true;
}
