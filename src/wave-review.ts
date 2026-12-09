/** The wave runner's stages reviewing and merging: the wave review, its gates and suites, the squash merge. */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type FactoryConfig } from "./config.ts";
import { oneLine } from "./core-shared.ts";
import { git, removeUntracked, stackBase, taskBase, treeDiff, worktreeChanges } from "./git.ts";
import { failingOnBase, failingTests, innerReruns, rerunnable, runGateStep } from "./flaky-rerun.ts";
import { mergeTask, rebaseWorktree, squashSubjects, type MergedTask, type SquashLanding } from "./merge.ts";
import { noteToSupervisor, waveTaskViews } from "./core-waves.ts";
import { lookWave } from "./wave-views.ts";
import { conflictTask, REVIEWER_FIX_CAP, reviewerFixEvents } from "./wave-fixes.ts";
import { recordWavePoints } from "./feature-points.ts";
import { fitFix, reviewFit } from "./review-each.ts";
import { type CommandResult } from "./run.ts";
import { CONFLICT_TASKS, INFRA_EXIT, gateData, passed, type GateData } from "./state.ts";
import { errorText, ifMissing, outputTail, short } from "./util.ts";
import { waveDir } from "./wave-poke.ts";
import { testFiles } from "./task-shape.ts";
import { appendWaveEvents, type NewWaveEvent, type WaveDeclaration, type WaveFold, type WaveMerge, type WaveReason } from "./waves.ts";
import { runner, stopping, log, type StageChoice, type Chooser, choice, targetConfig, holdReviewSlot, releaseReviewSlot, reviewEachDeps } from "./wave-process.ts";

/** The wave as a `Task` for the pure steps: its branch merges into its target, its request is the reviewer's. */
function waveTask(declaration: WaveFold): MergedTask {
  return {
    title: declaration.title,
    request: declaration.request,
    settings: { branch: declaration.target, merge: "auto", maxRounds: 1, review: true },
    branch: declaration.branch,
    mainBranch: declaration.target,
    baseSha: declaration.base,
  };
}

/** How many paths a `dirty` detail names. */
const DIRTY_PATHS_SHOWN = 20;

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

/**
 * A failed suite blocks the wave; its whole output is kept for the ruling on it.
 * - Its trailer's failing files run once more on the wave's base (`taskBase` in `root`, after its rebase); those that
 *   fail there too go on the gate event as `baseRed`
 * - All of them red on the base: `base_red`, for the supervisor, not ruled on; else `gates` (or `infra`)
 * - No rerun after exit `INFRA_EXIT`, a kill or a timeout, nor for an output without the trailer
 */
async function suiteFailed(fold: WaveFold, root: string, config: FactoryConfig, argv: string[], result: CommandResult, gate: NewWaveEvent[]): Promise<Chooser> {
  await writeFile(suiteOutputPath(fold.id), result.output);
  const task = waveTask(fold);
  const { failing } = innerReruns(result.output);
  const baseRed = rerunnable(result) ? await failingOnBase(runner, root, task, argv, result.output, config.hooks.after_create, () => stopping) : [];
  const detail = gateDetail(argv, result);
  if (baseRed.length === 0) return choice("blocked", gateReason(result), detail, gate);
  const marked = gate.map((event) => (event.kind === "gate" ? { ...event, baseRed } : event));
  if (baseRed.length === failing.length) {
    const base = await taskBase(runner.cleanup, root, task);
    return choice("blocked", "base_red", `${detail}; ${baseRed.join(", ")} fail on the base ${short(base)} too: fix them on ${fold.target}, then waves.retry`, marked);
  }
  return choice("blocked", gateReason(result), `${detail}; ${baseRed.join(", ")} fail on the base too, not the wave's`, marked);
}

/** The ruling detail on failed suites: how it failed, the failing tests' names, the file with the whole output. */
export async function suiteRulingDetail(fold: WaveFold): Promise<string> {
  const path = suiteOutputPath(fold.id);
  const output = await ifMissing(readFile(path, "utf8"), "");
  const names = [...new Set([...innerReruns(output).failing, ...failingTests(output)])];
  const failing = names.length === 0 ? [] : ["Failing tests:", ...names.map((name) => `- ${name}`)];
  return [fold.detail ?? "", ...failing, path].join("\n");
}

const MIN_TASKS_FOR_FIT_PASS = 2;

/** Whether the wave was given enough tasks for a fit pass: the factory's fix and conflict tasks do not count. */
function isFitPassWanted(fold: WaveFold): boolean {
  const givenTasks = fold.tasks.length - fold.fixes - fold.conflicts.length;
  return givenTasks >= MIN_TASKS_FOR_FIT_PASS;
}

/**
 * `reviewing`: rebase, `merge_gates` (the full suite, once per wave: its tasks ran only what they reach; a failure
 * blocks, `gates`, before any reviewer starts; an orchestrated wave's orchestrator rules on it; `base_red` when its
 * failures are all red on the base too, `suiteFailed`), reviewer (the fit
 * pass, only for a wave given two or more tasks; with fewer it goes to `merging` with no review event), then the stage
 * the verdict asks for. The gate event names the commit they passed on: the merge runs them again only on another one.
 */
export async function review(fold: WaveFold): Promise<Chooser | null> {
  const { id } = fold;
  const task = waveTask(fold);
  let root: string;
  try {
    const slot = await holdReviewSlot(fold);
    if (slot === null) return null;
    root = slot.dir;
  } catch (error) {
    return choice("blocked", "infra", `the review folder: ${oneLine(errorText(error))}`);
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
    if (failed) return suiteFailed(fold, root, config, failed.argv, failed.result, gate);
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
    // The reviewer of a wave given one task already judged all of it: the fit pass needs two to fit together.
    if (!isFitPassWanted(fold)) return choice("merging", null);
    const round = fold.reviews.length + 1;
    log(id, `review round ${round}`);
    // The wave's reviewer session, which judged each task, passes once on how they fit together.
    const fit = await reviewFit(fold, { root, round, diff, gates: gates.map((run) => gateData(round, "merge_gates", run.argv, run.result, run.flaky)) }, { ...reviewEachDeps, log: (text) => log(id, text) });
    // Cut short: the step runs again (or the stage moved on, or the runner stops).
    if (fit === null) return null;
    const { sessionId, agent, verdict, status, findings, usage, wallMs } = fit;
    const event: Extract<NewWaveEvent, { kind: "review" }> = { kind: "review", round, sessionId, agent, verdict, status, findings, usage, wallMs };
    if (verdict === "failed") {
      const why = fit.edited.length > 0 ? `the reviewer changed its worktree (${fit.edited.join(", ")}), its verdict is void` : `the reviewer gave no verdict (${status})`;
      return choice("blocked", "review_failed", why, [event]);
    }
    return (now) => afterFit(now, round, event);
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
 * `REVIEWER_FIX_CAP`) and the wave builds again; with the cap used up the wave blocks, `rejected`. A supervisor's
 * `waves.add` during the pass moves the wave to `building` itself, so no choice is recorded then (`moveStage`).
 */
function afterFit(now: WaveFold, round: number, event: Extract<NewWaveEvent, { kind: "review" }>): StageChoice {
  if (event.verdict === "approved") return { to: "merging", reason: null, detail: null, events: [event] };
  const found = `the pass on how the tasks fit together found ${rejecting(event.findings)}`;
  const fix = reviewerFixEvents(now, fitFix(round, event.findings));
  if (fix === null) return { to: "blocked", reason: "rejected", detail: `${found}; the wave's ${REVIEWER_FIX_CAP} fix tasks are used up`, events: [event] };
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

/** Deletes a landed `squash` wave's branch, its review folder released first (git refuses a branch checked out). Logs a failure. */
async function dropBranch(fold: WaveFold): Promise<void> {
  await releaseReviewSlot();
  if ((await runner.cleanup(["git", "rev-parse", "--verify", "--quiet", `refs/heads/${fold.branch}`], { cwd: fold.repo })).exitCode !== 0) return;
  const deleted = await runner.cleanup(["git", "branch", "-D", fold.branch], { cwd: fold.repo });
  if (deleted.exitCode !== 0) log(fold.id, `the branch ${fold.branch} stays: ${outputTail(deleted.output)}`);
}

/**
 * `merging`: the merge queue, merge gates and the fast-forward of the target. The merge gates are skipped on the
 * commit they passed on before the review (`gatedCommit`): they run again only when the target moved since.
 */
export async function merge(fold: WaveFold): Promise<Chooser | null> {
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
    const slot = await holdReviewSlot(fold);
    if (slot === null) return null;
    root = slot.dir;
    config = (await targetConfig(fold, root)).config;
  } catch (error) {
    return choice("blocked", "infra", `the merge folder: ${oneLine(errorText(error))}`);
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
    // A plan's wave merges into the plan's central branch: the landing renders.
    ...(fold.plan === null ? { render: { origin: fold.origin } } : {}),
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
      return suiteFailed(fold, root, config, result.gate.argv, result.gate.result, gate);
    case "dirty":
      return choice("blocked", "dirty", await dirtyDetail(root), gate);
    case "failed":
      return choice("blocked", "infra", `the merge failed: ${oneLine(result.merge.error ?? "unknown")}`, gate);
  }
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
