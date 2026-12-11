/**
 * What the wave runner's tests share: real git repos in a temp dir, the wave's tasks as records with sessions of
 * their own, and the fake `pi` of `core-test-kit.ts` on PATH (the reviewer; a task's Pi when a verdict is handed over).
 *
 * - `const test = useWaveFixture()`, once at the top of a test file: its own scratch dir, a fresh case dir (`caseDir`)
 *   and environment per test, every wave runner stopped after each, the scratch dir removed after the file
 * - Session files written by hand (`writeJsonl`, `sessionCall`, `endedScout`) hold Pi's on-disk entry shapes, so a
 *   test can sum their usage on its own
 */
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, expect } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { callAction } from "../core.ts";
import { stopRunners } from "../task/launch.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { caseDigits, caseSerial, caseTests, git, GIT_ENV, removeHome, restoreEnv, stopPiSlotHosts, TASK_ENTRY, writeFakePi } from "../task/core-test-kit.ts";
import { listTasks, writeTask, type TaskRecord } from "../task/tasks.ts";
import type { WaveEvent, WaveFold } from "./wave-record.ts";
import { lockWave, stopWaveRunners, waveLockPath, appendWaveEvent, appendWaveEvents, createWave, listWaves, readWave } from "./wave-store.ts";
import { unlockFile } from "../base/lock.ts";
import type { State, Usage, WaveDeclaration, WaveView } from "../answers.ts";
import { recordAgentLaunch, type AgentCaller } from "../agents/agent-runs.ts";
import type { AgentRole } from "../agents/agent-roles.ts";
import type { AgentSession } from "../agents/agent-contexts.ts";
import { orchestratorHome } from "./orchestrator.ts";
import { waveCommitsRef } from "./wave-review.ts";
import { recordScoutState, scoutDir, writeScoutDeclaration } from "../agents/scouts.ts";

export let caseDir: string;
type Overrides = Parameters<typeof createWave>[0]["overrides"];

/** Sets up the test file's fixture and registers its hooks; answers the file's `test`. */
export function useWaveFixture(): ReturnType<typeof caseTests> {
  const savedEnv = { ...process.env };
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), "factory-wave-test-")));
  writeFakePi(join(scratch, "bin"));
  afterEach(async () => {
    // Every runner a test started, before the home goes: wave runners first, they would start tasks.
    for (const wave of await listWaves({ scope: "all" })) await stopWaveRunners(wave.declaration.id);
    for (const record of await listTasks()) await stopRunners(record);
    await stopPiSlotHosts();
    restoreEnv(savedEnv);
  });
  afterAll(() => removeHome(scratch));
  return caseTests(() => {
    caseDir = join(scratch, `case-${caseSerial()}`);
    mkdirSync(caseDir);
    Object.assign(process.env, { PATH: `${join(scratch, "bin")}:${savedEnv.PATH ?? ""}`, HOME: scratch, PI_CODING_AGENT_DIR: join(caseDir, "agent"), FAKE_PI_LOG: join(caseDir, "fake-pi.log"), ...GIT_ENV });
  });
}

export function commit(cwd: string, file: string, text: string, message: string): string {
  writeFileSync(join(cwd, file), text);
  git(cwd, "add", "-A");
  git(cwd, "commit", "--quiet", "-m", message);
  return git(cwd, "rev-parse", "HEAD");
}

/** Part of every fixed id and session id here: a concurrent test run (another worktree) never matches these runners. */
export const RUN = randomBytes(2).toString("hex");
export const WAVE = (): string => `30000000-${RUN}-4000-8000-${caseDigits()}`;
export const TAG = "factory/w1";
export const BRANCH = "main-factory-w1";
export const taskId = (n: number): string => `40000000-${RUN}-4000-8000-${caseDigits(caseSerial() * 10 + n)}`;

/** The record of the wave's task `key`, the `n`th: its branch `task-<key>` (not made). */
export function taskRecord(repo: string, key: string, n: number): TaskRecord {
  const branch = `task-${key}`;
  return { id: taskId(n), repo, branch, title: `feat: Task ${key}`, sessionId: `session-${RUN}-${caseSerial()}-${key}`, sessionDir: join(caseDir, "sessions"), createdAt: `2026-01-01T00:00:0${n}.000Z`, tag: TAG, plan: null, wave: WAVE(), origin: null, start: "" };
}

/** A repo on `main` with `factory.yaml` (`config`) and the wave's branch off it; `onBranch` commits there before the wave is declared with `specs`, the `n`th with id `taskId(n)`. */
async function declareWave(config: string, specs: { key: string; after: string[] }[], overrides: Overrides, onBranch: (work: string) => void = () => {}, plan: string | null = null, goal?: string): Promise<string> {
  const repo = join(caseDir, "repo");
  mkdirSync(repo);
  git(repo, "init", "--quiet", "-b", "main");
  writeFileSync(join(repo, "factory.yaml"), config);
  commit(repo, "a.txt", "a\n", "init");
  const base = git(repo, "rev-parse", "main");
  git(repo, "branch", BRANCH);
  const work = join(caseDir, "work");
  git(repo, "worktree", "add", "--quiet", work, BRANCH);
  onBranch(work);
  git(repo, "worktree", "remove", work);
  await createWave({ id: WAVE(), repo, tag: TAG, plan, title: "feat: Wave one", request: "Check b and c.\nKeep it small.", branch: BRANCH, target: "main", base, origin: null, createdAt: "2026-01-01T00:00:00.000Z", overrides, ...(goal === undefined ? {} : { goal }) });
  await appendWaveEvent(WAVE(), { kind: "tasks", tasks: specs.map(({ key, after }, index) => ({ key, title: `feat: Task ${key}`, request: `do ${key}`, after, id: taskId(index + 1) })) });
  // An orchestrated wave's orchestrator declared these tasks: it builds.
  if (goal !== undefined) await appendWaveEvent(WAVE(), { kind: "stage", stage: "building", reason: null });
  return repo;
}

/** Writes the task's record, its session resting in `state`, and the wave's `task` event of it. */
async function addTask(record: TaskRecord, key: string, state: string): Promise<void> {
  await writeTask(record);
  setState(key, state);
  await appendWaveEvent(WAVE(), { kind: "task", key, taskId: record.id, sessionId: record.sessionId });
}

/**
 * A wave whose tasks' runs are over: the wave's branch holds one commit per task (a adds b.txt, then b after a adds
 * c.txt), the tasks' sessions rest in `state`; with `goal` it is orchestrated. Returns the repo.
 */
export async function waveRepo(config = 'gates:\n  - ["true"]\n', state = "done", overrides: Overrides = {}, plan: string | null = null, goal?: string): Promise<string> {
  const specs = [
    { key: "a", after: [] },
    { key: "b", after: ["a"] },
  ];
  const repo = await declareWave(config, specs, overrides, (work) => {
    commit(work, "b.txt", "b\n", "feat: add b");
    commit(work, "c.txt", "c\n", "feat: add c");
  }, plan, goal);
  for (const [index, { key }] of specs.entries()) await addTask(taskRecord(repo, key, index + 1), key, state);
  return repo;
}

/**
 * Asserts the wave `WAVE()` landed on `main` as one commit on `below` (main's log under it, newest first): the
 * wave's title, the tree of its ref, `subjects` (oldest first) its task commits under the ref.
 */
export function expectLandedAsOne(repo: string, below: string, subjects = ["feat: add b", "feat: add c"]): void {
  const ref = waveCommitsRef({ id: WAVE(), tag: TAG });
  expect(git(repo, "log", "--format=%s", "main")).toBe(`feat: Wave one\n${below}`);
  expect(git(repo, "rev-parse", "main^{tree}")).toBe(git(repo, "rev-parse", `${ref}^{tree}`));
  expect(git(repo, "log", "--reverse", "--no-merges", "--format=%s", `main^..${ref}`)).toBe(subjects.join("\n"));
}

/** A folder with the task's branch checked out, for a test that works on the branch by hand; remove it after. */
export function branchFolder(record: TaskRecord): string {
  const work = join(caseDir, record.branch);
  git(record.repo, "worktree", "add", "--quiet", work, record.branch);
  return work;
}

/** A wave whose tasks `keys` each rest in `state` on a branch off the wave's branch with `<key>.txt` committed, as commit-on-rest leaves it. */
export async function eachWave(keys: string[], state = "reviewing", plan: string | null = null): Promise<string> {
  const repo = await declareWave('gates:\n  - ["true"]\n', keys.map((key) => ({ key, after: [] })), {}, undefined, plan);
  for (const [index, key] of keys.entries()) {
    const record = taskRecord(repo, key, index + 1);
    git(repo, "branch", record.branch, BRANCH);
    const work = branchFolder(record);
    commit(work, `${key}.txt`, `${key} one\n`, "chore: the task's work at rest");
    git(repo, "worktree", "remove", work);
    await addTask(record, key, state);
  }
  return repo;
}

/** The session file of the wave's task `key`. */
export const sessionPath = (key: string): string => join(caseDir, "sessions", `2026-01-01T00-00-00-000Z_session-${RUN}-${caseSerial()}-${key}.jsonl`);

/** Appends a state to the session of the wave's task `key` (made with its header and task entry when missing). */
export function setState(key: string, state: string, round = 1): void {
  mkdirSync(join(caseDir, "sessions"), { recursive: true });
  if (!existsSync(sessionPath(key))) {
    // As an earlier run in a folder since gone left it: a runner moves the session to its pi-slot.
    const header = { type: "session", version: 3, id: `session-${RUN}-${caseSerial()}-${key}`, cwd: join(caseDir, "gone") };
    const taskEntry = { ...TASK_ENTRY, data: { ...TASK_ENTRY.data, branch: `task-${key}` } };
    writeFileSync(sessionPath(key), `${JSON.stringify(header)}\n${JSON.stringify(taskEntry)}\n`);
  }
  appendFileSync(sessionPath(key), `${JSON.stringify({ type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:00:00.000Z", data: { state, round, reason: "r" } })}\n`);
}

export const getWave = async (): Promise<WaveView> => ((await callAction("waves.get", { id: WAVE() })) as { wave: WaveView }).wave;
type Event = { at?: string; kind: string; stage?: string; reason?: string | null; detail?: string; dropped?: string[]; key?: string; taskId?: string };
export const timeline = async (): Promise<Event[]> => (await readWave(WAVE())).events as Event[];
/** The dirs of the pi-slots a live process holds for the wave. */
export const waveHeldSlots = async (): Promise<string[]> =>
  (await lookPiSlots()).slots.filter(({ owner }) => owner?.kind === "wave" && owner.id === WAVE()).map(({ slot }) => slot.dir);

/** Holds the runner's lock in this process while `act` runs: a poke leaves its marker and starts no runner. */
export async function holding<T>(act: () => Promise<T>): Promise<T> {
  await lockWave(WAVE());
  try {
    return await act();
  } finally {
    await unlockFile(waveLockPath(WAVE()));
  }
}

export function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

export function declaration(id: string, overrides: Partial<WaveDeclaration> = {}): WaveDeclaration {
  return {
    id,
    repo: "/repo/a",
    tag: "factory/w1",
    plan: "plan/w1.md",
    title: "Wave one",
    request: "Review the wave",
    branch: "main-factory-w1",
    target: "main",
    base: "abc123",
    origin: "session-0",
    createdAt: "2026-01-01T00:00:00.000Z",
    overrides: {},
    ...overrides,
  };
}

export const spec = (key: string, after: string[] = []) => ({ key, title: `Task ${key}`, request: `do ${key}`, after, id: `id-${key}` });
export const states = (entries: Record<string, State | null>) => new Map(Object.entries(entries));

export let waves = 100;
/** The fold `readWave` answers for a new wave with `events` (its own home: the id's first 8 characters name it). */
export async function read(events: WaveEvent[], overrides: Partial<WaveDeclaration> = {}): Promise<WaveFold> {
  const id = `${String(waves++).padStart(8, "0")}-0000-4000-8000-000000000000`;
  await createWave(declaration(id, overrides));
  await appendWaveEvents(id, events);
  return (await readWave(id)).fold;
}

export function folded(tasks: ReturnType<typeof spec>[], started: string[] = []): Promise<WaveFold> {
  const events: WaveEvent[] = [{ at: "t1", kind: "tasks", tasks }];
  for (const key of started) events.push({ at: "t2", kind: "task", key, taskId: `id-${key}`, sessionId: `s-${key}` });
  return read(events);
}

export const stage = (to: "building" | "orchestrating"): WaveEvent => ({ at: "t2", kind: "stage", stage: to, reason: null });

/** Records a launch of the agent `handle` in `session` as its launch does, for a session a test writes by hand: readers find sessions only through records. */
export async function seedAgentRecord(handle: string, role: AgentRole, caller: AgentCaller, session: AgentSession): Promise<void> {
  await recordAgentLaunch({ handle, role, caller, session, at: new Date().toISOString() });
}

/** `seedAgentRecord` of the orchestrator of the wave `id`, its session in its home. */
export async function seedOrchestratorRecord(id: string): Promise<void> {
  const { dir, sessionId } = orchestratorHome(id);
  await seedAgentRecord(`orchestrator:${id}`, "orchestrator", { kind: "wave", id }, { dir, id: sessionId });
}

/** Writes `entries` as a JSONL session file at `path`, its directory made; answers `path`. */
export function writeJsonl(path: string, entries: readonly object[]): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
  return path;
}

/** A model call of `cost` dollars as Pi writes it: an assistant message, or a `usage` entry of kind `cache_warm`. */
export function sessionCall(timestamp: string, cost: number, kind: "message" | "cache_warm" = "message"): object {
  const usage = { input: 10, output: 1, cacheRead: 5, cacheWrite: 0, cost: { total: cost } };
  if (kind === "cache_warm") return { type: "usage", kind, timestamp, usage };
  return { type: "message", timestamp, message: { role: "assistant", content: [{ type: "text", text: "ok" }], usage } };
}

/** The session file of the scout of `caller` in `dir`, one model call of `usage`, and its launch's agent record. */
export async function writeScoutSession(dir: string, caller: AgentCaller, usage: Usage): Promise<void> {
  const call = { type: "message", timestamp: "2026-01-01T00:00:00.000Z", message: { role: "assistant", content: [], usage: { ...usage, cost: { total: usage.cost } } } };
  mkdirSync(join(dir, "session"), { recursive: true });
  writeFileSync(join(dir, "session", "0_scout.jsonl"), `${JSON.stringify(call)}\n`);
  await seedAgentRecord(`scout:${basename(dir)}`, "scout", caller, { dir: join(dir, "session"), id: "scout" });
}

/** A scout of `caller` that ran and ended done, its session holding `entries` and its launch recorded; answers its session file. */
export async function endedScout(caller: AgentCaller, repo: string, plan: string | null, createdAt: string, entries: readonly object[]): Promise<string> {
  const id = crypto.randomUUID();
  const dir = scoutDir(caller, id);
  const agent = { tier: "small" as const, model: "test/scout", thinking: null };
  await writeScoutDeclaration(dir, { id, caller, repo, cwd: repo, concern: "c", questions: [], mapStore: "map", plan, writes: ["map/a/b"], length: "normal", commit: "c", agent, createdAt });
  const path = writeJsonl(join(dir, "session", "0_scout.jsonl"), entries);
  await seedAgentRecord(`scout:${id}`, "scout", caller, { dir: join(dir, "session"), id: "scout" });
  await recordScoutState(dir, "running");
  await recordScoutState(dir, "done");
  return path;
}
