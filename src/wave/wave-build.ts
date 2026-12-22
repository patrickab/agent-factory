/**
 * The wave runner's stages orchestrating and building: one loop of looks (`build`) for both. Each look hands over the
 * recorded verdicts that may go out, starts the tasks that may start, and starts in the background (`wave-process.ts`)
 * the orchestrator turn and the task review due when none of its kind runs: a turn or a review never holds up a start
 * or a hand-over, and each pokes the wave when it ends.
 * - The turn picked: a coder's open question, a ruling on a blocked task, the orchestrating turn (stage
 *   `orchestrating`, not while it awaits the supervisor's answer), a relay turn for anything untold (messages, contract
 *   changes, coders' handoffs: contract coder-handoffs, branch syncs with a message: contract target-sync); none when
 *   the recorded stage left the look's (a turn that ended during the look blocked the wave)
 * - The wave reviews only once no background job runs and nothing is untold: its orchestrator may still add tasks
 * - An answer that reaches a coder records the coder's `answer_wait` span (contract run-facts) from its `waiting_answer` state on
 * The runner entry hands down the `factory` tool, the plan's document and `orchestration_done`'s effect on a thread's
 * closing (actions/, plan/ and pi/ lie above wave).
 */
import { answerQuestion, relayChanges, ruleOn, runOrchestrator, untoldItems, type OrchestratingSituation, type RecordClosing, type TurnDeps } from "./orchestrator.ts";
import { waveTaskViews } from "./wave-views.ts";
import { afterLook } from "./wave-queue.ts";
import { proofGate } from "./wave-proof-gate.ts";
import { startWaveTasks } from "./wave-task-start.ts";
import { undoConflictBranch } from "./wave-fixes.ts";
import { handOverVerdicts, nextReview } from "./review-each.ts";
import type { Finding, WaveReason, WaveStage } from "../answers.ts";
import { errorText, FactoryError, oneLine, short } from "../base/util.ts";
import { awaitsOrchestratorAnswer, awaitsRuling, isRoundsBlock, openOrchestratorQuestionIndex, orchestratedGoal, waveFinal, type NewWaveEvent, type WaveEvent, type WaveFold } from "./wave-record.ts";
import { appendWaveEvents, readWave, listWaves, noteToSupervisor } from "./wave-store.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { cancelTask } from "./wave-task-steps.ts";
import type { TaskView } from "../task/task-views.ts";
import { tasksById } from "../task/tasks.ts";
import { allCancelled, readyForReview, stackOf, strandedKeys, stuckKeys, type TaskStates, waveTaskState } from "./wave-tasks.ts";
import { type FactoryToolCall, type Next, runner, stopping, stopped, log, type Chooser, choice, moveStage, reviewEachDeps, isJobRunning, runInBackground } from "./wave-process.ts";
import { OUTPUT_LIMIT_REASON } from "../task/output-limits.ts";
import { recordRunFact } from "../base/run-facts.ts";

/** Reads the plan's document of an orchestrated wave (`plan-stage.ts`, handed down by the runner entry). */
type PlanDocumentOf = (fold: WaveFold) => Promise<string | null>;

/** An orchestrator turn as a background job; it answers true: its end frees the turn for the next. */
type TurnJob = () => Promise<boolean>;

/**
 * One look at a wave `orchestrating` or `building`. A failed launch blocks a building wave (an orchestrating one leaves
 * it to `building`); tasks that can never start while nothing else runs make the runner rest (the stage's detail names
 * them, once); an orchestrating wave that awaits the supervisor's answer rests until `waves.message` answers it.
 */
export async function build(fold: WaveFold, callTool: FactoryToolCall, planDocumentOf: PlanDocumentOf, recordClosing: RecordClosing): Promise<Next> {
  const { id, stage } = fold;
  const { states, views } = await waveTaskViews(fold);
  const move = async (to: WaveStage, reason: WaveReason | null, detail: string | null = null) => ((await moveStage(fold, stage, choice(to, reason, detail))) === null ? "again" : "rest");
  if (stage === "building") {
    // A cancelled or removed conflict task left the branch on the target's tip: back to its own, and blocked.
    const undone = await undoConflictBranch(fold, states);
    if (undone !== null) return move("blocked", "conflict", undone);
    if (allCancelled(fold, states)) return move("cancelled", null);
  }
  const env = process.env;
  const reviewDeps = { ...reviewEachDeps, env, log: (text: string) => log(id, text) };
  const handedOver = await handOverVerdicts(fold, states, reviewDeps);
  if (typeof handedOver === "string") return move("blocked", "infra", handedOver);
  const started = await startTasks(fold);
  if (typeof started !== "boolean") return move("blocked", started.reason, started.detail);
  // A stopping runner started what it could not stop; it judges nothing more.
  if (stopping) return "wait";
  const isStrandedCancelled = await stopStrandedTasks(fold, states, env);
  if (!isJobRunning("turn")) {
    const turn = await dueOrchestratorTurn(fold, states, views, callTool, planDocumentOf, recordClosing);
    if (turn !== null) runInBackground(id, "turn", turn);
  }
  if (!isJobRunning("review")) {
    const review = await nextReview(fold, states, reviewDeps);
    if (review !== null) runInBackground(id, "review", review);
  }
  if (handedOver || started || isStrandedCancelled) return "again";
  if (isJobRunning()) return "wait";
  if (stage === "orchestrating") return "rest";
  if (readyForReview(fold, states)) return reviewWhenStackMerged(fold, move);
  const stuck = stuckKeys(fold, states);
  if (stuck.length === 0) return "wait";
  const detail = `${stuck.length === 1 ? "task" : "tasks"} ${stuck.join(", ")} can never start (a task waited for was cancelled or removed) and no task runs: waves.add (which drops them) or waves.cancel`;
  const isWritten = await sayWhileBuilding(id, detail);
  log(id, `${detail}${isWritten ? " (recorded)" : ""}; resting`);
  return "rest";
}

/** Records `detail` on the building wave unless it says so already; answers whether it wrote it. */
async function sayWhileBuilding(id: string, detail: string): Promise<boolean> {
  const written = await appendWaveEvents(id, (now) => (now.stage === "building" && now.detail !== detail ? [{ kind: "stage", stage: "building", reason: null, detail }] : null));
  return written !== null;
}

/** A wave whose tasks are all final: it reviews, or waits while a wave it is stacked on has not merged. */
async function reviewWhenStackMerged(fold: WaveFold, move: (to: WaveStage, reason: WaveReason | null) => Promise<Next>): Promise<Next> {
  const { stackedOn } = await afterLook(fold);
  if (stackedOn.length === 0) {
    await move("reviewing", null);
    return "again";
  }
  const holdDetail = `its tasks are done; it reviews once the waves it comes after merged: ${stackedOn.map(short).join(", ")}`;
  if (await sayWhileBuilding(fold.id, holdDetail)) log(fold.id, holdDetail);
  return "wait";
}

/**
 * Starts the wave's tasks that may start once its gate proof passed: whether any started, else the block of a
 * building wave (a failed proof, a failed launch); an orchestrating wave leaves both to `building`.
 */
async function startTasks(fold: WaveFold): Promise<boolean | { reason: WaveReason; detail: string }> {
  const { id } = fold;
  const isBuilding = fold.stage === "building";
  const gate = await proofGate(fold);
  if (gate.state === "failed") return isBuilding ? { reason: "gates", detail: gate.detail } : false;
  if (gate.state === "running") {
    const proofDetail = `its tasks start once the gate proof ${short(gate.id)} of ${fold.target} passed`;
    if (isBuilding && (await sayWhileBuilding(id, proofDetail))) log(id, proofDetail);
    return false;
  }
  try {
    const started = await startWaveTasks(id, process.env, stopped.signal);
    if (started.length > 0) log(id, `started ${started.join(", ")}`);
    return started.length > 0;
  } catch (error) {
    // A launch that failed: as `tasks.start` would tell its caller, the wave tells the supervisor.
    if (!(error instanceof FactoryError) || (error.code !== "refused" && error.code !== "failed")) throw error;
    if (isBuilding) return { reason: "infra", detail: `${error.message}; waves.retry starts it again` };
    log(id, `starting an orchestrated task: ${errorText(error)}`);
    return false;
  }
}

const turnDeps = (id: string, recordClosing: RecordClosing): TurnDeps => ({ cancelled: () => stopping || runner.cancelled, signal: stopped.signal, log: (text: string) => log(id, text), recordClosing });

// DECISION GATE: Which orchestrator turn runs next (question, ruling, orchestrating, relay): factory, from the wave's fold and log
/** The orchestrator turn due on an orchestrated wave, null when none is. */
async function dueOrchestratorTurn(fold: WaveFold, states: TaskStates, views: ReadonlyMap<string, TaskView>, callTool: FactoryToolCall, planDocumentOf: PlanDocumentOf, recordClosing: RecordClosing): Promise<TurnJob | null> {
  if (fold.goal === undefined) return null;
  const { fold: now, events } = await readWave(fold.id);
  // A turn that ended during this look may have moved the wave: the pickers read the fold of now, and no turn on a stale stage.
  if (now.stage !== fold.stage) return null;
  const deps = turnDeps(fold.id, recordClosing);
  return questionTurn(now, views, events, callTool, deps) ?? rulingTurn(now, views, events, recordClosing) ?? orchestratingTurn(now, events, planDocumentOf, deps) ?? (await relayTurn(now, states, events, deps));
}

/**
 * A coder's open question: one turn, whose answer goes to the coder as the orchestrator's call (`tasks.message` naming
 * the task by key, a decision of the wave's session); a question it passes on, or leaves unanswered, waits for the
 * supervisor (an orchestrator note on the task since it asked).
 */
function questionTurn(fold: WaveFold, views: ReadonlyMap<string, TaskView>, events: readonly WaveEvent[], callTool: FactoryToolCall, deps: TurnDeps): TurnJob | null {
  const { plan } = fold;
  if (plan === null) return null;
  const isPassedOn = (task: TaskView) => events.some((event) => event.kind === "note" && event.by === "orchestrator" && event.taskId === task.id && event.at >= (task.at ?? ""));
  const asked = [...views].find(([, task]) => task.state === "waiting_answer" && !task.running && task.question !== null && !isPassedOn(task));
  if (asked === undefined) return null;
  const [key, task] = asked;
  const question = { id: task.id, key, question: task.question as string };
  // SAFETY: a task waiting for an answer has a state, so the time of its state entry.
  const askedAt = task.at as string;
  return async () => {
    const turn = await answerQuestion({ ...fold, plan }, question, deps);
    if (turn === null || turn.passedOn) return true;
    if (turn.answer === "" || turn.edited.length > 0) await noteToSupervisor(fold.id, `The orchestrator gave no answer to: ${question.question}`, task.id, "orchestrator");
    else {
      await callTool({ action: "tasks.message", key, text: turn.answer }, "orchestrator", { wave: fold.id });
      await recordRunFact({ fact: "span", wave: fold.id, kind: "answer_wait", agent: task.contextHandles.coder, startedAt: askedAt, endedAt: new Date().toISOString() });
    }
    return true;
  };
}

/** The wave's first task blocked after its rounds that its orchestrator has not ruled on: one ruling turn. */
function rulingTurn(fold: WaveFold, views: ReadonlyMap<string, TaskView>, events: readonly WaveEvent[], recordClosing: RecordClosing): TurnJob | null {
  const blocked = [...views].find(([key, task]) => isRoundsBlock(task) && awaitsRuling(events, key, task.at ?? ""));
  if (blocked === undefined) return null;
  const [key, task] = blocked;
  const findings = (task.review?.findings ?? []).map(findingLine);
  const handoff = task.reason === OUTPUT_LIMIT_REASON ? (task.lastMessage ?? "") : "";
  const detail = [task.reason ?? "", task.failure ?? "", handoff, ...findings].filter((line) => line !== "").join("\n");
  return async () => {
    await rule(fold, { id: task.id, key }, detail, recordClosing);
    return true;
  };
}

/** The orchestrating turn of a wave `orchestrating`, unless it waits for the supervisor's answer. */
function orchestratingTurn(fold: WaveFold, events: readonly WaveEvent[], planDocumentOf: PlanDocumentOf, deps: TurnDeps): TurnJob | null {
  if (fold.stage !== "orchestrating" || awaitsOrchestratorAnswer(fold, events)) return null;
  return async () => {
    await orchestrate(fold, planDocumentOf, deps);
    return true;
  };
}

/**
 * One turn of the wave's own orchestrator on its goal. A goal changed after a finished turn is told the goal before and
 * the tasks. It builds once the orchestrator called `orchestration_done` with the wave holding a task, stays
 * orchestrating when the goal changed during the turn; else it is blocked (`waves.retry` runs it again).
 * A turn ending with `orchestration_done` and no task leaves the wave waiting on the orchestrator's open question (the
 * factory asks it from the turn's closing when the turn asked none); the runner rests until `waves.message` answers it.
 */
async function orchestrate(fold: WaveFold, planDocumentOf: PlanDocumentOf, deps: TurnDeps): Promise<void> {
  const { id } = fold;
  const situation = await orchestratingSituation(fold);
  let planDocument: string | null;
  try {
    planDocument = await planDocumentOf(fold);
  } catch (error) {
    await moveStage(fold, "orchestrating", choice("blocked", "infra", `the plan's document: ${oneLine(errorText(error))}; waves.retry`));
    return;
  }
  if (fold.goal === undefined) throw new Error(`Wave ${id} has no goal to orchestrate`);
  const { goal } = fold;
  const run = await runOrchestrator({ ...fold, plan: fold.plan as string }, planDocument, deps, situation);
  if (run === null) return;
  const blocked = (why: string) => choice("blocked", "infra", `the orchestrator ${why}; waves.retry runs its turn again`);
  let choose: Chooser;
  if (run.edited.length > 0) choose = blocked("changed its worktree");
  else if (run.closing === null) choose = blocked("ended without orchestration_done");
  else {
    const { closing } = run;
    const orchestrated: NewWaveEvent[] = [{ kind: "orchestrated", ...closing, goal }];
    // Read after the turn: an `ask_supervisor` of the turn is in the log by now.
    const hasAsked = openOrchestratorQuestionIndex((await readWave(id)).events) !== -1;
    const reason = [closing.summary, ...(closing.deviations ?? [])].join("\n");
    const question: NewWaveEvent[] = hasAsked ? [] : [{ kind: "note", text: reason, taskId: null, by: "orchestrator" }];
    const waiting = choice("orchestrating", null, "the orchestrator added no task: it waits for the supervisor's answer (waves.message)", [...orchestrated, ...question]);
    choose = (now) => {
      if (now.goal !== fold.goal) return choice("orchestrating", null, null, orchestrated)(now);
      const isEmpty = now.tasks.length === 0;
      return isEmpty ? waiting(now) : choice("building", null, null, orchestrated)(now);
    };
  }
  await moveStage(fold, "orchestrating", choose);
}

/** The goal the orchestrator's last finished turn was given, the wave's tasks with their states and what runs on its target. */
async function orchestratingSituation(fold: WaveFold): Promise<OrchestratingSituation> {
  const before = orchestratedGoal(await readWave(fold.id));
  const { states } = await waveTaskViews(fold);
  const tasks = fold.tasks.map((task) => ({ key: task.key, title: task.title, state: waveTaskState(task, states) }));
  const openWaves = (await listWaves({ repo: fold.repo, scope: "open" })).filter((wave) => wave.fold.target === fold.target && !waveFinal(wave.fold.stage));
  const running = await Promise.all(
    openWaves.map(async (wave) => {
      const { states: waveStates } = await waveTaskViews(wave.fold);
      const started = wave.fold.tasks.filter((task) => task.started);
      const withStates = started.map((task) => ({ wave: wave.fold.tag, key: task.key, state: waveTaskState(task, waveStates), files: task.files ?? [] }));
      return withStates.filter((task) => task.state !== "done" && task.state !== "cancelled");
    }),
  );
  return { before, tasks, running: running.flat() };
}

/**
 * A building wave's relay turn on the messages, contract changes, coders' handoffs and branch syncs its orchestrator was not told;
 * several at once go into one turn. A relay that fails blocks the wave.
 */
async function relayTurn(fold: WaveFold, states: TaskStates, events: readonly WaveEvent[], deps: TurnDeps): Promise<TurnJob | null> {
  const { plan } = fold;
  if (plan === null || fold.stage !== "building") return null;
  if ((await untoldItems(fold, events)).isEmpty) return null;
  const tasks = fold.tasks.map((task) => ({ key: task.key, title: task.title, state: waveTaskState(task, states) }));
  return async () => {
    const relayed = await relayChanges({ ...fold, plan }, tasks, deps);
    if (relayed === false) await moveStage(fold, "building", choice("blocked", "infra", "the orchestrator's turn passing on messages, contract changes and handoffs failed; waves.retry runs it again"));
    return true;
  };
}

export const findingLine = (finding: Finding) => `- ${finding.severity} ${finding.file}${finding.line === null ? "" : `:${finding.line}`}: ${finding.text}`;

/**
 * The started tasks stacked on a cancelled task work on commits that never merge: each is cancelled as `tasks.cancel`
 * would, with one note to the supervisor (a cancelled task raises no notice). Answers whether it cancelled any.
 */
async function stopStrandedTasks(fold: WaveFold, states: TaskStates, env: RunnerEnv): Promise<boolean> {
  const stranded = strandedKeys(fold, states);
  if (stranded.length === 0) return false;
  const byKey = new Map(fold.tasks.map((task) => [task.key, task]));
  const isCancelled = (key: string) => {
    const task = byKey.get(key);
    return task === undefined || waveTaskState(task, states) === "cancelled";
  };
  // The session applies `/factory cancel` after the command returns: a task already noted is on its way out.
  const { events } = await readWave(fold.id);
  const isNoted = (taskId: string) => events.some((event) => event.kind === "note" && event.by === undefined && event.taskId === taskId);
  const records = await tasksById();
  let cancelledAny = false;
  for (const key of stranded) {
    const taskId = byKey.get(key)?.id as string;
    const record = records.get(taskId);
    // A task whose record is gone counts as cancelled already.
    if (record === undefined || isNoted(taskId)) continue;
    await cancelTask(record, env);
    const cancelledBelow = stackOf(fold, key, states).filter(isCancelled);
    await noteToSupervisor(fold.id, `Task ${key} was cancelled: it was stacked on the reviewed change of the cancelled task ${cancelledBelow.join(", ")}, whose commits never merge.`, taskId);
    cancelledAny = true;
  }
  return cancelledAny;
}

/**
 * One ruling turn of the plan's orchestrator on the block of `task` (null: the wave's rejection or failed suites), recorded as a `ruling`
 * once it ended: what it left unruled then reaches the supervisor (`notify.ts`). A turn cut short runs again.
 * - Its `orchestration_done` closing goes in an `orchestrated` event before the `ruling`, so the plan report reads the closing
 *   as it stands after the ruling; a ruling without one leaves the earlier closing standing
 */
export async function rule(fold: WaveFold, task: { id: string; key: string } | null, detail: string, recordClosing: RecordClosing): Promise<void> {
  const run = await ruleOn({ ...fold, plan: fold.plan as string }, task, detail, turnDeps(fold.id, recordClosing));
  if (run === null) return;
  const orchestrated: NewWaveEvent[] = run.closing === null ? [] : [{ kind: "orchestrated", ...run.closing, goal: fold.goal as string }];
  await appendWaveEvents(fold.id, [...orchestrated, { kind: "ruling", key: task?.key ?? null }]);
}
