/**
 * The orchestrator's turns (`orchestrator.ts`) with the kit's fake `pi` as the child: the messages they are given and the
 * brief. The last test runs a turn as a t3 thread (harness-bridge's rig and fake Pi): a connected engine stays cached
 * per process, so it must stay last.
 */
import { beforeEach, expect } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ORCHESTRATION_DONE_TOOL, ORCHESTRATOR_TURN_LOCK, orchestrationClosing, orchestratorHome, answerQuestion, relayChanges, ruleOn, runOrchestrator, untoldItems, type OrchestratingSituation } from "./orchestrator.ts";
import { caseDir, caseTests, git, makeRepo, noted, TASK_ENTRY, useCoreFixture, writeSession } from "../task/core-test-kit.ts";
import { writeTask } from "../task/tasks.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { writeStore } from "../base/store-test-kit.ts";
import { lockFile, lockHeld } from "../base/lock.ts";
import { memoryStoreRoot } from "../base/store.ts";
import { callAction } from "../core.ts";
import type { State, ThinkingLevel } from "../answers.ts";
import type { NewWaveEvent, WaveEvent } from "./wave-record.ts";
import { appendWaveEvent, appendWaveSync, createWave, readWave } from "./wave-store.ts";
import { fakePiPrompt, reply, writeFakePiLauncher } from "../../node_modules/harness-bridge/test/support/fakePi.ts";
import { startT3Server } from "../../node_modules/harness-bridge/test/support/t3Server.ts";
import { recordOrchestration, type OrchestrationDoneParams } from "../pi/reviewer-tool.ts";
import { agentConfigPath, resolveSettings, roleTier, saveSettings } from "../base/settings.ts";
import { stopProcesses } from "../base/spawn.ts";
import { facts } from "../base/store.ts";
import { toolServerPaths } from "../agents/tool-server.ts";
import { CONTRACT_DIR, waveContractName } from "./contracts.ts";

useCoreFixture();
beforeEach(() => {
  Object.assign(process.env, { MEMORY_STORE_ROOT: join(caseDir, "stores"), FAKE_ORCHESTRATION: "orchestrated" });
});

const test = caseTests();
const deps = { cancelled: () => false, signal: new AbortController().signal, log: () => {}, recordClosing: (handoff: unknown, ids: { wave: string; plan: string }) => recordOrchestration(handoff as OrchestrationDoneParams, ids) };

/** A wave of the plan `plan` (default: its own) with goal `goal`, `events` in its log, declared `after` those waves; its worktree a fresh repo. */
async function orchestrateableWave(goal: string, events: NewWaveEvent[], plan?: string, after?: string[], thinking?: ThinkingLevel, tag = "plan/w1") {
  const id = crypto.randomUUID();
  const repo = makeRepo(true, `repo-${id}`);
  const base = git(repo, "rev-parse", "main");
  git(repo, "branch", "main-plan-w1");
  const store = plan ?? `plan-${id}`;
  writeStore(join(caseDir, "stores"), store, { memories: {}, docs: {} });
  await createWave({ id, repo, tag, plan: store, title: "feat: w", request: "r", goal, branch: "main-plan-w1", target: "main", base, origin: null, createdAt: new Date().toISOString(), overrides: {}, ...(after === undefined ? {} : { after }), ...(thinking === undefined ? {} : { thinking }) });
  for (const event of events) await appendWaveEvent(id, event);
  return { id, repo };
}

async function orchestrate(id: string, repo: string, situation: Partial<OrchestratingSituation> = {}, planDocument: string | null = null) {
  const { fold } = await readWave(id);
  return runOrchestrator({ ...fold, plan: fold.plan as string }, planDocument, deps, { before: null, tasks: [], running: [], ...situation });
}

const briefOf = (id: string) => readFileSync(join(orchestratorHome(id).dir, "brief.md"), "utf8");

const lastPrompt = () => noted<{ prompt: string }>("reviewed").at(-1)?.prompt as string;
const toldEvents = async (id: string) => (await readWave(id)).events.filter((event): event is Extract<WaveEvent, { kind: "told" }> => event.kind === "told");
const lastLaunchedTurn = async (id: string) => (await readWave(id)).events.findLast((event): event is Extract<WaveEvent, { kind: "orchestrator_launch" }> => event.kind === "orchestrator_launch")?.turn;

test("messages reach the next turn once, with the question they answer", async () => {
  const { id, repo } = await orchestrateableWave("GOAL", [
    { kind: "note", text: "QUESTION-1", taskId: null, by: "orchestrator" },
    { kind: "message", text: "ANSWER-1" },
  ]);
  await orchestrate(id, repo);
  const prompt = lastPrompt();
  for (const text of ["ANSWER-1", "QUESTION-1"]) expect(prompt).toContain(text);
  expect(await lastLaunchedTurn(id)).toBe("orchestrating");
  expect((await readWave(id)).events.at(-1)).toMatchObject({ kind: "told", count: 1 });
  await orchestrate(id, repo);
  expect(lastPrompt()).not.toContain("ANSWER-1");
  expect(await toldEvents(id)).toHaveLength(1);
}, 30_000);

test("a failed turn tells its messages again", async () => {
  const { id, repo } = await orchestrateableWave("GOAL", [{ kind: "message", text: "ANSWER-2" }]);
  process.env.FAKE_PI_EXIT = "1";
  await orchestrate(id, repo);
  expect(await toldEvents(id)).toHaveLength(0);
  delete process.env.FAKE_PI_EXIT;
  await orchestrate(id, repo);
  expect(lastPrompt()).toContain("ANSWER-2");
}, 30_000);

/** A wave whose log holds a change by another wave's orchestrator (`FACT-OTHER`) and one by its own (`FACT-OWN`). */
async function waveWithContractChanges() {
  const change = (text: string) => [{ path: "run/contract/api/fact", old: null, new: text }];
  const wave = await orchestrateableWave("GOAL", []);
  await appendWaveEvent(wave.id, { kind: "contract", name: "api", paths: ["run/contract/api/fact"], changes: change("FACT-OTHER"), done: [], orchestrator: "other-wave" });
  await appendWaveEvent(wave.id, { kind: "contract", name: "api", paths: ["run/contract/api/fact"], changes: change("FACT-OWN"), done: [], orchestrator: wave.id });
  return wave;
}

test("contract changes of others reach the next turn once, its own never", async () => {
  const { id, repo } = await waveWithContractChanges();
  await orchestrate(id, repo);
  expect(lastPrompt()).toContain("FACT-OTHER");
  expect(lastPrompt()).not.toContain("FACT-OWN");
  expect((await toldEvents(id)).at(-1)).toMatchObject({ contracts: 1 });
  const { fold } = await readWave(id);
  await answerQuestion({ ...fold, plan: fold.plan as string }, { id: "task-1", key: "a", question: "Which?" }, deps);
  for (const text of ["FACT-OTHER", "FACT-OWN"]) expect(lastPrompt()).not.toContain(text);
}, 30_000);

test("a failed turn tells its contract changes again", async () => {
  const { id, repo } = await waveWithContractChanges();
  process.env.FAKE_PI_EXIT = "1";
  await orchestrate(id, repo);
  delete process.env.FAKE_PI_EXIT;
  await orchestrate(id, repo);
  expect(lastPrompt()).toContain("FACT-OTHER");
}, 30_000);

/** relayChanges on a wave whose log holds a message and another wave's contract change, neither told. */
const relay = async () => {
  const { id, repo } = await waveWithContractChanges();
  await appendWaveEvent(id, { kind: "message", text: "RELAY-MESSAGE" });
  const { fold } = await readWave(id);
  const relayed = await relayChanges({ ...fold, plan: fold.plan as string }, [{ key: "api-task", title: "t", state: "running" }], deps);
  return { id, relayed };
};

test("relayChanges: a turn that ran tells the message and the contract change", async () => {
  const { id, relayed } = await relay();
  expect(relayed).toBe(true);
  const prompt = lastPrompt();
  for (const text of ["RELAY-MESSAGE", "FACT-OTHER", "api-task"]) expect(prompt).toContain(text);
  expect(await lastLaunchedTurn(id)).toBe("relaying");
  expect((await toldEvents(id)).at(-1)).toMatchObject({ count: 1, contracts: 1 });
  expect((await readWave(id)).events.findLast((event) => event.kind === "orchestrated")).toMatchObject({ summary: "orchestrated", goal: "GOAL" });
}, 30_000);

test("relayChanges: a failed turn answers false and tells nothing", async () => {
  process.env.FAKE_PI_EXIT = "1";
  const { id, relayed } = await relay();
  delete process.env.FAKE_PI_EXIT;
  expect(relayed).toBe(false);
  expect(await toldEvents(id)).toHaveLength(0);
}, 30_000);

/** Adds to the wave `waveId` the started task `key`, resting `state`, its coder's report `report`. */
async function reportedTask(waveId: string, repo: string, key: string, report: string, state: State): Promise<void> {
  const id = crypto.randomUUID();
  const record = { id, repo, branch: `task-${key}`, title: `feat: ${key}`, sessionId: `session-${id}`, sessionDir: join(caseDir, "sessions"), createdAt: new Date().toISOString(), tag: "plan/w1", plan: null, wave: waveId, origin: null, start: "" };
  await writeTask(record);
  const rested = { type: "custom", customType: "factory-state", timestamp: "2026-01-01T00:01:00.000Z", data: { state, round: 1, reason: null } };
  const reported = { type: "message", timestamp: "2026-01-01T00:00:30.000Z", message: { role: "assistant", content: [{ type: "text", text: report }], stopReason: "stop" } };
  writeSession(record, [TASK_ENTRY, reported, rested]);
  await appendWaveEvent(waveId, { kind: "tasks", tasks: [{ key, title: record.title, request: "r", after: [], id }] });
  await appendWaveEvent(waveId, { kind: "task", key, taskId: id, sessionId: record.sessionId });
}

const HANDOFFS_HEADING = "## Handoffs of coders who finished (not told before)";

/** relayChanges on a wave whose only untold item is the handoff `HANDOFF-TEXT` of `api-task`, whose review still runs. */
const relayHandoff = async () => {
  const { id, repo } = await orchestrateableWave("GOAL", []);
  await reportedTask(id, repo, "api-task", "Done.\n## Handoff\nHANDOFF-TEXT", "reviewing");
  const { fold } = await readWave(id);
  const relayed = await relayChanges({ ...fold, plan: fold.plan as string }, [{ key: "api-task", title: "t", state: "reviewing" }], deps);
  return { id, fold, relayed };
};

test("relayChanges: a reviewing task's handoff reaches the turn under its heading once", async () => {
  const { id, fold, relayed } = await relayHandoff();
  expect(relayed).toBe(true);
  const prompt = lastPrompt();
  const headingAt = prompt.indexOf(HANDOFFS_HEADING);
  expect(headingAt).toBeGreaterThan(-1);
  expect(prompt.indexOf("HANDOFF-TEXT")).toBeGreaterThan(headingAt);
  expect((await toldEvents(id)).at(-1)).toMatchObject({ handoffs: ["api-task"] });
  await answerQuestion({ ...fold, plan: fold.plan as string }, { id: "task-1", key: "a", question: "Which?" }, deps);
  expect(lastPrompt()).not.toContain("HANDOFF-TEXT");
}, 30_000);

test("a done task without a handoff is told as (no handoff); a running one without and a cancelled one are not", async () => {
  const { id, repo } = await orchestrateableWave("GOAL", []);
  await reportedTask(id, repo, "done-task", "Done.", "done");
  await reportedTask(id, repo, "running-task", "Working.", "running");
  await reportedTask(id, repo, "cancelled-task", "Stopped.\n## Handoff\nCANCELLED-HANDOFF", "cancelled");
  await orchestrate(id, repo);
  const handoffSection = lastPrompt().slice(lastPrompt().indexOf(HANDOFFS_HEADING));
  expect(handoffSection).toContain("(no handoff)");
  expect(handoffSection).not.toContain("CANCELLED-HANDOFF");
  expect((await toldEvents(id)).at(-1)?.handoffs).toEqual(["done-task"]);
}, 30_000);

test("relayChanges: a failed turn gives the handoff again", async () => {
  process.env.FAKE_PI_EXIT = "1";
  const { id, fold, relayed } = await relayHandoff();
  delete process.env.FAKE_PI_EXIT;
  expect([relayed, await toldEvents(id)]).toEqual([false, []]);
  await answerQuestion({ ...fold, plan: fold.plan as string }, { id: "task-1", key: "a", question: "Which?" }, deps);
  expect(lastPrompt()).toContain("HANDOFF-TEXT");
}, 30_000);

test("a sync with a message makes a relay due and reaches one turn's prompt exactly once; a null message makes no turn", async () => {
  const { id } = await orchestrateableWave("GOAL", []);
  const isRelayDue = async () => {
    const { fold, events } = await readWave(id);
    return !(await untoldItems(fold, events)).isEmpty;
  };
  const sync = (message: string | null) => appendWaveSync(id, { at: new Date().toISOString(), commit: "c", message });
  await sync(null);
  expect(await isRelayDue()).toBe(false);
  await sync("SYNC-MESSAGE");
  expect(await isRelayDue()).toBe(true);
  const { fold } = await readWave(id);
  const planned = { ...fold, plan: fold.plan as string };
  expect(await relayChanges(planned, [{ key: "api-task", title: "t", state: "pending" }], deps)).toBe(true);
  expect(lastPrompt()).toContain("SYNC-MESSAGE");
  expect(await isRelayDue()).toBe(false);
  await answerQuestion(planned, { id: "task-1", key: "a", question: "Which?" }, deps);
  expect(lastPrompt()).not.toContain("SYNC-MESSAGE");
}, 30_000);

test("a question turn is given the messages too", async () => {
  const { id, repo } = await orchestrateableWave("GOAL", [{ kind: "message", text: "ANSWER-3" }]);
  const { fold } = await readWave(id);
  await answerQuestion({ ...fold, plan: fold.plan as string }, { id: "task-1", key: "a", question: "Which?" }, deps);
  const prompt = lastPrompt();
  expect(prompt).toContain("ANSWER-3");
  expect(await lastLaunchedTurn(id)).toEqual({ task: "a", question: "Which?" });
}, 30_000);
test("each wave of a plan has its own orchestrator session and brief, none in the plan's store", async () => {
  const a = await orchestrateableWave("GOAL-A", [], "plan-shared");
  const b = await orchestrateableWave("GOAL-B", [], "plan-shared");
  await orchestrate(a.id, a.repo);
  const { fold } = await readWave(a.id);
  await answerQuestion({ ...fold, plan: "plan-shared" }, { id: "task-1", key: "a", question: "Which?" }, deps);
  await orchestrate(b.id, b.repo);
  for (const id of [a.id, b.id]) {
    const files = readdirSync(orchestratorHome(id).dir);
    expect(files.filter((name) => name.endsWith(".jsonl"))).toHaveLength(1);
    expect(files).toContain("brief.md");
  }
  expect(existsSync(join(memoryStoreRoot(), "plan-shared", "run", "orchestrator"))).toBe(false);
}, 30_000);

test("a wave's orchestrating turn does not wait for another wave's running turn", async () => {
  const a = await orchestrateableWave("GOAL-A", [], "plan-shared");
  const b = await orchestrateableWave("GOAL-B", [], "plan-shared");
  await lockFile(join(orchestratorHome(a.id).dir, ORCHESTRATOR_TURN_LOCK), "a turn of A runs");
  expect(await orchestrate(b.id, b.repo)).toMatchObject({ closing: { summary: "orchestrated" } });
}, 30_000);
/** The system prompt file of the orchestrator of wave `id`. */
const systemPromptFile = (id: string): string => join(orchestratorHome(id).dir, "system-prompt.md");
test("two waves of one repository from the same base run in its pi-slot with byte-identical system prompt files", async () => {
  const first = await orchestrateableWave("GOAL", []);
  const { fold } = await readWave(first.id);
  const secondId = crypto.randomUUID();
  await createWave({ ...fold, id: secondId, tag: "plan/w2", plan: fold.plan as string, origin: null, createdAt: new Date().toISOString(), overrides: {} });
  const files: string[] = [];
  for (const id of [first.id, secondId]) {
    await orchestrate(id, first.repo);
    files.push(systemPromptFile(id));
    const { dir } = orchestratorHome(id);
    const session = readdirSync(dir).find((name) => name.endsWith(".jsonl")) as string;
    const header = JSON.parse(readFileSync(join(dir, session), "utf8").split("\n")[0]);
    expect((await lookPiSlots()).slots.map((entry) => entry.slot.dir)).toEqual([readlinkSync(header.cwd)]);
    expect(files.at(-1)?.startsWith(dir)).toBe(true);
  }
  expect(readFileSync(files[0], "utf8")).toContain("## The map's index");
  expect(readFileSync(files[0], "utf8")).toBe(readFileSync(files[1], "utf8"));
}, 30_000);
test("the brief puts the parts shared by the plan's waves first and the wave's own part last", async () => {
  const store = `plan-${crypto.randomUUID()}`;
  const before = await orchestrateableWave("GOAL", [{ kind: "contract", name: "api", paths: ["run/contract/api/f"], changes: [], done: [] }], store);
  const { id, repo } = await orchestrateableWave("OWN-GOAL", [{ kind: "contract", name: "own", paths: ["run/contract/own/f"], changes: [], done: [] }], store, [before.id], undefined, "plan/w2");
  await appendWaveEvent(id, { at: new Date().toISOString(), kind: "update", specifications: ["g1"] });
  writeStore(join(caseDir, "stores"), store, { memories: { "run/contract/api/f": ["PRED-FACT"], "run/contract/own/f": ["OWN-FACT"] }, docs: {} });
  await orchestrate(id, repo, {}, "PLAN-DOC");
  const brief = briefOf(id);
  const waveStart = brief.indexOf("# Wave plan/w2");
  const shared = brief.slice(0, waveStart);
  const sharedOrder = ["## The plan", "PLAN-DOC", "## The contracts of the waves you come after", "PRED-FACT", "## Your contracts", "OWN-FACT"].map((text) => shared.indexOf(text));
  expect(sharedOrder.every((position, index) => position >= 0 && (index === 0 || position > sharedOrder[index - 1]))).toBe(true);
  for (const text of ["plan/w2", repo, "The wave serves the specifications"]) expect(shared).not.toContain(text);
  for (const text of ["OWN-GOAL", "The wave serves the specifications: g1", "## What runs now", "## The plan's scouts", "The wave's own contract"]) expect(brief.indexOf(text)).toBeGreaterThan(waveStart);
}, 30_000);
test("each kind of turn runs at the level its wave's level gives it", async () => {
  const cases: [ThinkingLevel | undefined, string[]][] = [
    ["low", ["low", "low", "low", "high"]],
    ["high", ["high", "medium", "medium", "high"]],
    [undefined, ["medium", "medium", "medium", "high"]],
  ];
  const lastThinking = () => noted<{ type: string; level: string }>("rpc").findLast((command) => command.type === "set_thinking_level")?.level as string;
  for (const [thinking, expected] of cases) {
    const { id, repo } = await orchestrateableWave("GOAL", [], undefined, undefined, thinking);
    const { fold } = await readWave(id);
    const planned = { ...fold, plan: fold.plan as string };
    const levels: string[] = [];
    await orchestrate(id, repo);
    levels.push(lastThinking());
    await answerQuestion(planned, { id: "task-1", key: "a", question: "Which?" }, deps);
    levels.push(lastThinking());
    await ruleOn(planned, { id: "task-1", key: "a" }, "blocked", deps);
    levels.push(lastThinking());
    await ruleOn(planned, null, "rejected", deps);
    levels.push(lastThinking());
    expect(levels).toEqual(expected);
  }
}, 60_000);
test("orchestrationClosing answers the last successful orchestration_done, missing lists (an older closing's limits and owner_notes too) as []", () => {
  const done = (details: object, isError = false) => ({ type: "tool_execution_end", toolName: ORCHESTRATION_DONE_TOOL, isError, result: { details } });
  const full = { summary: "s1", deviations: ["d"], owner_changes: ["o"], breaking: ["b"], follow_ups: ["f"], limits: ["l"], owner_notes: [{ section: "limits" as const, text: "l" }] };
  expect(orchestrationClosing([])).toBeNull();
  expect(orchestrationClosing([done({ summary: "s0", deviations: ["old"] }), done(full), done({ summary: "bad" }, true)] as never)).toEqual(full);
  expect(orchestrationClosing([done({ summary: "s" })] as never)).toEqual({ summary: "s", deviations: [], owner_changes: [], breaking: [], follow_ups: [], limits: [], owner_notes: [] });
});

/** A model the fake Pi harness offers. */
const FAKE_PI_MODEL_ID = "fake/echo";

async function stopToolServer(): Promise<void> {
  const { lock } = toolServerPaths();
  const pid = Number(readFileSync(lock, "utf8").split(" ")[0]);
  await stopProcesses(async () => ((await lockHeld(lock)) ? [pid] : []), "the tool server");
}

// Last in the file: from here on this process's engine stays connected (see the header).
test("an orchestrating turn as a thread ends with its closing handoff, its decisions in the wave contract", async () => {
  const t3 = await startT3Server({ providerConfig: { "pi-bare": { binaryPath: await writeFakePiLauncher(mkdtempSync(join(caseDir, "fake-pi-"))) } } });
  try {
    writeFileSync(agentConfigPath(), `engine:\n  url: ${t3.url}\n  token: ${t3.token}\n  agents: true\n`);
    const handoff = {
      summary: "THREAD-SUMMARY",
      decisions: [{ decision: "THREAD-DECISION", reason: "THREAD-REASON" }],
      limits: [{ text: "OWNER-LIMIT", audience: "owner" }],
      deviations: [{ text: "INTERNAL-DEVIATION", audience: "internal" }],
    };
    // A supervisor's message reaches the turn's prompt, so it carries the fake harness's script.
    const { id, repo } = await orchestrateableWave("GOAL", [{ kind: "message", text: fakePiPrompt(reply(JSON.stringify(handoff))) }]);
    const { fold } = await readWave(id);
    // A plan's store, as `plans` declares it: its contracts live under run/.
    writeStore(join(caseDir, "stores"), fold.plan as string, { memories: {}, docs: {}, dirs: ["run"] });
    await saveSettings(repo, { models: { [roleTier(resolveSettings([]), "orchestrator")]: FAKE_PI_MODEL_ID } });
    const run = await orchestrate(id, repo);

    expect(run?.closing).toEqual({ summary: "THREAD-SUMMARY", deviations: ["INTERNAL-DEVIATION"], owner_changes: [], breaking: [], follow_ups: [], limits: ["OWNER-LIMIT"], owner_notes: [{ section: "limits", text: "OWNER-LIMIT" }] });
    const decisions = await facts(fold.plan as string, `${CONTRACT_DIR}/${waveContractName(fold.tag)}/decisions`);
    expect(decisions.map((fact) => fact.text).join("\n")).toContain("THREAD-DECISION");
  } finally {
    await stopToolServer();
    await t3.stop();
  }
}, 180_000);
