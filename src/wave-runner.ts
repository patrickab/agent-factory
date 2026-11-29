/**
 * The detached process that drives one wave to rest: `bun wave-runner.ts <wave id>`. No Pi session: the pure steps
 * (`git.ts`, `rebaseWorktree`, `mergeTask`, `review-each.ts`, the merge queue) with the runner's own `Exec`.
 * - Holds the wave's lock for its life (one runner per wave) and loops: clear the poke marker, read the log, act on the
 *   stage (`step`: `orchestrate`, `build`, `review`, `merge`)
 * - A stage change is a compare-and-append on the stage it left: a `waves.add` that came first wins
 * - Resumable from the log: a stopping runner records no stage change, the next one runs that step again from its start
 */
import { existsSync, realpathSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { answerQuestion, relayChanges, ruleOn, runOrchestrator, type OrchestratingSituation } from "./orchestrator.ts";
import { withoutPaths } from "./agent-view.ts";
import { loadTaskFiles, type FactoryConfig } from "./config.ts";
import { oneLine } from "./core-shared.ts";
import { abortLeftoverRebase, dropPackageSnapshots, git, removeUntracked, stackBase, taskBase, treeDiff, worktreeChanges } from "./git.ts";
import { failingTests, innerReruns, runGateStep } from "./flaky-rerun.ts";
import { planBranch } from "./feature-plans.ts";
import { writePlanReport } from "./feature-report.ts";
import { advancePlan, planSettled } from "./feature-planner.ts";
import { runAfterCreate } from "./launch.ts";
import { mergeTask, rebaseWorktree, squashSubjects, type SquashLanding } from "./merge.ts";
import { afterLook, cancelWaveWork, conflictTask, isRedOnBase, lookWave, noteToSupervisor, pokeQueuedAfter, REVIEWER_FIX_CAP, reviewerFixEvents, startQueuedWave, startWaveTasks, undoConflictBranch, waveReviewWorktree, waveTaskViews } from "./core-waves.ts";
import { MINORS_TASK, minorPointId, recordWavePoints } from "./feature-points.ts";
import { fitFix, reviewFit, reviewNext, type ReviewEachDeps } from "./review-each.ts";
import { CommandRunner, recordTimeoutsIn, type CommandResult } from "./run.ts";
import { CONFLICT_TASKS, INFRA_EXIT, gateData, passed, type Finding, type GateData, type Task } from "./state.ts";
import { callFactoryTool } from "./factory-tool.ts";
import { errorText, FactoryError, ifMissing, isBusy, outputTail, short } from "./util.ts";
import { clearPoke, lockWave, waveDir, waveLockPath, wavePokePath } from "./wave-poke.ts";
import { unlockFile } from "./lock.ts";
import type { RunnerEnv } from "./spawn.ts";
import { approveRestingTask, cancelTask, type TaskView } from "./core-tasks.ts";
import { loadSettings, resolveSettings } from "./settings.ts";
import { tasksById, type TaskRecord } from "./tasks.ts";
import { testFiles } from "./task-shape.ts";
import {
  allCancelled,
  appendWaveEvents,
  awaitsRuling,
  awaitsWaveRuling,
  isRoundsBlock,
  orchestratedGoal,
  readWave,
  readyForReview,
  validateTaskSpecs,
  waveRests,
  stackOf,
  strandedKeys,
  stuckKeys,
  type TaskStates,
  listWaves,
  waveFinal,
  waveTasksMerged,
  untoldContractChanges,
  untoldMessages,
  waveTaskState,
  type NewWaveEvent,
  type WaveEvent,
  type WaveDeclaration,
  type WaveFold,
  type WaveMerge,
  type WaveReason,
  type WaveStage,
} from "./waves.ts";

/**
 * How long a building wave waits for a poke before it looks at its tasks again. `FACTORY_WAVE_POLL_MS` (tests only)
 * sets it: a test proves a poke wakes the runner, not this poll.
 */
const POLL_MS = Number(process.env.FACTORY_WAVE_POLL_MS) || 10_000;
/** How often the wait looks for the poke marker. */
const MARKER_POLL_MS = 200;
/** How long a runner waits for the lock: a poke that started it hands it over right after the spawn. */
const HAND_WAIT_MS = 10_000;

/** What one look at the wave asks for next: another look now, a wait for a poke, or the end (the wave rests). */
type Next = "again" | "wait" | "rest";

const runner = new CommandRunner();
let stopping = false;
/** Aborted when the runner stops: the launch of a task in progress is undone, no further one starts. */
const stopped = new AbortController();

function log(id: string, text: string): void {
  console.error(`${new Date().toISOString()} wave ${id.slice(0, 8)}: ${text}`);
}

/** The wave as a `Task` for the pure steps: its branch merges into its target, its request is the reviewer's. */
function waveTask(declaration: WaveFold): Task {
  return {
    title: declaration.title,
    request: declaration.request,
    settings: { branch: declaration.target, merge: declaration.overrides.merge ?? "auto", maxRounds: 1, review: true, models: {} },
    branch: declaration.branch,
    mainBranch: declaration.target,
    baseSha: declaration.base,
  };
}

/** A stage change: where to, why, and the events that go before its `stage` event. */
type StageChoice = { to: WaveStage; reason: WaveReason | null; detail: string | null; events: NewWaveEvent[] };
/** Chooses a stage change from the wave's fold read under its log lock. */
type Chooser = (now: WaveFold) => StageChoice;

function choice(to: WaveStage, reason: WaveReason | null, detail: string | null = null, events: NewWaveEvent[] = []): Chooser {
  return () => ({ to, reason, detail, events });
}

/** Whether `choose` lands the merge of the step at `fold`; `merge`'s choosers do not look at the fold they get. */
const landed = (fold: WaveFold, choose: Chooser | null) => fold.stage === "merging" && choose?.(fold).to === "merged";

/**
 * The one stage change of the runner: a compare-and-append on `from` (`appendWaveEvents`), the change chosen under the
 * log lock so nothing appended meanwhile makes it stale. Resolves with the recorded choice, null when none (no
 * chooser, the wave left `from`, the runner stops). Its two rules:
 * - a stopping runner records nothing but a landed merge: a step the stop cut short (a killed gate, an aborted
 *   reviewer or launch) says nothing about the wave
 * - the detail is stored without paths (`pathFree`, invariant 10)
 */
async function moveStage(fold: WaveFold, from: WaveStage, choose: Chooser | null): Promise<StageChoice | null> {
  if (choose === null) return null;
  const { id } = fold;
  if (stopping && !landed(fold, choose)) {
    log(id, `stopping: leaving ${from} is not recorded, the wave stays ${from}`);
    return null;
  }
  let chosen: StageChoice | null = null;
  const written = await appendWaveEvents(id, (now) => {
    if (now.stage !== from) return null;
    const made = choose(now);
    chosen = { ...made, detail: made.detail === null ? null : pathFree(fold, made.detail) };
    const { to, reason, detail, events } = chosen;
    return [...events, { kind: "stage", stage: to, reason, ...(detail === null ? {} : { detail }) }];
  });
  const recorded = written === null ? null : (chosen as StageChoice | null);
  if (recorded === null) log(id, `left ${from} meanwhile: the stage change is not recorded`);
  else log(id, `${from} -> ${recorded.to}${recorded.reason ? ` (${recorded.reason})` : ""}${recorded.detail === null ? "" : `: ${recorded.detail}`}`);
  return recorded;
}

/** How many paths a `dirty` detail names. */
const DIRTY_PATHS_SHOWN = 20;

/**
 * `detail` as the stage event stores it: no path (invariant 10). The review worktree is named by its wave, a path in
 * the repository is made relative, any other absolute path is `<path>`; the text with its paths goes to the log.
 */
function pathFree(declaration: WaveDeclaration, detail: string): string {
  const relative = detail
    .split(waveReviewWorktree(declaration))
    .join(`the review worktree of wave ${declaration.id.slice(0, 8)}`)
    .split(`${declaration.repo}/`)
    .join("")
    .split(declaration.repo)
    .join("the repository");
  // The wave log has no slash commands: a single-segment path (`/workspace`) goes too.
  const named = withoutPaths(relative).replace(/(^|[\s'"`(=])\/[^\s'"`),;/]+(?=$|[\s'"`),;])/g, "$1<path>");
  if (named !== detail) log(declaration.id, `with its paths: ${detail}`);
  return named;
}

/** Why the worktree at `root` is dirty: what it holds besides its commit (`git status` paths); `pathFree` names it. */
async function dirtyDetail(root: string): Promise<string> {
  const status = await runner.cleanup(["git", "status", "--porcelain", "--untracked-files=normal"], { cwd: root, maxStdoutChars: 100_000 });
  const paths = status.stdout
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => line.slice(3));
  const shown = paths.slice(0, DIRTY_PATHS_SHOWN).join(", ") + (paths.length > DIRTY_PATHS_SHOWN ? ` and ${paths.length - DIRTY_PATHS_SHOWN} more` : "");
  return `${root} holds what its commit does not (${shown || "unknown paths"}): commit or remove it there, then waves.retry`;
}

/** Why a gate run failed, for the stage's detail (its output tail is in the `gate` event). */
function gateDetail(argv: string[], result: Pick<CommandResult, "exitCode" | "killed" | "timedOut">): string {
  const how = result.timedOut ? "timed out" : result.killed ? "was killed" : `exited ${result.exitCode}`;
  return `the gate ${argv.join(" ")} ${how}`;
}

/** How often a running review looks at the log for a stage change. */
const STAGE_POLL_MS = 250;

/**
 * Runs `act` while watching the wave's log: once the wave left `stage` (a `waves.add` moved it back to `building`,
 * the wave was removed) the running commands are killed, so the step ends at once; its stage change then loses its
 * compare-and-append. The commands run again afterwards unless the runner stops.
 */
async function whileAt<T>(id: string, stage: WaveStage, act: () => Promise<T>): Promise<T> {
  let done = false;
  const watch = (async () => {
    while (!done) {
      await Bun.sleep(STAGE_POLL_MS);
      if (done) return;
      const now = await readWave(id).then(
        (file) => file.fold.stage,
        (error: unknown) => (error instanceof FactoryError && error.code === "not_found" ? "removed" : stage),
      );
      if (now !== stage) {
        log(id, `the wave left ${stage} (${now}): stopping the running step`);
        runner.cancel();
        return;
      }
    }
  })();
  try {
    return await act();
  } finally {
    done = true;
    await watch;
    if (!stopping) runner.reset();
  }
}

/** The rules of the target's tip. */
async function targetConfig(declaration: WaveDeclaration, root: string) {
  const tip = await git(runner.cleanup, root, ["rev-parse", `refs/heads/${declaration.target}`]);
  return loadTaskFiles(runner.cleanup, root, tip);
}

/**
 * The review worktree on the wave's branch: the existing one (a run before this one left it), else a new one with the
 * `after_create` hooks of the target's tip. A new one whose hooks fail is removed again (as `launchTask` does for a
 * task): a later run prepares a fresh one rather than reuse one the hooks never finished. A rebase a dead run left in
 * progress is aborted. A directory at its path that is no valid worktree of the repository (a runner killed while git
 * added or removed it left it without a usable `.git`) is removed first and the worktree list pruned.
 */
async function ensureWorktree(declaration: WaveFold): Promise<string> {
  const path = waveReviewWorktree(declaration);
  if (existsSync(path) && !(await validWorktree(declaration.repo, path))) {
    log(declaration.id, `the review worktree ${path} is no valid worktree of the repository: removed`);
    await rm(path, { recursive: true, force: true });
    await git(runner.cleanup, declaration.repo, ["worktree", "prune"]);
  }
  if (!existsSync(path)) {
    await git(runner.cleanup, declaration.repo, ["worktree", "prune"]);
    await git(runner.cleanup, declaration.repo, ["worktree", "add", "--quiet", path, declaration.branch]);
    try {
      const { config } = await targetConfig(declaration, path);
      await runAfterCreate(runner.run, path, config.hooks.after_create);
    } catch (error) {
      await dropPackageSnapshots(runner.cleanup, path);
      await runner.cleanup(["git", "worktree", "remove", "--force", path], { cwd: declaration.repo });
      await runner.cleanup(["git", "worktree", "prune"], { cwd: declaration.repo });
      throw error;
    }
  }
  await abortLeftoverRebase(runner.cleanup, path);
  return path;
}

/** Whether `path` is a worktree git lists for `repo` (not prunable) and whose top level git resolves to `path`. */
async function validWorktree(repo: string, path: string): Promise<boolean> {
  const real = realpathSync(path);
  const list = await git(runner.cleanup, repo, ["worktree", "list", "--porcelain"]);
  const entry = list.split("\n\n").find((block) => {
    const listed = block.split("\n")[0].replace(/^worktree /, "");
    return existsSync(listed) && realpathSync(listed) === real;
  });
  if (entry === undefined || entry.split("\n").some((line) => line.startsWith("prunable"))) return false;
  const top = await git(runner.cleanup, path, ["rev-parse", "--show-toplevel"]).catch(() => null);
  return top !== null && top !== "" && existsSync(top) && realpathSync(top) === real;
}

/**
 * Removes the review worktree unless it holds anything uncommitted: then it stays, nothing is deleted. (A stopping
 * runner's steps leave it to the resume.)
 */
async function removeWorktree(declaration: WaveDeclaration): Promise<void> {
  const path = waveReviewWorktree(declaration);
  if (!existsSync(path)) return;
  // Only a worktree git will remove: one that stays keeps its packages.
  if (!(await worktreeChanges(runner.cleanup, path, true).catch(() => true))) await dropPackageSnapshots(runner.cleanup, path);
  const result = await runner.cleanup(["git", "worktree", "remove", path], { cwd: declaration.repo });
  if (result.exitCode !== 0) log(declaration.id, `the review worktree ${path} stays: ${outputTail(result.output)}`);
}

/** One `gate` event of a run of commands: passed when every one passed, the output tail of the last one run. */
function gateEvent(
  phase: "review" | "merge",
  results: { result: Pick<CommandResult, "output" | "durationMs">; passed: boolean; flaky?: string[] | null }[],
  commit: string | null = null,
): NewWaveEvent {
  const last = results.at(-1);
  const flaky = results.flatMap((run) => run.flaky ?? []);
  return {
    kind: "gate",
    phase,
    passed: results.every((run) => run.passed),
    wallMs: results.reduce((sum, run) => sum + run.result.durationMs, 0),
    log: last === undefined ? null : outputTail(last.result.output),
    ...(commit === null ? {} : { commit }),
    ...(flaky.length === 0 ? {} : { flaky }),
  };
}

/** Why a failed gate blocks: `infra` when it exited `INFRA_EXIT`, else `gates`. */
function gateReason(result: Pick<CommandResult, "exitCode" | "killed">): WaveReason {
  return result.exitCode === INFRA_EXIT && !result.killed ? "infra" : "gates";
}

/** The whole output of the wave's last failed suite: the gate event holds only its tail. */
function suiteOutputPath(id: string): string {
  return join(waveDir(id), "suite-output.log");
}

/** A failed suite blocks the wave; its whole output is kept for the ruling on it. */
async function suiteFailed(id: string, argv: string[], result: CommandResult, gate: NewWaveEvent[]): Promise<Chooser> {
  await writeFile(suiteOutputPath(id), result.output);
  return choice("blocked", gateReason(result), gateDetail(argv, result), gate);
}

/** The ruling detail on failed suites: how it failed, the failing tests' names, the file with the whole output. */
async function suiteRulingDetail(fold: WaveFold): Promise<string> {
  const path = suiteOutputPath(fold.id);
  const output = await ifMissing(readFile(path, "utf8"), "");
  const names = [...new Set([...innerReruns(output).failing, ...failingTests(output)])];
  const failing = names.length === 0 ? [] : ["Failing tests:", ...names.map((name) => `- ${name}`)];
  return [fold.detail ?? "", ...failing, path].join("\n");
}

/**
 * `reviewing`: rebase, `merge_gates` (the full suite, once per wave: its tasks ran only what they reach; a failure
 * blocks, `gates`, before any reviewer starts; an orchestrated wave's orchestrator rules on it), reviewer, then the stage the verdict asks for. The gate event names
 * the commit they passed on: the merge runs them again only on another one.
 */
async function review(fold: WaveFold): Promise<Chooser | null> {
  const { id } = fold;
  const task = waveTask(fold);
  let root: string;
  try {
    root = await ensureWorktree(fold);
  } catch (error) {
    return choice("blocked", "infra", `the review worktree: ${oneLine(errorText(error))}`);
  }
  try {
    const { config } = await targetConfig(fold, root);
    // The gates and the reviewer see the committed tree only: anything else in the worktree is somebody's work.
    if (await worktreeChanges(runner.run, root, true)) return choice("blocked", "dirty", await dirtyDetail(root));
    const conflicts = await rebaseWorktree(runner.run, runner.cleanup, root, task.mainBranch, await stackBase(runner.run, root, task));
    if (conflicts) return conflicted(fold, "review", conflicts);
    // The rebase brings the target's .gitignore: a file it stopped ignoring is no gate output.
    if (await worktreeChanges(runner.run, root, true)) return choice("blocked", "dirty", await dirtyDetail(root));
    const gated = await git(runner.run, root, ["rev-parse", "HEAD"]);
    const gates: { argv: string[]; result: CommandResult; passed: boolean; flaky: string[] | null }[] = [];
    try {
      for (const argv of config.merge_gates) {
        log(id, `gate ${argv.join(" ")}`);
        const { result, flaky } = await runGateStep(argv, (env) => runner.run(argv, { cwd: root, env }), () => stopping);
        gates.push({ argv, result, passed: passed(result), flaky });
        if (!passed(result)) break;
      }
    } finally {
      // The worktree was clean before the gates: what lies untracked now is their output.
      await removeUntracked(runner.cleanup, root);
    }
    const gate = gates.length === 0 ? [] : [gateEvent("review", gates, gated)];
    const failed = gates.find((run) => !run.passed);
    if (failed) return suiteFailed(id, failed.argv, failed.result, gate);
    // A gate that rewrote a tracked file passed on a tree the target would never get.
    if (await worktreeChanges(runner.run, root, false)) return choice("blocked", "dirty", await dirtyDetail(root), gate);
    if (gate.length > 0 && (await appendWaveEvents(id, (now) => (now.stage === "reviewing" ? gate : null))) === null) return null;

    const base = await taskBase(runner.run, root, task);
    const diff = await treeDiff(runner.run, root, base, await git(runner.run, root, ["rev-parse", "HEAD^{tree}"]));
    // Nothing differs from the target: nothing to review or merge. Unless a conflict moved the branch onto the target
    // and done tasks' change is no longer on it: that is no merge.
    if (diff.paths.length === 0) {
      const { states } = await waveTaskViews(fold);
      const done = fold.tasks.filter((spec) => states.get(spec.key) === "done").map((spec) => spec.key);
      if (done.length > 0 && fold.conflicts.length > 0) {
        return choice("blocked", "conflict", `nothing differs from ${fold.target} though ${done.length === 1 ? "task" : "tasks"} ${done.join(", ")} ${done.length === 1 ? "is" : "are"} done and a conflict moved the branch: the wave's change is lost, not merged; waves.cancel, or put ${fold.branch} back by hand and waves.retry`);
      }
      return choice("merged", null);
    }
    const round = fold.reviews.length + 1;
    log(id, `review round ${round}`);
    // The wave's reviewer session, which judged each task, passes once on how they fit together.
    const fit = await reviewFit(fold, { root, round, diff, gates: gates.map((run) => gateData(round, "merge_gates", run.argv, run.result, run.flaky)) }, { ...reviewEachDeps, log: (text) => log(id, text) });
    // Cut short: the step runs again (or the stage moved on, or the runner stops).
    if (fit === null) return null;
    const { sessionId, model, verdict, status, findings, usage, wallMs } = fit;
    const event: Extract<NewWaveEvent, { kind: "review" }> = { kind: "review", round, sessionId, model, verdict, status, findings, usage, wallMs };
    if (verdict === "failed") {
      const why = fit.edited.length > 0 ? `the reviewer changed its worktree (${fit.edited.join(", ")}), its verdict is void` : `the reviewer gave no verdict (${status})`;
      return choice("blocked", "review_failed", why, [event]);
    }
    return (now) => afterFit(fold, now, round, event);
  } catch (error) {
    return choice("blocked", "infra", `review: ${oneLine(errorText(error))}`);
  }
}

/** The count of `findings` that reject, as text: `1 major`, `2 blocker and 1 major`. */
function rejecting(findings: readonly { severity: string }[]): string {
  const count = (severity: string) => findings.filter((finding) => finding.severity === severity).length;
  return [
    [count("blocker"), "blocker"],
    [count("major"), "major"],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, severity]) => `${n} ${severity}`)
    .join(" and ");
}

/**
 * The stage after a wave's fit pass, chosen from `now`, the wave's fold under its log lock: approved goes on
 * to merge; its blocker and major findings become one `fix:` task (`reviewerFixEvents`, counted against
 * `REVIEWER_FIX_CAP`) and the wave builds again; with the cap used up the wave is `rejected` to the supervisor. A task
 * added since `fold` (the reviewer's `start_fix` during the pass, a supervisor's `waves.add`) builds too.
 */
function afterFit(fold: WaveFold, now: WaveFold, round: number, event: Extract<NewWaveEvent, { kind: "review" }>): StageChoice {
  const added = now.tasks.filter((spec) => !fold.tasks.some((before) => before.key === spec.key)).map((spec) => spec.key);
  if (added.length > 0) return { to: "building", reason: null, detail: `the reviewer added ${added.join(", ")} in its pass on how the tasks fit together`, events: [event] };
  if (event.verdict === "approved") return { to: fold.overrides.merge === "review" ? "waiting_approve" : "merging", reason: null, detail: null, events: [event] };
  const found = `the pass on how the tasks fit together found ${rejecting(event.findings)}`;
  const fix = reviewerFixEvents(now, fitFix(round, event.findings));
  if (fix === null) return { to: "rejected", reason: null, detail: `${found}; the wave's ${REVIEWER_FIX_CAP} fix tasks are used up`, events: [event] };
  return { to: "building", reason: null, detail: `${found}: task ${fix.key} fixes it`, events: [event, ...fix.events] };
}

/**
 * A conflict: the wave builds again with a conflict task, or (after `CONFLICT_TASKS`) blocks, `conflict`. `events` go
 * before the step's own.
 */
function conflicted(fold: WaveFold, phase: "review" | "merge", files: readonly string[], events: NewWaveEvent[] = []): Promise<Chooser> {
  const detail = `the rebase onto ${fold.target} conflicts on ${files.join(", ")}`;
  return conflictTask(fold, phase, files).then(
    (task) => (task === null ? choice("blocked", "conflict", `${detail}; its ${CONFLICT_TASKS} conflict tasks are used up`, events) : choice("building", null, `${detail}: task ${task.key} resolves it`, [...events, ...task.events])),
    (error: unknown) => choice("blocked", "infra", `${detail}; adding its conflict task failed: ${oneLine(errorText(error))}`, events),
  );
}

/** `refs/factory/waves/<tag with "/" as "-">-<first 8 of the id>`: where a `squash` wave keeps its task commits. */
export function waveCommitsRef(declaration: Pick<WaveDeclaration, "id" | "tag">): string {
  return `refs/factory/waves/${declaration.tag.replaceAll("/", "-")}-${declaration.id.slice(0, 8)}`;
}

/** A `squash` wave's commit message: its title, one `- <subject>` per commit, its tag and the ref of its commits. */
export function squashMessage(declaration: Pick<WaveDeclaration, "id" | "tag" | "title">, subjects: readonly string[]): string {
  return `${declaration.title}\n\n${subjects.map((subject) => `- ${subject}`).join("\n")}\n\nWave: ${declaration.tag}\nCommits: ${waveCommitsRef(declaration)}`;
}

/** What a landed `squash` wave's `merge` event says: the target's range and the ref of its commits. */
type SquashLanded = { from: string; to: string; ref: string; commits: number; subjects: string[] };

/**
 * Whether the target's tip is this `squash` wave's landing, from git alone: its ref exists and the tip is the ref's
 * commit (a wave of one commit) or has the ref's tree and the wave's message. Null when not (or no ref).
 */
async function landedSquash(fold: WaveFold): Promise<SquashLanded | null> {
  const ref = waveCommitsRef(fold);
  const exec = runner.cleanup;
  const verify = (name: string) => git(exec, fold.repo, ["rev-parse", "--verify", "--quiet", `${name}^{commit}`]).catch(() => null);
  const head = await verify(ref);
  if (head === null) return null;
  const to = await git(exec, fold.repo, ["rev-parse", `refs/heads/${fold.target}^{commit}`]);
  const from = await verify(`${to}^`);
  if (from === null) return null;
  const subjects = await squashSubjects(exec, fold.repo, from, head);
  if (to !== head) {
    const [tip, kept] = await Promise.all([git(exec, fold.repo, ["rev-parse", `${to}^{tree}`]), git(exec, fold.repo, ["rev-parse", `${head}^{tree}`])]);
    // A wave of one commit lands as that commit.
    if (tip !== kept || subjects.length < 2) return null;
    if ((await git(exec, fold.repo, ["show", "-s", "--format=%B", to])) !== squashMessage(fold, subjects)) return null;
  }
  return { from, to, ref, commits: subjects.length, subjects };
}

/** Deletes a landed `squash` wave's branch, its review worktree first (git refuses a branch checked out). Logs a failure. */
async function dropBranch(fold: WaveFold): Promise<void> {
  await removeWorktree(fold);
  if ((await runner.cleanup(["git", "rev-parse", "--verify", "--quiet", `refs/heads/${fold.branch}`], { cwd: fold.repo })).exitCode !== 0) return;
  const deleted = await runner.cleanup(["git", "branch", "-D", fold.branch], { cwd: fold.repo });
  if (deleted.exitCode !== 0) log(fold.id, `the branch ${fold.branch} stays: ${outputTail(deleted.output)}`);
}

/**
 * `merging`: the merge queue, merge gates and the fast-forward of the target. The merge gates are skipped on the
 * commit they passed on before the review (`gatedCommit`): they run again only when the target moved since.
 */
async function merge(fold: WaveFold): Promise<Chooser> {
  const { id } = fold;
  const task = waveTask(fold);
  const squash = fold.overrides.squash === true;
  /** The end of a landing: the branch gone (`squash`), the `merge` event, the wave's points on its plan's list. */
  const landed = async (merge: Omit<WaveMerge, "at">, gate: NewWaveEvent[]) => {
    if (squash) await dropBranch(fold);
    // The target moved: that is recorded even when the runner stops, the merge is not run twice.
    return choice("merged", null, null, [...gate, { kind: "merge", ...merge }, ...(await pointsEvents(fold))]);
  };
  // A runner that died after the target moved: the landing is finished, never made twice.
  if (squash) {
    const done = await landedSquash(fold).catch((error: unknown) => {
      log(id, `looking for a landing failed: ${errorText(error)}`);
      return null;
    });
    if (done !== null) return landed(done, []);
  }
  const landing: SquashLanding | undefined = squash ? { ref: waveCommitsRef(fold), message: (subjects) => squashMessage(fold, subjects), replaced: fold.conflicts.map((conflict) => conflict.head) } : undefined;
  let root: string;
  let config: FactoryConfig;
  try {
    root = await ensureWorktree(fold);
    config = (await targetConfig(fold, root)).config;
  } catch (error) {
    return choice("blocked", "infra", `the merge worktree: ${oneLine(errorText(error))}`);
  }
  let before: string | null = null;
  const outcome = await mergeTask({
    exec: runner.run,
    cleanup: runner.cleanup,
    root,
    round: fold.reviews.length,
    task,
    config,
    intent: (data) => {
      before = data.before;
    },
    status: (text) => log(id, `merge: ${text}`),
    asIs: true,
    acceptanceTests: fold.tasks.flatMap((task) => testFiles(task, ["acceptance"])),
    gated: fold.gatedCommit,
    stop: () => stopping,
    ...(landing === undefined ? {} : { squash: landing }),
  });
  const gates = outcome.gates.filter((gate: GateData) => gate.phase === "merge_gates");
  const gate = gates.length === 0 ? [] : [gateEvent("merge", gates.map((data) => ({ result: { output: data.outputTail, durationMs: data.durationMs }, passed: data.exitCode === 0 && !data.killed, flaky: data.flaky })))];
  const { result } = outcome;
  switch (result.kind) {
    case "merged": {
      const range = { from: before ?? result.merge.commit ?? "", to: result.merge.commit ?? "" };
      // The ref and the count from git: the commits the target's new tip stands for.
      const squashed = squash ? await landedSquash(fold).catch(() => null) : null;
      const { stashConflicts, files, config } = result.merge;
      const subjects = squashed?.subjects ?? (await git(runner.cleanup, root, ["log", "--reverse", "--format=%s", `${range.from}..${range.to}`]).catch((error) => {
        log(fold.id, `git log of the merged subjects failed: ${errorText(error)}`);
        return "";
      })).split("\n").filter(Boolean);
      return landed({ ...(squashed ?? range), subjects, files, config, ...(stashConflicts ? { stashConflicts } : {}) }, gate);
    }
    case "conflict":
      return conflicted(fold, "merge", result.files, gate);
    case "gate_failed":
      return suiteFailed(fold.id, result.gate.argv, result.gate.result, gate);
    case "dirty":
      return choice("blocked", "dirty", await dirtyDetail(root), gate);
    case "failed":
      return choice("blocked", "infra", `the merge failed: ${oneLine(result.merge.error ?? "unknown")}`, gate);
  }
}

/** Declares the plan's entries this wave's end lets start (no `env`: a runner has no caller's environment, its waves start with its own); a failed declaration reaches the supervisor once, as a note on this wave. */
async function advanceWavesPlan(fold: WaveFold, events: readonly WaveEvent[]): Promise<void> {
  if (fold.plan === null) return;
  const { failed } = await advancePlan(fold.plan, { origin: fold.origin ?? undefined });
  for (const { tag, error } of failed) {
    const text = `wave ${tag} of plan ${fold.plan} could not be declared: ${error}`;
    const isNoted = events.some((event) => event.kind === "note" && event.text === text);
    if (!isNoted) await noteToSupervisor(fold.id, text, null, "plan_failed");
  }
}

/** The plan's last wave ended with a merge: `plans.finish` lands the plan; its answer or failure reaches the supervisor as a note (the milestone notice shows the answer). */
async function landFinishedPlan(fold: WaveFold): Promise<void> {
  // A plan store without `run/plan.md` (a bare contracts store) has nothing to land.
  if (fold.plan === null || (await planBranch(fold.plan)) === undefined) return;
  const waves = (await listWaves(fold.repo)).filter((wave) => wave.declaration.plan === fold.plan);
  if (!(await planSettled(fold.plan))) return;
  const isPlanEnded = waves.every((wave) => waveFinal(wave.fold.stage)) && waves.some((wave) => wave.fold.stage === "merged");
  // Once per plan end: a landing note newer than the last wave's end means it ran; an older one belongs to an earlier end.
  const events = waves.flatMap((wave) => wave.events);
  const endedAt = events.filter((event) => event.kind === "stage" && waveFinal(event.stage)).reduce((latest, event) => (event.at > latest ? event.at : latest), "");
  const isLandingNoted = events.some((event) => event.kind === "note" && (event.by === "plan" || event.by === "plan_failed") && event.at >= endedAt);
  if (!isPlanEnded || isLandingNoted) return;
  try {
    const { result } = await callFactoryTool({ action: "plans.finish", plan: fold.plan }, false, { origin: fold.origin ?? undefined });
    const { target, commit, keptWorktrees, alreadyLanded } = result as { target: string; commit: string; keptWorktrees: string[]; alreadyLanded: boolean };
    // Another wave's runner landed it while this one waited for the plan's lock.
    if (alreadyLanded) return;
    const kept = keptWorktrees.length === 0 ? "" : `; worktrees kept: ${keptWorktrees.join(", ")}`;
    await noteToSupervisor(fold.id, `plan ${fold.plan} landed on ${target} at ${commit}${kept}`, null, "plan");
  } catch (error) {
    await noteToSupervisor(fold.id, `plans.finish of ${fold.plan} did not land: ${errorText(error)}`, null, "plan_failed");
  }
}

/**
 * One look at the wave and the step its stage asks for. `queued`: starts when every wave it waits for has merged
 * its tasks (`startQueuedWave`), else rests until one of them pokes it. Tasks merged or final: pokes the waves that
 * came after it and advances its plan (before the merge, so they start stacked on it); a final one also lands its plan.
 */
async function step(id: string): Promise<Next> {
  const { fold, events } = await readWave(id);
  if (fold.stage === "queued") return (await startQueuedWave(id)) ? "again" : "rest";
  if (waveTasksMerged(fold.stage) || waveFinal(fold.stage)) {
    for (const failure of await pokeQueuedAfter(id, process.env)) log(id, `poking a queued wave failed: ${failure}`);
    await advanceWavesPlan(fold, events);
  }
  if (waveFinal(fold.stage)) await landFinishedPlan(fold);
  if (fold.started && !waveFinal(fold.stage)) {
    const { never } = await afterLook(fold);
    if (never !== null) {
      await cancelStranded(fold, never);
      return "again";
    }
  }
  if (awaitsWaveRuling(fold.stage, fold.goal !== undefined, events)) {
    const findings = (fold.reviews.at(-1)?.findings ?? []).map(findingLine);
    const detail = fold.stage === "rejected" ? [fold.detail ?? "", ...findings].join("\n") : await suiteRulingDetail(fold);
    await rule(fold, null, detail);
    return "again";
  }
  if (waveRests(fold.stage)) return "rest";
  if (fold.stage === "orchestrating") return orchestrate(fold);
  if (fold.stage === "building") return build(fold);
  const choose = fold.stage === "reviewing" ? await whileAt(id, "reviewing", () => review(fold)) : await merge(fold);
  const chosen = await moveStage(fold, fold.stage, choose);
  // The review worktree goes unless the wave goes on to merge; a stopping runner leaves it to the resume.
  if ((!stopping || landed(fold, choose)) && chosen?.to !== "merging") await removeWorktree(fold);
  return "again";
}

/** The wave's plan as one document (`plans.get`'s card text); null for a store without a plan record. */
async function wavePlanDocument(fold: WaveFold): Promise<string | null> {
  try {
    const { card } = await callFactoryTool({ action: "plans.get", plan: fold.plan }, false, { origin: fold.origin ?? undefined });
    return card.text as string;
  } catch (error) {
    if (error instanceof FactoryError && error.code === "not_found") return null;
    throw error;
  }
}

/**
 * `orchestrating`: one turn of the wave's own orchestrator on its goal, after its coders' open questions. A goal changed after
 * a finished turn is told the goal before and the tasks. It builds once the orchestrator called `orchestration_done` with the wave
 * holding a task or held ones (`held`), stays orchestrating when the goal changed during the turn; else it is blocked
 * (`waves.retry` runs it again).
 */
async function orchestrate(fold: WaveFold): Promise<Next> {
  const { id } = fold;
  if (fold.tasks.length > 0) {
    const { views } = await waveTaskViews(fold);
    if (await answerQuestions(fold, views)) return "again";
  }
  const situation = await orchestratingSituation(fold);
  let planDocument: string | null;
  try {
    planDocument = await wavePlanDocument(fold);
  } catch (error) {
    await moveStage(fold, "orchestrating", choice("blocked", "infra", `the plan's document: ${oneLine(errorText(error))}; waves.retry`));
    return "again";
  }
  let worktree: string;
  try {
    worktree = await ensureWorktree(fold);
  } catch (error) {
    await moveStage(fold, "orchestrating", choice("blocked", "infra", `the orchestrator's worktree: ${oneLine(errorText(error))}; waves.retry`));
    return "again";
  }
  let isOrchestrating = true;
  const launching = launchWhileOrchestrating(id, () => isOrchestrating);
  const run = await runOrchestrator(runner.run, { ...fold, plan: fold.plan as string }, worktree, planDocument, { cancelled: () => stopping || runner.cancelled, signal: stopped.signal, log: (text) => log(id, text) }, situation).finally(() => {
    isOrchestrating = false;
  });
  await launching;
  if (!stopping) await removeWorktree(fold);
  if (run === null) return "wait";
  const blocked = (why: string) => choice("blocked", "infra", `the orchestrator ${why}; waves.retry runs its turn again`);
  let choose: Chooser;
  if (run.edited.length > 0) choose = blocked("changed its worktree");
  else if (run.summary === null) choose = blocked("ended without orchestration_done");
  else {
    const orchestrated: NewWaveEvent[] = [{ kind: "orchestrated", summary: run.summary, goal: fold.goal }];
    choose = (now) => {
      if (now.goal !== fold.goal) return choice("orchestrating", null, null, orchestrated)(now);
      const isEmpty = now.tasks.length === 0 && now.heldBy.length === 0;
      return isEmpty ? blocked("added no task")(now) : choice("building", null, null, orchestrated)(now);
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
  const openWaves = (await listWaves(fold.repo)).filter((wave) => wave.fold.target === fold.target && !waveFinal(wave.fold.stage));
  const running = await Promise.all(
    openWaves.map(async (wave) => {
      const { states: waveStates } = await waveTaskViews(wave.fold);
      const started = wave.fold.tasks.filter((task) => task.taskId !== null);
      const withStates = started.map((task) => ({ wave: wave.fold.tag, key: task.key, state: waveTaskState(task, waveStates), files: task.files ?? [] }));
      return withStates.filter((task) => task.state !== "done" && task.state !== "cancelled");
    }),
  );
  return { before, tasks, running: running.flat() };
}

/** Starts the tasks the orchestrator adds (`add_task` pokes the wave) while its turn lasts; a failed launch is left to `build`. */
async function launchWhileOrchestrating(id: string, isOrchestrating: () => boolean): Promise<void> {
  while (isOrchestrating() && !stopping) {
    await clearPoke(id);
    try {
      const started = await startWaveTasks(id, process.env, stopped.signal);
      if (started.length > 0) log(id, `started ${started.join(", ")}`);
    } catch (error) {
      log(id, `starting an orchestrated task: ${errorText(error)}`);
    }
    await rewritePlanReport(id);
    while (isOrchestrating() && !stopping && !existsSync(wavePokePath(id))) await Bun.sleep(MARKER_POLL_MS);
  }
}

/** Each holder as `<tag> (<stage>)` once all are merged, cancelled or removed; null while one is open. */
async function endedHolders(holderIds: string[]): Promise<string[] | null> {
  const ended: string[] = [];
  for (const holderId of holderIds) {
    try {
      const { fold } = await readWave(holderId);
      if (!waveFinal(fold.stage)) return null;
      ended.push(`${fold.tag} (${fold.stage})`);
    } catch (error) {
      if (!(error instanceof FactoryError && error.code === "not_found")) throw error;
      ended.push(`${short(holderId)} (removed)`);
    }
  }
  return ended;
}

/**
 * `building`: the next stage once every task finished, else start what can start. A launch that fails blocks the
 * wave; tasks that can never start while nothing else runs make the runner rest (the stage's detail names them, once).
 * Held tasks return the wave to its orchestrator once every wave holding their files ended.
 */
async function build(fold: WaveFold): Promise<Next> {
  const { id } = fold;
  const { states, views } = await waveTaskViews(fold);
  // A cancelled or removed conflict task left the branch on the target's tip: back to its own, and blocked.
  const undone = await undoConflictBranch(fold, states);
  const move = async (to: WaveStage, reason: WaveReason | null, detail: string | null = null) => ((await moveStage(fold, "building", choice(to, reason, detail))) === null ? "again" : "rest");
  if (undone !== null) return move("blocked", "conflict", undone);
  if (allCancelled(fold, states)) return move("cancelled", null);
  if (fold.heldBy.length > 0) {
    const ended = await endedHolders(fold.heldBy);
    if (ended !== null) {
      await move("orchestrating", null, `the waves ${ended.join(", ")} ended: they held files of tasks the orchestrator could not add`);
      return "again";
    }
  }
  // No review may begin while a change can still reach the coders.
  const relayed = await relayUntoldChanges(fold, states);
  if (relayed === true) return "again";
  if (relayed === null) return "wait";
  if (relayed === false) return move("blocked", "infra", "the orchestrator's turn passing on messages and contract changes failed; waves.retry runs it again");
  if (readyForReview(fold, states)) {
    if (await addMinorsFix(fold, views)) return "again";
    const { stackedOn } = await afterLook(fold);
    if (stackedOn.length === 0) {
      await move("reviewing", null);
      return "again";
    }
    const holdDetail = `its tasks are done; it reviews once the waves it is stacked on merged: ${stackedOn.map(short).join(", ")}`;
    const held = await appendWaveEvents(id, (now) => (now.stage === "building" && now.detail !== holdDetail ? [{ kind: "stage", stage: "building", reason: null, detail: holdDetail }] : null));
    if (held !== null) log(id, holdDetail);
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
  if (await answerQuestions(fold, views)) return "again";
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

/** Cancels a wave stacked on a cancelled wave: its work first, so a runner dying in between repeats the step. */
async function cancelStranded(fold: WaveFold, never: string): Promise<void> {
  const failures = await cancelWaveWork(fold.id, process.env);
  for (const failure of failures) log(fold.id, `cancelling the wave's work failed: ${failure}`);
  const detail = failures.length === 0 ? never : `${never}; the clean-up failed: ${failures.join("; ")}`;
  await moveStage(fold, fold.stage, choice("cancelled", null, detail));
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
  const worktree = await ensureWorktree(fold);
  const relayed = await relayChanges(runner.run, { ...fold, plan: fold.plan }, worktree, tasks, { cancelled: () => stopping || runner.cancelled, signal: stopped.signal, log: (text) => log(fold.id, text) });
  if (!stopping) await removeWorktree(fold);
  return relayed;
}

/**
 * An orchestrated wave's coders' open questions, one orchestrator turn each: its answer goes to the coder as the supervisor's
 * would (`tasks.message`, a decision of the wave's session); a question it passes on, or leaves unanswered, waits for
 * the supervisor (an orchestrator note on the task since it asked). Answers whether it took a turn.
 */
async function answerQuestions(fold: WaveFold, views: ReadonlyMap<string, TaskView>): Promise<boolean> {
  if (fold.goal === undefined || fold.plan === null) return false;
  const { events } = await readWave(fold.id);
  const isPassedOn = (task: TaskView) => events.some((event) => event.kind === "note" && event.by === "orchestrator" && event.taskId === task.id && event.at >= (task.at ?? ""));
  const asked = [...views].find(([, task]) => task.state === "waiting_answer" && !task.running && task.question !== null && !isPassedOn(task));
  if (asked === undefined) return false;
  const [key, task] = asked;
  const question = { id: task.id, key, question: task.question as string };
  const worktree = await ensureWorktree(fold);
  const turn = await answerQuestion(runner.run, { ...fold, plan: fold.plan }, worktree, question, { cancelled: () => stopping || runner.cancelled, signal: stopped.signal, log: (text) => log(fold.id, text) });
  if (!stopping) await removeWorktree(fold);
  if (turn === null || turn.passedOn) return true;
  if (turn.answer === "" || turn.edited.length > 0) {
    await noteToSupervisor(fold.id, `The orchestrator gave no answer to: ${question.question}`, task.id, "orchestrator");
    return true;
  }
  await callFactoryTool({ action: "tasks.message", id: task.id, text: turn.answer }, false, { origin: fold.origin ?? undefined });
  return true;
}

const findingLine = (finding: Finding) => `- ${finding.severity} ${finding.file}${finding.line === null ? "" : `:${finding.line}`}: ${finding.text}`;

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
    const taskId = byKey.get(key)?.taskId as string;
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
 */
async function rule(fold: WaveFold, task: { id: string; key: string } | null, detail: string): Promise<void> {
  const worktree = await ensureWorktree(fold);
  const ran = await ruleOn(runner.run, { ...fold, plan: fold.plan as string }, worktree, task, detail, { cancelled: () => stopping || runner.cancelled, signal: stopped.signal, log: (text) => log(fold.id, text) });
  if (!stopping) await removeWorktree(fold);
  if (ran) await appendWaveEvents(fold.id, [{ kind: "ruling", key: task?.key ?? null }]);
}

/** A wave with a plan: its points appended to the plan's list and their counts; a failure only reported, never stops the landing. */
async function pointsEvents(fold: WaveFold): Promise<NewWaveEvent[]> {
  if (fold.plan === null) return [];
  try {
    const { view, events } = await lookWave(fold.id);
    return [{ kind: "points", ...(await recordWavePoints(view, events)) }];
  } catch (error) {
    log(fold.id, `recording the wave's points failed: ${errorText(error)}`);
    await noteToSupervisor(fold.id, `The wave's points did not reach the list of plan ${fold.plan}: ${errorText(error)}`, null);
    return [];
  }
}

/**
 * Once per wave, before its review: one small-model `fix:` task with the minor findings its tasks' reviews kept,
 * unless the repository's `fixMinors` is off. Answers whether it added the task.
 */
async function addMinorsFix(fold: WaveFold, views: ReadonlyMap<string, TaskView>): Promise<boolean> {
  const isAdded = fold.tasks.some((task) => task.key === MINORS_TASK);
  if (isAdded || !resolveSettings([await loadSettings(fold.repo)], "").fixMinors) return false;
  const minors = fold.tasks.flatMap((task) => (views.get(task.key)?.minors ?? []).map((minor) => ({ minor, id: minorPointId(fold.id, task.key, minor) })));
  if (minors.length === 0) return false;
  const list = minors.map(({ minor, id }) => `- [${id}] ${minor.file}${minor.line === null ? "" : `:${minor.line}`}: ${minor.text}`).join("\n");
  const request = `The wave's reviews kept these minor findings. Fix the valid ones. For each one you do not fix, call \`factory_note\` with \`kind: "left"\`, its id (in brackets) as \`point\` and why as \`text\`.\n\n${list}`;
  const tasks = validateTaskSpecs([{ key: MINORS_TASK, title: `fix: the minor findings of ${fold.tag}`, request, model: "small" }], fold.tasks);
  const written = await appendWaveEvents(fold.id, (now) => (now.stage === "building" && !now.tasks.some((task) => task.key === MINORS_TASK) ? [{ kind: "tasks", tasks }] : null));
  return written !== null;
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

/** The review queue's process-wide part (`review-each.ts`). */
export const reviewEachDeps: Omit<ReviewEachDeps, "log" | "env"> = {
  exec: (argv, options) => runner.run(argv, options),
  cancelled: () => stopping || runner.cancelled,
  delivered: new Map(),
};

/** Waits until a poke marker appears, `POLL_MS` passes or the runner stops. */
async function waitForPoke(id: string): Promise<void> {
  const deadline = Date.now() + POLL_MS;
  while (!stopping && Date.now() < deadline && !existsSync(wavePokePath(id))) await Bun.sleep(MARKER_POLL_MS);
}

/** Whether this process holds the wave's lock now: taken, or handed by the poke that started it (waited for). */
async function takeLock(id: string): Promise<boolean> {
  const deadline = Date.now() + HAND_WAIT_MS;
  for (;;) {
    if ((await readFile(waveLockPath(id), "utf8").catch(() => "")).split(" ")[0] === String(process.pid)) return true;
    try {
      await lockWave(id);
      return true;
    } catch (error) {
      if (!isBusy(error)) throw error;
    }
    if (Date.now() >= deadline) return false;
    await Bun.sleep(20);
  }
}

/** Rewrites the report of the wave's plan, if it has one; a failure is only logged, the next step writes it again. */
async function rewritePlanReport(id: string): Promise<void> {
  try {
    const { fold } = await readWave(id);
    if (fold.plan !== null) await writePlanReport(fold.plan);
  } catch (error) {
    log(id, `rewriting the plan's report: ${errorText(error)}`);
  }
}

/** Runs the wave until it rests (or the runner stops); the caller holds the lock. */
async function drive(id: string): Promise<void> {
  while (!stopping) {
    await clearPoke(id);
    let next: Next;
    try {
      next = await step(id);
    } catch (error) {
      log(id, `step: ${errorText(error)}`);
      // A removed wave has nothing left to drive.
      if (error instanceof FactoryError && error.code === "not_found") return;
      next = "wait";
    }
    await rewritePlanReport(id);
    if (next === "rest") return;
    if (next === "wait") await waitForPoke(id);
  }
}

export async function runWave(id: string): Promise<number> {
  if (!(await takeLock(id))) {
    log(id, "another runner holds the wave");
    return 0;
  }
  // Not awaited: the step goes on, and its own event says what became of it.
  recordTimeoutsIn((timeout) => void appendWaveEvents(id, [{ kind: "timeout", ...timeout }]).catch((error: unknown) => log(id, `recording a timeout: ${errorText(error)}`)));
  const stop = (signal: NodeJS.Signals) => {
    log(id, `${signal}, stopping`);
    stopping = true;
    stopped.abort();
    runner.cancel();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  try {
    for (;;) {
      await drive(id);
      await unlockFile(waveLockPath(id));
      // A poke that found the lock still taken left its marker for this runner: look again if nobody else took over.
      if (stopping || !existsSync(wavePokePath(id))) return 0;
      try {
        await lockWave(id);
      } catch (error) {
        if (isBusy(error)) return 0;
        throw error;
      }
    }
  } finally {
    await unlockFile(waveLockPath(id)).catch(() => undefined);
    recordTimeoutsIn(() => undefined);
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
  }
}

if (import.meta.main) {
  const [id] = process.argv.slice(2);
  if (!id) {
    console.error("usage: bun wave-runner.ts <wave id>");
    process.exit(2);
  }
  runWave(id)
    .catch((error: unknown) => {
      log(id, errorText(error));
      return 1;
    })
    .then((code) => process.exit(code));
}
