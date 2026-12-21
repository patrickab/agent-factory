/**
 * The gate proof: `merge_gates` of a branch's `factory.yaml` run on its tip in a worktree of its own, in the background,
 * so the supervisor learns whether the target holds before it declares a wave on it.
 * - The record `proofs/<id>.jsonl` is a `Log`: an `add` of the declaration, then one `end` event with the `GateStep`s
 *   (`ProofView.steps` maps them to `ProofStep`). Its lifecycle is a detached job (`proofKind`, `src/base/job.ts`): without
 *   an `end` it is `running` while its runner holds `<id>.runner.lock`, else `interrupted`
 * - No `FACTORY_BASE` nor `FACTORY_CHANGED`: `merge_gates` run in full (contract task-gate-env). One rerun per step:
 *   passing then, the proof is `flaky`
 * - The worktree is removed (forced: gate output is scratch) before the `end` is written
 * - Its end, failing too, pokes the ended wave of a plan on its branch: a landing waits for it (`landPlan`)
 * - A passing end pokes the repository's waves blocked by gates: their runner retries one whose target tip it proved
 * - A proof of a plan's central branch records the plan's cross-repository dependencies with its declaration and links
 *   them into its worktree before the gates (contract dependency-checkouts); a proof without them links none
 */
import { existsSync } from "node:fs";
import { readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadTaskFiles, runAfterCreate } from "../base/config.ts";
import { runGates, type GateStep } from "../task/gates.ts";
import { dropPackageSnapshots, git, worktreePath } from "../base/git.ts";
import { linkDependencies } from "../base/dependency-checkouts.ts";
import type { SlotDependencies } from "../pool/pi-slots-folder.ts";
import { CommandRunner, runCommand, type CommandResult, type Exec } from "../base/run.ts";
import { factoryHome } from "../base/settings.ts";
import { jobsOf, readJob, runJob, startJob, type Job, type JobKind } from "../base/job.ts";
import { json, line, Log, record } from "memory-store";
import type { RunnerEnv } from "../base/spawn.ts";
import { requireTarget } from "../task/launch.ts";
import { gateStepPassed, isBlockedByGates, waveFinal, type WaveFile } from "./wave-record.ts";
import { pokeWave, listWaves } from "./wave-store.ts";
import { byId, errorText, FactoryError, ifMissing, outputTail } from "../base/util.ts";

export type ProofState = "running" | "passed" | "flaky" | "failing";

export interface ProofDeclaration {
  id: string;
  repo: string;
  branch: string;
  /** The tip the proof runs on. */
  commit: string;
  /** The declaring Pi session, null from the CLI. */
  origin: string | null;
  createdAt: string;
}

export interface ProofStep {
  command: string;
  passed: boolean;
  wallMs: number;
  /** The failing test names of a step that passed on its rerun. */
  flaky: string[];
}

export interface ProofView extends ProofDeclaration {
  state: ProofState;
  steps: ProofStep[];
  flaky: string[];
  /** The failing step (`hooks.after_create ...` for a hook), its output's tail and the path of its full output. */
  failing: { step: string; tail: string; log: string } | null;
  endedAt: string | null;
  running: boolean;
  /** `running` in its record, no runner lives: it never ends. */
  interrupted: boolean;
}

type End = { state: Exclude<ProofState, "running">; at: string; steps: GateStep[]; step?: string; tail?: string; log?: string };

export function proofsDir(): string {
  return join(factoryHome(), "proofs");
}

const proofPath = (id: string) => join(proofsDir(), `${id}.jsonl`);
export const failingLogPath = (id: string) => join(proofsDir(), `${id}.failing.log`);

const proof = record("proof", {
  describe: "a gate proof of a branch tip",
  fields: { repo: line({ required: true }), branch: line({ required: true }), commit: line({ required: true }), origin: line(), dependencies: json<SlotDependencies>({ nullable: true }) },
});
const proofLog = (id: string) => new Log(proof, proofPath(id), {});

/** The record of proof `id`: its declaration and its end, if any. Throws `not_found`. */
async function readProof(id: string): Promise<ProofRecord> {
  if (!existsSync(proofPath(id))) throw new FactoryError("not_found", `no proof has the id "${id}"`);
  const actions = await proofLog(id).since(0);
  const added = actions.find((action) => action.op === "add");
  if (added === undefined) throw new FactoryError("not_found", `no proof has the id "${id}"`);
  const { repo, branch, commit, origin, dependencies } = added.data as { repo: string; branch: string; commit: string; origin: string; dependencies?: SlotDependencies | null };
  const declaration: ProofDeclaration = { id, repo, branch, commit, origin: origin === "" ? null : origin, createdAt: added.at };
  const ended = actions.find((action) => action.op === "event");
  // A proof recorded before proofs named their dependencies has none.
  return { declaration, dependencies: dependencies ?? null, end: ended === undefined ? undefined : ({ ...ended.data, at: ended.at } as End) };
}

async function proofIds(): Promise<string[]> {
  const names = await ifMissing(readdir(proofsDir()), []);
  return names.filter((name) => name.endsWith(".jsonl")).map((name) => name.slice(0, -".jsonl".length));
}

type ProofRecord = { declaration: ProofDeclaration; dependencies: SlotDependencies | null; end: End | undefined };

/** A proof as a detached job: its runner is this module. */
const proofKind: JobKind<ProofRecord> = {
  name: "proof",
  runner: join(import.meta.dirname, "gates-prove.ts"),
  files: (id) => ({ lock: join(proofsDir(), `${id}.runner.lock`), log: join(proofsDir(), `${id}.log`) }),
  ids: proofIds,
  read: readProof,
  ended: (record) => record.end !== undefined,
  origin: (record) => record.declaration.origin,
};

export async function proofView(id: string): Promise<ProofView> {
  return viewOfJob(await readJob(proofKind, id));
}

function viewOfJob({ record, state }: Job<ProofRecord>): ProofView {
  const { declaration, end } = record;
  const steps = (end?.steps ?? []).map(proofStep);
  return {
    ...declaration,
    state: end?.state ?? "running",
    steps,
    flaky: [...new Set(steps.flatMap((step) => step.flaky))],
    failing: end?.state === "failing" ? { step: end.step ?? "", tail: end.tail ?? "", log: end.log ?? "" } : null,
    endedAt: end?.at ?? null,
    running: state === "running",
    interrupted: state === "interrupted",
  };
}

/** A stored gate step as the proof's view shows it. */
function proofStep(step: GateStep): ProofStep {
  return { command: step.argv.join(" "), passed: gateStepPassed(step), wallMs: step.durationMs, flaky: step.flaky ?? [] };
}

/** The proof whose id is `id` or starts with it. */
export async function findProof(id: string): Promise<string> {
  return byId(await proofIds(), (proof) => proof, id, "proof");
}

/** It ends no more by itself: ended, or interrupted. */
export function proofRests(view: ProofView): boolean {
  return view.state !== "running" || view.interrupted;
}

/** It waits for the supervisor: `failing` or interrupted. */
export function proofNeedsAttention(view: ProofView): boolean {
  return view.state === "failing" || view.interrupted;
}

/** The views of the proofs Pi session `origin` declared. */
export async function proofsOf(origin: string): Promise<ProofView[]> {
  return (await jobsOf(proofKind, origin)).map(viewOfJob);
}

const proofWorktree = (declaration: ProofDeclaration) => worktreePath(declaration.repo, `proof-${declaration.id.slice(0, 8)}`);

/** Removes the worktrees the interrupted proofs of `repo` left. */
async function removeLeftovers(repo: string): Promise<void> {
  for (const id of await proofIds()) {
    const view = await proofView(id).catch(() => undefined);
    if (view?.repo !== repo || !view.interrupted || !existsSync(proofWorktree(view))) continue;
    await removeProofWorktree(runCommand, repo, proofWorktree(view)).catch((error: unknown) => log(id, `the leftover worktree stays: ${errorText(error)}`));
  }
}

/**
 * Starts a proof of `branch`'s tip `commit` in `repo` whose worktree links `dependencies` (null: none); its runner pokes
 * the waves waiting for it when it ends.
 */
export async function startProof(repo: string, branch: string, commit: string, origin: string | null, dependencies: SlotDependencies | null, env: RunnerEnv): Promise<string> {
  await removeLeftovers(repo);
  const id = crypto.randomUUID();
  let isDeclared = false;
  const declare = async () => {
    await proofLog(id).add({ repo, branch, commit, origin: origin ?? "", dependencies }, "factory");
    isDeclared = true;
  };
  const discard = () => rm(proofPath(id), { force: true });
  await startJob(proofKind, id, { env, cwd: import.meta.dirname, declare, discard }).catch((error: unknown) => {
    // Only a runner that did not start is this answer's error; a failed declaration is rethrown as it is.
    if (!isDeclared) throw error;
    throw new FactoryError("failed", `the runner of proof ${id.slice(0, 8)} did not start (${errorText(error)})`);
  });
  return id;
}

/** `gates.prove`: a proof of `branch`'s tip in `repo` started; answers its view. */
export async function proveBranch(repo: string, branch: string, origin: string | null, env: RunnerEnv): Promise<ProofView> {
  await requireTarget(repo, branch);
  const commit = await git(runCommand, repo, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]);
  return proofView(await startProof(repo, branch, commit, origin, null, env));
}

/**
 * The proof the tasks of a wave on `commit` wait for, null when the tip is known green without one: it has no
 * `merge_gates`, or a wave's merge produced it. A passed, flaky or running proof of the tip is reused, else one starts
 * with `dependencies` linked into its worktree (null: none).
 */
export async function baseProof(repo: string, branch: string, commit: string, origin: string | null, dependencies: SlotDependencies | null, env: RunnerEnv): Promise<string | null> {
  const { config } = await loadTaskFiles(runCommand, repo, commit);
  if (config.merge_gates.length === 0) return null;
  if ((await listWaves({ repo })).some((wave) => wave.fold.merge?.to === commit)) return null;
  for (const id of await proofIds()) {
    const view = await proofView(id).catch(() => undefined);
    if (view?.repo === repo && view.commit === commit && view.state !== "failing" && !view.interrupted) return id;
  }
  return startProof(repo, branch, commit, origin, dependencies, env);
}

export async function proofsOfCommit(repo: string, commit: string): Promise<ProofView[]> {
  const views = await Promise.all((await proofIds()).map((id) => proofView(id).catch(() => undefined)));
  return views.filter((view): view is ProofView => view?.repo === repo && view.commit === commit);
}

function latestFailing(proofs: ProofView[]): ProofView | undefined {
  const failing = proofs.filter((view) => view.state === "failing");
  return failing.sort((first, second) => first.createdAt.localeCompare(second.createdAt)).at(-1);
}

/** The latest failing proof of `commit` in `repo`, if one ended. */
export async function failingProof(repo: string, commit: string): Promise<ProofView | undefined> {
  return latestFailing(await proofsOfCommit(repo, commit));
}

/** The latest failing proof of `commit` in `repo` while no proof of it passed or runs (`baseProof` would start one). */
export async function redProof(repo: string, commit: string): Promise<ProofView | undefined> {
  const proofs = await proofsOfCommit(repo, commit);
  const isGreenOrRunning = proofs.some((view) => view.state !== "failing" && !view.interrupted);
  return isGreenOrRunning ? undefined : latestFailing(proofs);
}

// ---- the runner ----

function log(id: string, text: string): void {
  console.error(`${new Date().toISOString()} proof ${id.slice(0, 8)}: ${text}`);
}

/** Removes the proof's worktree whatever it holds, and git's note of it. */
async function removeProofWorktree(exec: Exec, repo: string, path: string): Promise<void> {
  await dropPackageSnapshots(exec, path);
  await exec(["git", "worktree", "remove", "--force", "--force", path], { cwd: repo });
  if (existsSync(path)) await rm(path, { recursive: true, force: true });
  await exec(["git", "worktree", "prune"], { cwd: repo });
}

/**
 * Runs proof `id`: worktree, `after_create`, `merge_gates`, then removes the worktree and records the end. A runner
 * stopped by a signal records no end: the proof reads as interrupted.
 */
export async function runProof(id: string): Promise<void> {
  const { declaration, dependencies } = await readProof(id);
  const runner = new CommandRunner();
  let stopping = false;
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
      stopping = true;
      runner.cancel();
    });
  }
  const path = proofWorktree(declaration);
  let steps: GateStep[] = [];
  let end: Omit<End, "at" | "steps"> = { state: "passed" };
  const fail = async (step: string, output: string) => {
    await writeFile(failingLogPath(id), output, "utf8");
    end = { state: "failing", step, tail: outputTail(output), log: failingLogPath(id) };
  };
  try {
    await git(runner.cleanup, declaration.repo, ["worktree", "prune"]);
    await git(runner.cleanup, declaration.repo, ["worktree", "add", "--quiet", "--detach", path, declaration.commit]);
    if (dependencies !== null) await linkDependencies(path, dependencies.plan, dependencies.dependencies);
    const { config } = await loadTaskFiles(runner.cleanup, path, declaration.commit);
    let hooked = true;
    let hook: CommandResult | undefined;
    try {
      const exec: Exec = async (argv, options) => {
        hook = await runner.run(argv, options);
        return hook;
      };
      await runAfterCreate(exec, path, config.hooks.after_create);
    } catch (error) {
      hooked = false;
      // The log gets the hook's whole output, the error only its tail.
      await fail("hooks.after_create", hook === undefined ? errorText(error) : `${errorText(error)}\n\n${hook.output}`);
    }
    if (hooked) {
      log(id, "gates");
      const gateRun = await runGates(config.merge_gates, { recordAs: { kind: "proof", wave: null, plan: null, task: null }, root: path, exec: runner.run, cleanup: runner.cleanup, gatesQueue: config.gates, stop: () => stopping });
      steps = gateRun.steps;
      if (gateRun.failing !== null) await fail(gateRun.failing.argv.join(" "), gateRun.failing.output);
      if (gateRun.verdict === "flaky") end = { state: "flaky" };
    }
  } catch (error) {
    await fail("the proof's worktree", errorText(error));
  } finally {
    await removeProofWorktree(runner.cleanup, declaration.repo, path).catch((error: unknown) => log(id, `the worktree stays: ${errorText(error)}`));
  }
  if (stopping) return log(id, "stopped: no end is recorded");
  await proofLog(id).event({ ...end, steps }, "factory");
  log(id, end.state);
  const waves = await listWaves({ repo: declaration.repo });
  const isPassed = end.state !== "failing";
  for (const wave of waves) {
    const waitsForProof = !waveFinal(wave.fold.stage) && wave.fold.proof === id;
    // Which of them descends from the proven branch only its runner knows: a plan's target lies above wave.
    const mayBeCured = isPassed && isBlockedByGates(wave.fold);
    if (waitsForProof || mayBeCured) await pokeFromProof(id, wave.fold.id);
  }
  await pokeEndedPlans(id, declaration.branch, waves);
}

/**
 * One ended wave per plan whose central branch is `branch`: its runner lands the plan whose landing waited for this
 * proof, or declares the plan's fix wave when it failed. A plan's wave targets the plan's central branch (`declareWave`).
 */
async function pokeEndedPlans(id: string, branch: string, waves: WaveFile[]): Promise<void> {
  const pokedPlans = new Set<string>();
  for (const wave of waves) {
    const store = wave.declaration.plan;
    if (!store || pokedPlans.has(store) || !waveFinal(wave.fold.stage)) continue;
    if (wave.declaration.target !== branch) continue;
    pokedPlans.add(store);
    await pokeFromProof(id, wave.fold.id);
  }
}

async function pokeFromProof(id: string, waveId: string): Promise<void> {
  await pokeWave(waveId).catch((error: unknown) => log(id, `poking wave ${waveId.slice(0, 8)} failed: ${errorText(error)}`));
}

if (import.meta.main) {
  const id = process.argv[2] ?? "";
  await runJob(proofKind, id, () => runProof(id));
}
