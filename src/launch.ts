/**
 * Starts a factory task without an interactive session, and sends its session more messages.
 * - `launchTask`: the task's branch, the detached runner with `/factory start`, the `TaskRecord`, the wait until it
 *   wrote its first state. A failing or aborted step undoes the earlier ones, through git only
 * - `sendCommand` and `messageTask` reach the session through a new runner that takes over the task lock, or through
 *   the inbox of a live one
 * - `deleteTask` removes through git only the task's own branch, never another
 */
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, rm, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { hookTimeoutMs, parseFactoryYaml } from "./config.ts";
import { contractsForLaunch } from "./contracts.ts";
import { compose, moduleMapInputs, type ContextPartRecord, type MapInputs } from "./context-launcher.ts";
import type { ContractRef, TaskLane, TaskRole } from "./task-shape.ts";
import type { ThinkingLevel } from "./waves.ts";
import { dropPackageSnapshots, git, mergeTrees, primaryCheckout } from "./git.ts";
import { inboxReadPath, lastFactoryState, readFactoryStates, readInboxOffset, takeInboxLine, withdrawInboxLine } from "./runner.ts";
import { runCommand, timedOut, type Exec } from "./run.ts";
import { factoryHome, loadSettings, repoDirName, resolveSettings, roleTier, taskCoderTier, type Tier, type StoredSettings } from "./settings.ts";
import { isFinal, type Settings, type StartPayload, type TaskAgents, type State } from "./state.ts";
import { lockRunner, startRunner, unlockFile } from "./lock.ts";
import { onPath, stopProcesses, type RunnerEnv } from "./spawn.ts";
import { lockTask, removeTask, systemUser, taskLockPath, taskLogPath, tasksDir, writeTask, type TaskRecord } from "./tasks.ts";
import { lookPiSlots } from "./pi-slots.ts";
import { TASK_WAVE_ENV, waveDir } from "./wave-poke.ts";
import { errorText, FactoryError, isBusy, outputTail, short } from "./util.ts";

// `import.meta.dirname`, not Bun's `import.meta.dir`: inside Pi the latter is not this directory, and a runner would not start.
const RUNNER_PATH = join(import.meta.dirname, "runner.ts");
const SLUG_MAX_CHARS = 40;
const INBOX_POLL_MS = 100;
/** How long a start, or a cancel or retry of an interrupted task, waits for its runner to write a state or end. */
const RUNNER_START_WAIT_MS = 15_000;

export type { RunnerEnv };

export async function localBranchExists(repo: string, branch: string): Promise<boolean> {
  const result = await runCommand(["git", "show-ref", "--verify", "--quiet", `refs/heads/${branch}`], { cwd: repo });
  return result.exitCode === 0;
}

/** Refuses a `branch` that does not exist in `repo` or holds no committed `factory.yaml`. */
export async function requireTarget(repo: string, branch: string): Promise<void> {
  if (!(await localBranchExists(repo, branch))) throw new FactoryError("not_found", `${repo} has no local branch ${branch}`);
  if ((await runCommand(["git", "cat-file", "-e", `refs/heads/${branch}:factory.yaml`], { cwd: repo })).exitCode !== 0) {
    throw new FactoryError("refused", `${repo}: branch ${branch} has no factory.yaml (write one with /factory init or the config.write action, and commit it)`);
  }
}

/** The prompt that starts a task in its session; `prefix` (its contracts) and `facts` go into the coder's first message only. */
function startCommand(title: string, request: string, settings: Settings, agents: TaskAgents, prefix?: string, facts?: readonly string[], baseSha?: string): string {
  const payload: StartPayload = { request, title, settings, agents, ...(prefix === undefined ? {} : { prefix }), ...(facts?.length ? { facts: [...facts] } : {}), ...(baseSha === undefined ? {} : { baseSha }) };
  return `/factory start ${JSON.stringify(payload)}`;
}

function slug(title: string): string {
  const text = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, SLUG_MAX_CHARS).replace(/^-+|-+$/g, "");
  return text === "" ? "task" : text;
}

/** `hooks.after_create` of the worktree's `factory.yaml` (the target branch's), none without the file. */
async function afterCreateHooks(worktree: string): Promise<string[][]> {
  const file = Bun.file(join(worktree, "factory.yaml"));
  if (!(await file.exists())) return [];
  return parseFactoryYaml(await file.text()).hooks.after_create;
}

/** The path of the worktree that has `branch` checked out, if any. */
async function worktreeOfBranch(repo: string, branch: string): Promise<string | undefined> {
  const result = await runCommand(["git", "worktree", "list", "--porcelain"], { cwd: repo, maxStdoutChars: 1_000_000 });
  if (result.exitCode !== 0) return undefined;
  for (const block of result.stdout.split("\n\n")) {
    const lines = block.split("\n");
    if (lines.includes(`branch refs/heads/${branch}`)) return lines.find((line) => line.startsWith("worktree "))?.slice("worktree ".length);
  }
  return undefined;
}

/** Best effort, through git only: removes the worktree at `path` and deletes `branch`, the task's own branch, when given. */
async function removeWorktree(repo: string, path: string | undefined, branch: string | undefined): Promise<void> {
  if (path !== undefined && existsSync(path)) {
    await dropPackageSnapshots(runCommand, path);
    await runCommand(["git", "worktree", "remove", "--force", path], { cwd: repo });
  }
  await runCommand(["git", "worktree", "prune"], { cwd: repo });
  if (branch !== undefined && (await localBranchExists(repo, branch))) await runCommand(["git", "branch", "-D", branch], { cwd: repo });
}

/** Where a worktree named `name` of `repo` lies when `agent-worktree` does not choose. */
export function worktreePath(repo: string, name: string): string {
  return resolve(repo, "..", "worktrees", basename(repo), name);
}

/** The new worktree's path. A failure removes what the attempt left (a worktree on `name`, the branch `name`). */
export async function createWorktree(exec: Exec, repo: string, name: string, base: string): Promise<string> {
  try {
    const agentWorktree = onPath("agent-worktree");
    if (agentWorktree !== null) {
      const result = await exec([agentWorktree, "create", name, "--base", base, "--background"], { cwd: repo, maxStdoutChars: 100_000 });
      if (result.exitCode !== 0 || result.killed) throw new Error(`agent-worktree create ${name}: ${outputTail(result.output)}`);
      const path = result.stdout.trim().split("\n").at(-1)?.trim() ?? "";
      if (path === "") throw new Error(`agent-worktree create ${name}: printed no path`);
      return path;
    }
    const path = worktreePath(repo, name);
    await git(exec, repo, ["worktree", "add", "-b", name, path, base]);
    return path;
  } catch (error) {
    await removeWorktree(repo, await worktreeOfBranch(repo, name), name).catch(() => undefined);
    throw error;
  }
}

/** Runs `hooks` (default: `hooks.after_create` of the worktree's `factory.yaml`) in `worktree`; throws on the first that fails. */
export async function runAfterCreate(exec: Exec, worktree: string, hooks?: string[][]): Promise<void> {
  for (const argv of hooks ?? (await afterCreateHooks(worktree))) {
    const limit = hookTimeoutMs();
    const result = await exec(argv, { cwd: worktree, timeoutMs: limit });
    const hook = `hooks.after_create ${argv.join(" ")}`;
    if (result.timedOut) throw new Error(`${timedOut(hook, limit)}: ${outputTail(result.output)}`);
    if (result.exitCode !== 0 || result.killed) throw new Error(`${hook} (exit ${result.exitCode}): ${outputTail(result.output)}`);
  }
}

/**
 * The coder's first message (`context-launcher.ts`): the module map part, its contracts, the request under `## Your task`.
 * Built in the coder's session, so the map never goes into the task record.
 */
export async function coderFirstMessage(payload: StartPayload, cwd: string): Promise<{ text: string; parts: ContextPartRecord[] }> {
  const role = payload.settings.lane === "fast" ? "fast-coder" : "coder";
  const map = await coderMap(payload.facts ?? [], cwd);
  const composed = await compose(role, { root: cwd, ...map, contracts: payload.prefix, request: payload.request });
  return { text: composed.first, parts: composed.parts.filter((part) => !part.stable) };
}

/** The map's listing and the task's named files; an unreadable map (no memory-store) must not fail the start: that would block the whole wave. */
async function coderMap(facts: readonly string[], cwd: string): Promise<MapInputs> {
  try {
    return await moduleMapInputs(cwd, { named: facts });
  } catch (error) {
    return { moduleMap: "", mapListing: `The map could not be read (${errorText(error)}): read it with map_read.`, mapFiles: "", staleArea: "" };
  }
}

/** Start of every stack commit's subject. */
export const STACK_SUBJECT = "factory: stack";

/**
 * One commit on the tip of `branch` holding every reviewed change (`base` commit -> `tree`) merged in, in order, each
 * by a three-way merge from its `base`; null at the first conflict. Touches no worktree and no ref.
 */
export async function stackCommit(exec: Exec, repo: string, branch: string, changes: readonly { base: string; tree: string }[]): Promise<string | null> {
  const tip = await git(exec, repo, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]);
  let stacked = await git(exec, repo, ["rev-parse", `${tip}^{tree}`]);
  for (const change of changes) {
    const merged = await mergeTrees(exec, repo, change.base, stacked, change.tree);
    if (merged.conflicts.length > 0) return null;
    stacked = merged.tree;
  }
  return await git(exec, repo, ["commit-tree", "--no-gpg-sign", stacked, "-p", tip, "-m", `${STACK_SUBJECT} of ${changes.length} reviewed changes`]);
}

export interface LaunchInput {
  /** A path in the repository; the task records its primary checkout. */
  repo: string;
  title: string;
  request: string;
  overrides?: StoredSettings;
  /** The branch the task starts from and merges into. */
  target: string;
  /** Default: `systemUser()`. */
  tag?: string;
  plan?: string | null;
  /** Aborting it before the runner wrote its first state kills the running hook or runner and undoes the launch. */
  signal?: AbortSignal;
  env?: RunnerEnv;
  /** The coder's tier: a wave task's `model` is one of `roles.coder`, a `tasks.start` task's one of its role's `TASK_TIERS`; default the last of `roles.coder`. */
  tier?: Tier;
  /** Which system prompt the task's agent starts with; absent: coder. */
  role?: TaskRole;
  /** Brainstorm idea or decision ids the task comes from; recorded when not empty. */
  from?: readonly string[];
  /** fast: reduced prompt, merged without review; absent: standard. */
  lane?: TaskLane;
  /** The agent's thinking level; absent: Pi's default. */
  thinking?: ThinkingLevel;
  /** The wave the task belongs to: only `waves.start`/`waves.add` (the scheduler) give one, never `tasks.start`. */
  wave?: string;
  /** The task's id, declared with a wave's task; default a new one. */
  id?: string;
  /** The Pi session that starts the task (`TaskRecord.origin`). */
  origin?: string | null;
  /** The wave's contracts (in the memory-store `plan`): read now, listed in the coder's first message, stamped on the record. */
  contracts?: readonly string[];
  /** A structured task's references: their texts go into the coder's first message, read now. */
  references?: { contracts: readonly ContractRef[]; facts: readonly string[] };
  /**
   * Checked once the task's branch on the target `branch` exists, right before the record
   * is written; a throw undoes the start. `tasks.start` checks there again that no open wave owns the branch (a `waves.start` racing it).
   */
  beforeRecord?: (branch: string) => Promise<void>;
  /** The commit the task's branch starts on (a stack commit); default the tip of the target branch, which the task still targets. */
  base?: string;
  /** The commit the task's change is taken against when its branch starts above it (a conflict task's target tip). */
  baseSha?: string;
}

export async function launchTask(input: LaunchInput): Promise<TaskRecord> {
  const repo = await primaryCheckout(runCommand, input.repo).then(
    (checkout) => checkout.primary,
    () => {
      throw new Error(`${input.repo} is not inside a git repository`);
    },
  );
  const stored = await loadSettings(repo);
  const overrides = input.overrides ?? {};
  await requireTarget(repo, input.target);
  const resolved = resolveSettings([stored, overrides]);
  const { merge, maxRounds, review } = resolved;
  // DECISION GATE: Task settings: factory, coder tier from the caller's tier, reviewer tier, rounds limit and review from resolved settings
  const coderTier = input.wave === undefined ? taskCoderTier(resolved, input.role ?? "coder", input.tier) : roleTier(resolved, "coder", input.tier);
  const reviewerTier = roleTier(resolved, "reviewer");
  const agents: TaskAgents = {
    coder: { tier: coderTier, model: resolved.models[coderTier], thinking: input.thinking ?? null },
    reviewer: { tier: reviewerTier, model: resolved.models[reviewerTier], thinking: null },
  };
  const settings: Settings =
    input.lane === "fast" ? { branch: input.target, merge: "auto", maxRounds, review: false, lane: "fast" } : { branch: input.target, merge, maxRounds, review };
  const contractNames = input.contracts ?? [];
  const contractRefs = input.references?.contracts ?? [];
  const hasContracts = contractNames.length > 0 || contractRefs.length > 0;
  const contracts = hasContracts && input.plan ? await contractsForLaunch(input.plan, contractNames, contractRefs) : undefined;

  const id = input.id ?? crypto.randomUUID();
  const name = `${slug(input.title)}-${id.slice(0, 8)}`;
  const aborted = () => input.signal?.aborted === true;
  if (aborted()) throw new Error("the start was aborted");
  await git(runCommand, repo, ["branch", name, input.base ?? settings.branch]);
  let record: TaskRecord | undefined;
  try {
    await input.beforeRecord?.(settings.branch);
    record = {
      id,
      repo,
      branch: name,
      title: input.title,
      sessionId: crypto.randomUUID(),
      sessionDir: input.wave === undefined ? join(factoryHome(), "sessions", repoDirName(repo)) : join(waveDir(input.wave), "sessions"),
      createdAt: new Date().toISOString(),
      tag: input.tag ?? systemUser(),
      plan: input.plan ?? null,
      wave: input.wave ?? null,
      origin: input.origin ?? null,
      start: startCommand(input.title, input.request, settings, agents, contracts?.prefix, input.references?.facts, input.baseSha),
      ...(contracts === undefined ? {} : { contracts: contracts.stamps }),
      ...(input.role === undefined ? {} : { role: input.role }),
      ...(input.from === undefined || input.from.length === 0 ? {} : { from: [...input.from] }),
    };
    // The record only once its runner holds the task: a record without a state and without a runner reads interrupted.
    await lockTask(id);
    await sendCommand(record, record.start, input.env);
    await writeTask(record);
    // A runner whose `pi` exits before it answers (missing, broken, no plugin) leaves a task without any state.
    await requireRunnerStarted(record, 0, input.signal);
    if (aborted()) throw new Error("the start was aborted");
    return record;
  } catch (error) {
    if (record !== undefined) {
      await stopRunners(record).catch(() => undefined);
      await removeTask(id).catch(() => undefined);
    }
    await removeWorktree(repo, undefined, name).catch(() => undefined);
    throw aborted() ? new Error("the start was aborted") : error;
  }
}

/**
 * After a command that starts the task's runner: waits until the session has more than `statesBefore` `factory-state`
 * entries (the runner runs) or the runner ended without one (`failed`, naming the last line of its log). A runner still
 * alive after `RUNNER_START_WAIT_MS` or waiting for a pi-slot counts as started; `signal` ends the wait.
 */
export async function requireRunnerStarted(record: TaskRecord, statesBefore: number, signal?: AbortSignal): Promise<void> {
  const deadline = Date.now() + RUNNER_START_WAIT_MS;
  const wroteState = async () => (await readFactoryStates(record.sessionDir, record.sessionId)).count > statesBefore;
  while (Date.now() < deadline && signal?.aborted !== true) {
    if ((await wroteState()) || (await waitsForAgent(record))) return;
    if ((await liveRunners(record)).length === 0) {
      if (await wroteState()) return;
      const log = await readFile(taskLogPath(record.id), "utf8").catch(() => "");
      const last = log.trim().split("\n").at(-1)?.trim().slice(0, 300) ?? "";
      throw new FactoryError("failed", `the runner of task ${short(record.id)} ended before it ran${last === "" ? "" : ` (${last})`}`);
    }
    await Bun.sleep(100);
  }
}

/**
 * Starts `bun runner.ts` for `message` (`startRunner`), output appended to the task's log, with `env` (default
 * `process.env`) plus the lock path, the task's wave (`TASK_WAVE_ENV`, which the runner pokes when it ends with the
 * task at rest). The caller holds the task lock
 * (`lockTask`): it passes to the runner, which removes it when it exits.
 */
export async function sendCommand(record: TaskRecord, message: string, env: RunnerEnv = process.env): Promise<void> {
  await mkdir(record.sessionDir, { recursive: true });
  await startRunner({
    lock: taskLockPath(record.id),
    argv: [RUNNER_PATH, record.id, record.sessionDir, record.sessionId, taskInboxPath(record.id), record.role ?? "coder", message],
    env,
    vars: {
      FACTORY_TASK_LOCK: taskLockPath(record.id),
      ...(record.wave === null ? {} : { [TASK_WAVE_ENV]: record.wave }),
    },
    log: taskLogPath(record.id),
    cwd: dirname(RUNNER_PATH),
  });
}

/** The messages for a task's live runner, one JSON `{"text"}` per line; the runner stores how far it sent them in `<inbox>.read`. */
export function taskInboxPath(id: string): string {
  return join(tasksDir(), `${id}.inbox`);
}

export const MERGING_REFUSAL = "is merging, send the message when the merge has ended";
/** A done task of a wave takes no message: more work for the wave is `waves.add`; a cancelled one keeps what it did. */
export const DONE_REFUSAL = "is done: give the work to its wave with waves.add, or start a new task";
/** The one rule for a message to a done task, sent by an action or typed into its session: refused in a wave, else it runs again. */
export const refusesDone = (state: State | null | undefined, wave: string | null): boolean => state === "done" && wave !== null;

/**
 * A message for the task's coder. A live runner holds the task: one line in its inbox, which it sends to Pi as a
 * follow-up. A runner that closed its run before the line came ends without sending it, so this waits until the
 * line is sent or the runner is gone, and then delivers it itself. With no runner (at rest, interrupted, or ended with
 * lines unsent): takes the task lock and starts a runner with `env` and the first unsent inbox line as its prompt, else
 * `text`, the lock handed to it; that runner sends the lines after it. While the task merges the runner sends nothing but
 * keeps Pi open for a line it holds, so a line already in the inbox is left there and the call returns. Refuses
 * (`refused`, one sentence) while the task merges (line not yet appended), before it has a state, or when it is final
 * (a line appended meanwhile is taken back), a `busy` FactoryError while another holds its lock; a line already
 * appended is never refused, it goes with the next runner. A done task outside a wave is not final here: it runs again.
 */
export async function messageTask(record: TaskRecord, text: string, env?: RunnerEnv): Promise<void> {
  const inbox = taskInboxPath(record.id);
  const line = `${JSON.stringify({ text })}\n`;
  /** The inbox's size once `text` is in it; 0 before. */
  let end = 0;
  for (;;) {
    if ((await liveRunners(record)).length > 0) {
      // The runner sends nothing while the task merges: it keeps Pi open for a line it holds, so the line waits in the inbox.
      const merging = (await lastFactoryState(record.sessionDir, record.sessionId))?.state === "merging";
      if (end === 0 && merging) throw new FactoryError("refused", `task ${record.id.slice(0, 8)} ${MERGING_REFUSAL}`);
      if (end === 0) {
        await mkdir(tasksDir(), { recursive: true });
        await appendFile(inbox, line, "utf8");
        end = (await stat(inbox)).size;
      }
      while (
        (await readInboxOffset(inbox)) < end &&
        (await liveRunners(record)).length > 0 &&
        // A runner waiting for a pi-slot sends the line once its Pi runs.
        !(await waitsForAgent(record)) &&
        (await lastFactoryState(record.sessionDir, record.sessionId))?.state !== "merging"
      ) {
        await Bun.sleep(INBOX_POLL_MS);
      }
      if ((await readInboxOffset(inbox)) >= end || (await liveRunners(record)).length > 0) return;
    }
    const locked = await lockTask(record.id).then(
      () => true,
      (error: unknown) => {
        // Another sender's runner may be starting with the line: look again.
        if (end === 0 || !isBusy(error)) throw error;
        return false;
      },
    );
    if (locked) {
      try {
        // The caller checked `refusal(view, "tasks.message")` before the lock; the state may have moved since.
        const state = await lastFactoryState(record.sessionDir, record.sessionId);
        const followUp = state?.state === "done" && record.wave === null;
        if (end > 0) {
          if (state !== undefined && isFinal(state.state) && !followUp) {
            await withdrawInboxLine(inbox, line);
            throw new FactoryError("refused", `task ${record.id.slice(0, 8)} ${DONE_REFUSAL}`);
          }
          const first = state === undefined || state.state === "merging" ? undefined : await takeInboxLine(inbox);
          if (first !== undefined) await sendCommand(record, first, env);
          return;
        }
        if (state === undefined) throw new FactoryError("refused", `task ${record.id.slice(0, 8)} has not started yet, send the message once it runs`);
        if (state.state === "merging") throw new FactoryError("refused", `task ${record.id.slice(0, 8)} ${MERGING_REFUSAL}`);
        if (refusesDone(state.state, record.wave)) throw new FactoryError("refused", `task ${record.id.slice(0, 8)} ${DONE_REFUSAL}`);
        return await sendCommand(record, text, env);
      } finally {
        await unlockFile(taskLockPath(record.id));
      }
    }
    await Bun.sleep(INBOX_POLL_MS);
  }
}

/** Whether the task's runner waits for a pi-slot. */
async function waitsForAgent(record: TaskRecord): Promise<boolean> {
  return (await lookPiSlots()).waiting.some((owner) => owner.kind === "task" && owner.id === record.id);
}

/** The task's live runner: the holder of its lock (`lockRunner`), named by the task's session id; as a list. */
export async function liveRunners(record: Pick<TaskRecord, "id" | "sessionId">): Promise<number[]> {
  const pid = await lockRunner(taskLockPath(record.id), record.sessionId);
  return pid === null ? [] : [pid];
}

/** Ends the task's runners (SIGTERM: the runner aborts its run and frees its pi-slot). */
export function stopRunners(record: Pick<TaskRecord, "id" | "sessionId">): Promise<void> {
  return stopProcesses(() => liveRunners(record), `the runner of task ${record.sessionId}`);
}

/** What removing the task would drop: commits on its branch that `target` lacks. */
export interface UnmergedWork {
  commits: number;
}

/**
 * The task's unmerged work. Without a `target` (the task never recorded one) its commits are those no other local
 * branch has.
 */
export async function unmergedWork(record: TaskRecord, target: string | undefined): Promise<UnmergedWork> {
  let commits = 0;
  if (await localBranchExists(record.repo, record.branch)) {
    const range =
      target !== undefined && (await localBranchExists(record.repo, target))
        ? [`refs/heads/${target}..refs/heads/${record.branch}`]
        : // `--exclude` matches what `--branches` lists: names below refs/heads/.
          [`refs/heads/${record.branch}`, "--not", `--exclude=${record.branch}`, "--branches"];
    commits = Number(await git(runCommand, record.repo, ["rev-list", "--count", ...range]));
  }
  return { commits };
}

/**
 * Removes the task's own branch (through git), its record,
 * its runner log, its lock and its inbox. The session file stays.
 */
export async function deleteTask(record: TaskRecord): Promise<void> {
  const { branch } = record;
  await removeWorktree(record.repo, undefined, branch);
  if (await localBranchExists(record.repo, branch)) throw new Error(`${record.repo}: the branch ${branch} could not be deleted`);
  await removeTask(record.id);
  await rm(taskInboxPath(record.id), { force: true });
  await rm(inboxReadPath(taskInboxPath(record.id)), { force: true });
}
