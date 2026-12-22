/**
 * What the tests that run the factory's processes share: real git repos in a temp dir and one fake `pi` (never a
 * model, never the real `agent-worktree`).
 *
 * - `useCoreFixture()`, called once at the top of a test file: its own scratch dir with the fake `pi` and runner
 *   stand-ins, a fresh case dir (`caseDir`) and environment per test, every runner stopped after each, the scratch dir
 *   removed after the file
 * - The helpers read the fixture of the file running (`caseDir`, `$FAKE_PI_LOG`): call them only inside its tests
 * - `caseTests`: a `test` whose body runs in a scope of its own, so an id built from `caseSerial()` stays the test's
 *   even when the body outlives its timeout and the next test has started
 */
import type { TaskAgents } from "./state.ts";
import { factoryHome, loadDefaults } from "../base/settings.ts";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeEach, expect, test as bunTest } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { callAction, FactoryError, type TaskView } from "../core.ts";
import { liveRunners, stopRunners } from "./launch.ts";
import { openBrainstorm } from "../plan/brainstorm.ts";
import { createPlanStore } from "../plan/plan-store.ts";
import type { AgentTable, FactoryTree, PlanState, StoredSettings, WaveView } from "../answers.ts";
import { lastFactoryState } from "./session-inbox.ts";
import { handLockFile, lockFile, lockRunner } from "../base/lock.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { stopProcesses } from "../base/spawn.ts";
import { listTasks, type TaskRecord } from "./tasks.ts";
import { stopWaveRunners, listWaves, planNameOf } from "../wave/wave-store.ts";

// Without the preload (bunfig.toml), the factory home and memory-store root are the real ones and fixtures leak into them.
const memoryStoreRoot = process.env.MEMORY_STORE_ROOT;
if (memoryStoreRoot === undefined) throw new Error("MEMORY_STORE_ROOT is unset: run the tests from the repository root so the preload src/test-preload.ts (bunfig.toml) sets it");
const tempDir = resolve(tmpdir());
for (const [name, path] of [["factory home", factoryHome()], ["memory-store root", memoryStoreRoot]]) {
  if (relative(tempDir, resolve(path)).startsWith("..")) {
    throw new Error(`The ${name} ${path} is outside the temp dir: run the tests from the repository root so the preload src/test-preload.ts (bunfig.toml) sets them`);
  }
}

/**
 * The fake `pi`, by its `--mode`. Each note goes to `$FAKE_PI_LOG` as `<kind> <json>` (`noted`): its `argv`, `env`
 * (`FACTORY_TASK_SESSION`, `FACTORY_TEST_SECRET`), `pid`. `FAKE_PI_EXIT=1`: it exits at once, as a broken Pi does.
 * Each role plays one function, in every mode; its knobs and values come from the environment, in host mode from the
 * assignment's values over it. A role that runs real tools loads the factory entry (the first `-e`) once.
 * - `json`: plays the role of `FACTORY_AGENT_ROLE` once and exits
 * - `rpc` with `FACTORY_PI_SLOT_ASSIGNMENT` (a pi-slot host's warm pi): answers `get_state`, `switch_session`,
 *   `set_model`, `set_thinking_level`, `abort` (noted as `rpc`); each prompt waits for `$FAKE_PI_GATE` when set, then
 *   plays the role of the assignment's `FACTORY_AGENT_ROLE`; a prompt during a run queues, refused without a
 *   `streamingBehavior` unless it is a command, as pi does; a run ends `agent_settled`. `FAKE_PI_LATE_START=1`: a coder
 *   run's `agent_start` comes at its `run` step, after pi answered the prompt, as the run of a factory command may.
 *   A coder's prompt is noted (`prompt`, and `env` with the assignment's values) and answered by its `answer` step
 * The roles:
 * - coder, documenter, fast lane: notes each `state`, `settled`, a follow-up its run took (`coder`); plays the steps of
 *   `$FAKE_PI_SCRIPT` (JSON), else those of the command. A step: `answer[:disposition]`, `run`, `settle`, `appended`,
 *   `wait` (100 ms), `hold`, `followup` (waits for one), `task` (the `factory-task` entry
 *   of a start, with the folder's branch and HEAD), `fix` (a file changed in the pi's folder), else `<state>[:reason]` (a factory-state entry in the
 *   session file). In host mode `run` and `settle` emit nothing (the host frames the run) and `answer` answers the
 *   run's first prompt (once; a coder prompt without the step is answered `handled` when its run ends).
 *   `FAKE_PI_HOLD=1`: a start runs forever; `FAKE_PI_START_END`: the state a start rests in (default `blocked`)
 * - `FAKE_RATE_LIMIT=<n>`: the first n calls of each other role note `rate_limited` and end on a 429 assistant error;
 *   counted per role over the log, so one warm pi in host mode shares each role's count across its assignments
 * - scout: notes `prompt` (each `@path` argument's file inlined, then the message arguments), passes each of
 *   `$FAKE_SCOUT.writes` through the real `map_write`, then holds (`hold`) or ends with `report`; each assistant
 *   message costs `$FAKE_SCOUT.cost` and is also appended to its session file; for each path of `$FAKE_SCOUT.read` (relative to its cwd) it appends
 *   `read <path>: <content>` (or `read <path>: missing`) to the report
 * - reviewer: notes `reviewing <key>`, waits until the file `$FAKE_REVIEW_GATE` exists when set,
 *   sleeps `$FAKE_REVIEW_SLEEP` ms, answers the next of the verdicts in `$FAKE_VERDICT_<key>` (`approve`, `reject`,
 *   `unchanged`: one major finding on x.txt claiming it unchanged;
 *   the last one repeats) and notes the call (`reviewed`) with its `FACTORY_BASE`; `$FAKE_REVIEW_WRITE`: it first
 *   writes that file, as a reviewer that edits
 * - orchestrator: as a reviewer, but with `$FAKE_ORCHESTRATION` it ends with that summary, no verdict; a JSON object
 *   there is orchestration_done's params (`{summary, deviations, owner_changes, breaking, follow_ups, limits}`, entries
 *   `{text, audience}` or a plain string as internal), emitted as the closing the real tool gives for them
 * - committer: answers `$FAKE_COMMIT_ANSWER` as its one message (default a valid commit message), costing 0.05
 * - architect: notes `architecting` with its prompt; with `$FAKE_ARCHITECT` (`{contracts: {name, op}[], done: {decisions, specifications}}`) it runs
 *   the real `contract_write` per item and the real `architect_done` with `done`, emitting that call's
 *   `tool_execution_end`
 */
const FAKE_PI = `#!/usr/bin/env bun
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const env = process.env;
if (env.FAKE_PI_EXIT === "1") process.exit(1);
// Never outlives its test: it ends once the test's home (the dir of its log) is gone. This also keeps it alive.
setInterval(() => existsSync(dirname(env.FAKE_PI_LOG)) || process.exit(0), 200);
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const note = (kind, value) => appendFileSync(env.FAKE_PI_LOG, kind + " " + JSON.stringify(value) + "\\n");
const noted = (kind) => readFileSync(env.FAKE_PI_LOG, "utf8").split("\\n").filter((line) => line.startsWith(kind + " ")).map((line) => JSON.parse(line.slice(kind.length + 1)));
const emit = (record) => process.stdout.write(JSON.stringify(record) + "\\n");
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const forever = () => new Promise(() => {});
const usage = (cost) => ({ input: 100, output: 10, cacheRead: 5, cacheWrite: 1, cost: { total: cost } });
note("argv", args);
const noteEnv = (values) => note("env", { taskSession: values.FACTORY_TASK_SESSION, secret: values.FACTORY_TEST_SECRET });
if (!env.FACTORY_PI_SLOT_ASSIGNMENT) noteEnv(env);
note("pid", process.pid);
const id = option("--session-id") ?? "11111111-2222-4333-8444-555555555555";
const dir = option("--session-dir");
mkdirSync(dir, { recursive: true });
const file = join(dir, readdirSync(dir).find((name) => name.endsWith("_" + id + ".jsonl")) ?? "2026-01-01T00-00-00-000Z_" + id + ".jsonl");
if (!existsSync(file)) writeFileSync(file, JSON.stringify({ type: "session", version: 3, id, cwd: process.cwd() }) + "\\n");

const CODER_ROLES = ["coder", "documenter"];
const message = (text, cost) => emit({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text }], usage: usage(cost) } });
let tools;
// The real tools of the factory entry (the first \`-e\`), loaded once per fake pi; each reads its role at call time.
const loadTools = () =>
  (tools ??= (async () => {
    const byName = {};
    const pi = { registerTool: (tool) => (byName[tool.name] = tool), on: () => {}, getAllTools: () => Object.values(byName), setActiveTools: () => {}, registerCommand: () => {}, registerMessageRenderer: () => {}, registerEntryRenderer: () => {}, registerShortcut: () => {} };
    await (await import(option("-e"))).default(pi);
    return byName;
  })());
// \`session\` = { id, file, isHost, isAborted(), followUp(), answer(disposition) }: the run's session and how it gets follow-ups.
const holdUntilAborted = async (session) => {
  while (!session.isAborted()) await sleep(20);
};

// Ends the call on a 429 for the first $FAKE_RATE_LIMIT calls of each non-coder role; true when it did.
// In host mode one warm pi serves every role, so the count is shared: use the knob for one role per host.
const playRateLimit = (role, values, session) => {
  if (noted("rate_limited").filter((call) => call.role === role).length >= Number(values.FAKE_RATE_LIMIT ?? 0)) return false;
  note("rate_limited", { sessionId: session.id, role });
  emit({ type: "session", id: session.id });
  const errorMessage = '429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed the rate limit for your organization"}}';
  emit({ type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage, usage: usage(0.01) } });
  return true;
};

const playScout = async (prompt, values, session) => {
  const { map_write } = await loadTools();
  // As the real pi, the scout's messages also land in its session file: its only usage record.
  const message = (text, cost) => {
    const assistant = { role: "assistant", content: [{ type: "text", text }], usage: usage(cost) };
    appendFileSync(session.file, JSON.stringify({ type: "message", timestamp: new Date().toISOString(), message: assistant }) + "\\n");
    emit({ type: "message_end", message: assistant });
  };
  const plan = JSON.parse(values.FAKE_SCOUT ?? "{}");
  note("prompt", prompt);
  for (const write of plan.writes ?? []) {
    await map_write.execute("call", write, undefined, undefined, { sessionManager: { getSessionId: () => session.id } });
    message("", plan.cost ?? 0.25);
  }
  if (plan.hold) {
    message("", plan.cost ?? 0.25);
    return session.isHost ? holdUntilAborted(session) : forever();
  }
  const report = plan.report ?? "MISSING\\n1. nothing\\n\\nDECISIONS\\n- none\\n\\nKEY FACTS\\n- a.txt:1 holds a\\n\\nMEMORY\\n- none";
  const contentOf = (path) => (existsSync(join(process.cwd(), path)) ? readFileSync(join(process.cwd(), path), "utf8") : "missing");
  const reads = (plan.read ?? []).map((path) => \`\\nread \${path}: \${contentOf(path)}\`).join("");
  message(report + reads, plan.cost ?? 0.25);
};

const playArchitect = async (prompt, values, session) => {
  note("architecting", { prompt });
  if (values.FAKE_ARCHITECT !== undefined) {
    const { contract_write, architect_done } = await loadTools();
    const architect = JSON.parse(values.FAKE_ARCHITECT);
    for (const contract of architect.contracts) await contract_write.execute("call", contract, undefined, undefined, { sessionManager: { getSessionId: () => session.id } });
    const result = await architect_done.execute("call", architect.done);
    emit({ type: "tool_execution_end", toolName: "architect_done", isError: result.isError === true, result });
  }
  emit({ type: "message_end", message: { role: "assistant", usage: usage(0.5) } });
};

// A wave reviewer, or an orchestrator.
const playReviewer = async (prompt, values, role, session) => {
  const key = (/Review task (\\S+)/.exec(prompt) ?? [, "wave"])[1];
  note("reviewing", key);
  while (values.FAKE_REVIEW_GATE && !existsSync(values.FAKE_REVIEW_GATE) && !session.isAborted()) await sleep(20);
  const start = Date.now();
  const sleepEnd = start + Number(values.FAKE_REVIEW_SLEEP ?? 0);
  while (Date.now() < sleepEnd && !session.isAborted()) await sleep(Math.min(20, sleepEnd - Date.now()));
  if (session.isAborted()) return;
  if (values.FAKE_REVIEW_WRITE) writeFileSync(values.FAKE_REVIEW_WRITE, "edited by the reviewer\\n");
  const verdicts = (values["FAKE_VERDICT_" + key] ?? "approve").split(" ");
  const verdict = verdicts[Math.min(noted("reviewed").filter((call) => call.key === key).length, verdicts.length - 1)];
  const findings = verdict === "reject" ? [{ file: "x.txt", line: 1, severity: "major", text: "x is wrong" }, { file: "x.txt", line: null, severity: "minor", text: "style" }]
    : verdict === "unchanged" ? [{ file: "x.txt", line: null, severity: "major", text: "x.txt is unchanged", unchanged: true }]
    : [];
  note("reviewed", { key, prompt, role, diff: values.FACTORY_REVIEW_DIFF ? readFileSync(values.FACTORY_REVIEW_DIFF, "utf8") : null, base: values.FACTORY_BASE, start, end: Date.now() });
  emit({ type: "session", id: session.id });
  const isOrchestrating = values.FAKE_ORCHESTRATION !== undefined && role === "orchestrator";
  // orchestration_done's params to its closing; a plain string entry is an internal one.
  const closingOf = ({ breaking = [], ...params }) => {
    const sections = { owner_changes: "can_do", deviations: "differs", limits: "limits", follow_ups: "open" };
    const entries = (name) => (params[name] ?? []).map((entry) => (typeof entry === "string" ? { text: entry, audience: "internal" } : entry));
    const texts = Object.fromEntries(Object.keys(sections).map((name) => [name, entries(name).map((entry) => entry.text)]));
    const owner_notes = Object.entries(sections).flatMap(([name, section]) => entries(name).filter((entry) => entry.audience === "owner").map(({ text }) => ({ section, text })));
    return { summary: params.summary, ...texts, breaking, owner_notes };
  };
  const closing = (text) => (text.startsWith("{") ? closingOf(JSON.parse(text)) : { summary: text });
  if (isOrchestrating) emit({ type: "tool_execution_end", toolName: "orchestration_done", isError: false, result: { details: closing(values.FAKE_ORCHESTRATION) } });
  else emit({ type: "tool_execution_end", toolName: "submit_verdict", isError: false, result: { details: { findings } } });
  emit({ type: "message_end", message: { role: "assistant", usage: usage(0.5) } });
};

// A coder, documenter or fast lane: the script of its \`/factory\` command or $FAKE_PI_SCRIPT, as factory-state entries
// in the session file. In host mode the host answers the prompt and frames the run, so \`answer\`, \`run\` and \`settle\`
// emit nothing there.
const playCoder = async (text, values, session) => {
  let round = 1;
  const state = (name, reason = "r") => {
    appendFileSync(session.file, JSON.stringify({ type: "custom", customType: "factory-state", timestamp: new Date().toISOString(), data: { state: name, round, reason } }) + "\\n");
    note("state", name);
  };
  const lastState = () => readFileSync(session.file, "utf8").trim().split("\\n").map((line) => JSON.parse(line)).filter((entry) => entry.customType === "factory-state").at(-1)?.data.state;
  const reviewed = text.startsWith("/factory reviewed ") ? JSON.parse(text.slice("/factory reviewed ".length)) : null;
  const merge = ["answer", "wait", "merging:approved", "appended", "wait", "done:merged", "appended"];
  const scripts = {
    start: values.FAKE_PI_HOLD === "1" ? ["task", "running:start", "answer", "run", "hold"] : ["task", "running:start", "answer", "run", "wait", (values.FAKE_PI_START_END ?? "blocked") + ":gates", "settle"],
    retry: ["answer", "wait", "run", "running:retry", "wait", "blocked:gates", "settle"],
    cancel: [...(lastState() === "running" ? ["blocked:interrupted"] : []), "cancelled:cancelled", "answer"],
    reviewed: reviewed?.review.approved ? merge : ["answer", "run", "running", "fix", "reviewing", "settle"],
  };
  if (reviewed !== null && !reviewed.review.approved) round = reviewed.round + 1;
  const script = values.FAKE_PI_SCRIPT ? JSON.parse(values.FAKE_PI_SCRIPT) : text.startsWith("/factory ") ? (scripts[text.split(" ")[1]] ?? []) : ["answer:started", "run", "running", "followup", "blocked", "settle"];
  for (const step of script) {
    if (session.isAborted()) return;
    const [name, detail] = step.split(":");
    if (name === "answer") session.isHost ? session.answer(detail ?? "handled") : emit({ id: "1", type: "response", command: "prompt", success: true, data: { disposition: detail ?? "handled" } });
    else if (name === "run") {
      if (!session.isHost || values.FAKE_PI_LATE_START === "1") emit({ type: "agent_start" });
    } else if (name === "settle") {
      note("settled", true);
      session.isHost || emit({ type: "agent_settled", aborted: false });
    } else if (name === "appended") emit({ type: "entry_appended" });
    else if (name === "wait") await sleep(100);
    else if (name === "hold") await (session.isHost ? holdUntilAborted(session) : forever());
    else if (name === "followup") {
      const followUp = await session.followUp();
      if (followUp !== undefined) note("coder", followUp);
    } else if (name === "task") {
      const head = (ref) => Bun.spawnSync(["git", "rev-parse", ...ref]).stdout.toString().trim();
      const checkout = { branch: head(["--abbrev-ref", "HEAD"]), baseSha: head(["HEAD"]) };
      appendFileSync(session.file, JSON.stringify({ type: "custom", customType: "factory-task", data: { mainBranch: "main", ...checkout, ...JSON.parse(text.slice("/factory start ".length)) } }) + "\\n");
    }
    else if (name === "fix") writeFileSync("fix.txt", "fixed in round " + round + "\\n");
    else state(name, detail);
  }
};

const playRole = async (role, prompt, values, session) => {
  if (CODER_ROLES.includes(role)) return playCoder(prompt, values, session);
  if (playRateLimit(role, values, session)) return;
  if (role === "scout") return playScout(prompt, values, session);
  if (role === "architect") return playArchitect(prompt, values, session);
  if (role === "committer") return message(values.FAKE_COMMIT_ANSWER ?? "feat: fake change\\n\\n- one fake line", 0.05);
  return playReviewer(prompt, values, role, session);
};

if (option("--mode") === "json") {
  // The first prompt as Pi assembles it: each \`@path\` argument's file content inlined, then the message arguments.
  const firstFile = args.findIndex((arg) => arg.startsWith("@"));
  const messages = firstFile < 0 ? [args.at(-1)] : args.slice(firstFile);
  const prompt = messages.map((arg) => (arg.startsWith("@") ? \`<file name="\${arg.slice(1)}">\n\${readFileSync(arg.slice(1), "utf8")}\n</file>\` : arg)).join("\\n");
  await playRole(env.FACTORY_AGENT_ROLE, prompt, env, { id, file, isHost: false, isAborted: () => false });
  process.exit(0);
}

// Host mode: a warm pi of a pi-slot's host. Each prompt waits while $FAKE_PI_GATE is missing, then plays the role
// of the current assignment, with the assignment's values over the environment's.
if (option("--mode") === "rpc" && env.FACTORY_PI_SLOT_ASSIGNMENT) {
  let sessionFile = file;
  let run = null;
  const respond = (command, data) => emit({ id: command.id, type: "response", command: command.type, success: true, ...(data === undefined ? {} : { data }) });
  const playPrompt = async (text) => {
    const assignment = JSON.parse(readFileSync(env.FACTORY_PI_SLOT_ASSIGNMENT, "utf8"));
    const values = { ...env, ...assignment.values };
    if (CODER_ROLES.includes(values.FACTORY_AGENT_ROLE)) {
      note("prompt", text);
      noteEnv(values);
    }
    while (env.FAKE_PI_GATE && !existsSync(env.FAKE_PI_GATE) && (env.FAKE_PI_IGNORE_ABORT || !run.aborted)) await sleep(20);
    if (run.aborted) return;
    const sessionId = JSON.parse(readFileSync(sessionFile, "utf8").split("\\n")[0]).id;
    const current = run;
    const session = {
      id: sessionId,
      file: sessionFile,
      isHost: true,
      isAborted: () => current.aborted,
      followUp: async () => {
        while (current.followUps.length === 0 && !current.aborted) await sleep(20);
        return current.followUps.shift();
      },
      answer: (disposition) => {
        if (current.prompt === null) return;
        respond(current.prompt, { disposition });
        current.prompt = null;
      },
    };
    await playRole(values.FACTORY_AGENT_ROLE, text, values, session);
  };
  // A coder's prompt waits for its \`answer\` step (\`prompt\`); another role's is answered \`started\` at once.
  const startRun = async (command, isCoder) => {
    run = { aborted: false, followUps: [], prompt: isCoder ? command : null };
    if (!isCoder) respond(command, { disposition: "started" });
    if (!isCoder || env.FAKE_PI_LATE_START !== "1") emit({ type: "agent_start" });
    for (let next = command.message; next !== undefined && !run.aborted; next = run.followUps.shift()) await playPrompt(next);
    if (run.prompt !== null) respond(run.prompt, { disposition: "handled" });
    const aborted = run.aborted;
    run = null;
    emit({ type: "agent_settled", aborted });
  };
  for await (const line of console) {
    if (line.trim() === "") continue;
    const command = JSON.parse(line);
    note("rpc", command);
    if (command.type === "get_state") respond(command, { sessionFile, isStreaming: run !== null });
    else if (command.type === "switch_session") {
      sessionFile = command.sessionPath;
      respond(command, { cancelled: false });
    } else if (command.type === "set_model") respond(command, { provider: command.provider, id: command.modelId });
    else if (command.type === "set_thinking_level") respond(command);
    else if (command.type === "abort") {
      if (run) run.aborted = true;
      respond(command);
    } else if (command.type === "prompt" && run && !command.streamingBehavior && !command.message.startsWith("/")) {
      emit({ id: command.id, type: "response", command: "prompt", success: false, error: "Agent is already processing. Specify streamingBehavior ('steer' or 'followUp') to queue the message." });
    } else if (command.type === "prompt" && run) {
      run.followUps.push(command.message);
      respond(command, { disposition: "queued" });
    } else if (command.type === "prompt") {
      const role = JSON.parse(readFileSync(env.FACTORY_PI_SLOT_ASSIGNMENT, "utf8")).values.FACTORY_AGENT_ROLE;
      void startRun(command, CODER_ROLES.includes(role));
    } else emit({ id: command.id, type: "response", command: command.type, success: false, error: "unknown command " + command.type });
  }
  process.exit(0);
}

throw new Error("the fake pi plays --mode json or the rpc of a pi-slot host");
`;

/** Writes the fake `pi` into `bin` (put it first on PATH). */
export function writeFakePi(bin: string): void {
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "pi"), FAKE_PI);
  chmodSync(join(bin, "pi"), 0o755);
}

/** What the fake `pi`s of this test noted of `kind`, oldest first. */
export function noted<T = unknown>(kind: string): T[] {
  const log = process.env.FAKE_PI_LOG as string;
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => line.startsWith(`${kind} `))
    .map((line) => JSON.parse(line.slice(kind.length + 1)) as T);
}

/** The prompts the task's Pis got, oldest first. */
export const prompts = (): string[] => noted<string>("prompt");

const scope = new AsyncLocalStorage<number>();
let serial = 0;

/** The running test's serial, 1 and up; 0 outside a `caseTests` body. */
export const caseSerial = (): number => scope.getStore() ?? 0;

/** `n` as the last group of an id: 12 digits. */
export const caseDigits = (n = caseSerial()): string => String(n).padStart(12, "0");

/** A `test` whose body (after `setup`, when given) runs in a scope of its own. */
export function caseTests(setup?: () => void | Promise<void>): (name: string, body: () => unknown, timeoutMs?: number) => void {
  return (name, body, timeoutMs) =>
    bunTest(
      name,
      () =>
        scope.run(++serial, async () => {
          await setup?.();
          return body();
        }),
      timeoutMs,
    );
}

/** The git identity and config every fixture runs git with. */
export const GIT_ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "test",
  GIT_COMMITTER_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

export let scratch: string;
/** A PATH with the fake `pi` and without any directory that holds `agent-worktree`. */
export let testPath: string;
export let caseDir: string;
let caseCount = 0;

/** Gives a pi extension in this process `values` as its agent values (an assignment file); returns the undo. */
export function assignAgentValues(values: Record<string, string>): () => void {
  const saved = process.env.FACTORY_PI_SLOT_ASSIGNMENT;
  const dir = mkdtempSync(join(tmpdir(), "factory-assignment-"));
  const file = join(dir, "assignment.json");
  const role = values.FACTORY_AGENT_ROLE ?? "coder";
  writeFileSync(file, JSON.stringify({ role, systemPrompt: "", values, startedAt: Date.now() }));
  process.env.FACTORY_PI_SLOT_ASSIGNMENT = file;
  return () => {
    if (saved === undefined) delete process.env.FACTORY_PI_SLOT_ASSIGNMENT;
    else process.env.FACTORY_PI_SLOT_ASSIGNMENT = saved;
    rmSync(dir, { recursive: true, force: true });
  };
}

/** Sets up the test file's fixture and registers its hooks; call once at the top of the file. */
export function useCoreFixture(): void {
  const savedEnv = { ...process.env };
  scratch = realpathSync(mkdtempSync(join(tmpdir(), "factory-core-test-")));
  caseCount = 0;
  writeFakePi(join(scratch, "bin"));

  testPath = [join(scratch, "bin"), ...(savedEnv.PATH ?? "").split(":").filter((dir) => dir !== "" && !existsSync(join(dir, "agent-worktree")))].join(":");

  beforeEach(() => {
    caseDir = join(scratch, `case-${++caseCount}`);
    mkdirSync(caseDir);
    // Pi-slots as many as a test starts agents: a test runs the same on every machine.
    Object.assign(process.env, { PATH: testPath, HOME: scratch, PI_CODING_AGENT_DIR: join(caseDir, "agent"), MEMORY_STORE_ROOT: join(caseDir, "stores"), FAKE_PI_LOG: join(caseDir, "fake-pi.log"), FACTORY_PI_SLOTS: "64", ...GIT_ENV });
    // Starting a task needs a factory models list; a test that wants none removes it.
    mkdirSync(join(caseDir, "agent", "factory"), { recursive: true });
    // With the models of defaults.yaml: a task without models of its own runs on them.
    writeFileSync(join(caseDir, "agent", "factory", "models.yaml"), Bun.YAML.stringify(["a/b", "c/d", ...Object.values(loadDefaults().models)]));
  });

  afterEach(async () => {
    // Wave runners first: they would start tasks while the tasks' runners stop.
    for (const wave of await listWaves({ scope: "all" })) await stopWaveRunners(wave.declaration.id);
    for (const record of await listTasks()) await stopRunners(record);
    await stopPiSlotHosts();
    restoreEnv(savedEnv);
  });

  afterAll(() => removeHome(scratch));
}

/** Stops the host of every pi-slot of the test's home: a host keeps the environment of the case that started it. */
export async function stopPiSlotHosts(): Promise<void> {
  for (const { slot } of (await lookPiSlots()).slots) {
    const holder = async () => {
      const pid = await lockRunner(slot.hostLock, slot.hostLock);
      return pid === null ? [] : [pid];
    };
    await stopProcesses(holder, `the pi-slot host of ${slot.dir}`);
  }
}

/** Stops every process whose command line holds `home` (a unique temporary directory), then removes it. */
export function removeHome(home: string): void {
  const prefix = `${home}/`;
  const holders = () =>
    readdirSync("/proc")
      .filter((name) => /^\d+$/.test(name) && Number(name) !== process.pid)
      .filter((name) => {
        try {
          return readFileSync(`/proc/${name}/cmdline`, "utf8").includes(prefix);
        } catch {
          return false;
        }
      })
      .map(Number);
  // A parent that dies may have started a child a moment before: kill until none is left.
  for (let round = 0; round < 50 && holders().length > 0; round++) {
    for (const pid of holders()) {
      try {
        process.kill(pid, round < 5 ? "SIGTERM" : "SIGKILL");
      } catch {}
    }
    Bun.sleepSync(20);
  }
  // Dependency checkouts (`dependency-checkouts.ts`) have no write bits: rm could not empty their folders.
  Bun.spawnSync(["chmod", "-R", "u+w", home]);
  rmSync(home, { recursive: true, force: true });
}

/** Sets the environment back to `saved`: a variable set since is removed. */
export function restoreEnv(saved: NodeJS.ProcessEnv): void {
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** A repo on `main` with one commit, `factory.yaml` in it unless `withConfig` is false. */
export function makeRepo(withConfig = true, name = "repo"): string {
  const repo = join(caseDir, name);
  mkdirSync(repo);
  git(repo, "init", "--quiet", "-b", "main");
  writeFileSync(join(repo, "a.txt"), "a\n");
  if (withConfig) writeFileSync(join(repo, "factory.yaml"), "gates: []\n");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "init");
  return repo;
}

/** Commits `settings` as the whole `settings` section of `factory.yaml` on `repo`'s checked-out `main`, where the factory reads it. */
export function commitSettings(repo: string, settings: StoredSettings): void {
  const branch = git(repo, "rev-parse", "--abbrev-ref", "HEAD");
  if (branch !== "main") throw new Error(`commitSettings: ${repo} must have main checked out, not ${branch}`);
  const path = join(repo, "factory.yaml");
  const config: unknown = existsSync(path) ? Bun.YAML.parse(readFileSync(path, "utf8")) : null;
  writeFileSync(path, Bun.YAML.stringify({ ...(config as object | null), settings }, null, 2));
  git(repo, "add", "factory.yaml");
  git(repo, "commit", "--quiet", "-m", "settings");
}

export async function until(check: () => boolean | Promise<boolean>, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await Bun.sleep(20);
  }
}

export const stateOf = async (record: TaskRecord) => (await lastFactoryState(record.sessionDir, record.sessionId))?.state;

/** A runner stand-in's script (`bun -e`): it ends at `$FAKE_RUNNER_END`, or once the test's home is gone. */
const RUNNER_STAND_IN = `import { existsSync } from "node:fs";
import { dirname } from "node:path";
while (!existsSync(process.env.FAKE_RUNNER_END) && existsSync(dirname(process.env.FAKE_RUNNER_END))) await Bun.sleep(20);
process.exit(0);`;

/**
 * Starts a runner stand-in with `id` among its arguments and hands it the `lock`, as a poke or `sendCommand` does:
 * `liveWaveRunners` or `liveRunners` finds it. It ends once `$FAKE_RUNNER_END` exists, sending nothing.
 */
export async function runnerHolding(lock: string, id: string, env: Record<string, string | undefined>): Promise<Bun.Subprocess> {
  await lockFile(lock, "a runner holds it");
  const child = Bun.spawn(["bun", "-e", RUNNER_STAND_IN, id], { env });
  await handLockFile(lock, child.pid);
  return child;
}

export const runnerEnded = async (record: TaskRecord) => (await liveRunners(record)).length === 0;

/** The record of a started task. */
export async function recordOf(view: TaskView): Promise<TaskRecord> {
  const record = (await listTasks()).find((task) => task.id === view.id);
  if (!record) throw new Error(`no record ${view.id}`);
  return record;
}

export async function startTask(repo: string, title = "feat: add b"): Promise<TaskRecord> {
  return recordOf((await callAction("tasks.start", { title, request: "add b.txt" }, { cwd: repo })) as TaskView);
}

/** Starts a task and waits for its runner to leave it `blocked`. */
export async function restingTask(repo: string): Promise<TaskRecord> {
  const record = await startTask(repo);
  await until(async () => (await stateOf(record)) === "blocked");
  await until(() => runnerEnded(record));
  return record;
}

/** The `FactoryError` `promise` rejects with. */
export async function failure(promise: Promise<unknown>): Promise<FactoryError> {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof FactoryError)) throw new Error(`expected a FactoryError, got ${String(error)}`);
  return error;
}

export async function expectError(promise: Promise<unknown>, code: FactoryError["code"]): Promise<void> {
  expect((await failure(promise)).code).toBe(code);
}

/** Part of every fixed id and session id here: a concurrent test run (another worktree) never matches these runners. */
export const RUN = randomBytes(2).toString("hex");
export const ID_1 = `abc10000-${RUN}-4000-8000-000000000001`;
export const ID_2 = `abc20000-${RUN}-4000-8000-000000000002`;
export const ID_3 = `abc30000-${RUN}-4000-8000-000000000003`;

export function fakeRecord(id: string, repo: string): TaskRecord {
  return {
    id,
    repo,
    branch: id,
    title: `feat: task ${id.slice(0, 8)}`,
    sessionId: `session-${id}`,
    sessionDir: join(caseDir, "sessions"),
    createdAt: `2026-01-01T00:00:0${id.at(-1)}.000Z`,
    tag: "team/a",
    plan: null,
    wave: null,
    origin: null,
    start: `/factory start ${JSON.stringify({ request: "r", title: `feat: task ${id.slice(0, 8)}`, settings: TASK_ENTRY.data.settings, agents: TASK_AGENTS })}`,
  };
}

/** A session's first entry, as the plugin writes it: a state needs a task. */
/** The launches of a test task's agents. */
export const TASK_AGENTS: TaskAgents = { coder: { tier: "big", model: "test/coder", thinking: null } };

export const TASK_ENTRY = { type: "custom", customType: "factory-task", timestamp: "2026-01-01T00:00:00.000Z", data: { mainBranch: "main", settings: { branch: "main", maxRounds: 2 }, agents: TASK_AGENTS } };

export function writeSession(record: TaskRecord, entries: object[]): string {
  mkdirSync(record.sessionDir, { recursive: true });
  const path = join(record.sessionDir, `2026-01-01T00-00-00-000Z_${record.sessionId}.jsonl`);
  writeFileSync(path, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
  return path;
}

/** The running test's wave id of series `series` (1-9), number `n`; its task ids `taskId(n)`. */
export const waveId = (series: number, n: number): string => `${series}0000000-${RUN}-4000-8000-${caseDigits(caseSerial() * 10 + n)}`;
export const taskId = (n: number): string => `abc${n}0000-${RUN}-4000-8000-${caseDigits(caseSerial() * 10 + n)}`;

/** A wave task as `waves.start` and `waves.add` take it. */
export const spec = (key: string, after: string[] = []) => ({ key, title: `feat: Task ${key}`, request: `do ${key}`, after });
/** A wave task as a `tasks` event stores it: `spec` with its task id. */
export const taskEntry = (key: string, after: string[] = []) => ({ ...spec(key, after), id: crypto.randomUUID() });
export const TAG = "factory/w1";

export async function registeredRepo(withConfig = true): Promise<string> {
  const repo = makeRepo(withConfig);
  await callAction("repos.add", {}, { cwd: repo });
  return repo;
}

export async function startWave(repo: string, tasks: unknown, extra: Record<string, unknown> = {}): Promise<WaveView> {
  const params = { tag: TAG, title: "feat: Wave one", request: "review the wave", tasks, ...extra };
  return ((await callAction("waves.start", params, { cwd: repo, origin: "session-0" })) as { wave: WaveView }).wave;
}

export const getWave = async (id: string) => ((await callAction("waves.get", { id })) as { wave: WaveView }).wave;
export const recordById = async (id: string | null) => {
  const record = (await listTasks()).find((task) => task.id === id);
  if (!record) throw new Error(`no task ${id}`);
  return record;
};
export const taskOf = (wave: WaveView, key: string) => {
  const task = wave.tasks.find((candidate) => candidate.key === key);
  if (!task) throw new Error(`no task ${key}`);
  return task;
};

/** The fake orchestrator's marker file: each turn holds until it exists (`FAKE_REVIEW_GATE`). */
export const reviewGate = () => join(caseDir, "orchestrator-gate");

export type Listing = { waves: WaveView[]; plans: { plan: string }[]; tree: FactoryTree; agents: AgentTable };

/** A plan store of `repo` (its own brainstorm) as the approval creates it, without its plan record. */
export async function startPlanStore(repo: string): Promise<PlanState> {
  return createPlanStore(repo, `plan-${crypto.randomUUID()}`, repo, undefined);
}

/** The fields of a seeded specification record; the record's defaults for the others (`repo` "": the brainstorm's own). */
export type SeededSpecification = { title: string; repo?: string; today?: string[]; requirements?: string[]; constraints?: string[]; from?: string[] };

/**
 * A plan store of `repo` with its plan record and `specifications` in `repo`'s brainstorm, as the approval leaves them;
 * `specificationIds` in the order given. Without specifications the record is unapproved: the approval refuses an
 * approved plan without any, and a final wave runs the approval (`landFinishedPlan`), which would note that refusal.
 */
export async function approvedPlanStore(repo: string, specifications: SeededSpecification[] = []): Promise<{ plan: PlanState; planId: string; specificationIds: string[] }> {
  const plan = await startPlanStore(repo);
  const brainstorm = await openBrainstorm(repo);
  const planName = planNameOf(plan.plan);
  const approved = specifications.length > 0 ? "yes" : "no";
  const record = await brainstorm.logs.plan.add({ plan_name: planName, approved }, "user");
  const specificationIds: string[] = [];
  for (const specification of specifications) specificationIds.push((await brainstorm.logs.specification.add({ plan_name: planName, ...specification }, "user")).id);
  return { plan, planId: record.id, specificationIds };
}
