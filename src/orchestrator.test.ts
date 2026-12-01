/** The orchestrator's turns (`orchestrator.ts`) with the kit's fake `pi` as the child: the messages they are given and the brief. */
import { expect } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { ORCHESTRATOR_TURN_LOCK, orchestratorHome, answerQuestion, relayChanges, ruleOn, runOrchestrator, turnSubject, type OrchestratingSituation } from "./orchestrator.ts";
import { waveDir } from "./wave-poke.ts";
import { caseDir, caseTests, git, makeRepo, noted, useCoreFixture } from "./core-test-kit.ts";
import { roleCwd, saveSettings } from "./settings.ts";
import { writeFakeMemoryStore, writeStore } from "./fake-memory-store.ts";
import { lockFile } from "./lock.ts";
import { runCommand } from "./run.ts";
import { memoryStoreRoot } from "./store.ts";
import { writeExecutionPlan } from "./execution-plan.ts";
import { writePlanFile } from "./plan-file.ts";
import { callAction } from "./core.ts";
import { planScouts } from "./scouts.ts";
import { sendScout, waitForScout } from "./core-scouts.ts";
import { appendWaveEvent, createWave, readWave, type NewWaveEvent, type ThinkingLevel, type WaveEvent } from "./waves.ts";

useCoreFixture();

const test = caseTests();
const deps = { cancelled: () => false, signal: new AbortController().signal, log: () => {} };

/** A wave of the plan `plan` (default: its own) with goal `goal`, `events` in its log, declared `after` those waves; its worktree a fresh repo. */
async function orchestrateableWave(goal: string, events: NewWaveEvent[], plan?: string, after?: string[], thinking?: ThinkingLevel, tag = "plan/w1") {
  writeFakeMemoryStore(join(caseDir, "bin"));
  mkdirSync(join(caseDir, "stores"), { recursive: true });
  Object.assign(process.env, { PATH: `${join(caseDir, "bin")}:${process.env.PATH}`, FAKE_STORE_ROOT: join(caseDir, "stores"), FAKE_ORCHESTRATION: "orchestrated" });
  const id = crypto.randomUUID();
  const repo = makeRepo(true, `repo-${id}`);
  const base = git(repo, "rev-parse", "main");
  const store = plan ?? `plan-${id}`;
  writeStore(join(caseDir, "stores"), store, { memories: {}, docs: {} });
  await createWave({ id, repo, tag, plan: store, title: "feat: w", request: "r", goal, branch: "main-plan-w1", target: "main", base, origin: null, createdAt: new Date().toISOString(), overrides: {}, ...(after === undefined ? {} : { after }), ...(thinking === undefined ? {} : { thinking }) });
  for (const event of events) await appendWaveEvent(id, event);
  return { id, repo };
}

async function orchestrate(id: string, repo: string, situation: Partial<OrchestratingSituation> = {}, planDocument: string | null = null) {
  const { fold } = await readWave(id);
  return runOrchestrator(runCommand, { ...fold, plan: fold.plan as string }, repo, planDocument, deps, { before: null, tasks: [], running: [], ...situation });
}

const briefOf = (id: string) => readFileSync(join(orchestratorHome(id).dir, "brief.md"), "utf8");

const lastPrompt = () => noted<{ prompt: string }>("reviewed").at(-1)?.prompt as string;
const toldEvents = async (id: string) => (await readWave(id)).events.filter((event): event is Extract<WaveEvent, { kind: "told" }> => event.kind === "told");

test("messages reach the next turn once, with the question they answer", async () => {
  const { id, repo } = await orchestrateableWave("GOAL", [
    { kind: "note", text: "QUESTION-1", taskId: null, by: "orchestrator" },
    { kind: "message", text: "ANSWER-1" },
  ]);
  await orchestrate(id, repo);
  const prompt = lastPrompt();
  for (const text of ["ANSWER-1", "QUESTION-1"]) expect(prompt).toContain(text);
  expect(turnSubject(prompt)).toBe("orchestrating");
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
  await answerQuestion(runCommand, { ...fold, plan: fold.plan as string }, repo, { id: "task-1", key: "a", question: "Which?" }, deps);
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
  const relayed = await relayChanges(runCommand, { ...fold, plan: fold.plan as string }, repo, [{ key: "api-task", title: "t", state: "running" }], deps);
  return { id, relayed };
};

test("relayChanges: a turn that ran tells the message and the contract change", async () => {
  const { id, relayed } = await relay();
  expect(relayed).toBe(true);
  const prompt = lastPrompt();
  for (const text of ["RELAY-MESSAGE", "FACT-OTHER", "api-task"]) expect(prompt).toContain(text);
  expect(turnSubject(prompt)).toBe("relaying");
  expect((await toldEvents(id)).at(-1)).toMatchObject({ count: 1, contracts: 1 });
}, 30_000);

test("relayChanges: a failed turn answers false and tells nothing", async () => {
  process.env.FAKE_PI_EXIT = "1";
  const { id, relayed } = await relay();
  delete process.env.FAKE_PI_EXIT;
  expect(relayed).toBe(false);
  expect(await toldEvents(id)).toHaveLength(0);
}, 30_000);

test("a question turn is given the messages too", async () => {
  const { id, repo } = await orchestrateableWave("GOAL", [{ kind: "message", text: "ANSWER-3" }]);
  const { fold } = await readWave(id);
  await answerQuestion(runCommand, { ...fold, plan: fold.plan as string }, repo, { id: "task-1", key: "a", question: "Which?" }, deps);
  const prompt = lastPrompt();
  expect(prompt).toContain("ANSWER-3");
  expect(turnSubject(prompt)).toEqual({ task: "a", question: "Which?" });
}, 30_000);

test("the brief of a turn after held tasks holds why and the wave's tasks, the goal once", async () => {
  const { id, repo } = await orchestrateableWave("GOAL-A", [
    { kind: "orchestrated", summary: "s", goal: "GOAL-A" },
    { kind: "stage", stage: "orchestrating", reason: null, detail: "DETAIL-WHY" },
  ]);
  await orchestrate(id, repo, { before: "GOAL-A", tasks: [{ key: "a", title: "feat: A", state: "done" }] });
  const prompt = lastPrompt();
  expect(turnSubject(prompt)).toBe("orchestrating");
  const brief = readFileSync((/its brief is in (\S+),/.exec(prompt) as RegExpExecArray)[1] as string, "utf8");
  for (const text of ["DETAIL-WHY", "- a "]) expect(brief).toContain(text);
  expect(brief.split("GOAL-A")).toHaveLength(2);
}, 30_000);

test("each wave of a plan has its own orchestrator session and brief, none in the plan's store", async () => {
  const a = await orchestrateableWave("GOAL-A", [], "plan-shared");
  const b = await orchestrateableWave("GOAL-B", [], "plan-shared");
  await orchestrate(a.id, a.repo);
  const { fold } = await readWave(a.id);
  await answerQuestion(runCommand, { ...fold, plan: "plan-shared" }, a.repo, { id: "task-1", key: "a", question: "Which?" }, deps);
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
  expect(await orchestrate(b.id, b.repo)).toMatchObject({ summary: "orchestrated" });
}, 30_000);

/** Puts `memories` (paths `map/<area>/<subject>`) into the map of the repository `repo`. */
function writeMap(repo: string, memories: Record<string, string[]>) {
  writeStore(join(caseDir, "stores"), basename(repo), { memories, docs: {}, dirs: ["map"] });
}

test("the brief holds the plan document, the listed contracts' facts, the other contracts and the plan's scouts", async () => {
  const store = `plan-${crypto.randomUUID()}`;
  const { id, repo } = await orchestrateableWave("GOAL", [{ kind: "contract", name: "api", paths: ["run/contract/api/f"], done: [] }], store);
  const head = git(repo, "rev-parse", "HEAD");
  writeStore(join(caseDir, "stores"), store, { memories: { "run/contract/api/f": ["FACT-TEXT"] }, docs: { "run/contract/OTHER-CONTRACT.md": "other" } });
  writeMap(repo, { "map/area/a": [`src/a.ts:1 holds a\n(explored at ${head})`] });
  const sent = await sendScout({ caller: { kind: "plan", id: store }, plan: store, wave: null, dir: repo, concern: "CONCERN-X", questions: [], writes: ["map/a/b"] });
  await waitForScout(sent.dir);
  const [finished] = await planScouts(store);
  await orchestrate(id, repo, {}, "PLAN-DOC");
  const brief = readFileSync(join(orchestratorHome(id).dir, "brief.md"), "utf8");
  for (const text of ["PLAN-DOC", "FACT-TEXT", "OTHER-CONTRACT", "wave-plan-w1", "CONCERN-X", finished.reportPath as string]) expect(brief).toContain(text);
}, 30_000);

/** A wave whose reading list names `map/area/listed` (a current and a stale fact) and `map/area/gone` (missing); `map/area/other` is not on it. */
async function readingListWave(): Promise<{ id: string; repo: string }> {
  const store = `plan-${crypto.randomUUID()}`;
  await writePlanFile(store, [{ id: "g1", title: "G", requirements: ["r"] }]);
  const entry = { tag: "plan/w1", title: "feat: w", goals: ["g1"], scope: "s", after: [], reading: ["map/area/listed", "map/area/gone"], tasks: [], orchestrated: true };
  await writeExecutionPlan(store, [entry], "planner", false);
  const { id, repo } = await orchestrateableWave("GOAL", [], store);
  writeFileSync(join(repo, "cited.txt"), "before\n");
  git(repo, "add", "cited.txt");
  git(repo, "commit", "--quiet", "-m", "cite");
  const explored = git(repo, "rev-parse", "HEAD");
  writeFileSync(join(repo, "cited.txt"), "after\n");
  git(repo, "commit", "--quiet", "-am", "change cited");
  // The fake store's ids count from the newest: the current fact is f0, the stale one f1.
  const listed = [`STALE-FACT at cited.txt:1\n(explored at ${explored})`, `CURRENT-FACT at cited.txt:1\n(explored at ${git(repo, "rev-parse", "HEAD")})`];
  writeMap(repo, { "map/area/listed": listed, "map/area/other": [`FACT-OTHER\n(explored at ${explored})`] });
  return { id, repo };
}

/** The system prompt file the last launch named after `--append-system-prompt`. */
function lastSystemPromptFile(): string {
  const argv = noted<string[]>("argv").at(-1) as string[];
  return argv[argv.indexOf("--append-system-prompt") + 1];
}

test("a map that fits ends the system prompt without stale facts, after the repository's rules, and stays out of the brief", async () => {
  const listed = await readingListWave();
  const { fold } = await readWave(listed.id);
  // The map in the system prompt is stale-marked at the wave's base: a wave declared after the fact commits.
  const id = crypto.randomUUID();
  const repo = listed.repo;
  await createWave({ ...fold, id, plan: fold.plan as string, base: git(repo, "rev-parse", "HEAD"), origin: null, createdAt: new Date().toISOString(), overrides: {} });
  writeFileSync(join(repo, "AGENTS.md"), "REPO-RULES\n");
  await orchestrate(id, repo);
  const systemPrompt = readFileSync(lastSystemPromptFile(), "utf8");
  const brief = briefOf(id);
  expect(systemPrompt.indexOf("CURRENT-FACT")).toBeGreaterThan(systemPrompt.indexOf("REPO-RULES"));
  expect(systemPrompt.indexOf("REPO-RULES")).toBeGreaterThan(-1);
  expect([systemPrompt.includes("STALE-FACT"), brief.includes("CURRENT-FACT"), brief.includes("STALE-FACT"), brief.includes("## The map")]).toEqual([false, false, false, false]);
}, 30_000);

test("two waves of one repository from the same base run in the shared cwd with byte-identical system prompt files", async () => {
  const first = await orchestrateableWave("GOAL", []);
  const { fold } = await readWave(first.id);
  writeMap(first.repo, { "map/area/a": [`MAP-FACT at src/a.ts:1\n(explored at ${fold.base})`] });
  const secondId = crypto.randomUUID();
  await createWave({ ...fold, id: secondId, tag: "plan/w2", plan: fold.plan as string, origin: null, createdAt: new Date().toISOString(), overrides: {} });
  const files: string[] = [];
  for (const id of [first.id, secondId]) {
    await orchestrate(id, first.repo);
    files.push(lastSystemPromptFile());
    const { dir } = orchestratorHome(id);
    const session = readdirSync(dir).find((name) => name.endsWith(".jsonl")) as string;
    const header = JSON.parse(readFileSync(join(dir, session), "utf8").split("\n")[0]);
    expect(header.cwd).toBe(roleCwd("orchestrator", first.repo));
    expect(files.at(-1)?.startsWith(dir)).toBe(true);
  }
  expect(readFileSync(files[0], "utf8")).toContain("MAP-FACT");
  expect(readFileSync(files[0], "utf8")).toBe(readFileSync(files[1], "utf8"));
}, 30_000);

test("above maxMapChars the system prompt holds the facts of the wave's reading list whole with their ids, a stale one marked, and lists the rest; the brief holds no map", async () => {
  const listed = await readingListWave();
  const { fold } = await readWave(listed.id);
  // The map in the system prompt is stale-marked at the wave's base: a wave declared after the fact commits.
  const id = crypto.randomUUID();
  const repo = listed.repo;
  await createWave({ ...fold, id, plan: fold.plan as string, base: git(repo, "rev-parse", "HEAD"), origin: null, createdAt: new Date().toISOString(), overrides: {} });
  await saveSettings(repo, { maxMapChars: 1 });
  await orchestrate(id, repo);
  const systemPrompt = readFileSync(lastSystemPromptFile(), "utf8");
  const factLines = systemPrompt.split("\n").filter((line) => line.includes("-FACT at"));
  expect(factLines.find((line) => line.includes("STALE-FACT"))).toStartWith("- [f1] [stale");
  expect(factLines.find((line) => line.includes("CURRENT-FACT"))).toStartWith("- [f0] CURRENT-FACT");
  expect(systemPrompt).toContain("map/area/gone (missing from the map)");
  expect(systemPrompt.split("\n").some((line) => line.startsWith("- map/area/other"))).toBe(true);
  expect(systemPrompt).not.toContain("FACT-OTHER");
  const brief = briefOf(id);
  expect([brief.includes("## The repository's map"), brief.includes("-FACT at")]).toEqual([false, false]);
}, 30_000);

test("the brief of a wave declared after another holds the facts of the contracts that wave lists", async () => {
  const store = `plan-${crypto.randomUUID()}`;
  const a = await orchestrateableWave("GOAL", [{ kind: "contract", name: "api", paths: ["run/contract/api/f"], done: [] }], store);
  const b = await orchestrateableWave("GOAL", [], store, [a.id]);
  writeStore(join(caseDir, "stores"), store, { memories: { "run/contract/api/f": ["PRED-FACT"] }, docs: {} });
  await orchestrate(b.id, b.repo);
  expect(briefOf(b.id)).toContain("PRED-FACT");
  await orchestrate(a.id, a.repo);
  expect(briefOf(a.id).split("PRED-FACT")).toHaveLength(2);
}, 30_000);

test("the wave's own part names the waves it comes after not merged, whose change its branch holds in a stack commit", async () => {
  const store = `plan-${crypto.randomUUID()}`;
  const earlier = await orchestrateableWave("GOAL", [{ kind: "stage", stage: "reviewing", reason: null }], store, undefined, undefined, "plan/earlier");
  const { id, repo } = await orchestrateableWave("GOAL", [], store, [earlier.id], undefined, "plan/w2");
  const ownPart = () => briefOf(id).slice(briefOf(id).indexOf("# Wave plan/w2"));
  await orchestrate(id, repo);
  expect(ownPart()).toContain("plan/earlier");
  await appendWaveEvent(earlier.id, { kind: "stage", stage: "merged", reason: null });
  await orchestrate(id, repo);
  expect(ownPart()).not.toContain("plan/earlier");
}, 30_000);

test("the brief puts the parts shared by the plan's waves first and the wave's own part last", async () => {
  const store = `plan-${crypto.randomUUID()}`;
  const before = await orchestrateableWave("GOAL", [{ kind: "contract", name: "api", paths: ["run/contract/api/f"], done: [] }], store);
  const { id, repo } = await orchestrateableWave("OWN-GOAL", [{ kind: "contract", name: "own", paths: ["run/contract/own/f"], done: [] }], store, [before.id], undefined, "plan/w2");
  await appendWaveEvent(id, { at: new Date().toISOString(), kind: "update", goals: ["g1"] });
  writeStore(join(caseDir, "stores"), store, { memories: { "run/contract/api/f": ["PRED-FACT"], "run/contract/own/f": ["OWN-FACT"] }, docs: {} });
  await orchestrate(id, repo, {}, "PLAN-DOC");
  const brief = briefOf(id);
  const waveStart = brief.indexOf("# Wave plan/w2");
  const shared = brief.slice(0, waveStart);
  const sharedOrder = ["## The plan", "PLAN-DOC", "## The contracts of the waves you come after", "PRED-FACT", "## Your contracts", "OWN-FACT"].map((text) => shared.indexOf(text));
  expect(sharedOrder.every((position, index) => position >= 0 && (index === 0 || position > sharedOrder[index - 1]))).toBe(true);
  for (const text of ["plan/w2", repo, "The wave serves the goals"]) expect(shared).not.toContain(text);
  for (const text of ["OWN-GOAL", "The wave serves the goals: g1", "## What runs now", "## The plan's scouts", "The wave's own contract"]) expect(brief.indexOf(text)).toBeGreaterThan(waveStart);
}, 30_000);

test("the brief of a first turn holds the wave's tasks and the tasks running on its target", async () => {
  const { id, repo } = await orchestrateableWave("GOAL", []);
  await orchestrate(id, repo, { tasks: [{ key: "t1", title: "feat: T", state: "pending" }], running: [{ wave: "other/w1", key: "k", state: "running", files: ["src/busy.ts"] }] });
  const brief = briefOf(id);
  for (const text of ["t1", "src/busy.ts"]) expect(brief).toContain(text);
}, 30_000);

test("a wave whose orchestrator began before the rename keeps its advisor directory and session", () => {
  const cases = [
    { name: "advisor", hasLegacyDir: true },
    { name: "orchestrator", hasLegacyDir: false },
  ];
  for (const { name, hasLegacyDir } of cases) {
    const id = crypto.randomUUID();
    mkdirSync(join(waveDir(id), hasLegacyDir ? "advisor" : "reviews"), { recursive: true });
    expect(orchestratorHome(id)).toEqual({ dir: join(waveDir(id), name), sessionId: name });
  }
});

test("each kind of turn runs at the level its wave's level gives it", async () => {
  const cases: [ThinkingLevel | undefined, string[]][] = [
    ["low", ["low", "low", "low", "high"]],
    ["high", ["high", "medium", "medium", "high"]],
    [undefined, ["medium", "medium", "medium", "high"]],
  ];
  const lastThinking = () => {
    const argv = noted<string[]>("argv").at(-1) as string[];
    return argv[argv.indexOf("--thinking") + 1];
  };
  for (const [thinking, expected] of cases) {
    const { id, repo } = await orchestrateableWave("GOAL", [], undefined, undefined, thinking);
    const { fold } = await readWave(id);
    const planned = { ...fold, plan: fold.plan as string };
    const levels: string[] = [];
    await orchestrate(id, repo);
    levels.push(lastThinking());
    await answerQuestion(runCommand, planned, repo, { id: "task-1", key: "a", question: "Which?" }, deps);
    levels.push(lastThinking());
    await ruleOn(runCommand, planned, repo, { id: "task-1", key: "a" }, "blocked", deps);
    levels.push(lastThinking());
    await ruleOn(runCommand, planned, repo, null, "rejected", deps);
    levels.push(lastThinking());
    expect(levels).toEqual(expected);
  }
}, 60_000);

test("a ruling on the wave opens differently for failed suites and a rejection, and is a ruling for both", async () => {
  const { id, repo } = await orchestrateableWave("GOAL", []);
  const { fold } = await readWave(id);
  const prompts: string[] = [];
  for (const [stage, detail] of [["blocked", "SUITES-DETAIL"], ["rejected", "REJECTION-DETAIL"]] as const) {
    await ruleOn(runCommand, { ...fold, stage, plan: fold.plan as string }, repo, null, detail, deps);
    prompts.push(lastPrompt());
    expect(prompts.at(-1)).toContain(detail);
    expect(turnSubject(prompts.at(-1) as string)).toBe("ruling");
  }
  expect(prompts[0].split("\n")[0]).not.toBe(prompts[1].split("\n")[0]);
}, 60_000);
