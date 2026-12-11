/**
 * The wave runner's stages orchestrating and building: the orchestrator's turn, starting tasks, rulings, relays.
 * The runner entry hands down the `factory` tool and the plan's document (actions/ and plan/ lie above wave).
 */
import { existsSync } from "node:fs";
import { answerQuestion, relayChanges, ruleOn, runOrchestrator, type OrchestratingSituation } from "./orchestrator.ts";
import { isRedOnBase, waveTaskViews } from "./wave-views.ts";
import { afterLook } from "./wave-queue.ts";
import { proofGate } from "./wave-proof-gate.ts";
import { startWaveTasks } from "./wave-task-start.ts";
import { undoConflictBranch } from "./wave-fixes.ts";
import { reviewNext } from "./review-each.ts";
import type { Finding, WaveReason, WaveStage } from "../answers.ts";
import { errorText, FactoryError, oneLine, short } from "../base/util.ts";
import { awaitsOrchestratorAnswer, awaitsRuling, isRoundsBlock, openOrchestratorQuestionIndex, orchestratedGoal, waveFinal, untoldContractChanges, untoldMessages, type NewWaveEvent, type WaveFold } from "./wave-record.ts";
import { clearPoke, wavePokePath, appendWaveEvents, readWave, listWaves, noteToSupervisor } from "./wave-store.ts";
import type { RunnerEnv } from "../base/spawn.ts";
import { approveRestingTask, cancelTask } from "./wave-task-steps.ts";
import type { TaskView } from "../task/task-views.ts";
import { tasksById, type TaskRecord } from "../task/tasks.ts";
import { allCancelled, readyForReview, stackOf, strandedKeys, stuckKeys, type TaskStates, waveTaskState } from "./wave-tasks.ts";
import { MARKER_POLL_MS, type FactoryToolCall, type Next, runner, stopping, stopped, log, type Chooser, choice, moveStage, reviewEachDeps } from "./wave-process.ts";

/**
 * `orchestrating`: one turn of the wave's own orchestrator on its goal, after its coders' open questions. A goal changed after
 * a finished turn is told the goal before and the tasks. It builds once the orchestrator called `orchestration_done` with the wave
 * holding a task, stays orchestrating when the goal changed during the turn; else it is blocked (`waves.retry` runs it again).
 * A turn ending with `orchestration_done` and no task leaves the wave waiting on the orchestrator's open question (the
 * factory asks it from the turn's closing when the turn asked none); the runner rests until `waves.message` answers it.
 */
export async function orchestrate(fold: WaveFold, callTool: FactoryToolCall, planDocumentOf: (fold: WaveFold) => Promise<string | null>): Promise<Next> {
  const { id } = fold;
  if (awaitsOrchestratorAnswer(fold, (await readWave(id)).events)) return "rest";
  if (fold.tasks.length > 0) {
    const { views } = await waveTaskViews(fold);
    if (await answerQuestions(fold, views, callTool)) return "again";
  }
  const situation = await orchestratingSituation(fold);
  let planDocument: string | null;
  try {
    planDocument = await planDocumentOf(fold);
  } catch (error) {
    await moveStage(fold, "orchestrating", choice("blocked", "infra", `the plan's document: ${oneLine(errorText(error))}; waves.retry`));
    return "again";
  }
  if (fold.goal === undefined) throw new Error(`Wave ${id} has no goal to orchestrate`);
  const { goal } = fold;
  let isOrchestrating = true;
  const launching = launchWhileOrchestrating(id, () => isOrchestrating);
  const run = await runOrchestrator({ ...fold, plan: fold.plan as string }, planDocument, { cancelled: () => stopping || runner.cancelled, signal: stopped.signal, log: (text) => log(id, text) }, situation).finally(() => {
    isOrchestrating = false;
  });
  await launching;
  if (run === null) return "wait";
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
  return "again";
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

/** Starts the tasks the orchestrator adds (its `waves.add` pokes the wave) while its turn lasts; a failed launch is left to `build`. */
async function launchWhileOrchestrating(id: string, isOrchestrating: () => boolean): Promise<void> {
  while (isOrchestrating() && !stopping) {
    await clearPoke(id);
    try {
      const started = await startWaveTasks(id, process.env, stopped.signal);
      if (started.length > 0) log(id, `started ${started.join(", ")}`);
    } catch (error) {
      log(id, `starting an orchestrated task: ${errorText(error)}`);
    }
    while (isOrchestrating() && !stopping && !existsSync(wavePokePath(id))) await Bun.sleep(MARKER_POLL_MS);
  }
}

/**
 * `building`: the next stage once every task finished, else start what can start. A launch that fails blocks the
 * wave; tasks that can never start while nothing else runs make the runner rest (the stage's detail names them, once).
 */
export async function build(fold: WaveFold, callTool: FactoryToolCall): Promise<Next> {
  const { id } = fold;
  const { states, views } = await waveTaskViews(fold);
  // A cancelled or removed conflict task left the branch on the target's tip: back to its own, and blocked.
  const undone = await undoConflictBranch(fold, states);
  const move = async (to: WaveStage, reason: WaveReason | null, detail: string | null = null) => ((await moveStage(fold, "building", choice(to, reason, detail))) === null ? "again" : "rest");
  if (undone !== null) return move("blocked", "conflict", undone);
  if (allCancelled(fold, states)) return move("cancelled", null);
  // No review may begin while a change can still reach the coders.
  const relayed = await relayUntoldChanges(fold, states);
  if (relayed === true) return "again";
  if (relayed === null) return "wait";
  if (relayed === false) return move("blocked", "infra", "the orchestrator's turn passing on messages and contract changes failed; waves.retry runs it again");
  if (readyForReview(fold, states)) {
    const { stackedOn } = await afterLook(fold);
    if (stackedOn.length === 0) {
      await move("reviewing", null);
      return "again";
    }
    const holdDetail = `its tasks are done; it reviews once the waves it comes after merged: ${stackedOn.map(short).join(", ")}`;
    const held = await appendWaveEvents(id, (now) => (now.stage === "building" && now.detail !== holdDetail ? [{ kind: "stage", stage: "building", reason: null, detail: holdDetail }] : null));
    if (held !== null) log(id, holdDetail);
    return "wait";
  }
  const gate = await proofGate(fold);
  if (gate.state === "failed") return move("blocked", "gates", gate.detail);
  if (gate.state === "running") {
    const proofDetail = `its tasks start once the gate proof ${short(gate.id)} of ${fold.target} passed`;
    const waiting = await appendWaveEvents(id, (now) => (now.stage === "building" && now.detail !== proofDetail ? [{ kind: "stage", stage: "building", reason: null, detail: proofDetail }] : null));
    if (waiting !== null) log(id, proofDetail);
    return "wait";
  }
  const env = process.env;
  try {
    const started = await startWaveTasks(id, env, stopped.signal);
    if (started.length > 0) {
      log(id, `started ${started.join(", ")}`);
      return "again";
    }
  } catch (error) {
    // A launch that failed: as `tasks.start` would tell its caller, the wave tells the supervisor.
    if (!(error instanceof FactoryError) || (error.code !== "refused" && error.code !== "failed")) throw error;
    return move("blocked", "infra", `${error.message}; waves.retry starts it again`);
  }
  // A stopping runner started what it could not stop; it judges nothing more.
  if (stopping) return "wait";
  if (await stopStrandedTasks(fold, states, env)) return "again";
  if (await answerQuestions(fold, views, callTool)) return "again";
  if (await ruleOnBlockedTask(fold, views)) return "again";
  // The tasks resting `reviewing`, one review after another.
  const next = await reviewNext(fold, states, { ...reviewEachDeps, env, log: (text) => log(id, text) });
  if (typeof next === "string") return move("blocked", "infra", next);
  if (next) return "again";
  const baseRed = await mergeOnGreenBase(fold, views);
  if (baseRed === "approved") return "wait";
  if (baseRed !== null) return move("blocked", "infra", baseRed);
  const stuck = stuckKeys(fold, states);
  if (stuck.length === 0) return "wait";
  const detail = `${stuck.length === 1 ? "task" : "tasks"} ${stuck.join(", ")} can never start (a task waited for was cancelled or removed) and no task runs: waves.add (which drops them) or waves.cancel`;
  const written = await appendWaveEvents(id, (now) => (now.stage === "building" && now.detail !== detail ? [{ kind: "stage", stage: "building", reason: null, detail }] : null));
  log(id, `${detail}${written === null ? "" : " (recorded)"}; resting`);
  return "rest";
}

/**
 * An orchestrated wave's relay turn on the messages and contract changes its orchestrator was not told.
 * Undefined: none to relay (or no orchestrator, or stopping); else `relayChanges`' answer.
 */
async function relayUntoldChanges(fold: WaveFold, states: Parameters<typeof waveTaskState>[1]): Promise<boolean | null | undefined> {
  if (fold.goal === undefined || fold.plan === null || stopping) return undefined;
  const { events } = await readWave(fold.id);
  const isAnythingUntold = untoldMessages(events).length > 0 || untoldContractChanges(events, fold.id).length > 0;
  if (!isAnythingUntold) return undefined;
  const tasks = fold.tasks.map((task) => ({ key: task.key, title: task.title, state: waveTaskState(task, states) }));
  return await relayChanges({ ...fold, plan: fold.plan }, tasks, { cancelled: () => stopping || runner.cancelled, signal: stopped.signal, log: (text) => log(fold.id, text) });
}

/**
 * An orchestrated wave's coders' open questions, one orchestrator turn each: its answer goes to the coder as the supervisor's
 * would (`tasks.message`, a decision of the wave's session); a question it passes on, or leaves unanswered, waits for
 * the supervisor (an orchestrator note on the task since it asked). Answers whether it took a turn.
 */
async function answerQuestions(fold: WaveFold, views: ReadonlyMap<string, TaskView>, callTool: FactoryToolCall): Promise<boolean> {
  if (fold.goal === undefined || fold.plan === null) return false;
  const { events } = await readWave(fold.id);
  const isPassedOn = (task: TaskView) => events.some((event) => event.kind === "note" && event.by === "orchestrator" && event.taskId === task.id && event.at >= (task.at ?? ""));
  const asked = [...views].find(([, task]) => task.state === "waiting_answer" && !task.running && task.question !== null && !isPassedOn(task));
  if (asked === undefined) return false;
  const [key, task] = asked;
  const question = { id: task.id, key, question: task.question as string };
  const turn = await answerQuestion({ ...fold, plan: fold.plan }, question, { cancelled: () => stopping || runner.cancelled, signal: stopped.signal, log: (text) => log(fold.id, text) });
  if (turn === null || turn.passedOn) return true;
  if (turn.answer === "" || turn.edited.length > 0) {
    await noteToSupervisor(fold.id, `The orchestrator gave no answer to: ${question.question}`, task.id, "orchestrator");
    return true;
  }
  await callTool({ action: "tasks.message", id: task.id, text: turn.answer }, "supervisor", { origin: fold.origin ?? undefined });
  return true;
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

/** An orchestrated wave's first task blocked after its rounds that its orchestrator has not ruled on: one ruling turn. Answers whether it took one. */
async function ruleOnBlockedTask(fold: WaveFold, views: ReadonlyMap<string, TaskView>): Promise<boolean> {
  if (fold.goal === undefined) return false;
  const { events } = await readWave(fold.id);
  const blocked = [...views].find(([key, task]) => isRoundsBlock(task) && awaitsRuling(events, key, task.at ?? ""));
  if (blocked === undefined) return false;
  const [key, task] = blocked;
  const findings = (task.review?.findings ?? []).map(findingLine);
  await rule(fold, { id: task.id, key }, [task.reason ?? "", task.failure ?? "", ...findings].filter((line) => line !== "").join("\n"));
  return true;
}

/**
 * One ruling turn of the plan's orchestrator on the block of `task` (null: the wave's rejection or failed suites), recorded as a `ruling`
 * once it ended: what it left unruled then reaches the supervisor (`notify.ts`). A turn cut short runs again.
 * - Its `orchestration_done` closing goes in an `orchestrated` event before the `ruling`, so the plan report reads the closing
 *   as it stands after the ruling; a ruling without one leaves the earlier closing standing
 */
export async function rule(fold: WaveFold, task: { id: string; key: string } | null, detail: string): Promise<void> {
  const run = await ruleOn({ ...fold, plan: fold.plan as string }, task, detail, { cancelled: () => stopping || runner.cancelled, signal: stopped.signal, log: (text) => log(fold.id, text) });
  if (run === null) return;
  const orchestrated: NewWaveEvent[] = run.closing === null ? [] : [{ kind: "orchestrated", ...run.closing, goal: fold.goal as string }];
  await appendWaveEvents(fold.id, [...orchestrated, { kind: "ruling", key: task?.key ?? null }]);
}

/**
 * The tasks resting with a red base (`BASE_RED`): each merges again (`tasks.approve`) once a task merged into the
 * branch after it rested (`waves.retry` approves them itself). Answers `approved`, else the detail to block the wave
 * with once no task runs, else null.
 */
async function mergeOnGreenBase(fold: WaveFold, views: Map<string, TaskView>): Promise<"approved" | string | null> {
  const tasks = [...views.entries()];
  const redOnBase = tasks.filter(([, view]) => isRedOnBase(view));
  if (redOnBase.length === 0) return null;
  const lastMerge = tasks.flatMap(([, view]) => (view.state === "done" && view.at !== null ? [view.at] : [])).sort().at(-1) ?? "";
  const greenAgain = redOnBase.filter(([, view]) => (view.at ?? "") < lastMerge);
  if (greenAgain.length > 0) {
    const records = await tasksById();
    for (const [key, view] of greenAgain) await approveRestingTask(records.get(view.id) as TaskRecord).catch((error: unknown) => log(fold.id, `merging ${key} again failed: ${errorText(error)}`));
    return "approved";
  }
  if (tasks.some(([, view]) => view.running)) return null;
  return `${redOnBase.map(([key, view]) => `task ${key}: ${view.reason}`).join("; ")}; waves.retry runs their merge gates again`;
}
