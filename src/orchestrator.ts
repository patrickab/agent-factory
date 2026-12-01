/**
 * A wave's orchestrator: turns the wave's goal into its contracts and tasks. One Pi session per orchestrated wave, stored in the
 * wave's own directory (`orchestratorHome`) but run in the repository's shared cwd (`roleCwd`), with the map at the wave's base
 * ending its system prompt, so the system blocks of a repository's orchestrators are byte-identical; resumed for every turn
 * on that wave. The wave's runner calls its turns one after another; the sessions of a plan's waves run side by side, each turn holding an agent slot.
 * - Launched like the reviewer (`runRoleChild`): its tools and read-only guard come from `pi/reviewer-tool.ts`,
 *   switched by `ORCHESTRATOR_PLAN_ENV`; a worktree it changed is put back and its turn is void
 * - An orchestrating turn's brief (`brief.md`) holds the documents its session starts from: the goal, the wave's tasks with
 *   their states, the plan document (`plans.get`'s text, fetched by the runner), the whole facts of the contracts the wave
 *   lists with the names of its own and the store's others, those of the contracts the waves it comes after list, the
 *   repository's map only over `maxMapChars` (its execution-plan entry's reading list whole, the rest listed), what runs
 *   now (free agent slots, the started tasks of the open waves on its target), the plan's scouts
 * - Its turn ends with `orchestration_done {summary}`; the wave runner (`wave-build.ts`) moves the stage
 * - A goal changed after a finished turn (`waves.update`) gets a turn too, told the goal before and the wave's tasks;
 *   so does a wave whose holders ended (the stage's `detail` says why), told its tasks to add what it still lacks
 * - Every turn on a wave is given the supervisor's messages not told yet (`untoldMessages`), after the prompt's text;
 *   then the contract changes of the contracts its wave lists not told yet (`untoldContractChanges`, never its own
 *   writes) as `contractNote`s; a turn that ran to its end records both told in one `told` event, one cut short or
 *   failed gives them again
 * - A coder's question in an orchestrated wave is a turn too (`answerQuestion`): its last message is the answer, unless it passed the question on with `ask_supervisor`
 * - So is a ruling (`ruleOn`) on a task blocked after its rounds or on the wave's rejection or failed suites: it rules with its tools
 * - A building wave holding a message or contract change not told gets a relay turn (`relayChanges`) to pass it on to its coders
 */
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { withLock } from "./lock.ts";
import { runRoleChild } from "./review.ts";
import { readExecutionPlan } from "./execution-plan.ts";
import { agentMap, mapFacts, mapListing } from "./repo-map.ts";
import { ls } from "./store.ts";
import { planScouts, type PlanScout } from "./scouts.ts";
import { waveContractName } from "./core-contracts.ts";
import { freeSlots, slotPool } from "./test-slots.ts";
import type { Exec } from "./run.ts";
import { messageText, type AgentLaunch } from "./state.ts";
import { CONTRACT_DIR, contractNote, contractsByStability, readContract } from "./contracts.ts";
import { jsonLines, short } from "./util.ts";
import { loadSettings, resolveSettings, roleCwd, roleTier } from "./settings.ts";
import { waveDir } from "./wave-poke.ts";
import { appendWaveEvent, readWave, untoldContractChanges, untoldMessages, DEFAULT_THINKING, THINKING_LEVELS, type ThinkingLevel, type WaveFold } from "./waves.ts";

export const ORCHESTRATION_DONE_TOOL = "orchestration_done";
export const ORCHESTRATOR_PLAN_ENV = "FACTORY_ORCHESTRATOR_PLAN";
export const ORCHESTRATOR_WAVE_ENV = "FACTORY_ORCHESTRATOR_WAVE";
/** The task whose coder's question the orchestrator's turn answers: its `ask_supervisor` passes that question on. */
export const ORCHESTRATOR_QUESTION_TASK_ENV = "FACTORY_ORCHESTRATOR_QUESTION_TASK";
export const ORCHESTRATOR_WORKTREE_ENV = "FACTORY_ORCHESTRATOR_WORKTREE";
/** In the orchestrator's directory: held while a turn runs, so views know one does. */
export const ORCHESTRATOR_TURN_LOCK = "turn.lock";
export const ORCHESTRATOR_TOOLS = `read,grep,find,ls,bash,scout,feedback,contract_write,map_read,map_write,map_retire,add_task,change_task,retry_task,message_task,order_wave,ask_supervisor,${ORCHESTRATION_DONE_TOOL}`;
/** The session directory (brief, turn lock) and the session id of the orchestrator of wave `waveId`, beside the wave's reviews. */
export function orchestratorHome(waveId: string): { dir: string; sessionId: string } {
  // A wave whose orchestrator began before the rename keeps its `advisor` directory and session.
  const legacyDir = join(waveDir(waveId), "advisor");
  if (existsSync(legacyDir)) return { dir: legacyDir, sessionId: "advisor" };
  return { dir: join(waveDir(waveId), "orchestrator"), sessionId: "orchestrator" };
}

/** What an orchestrating turn produced: the `orchestration_done` summary (null: it ended without one) and whether it edited. */
export type OrchestratorRun = { summary: string | null; edited: string[] };

/** The fields of the orchestrator's JSONL events that this module reads. */
type OrchestratorEvent = { type?: string; toolName?: string; isError?: boolean; result?: { details?: { summary?: string } }; message?: Parameters<typeof messageText>[0] & { role?: string } };

/** The `orchestration_done` summary in the orchestrator's JSONL stdout, null when it never called it. */
function orchestrationSummary(stdout: string): string | null {
  let summary: string | null = null;
  for (const event of jsonLines<OrchestratorEvent>(stdout)) {
    if (event.type === "tool_execution_end" && event.toolName === ORCHESTRATION_DONE_TOOL && !event.isError) summary = event.result?.details?.summary ?? null;
  }
  return summary;
}

/**
 * What the runner knows for an orchestrating turn: `before` the goal its last finished turn was given (null before one),
 * the wave's tasks with their states, and the started unfinished tasks of the open waves on its target (`running`).
 */
export type OrchestratingSituation = {
  before: string | null;
  tasks: { key: string; title: string; state: string }[];
  running: { wave: string; key: string; state: string; files: string[] }[];
};

/** The contracts' section: every fact of the contracts the wave lists. */
async function contractsSection(fold: WaveFold & { plan: string }): Promise<string[]> {
  const listed = contractsByStability(fold.contracts ?? []);
  const contractTexts = await Promise.all(
    listed.map(async (name) => {
      const facts = await readContract(fold.plan, name);
      return [`### ${name}`, "", ...[...facts].map(([path, text]) => `#### ${path}\n\n${text}\n`)];
    }),
  );
  return listed.length === 0 ? ["(none listed)", ""] : contractTexts.flat();
}

/** The lines naming the wave's own contract and the store's contracts it does not list. */
async function waveContractLines(fold: WaveFold & { plan: string }, worktree: string): Promise<string[]> {
  const listed = fold.contracts ?? [];
  const entries = await ls(fold.plan, CONTRACT_DIR, worktree);
  const allNames = [...(entries?.dirs ?? []), ...(entries?.facts ?? [])].map((path) => basename(path, ".md"));
  const otherNames = allNames.filter((name) => !listed.includes(name));
  return [
    `The wave's own contract (where orchestration_done stores your decisions): ${waveContractName(fold.tag)}`,
    `The store's other contracts: ${otherNames.join(", ") || "(none)"}`,
  ];
}

/**
 * The map's section, read in `worktree` (stale marked against its HEAD): none when the map fits (it ends the system prompt). Else with a reading list in the wave's execution-plan
 * entry: its files whole (a missing one named), then the listing of the other files; without one the whole listing.
 */
async function mapSection(fold: WaveFold & { plan: string }, worktree: string): Promise<string[]> {
  const { files, rendered } = await agentMap(worktree);
  if (rendered !== null) return [];
  const heading = ["## The map (the repository's; facts marked [stale] cite files changed since; read facts with map_read)", ""];
  const entry = (await readExecutionPlan(fold.plan))?.waves.find((wave) => wave.tag === fold.tag);
  const reading = entry?.reading ?? [];
  if (reading.length === 0) return [...heading, mapListing(files) || "(empty)"];
  const readFiles = files.filter((file) => reading.includes(file.path));
  const otherFiles = files.filter((file) => !reading.includes(file.path));
  const missingLines = reading.filter((path) => !readFiles.some((file) => file.path === path)).map((path) => `### ${path} (missing from the map)`);
  const readFacts = [mapFacts(readFiles), ...missingLines].filter((part) => part !== "").join("\n\n");
  return [...heading, "Your reading list:", "", readFacts, "", "The other files:", "", mapListing(otherFiles) || "(none)"];
}

/** Per wave this one comes after: its tag and every fact of the contracts it lists that this wave does not. */
async function earlierContractsSection(fold: WaveFold & { plan: string }): Promise<string[]> {
  const ownContracts = fold.contracts ?? [];
  const sections = await Promise.all(
    fold.after.map(async (id) => {
      const earlier = (await readWave(id)).fold;
      const names = contractsByStability(earlier.contracts ?? []).filter((name) => !ownContracts.includes(name));
      const contracts = await Promise.all(names.map(async (name) => [`#### ${name}`, "", ...[...(await readContract(fold.plan, name))].map(([path, text]) => `##### ${path}\n\n${text}\n`)]));
      const facts = contracts.flat();
      return [`### ${earlier.tag}`, "", ...(facts.length === 0 ? ["(no contract beside yours)", ""] : facts)];
    }),
  );
  return sections.flat();
}

/** What its branch holds of the waves it comes after not merged yet: a stack commit holds their change in its files, not in its history. */
async function stackLines(fold: WaveFold): Promise<string[]> {
  const earlierWaves = await Promise.all(fold.after.map(async (id) => (await readWave(id)).fold));
  const notMerged = earlierWaves.filter((earlier) => earlier.stage !== "merged");
  const isMergeOnly = (earlier: WaveFold) => fold.mergeOnly?.includes(earlier.id) ?? false;
  const tags = (waves: WaveFold[]) => waves.map((earlier) => earlier.tag).join(", ");
  const stacked = notMerged.filter((earlier) => !isMergeOnly(earlier));
  const providers = notMerged.filter(isMergeOnly);
  const stackedLine = `Its branch starts on a stack commit holding the changes of the waves ${tags(stacked)}, not merged yet: their code is in its files, not in its history (git log shows one stack commit, none of their commits).`;
  const providersLine = `The waves ${tags(providers)} merge before it and provide contracts it consumes: write its tasks against those contracts. No task of it starts before their tasks are done; then its branch is cut again on a stack commit holding their change.`;
  return [...(stacked.length === 0 ? [] : [stackedLine]), ...(providers.length === 0 ? [] : [providersLine])];
}

/** The free agent slots now; the caller's own turn holds one of them. */
export async function freeSlotLine(): Promise<string> {
  const pool = slotPool("agent");
  return `Free agent slots: ${await freeSlots(pool)} of ${pool.count} (your own turn holds one).`;
}

/** The started, unfinished tasks of the open waves on the wave's target. */
async function runningSection(running: OrchestratingSituation["running"]): Promise<string[]> {
  const slotLine = await freeSlotLine();
  const taskLines = running.map((task) => `- ${task.wave} ${task.key} (${task.state}): ${task.files.join(", ") || "(no declared files)"}`);
  return [slotLine, "", ...(taskLines.length === 0 ? ["(no task runs)"] : taskLines)];
}

/** Who started a scout: a wave's tag (a removed wave's short id), a task's short id or the planner. */
async function scoutStarter(scout: PlanScout): Promise<string> {
  const { kind, id } = scout.caller;
  if (kind === "plan") return "the planner";
  if (kind !== "wave" || id === null) return `${kind} ${short(id)}`;
  const tag = await readWave(id).then((wave) => wave.fold.tag, () => short(id));
  return `wave ${tag}`;
}

/** The scouts' section: every scout of the plan's store with its state, starter, concern, questions, writes and report. */
export async function scoutsSection(store: string): Promise<string[]> {
  const scouts = await planScouts(store);
  const usage = `Read the report of a finished scout that covers your concern; for a running one call scout with exactly its concern and you get its report.`;
  const entries = await Promise.all(
    scouts.map(async (scout) => {
      const questions = scout.questions.map((question) => `  - asks: ${question}`);
      const written = scout.written.length === 0 ? [] : [`  - wrote: ${scout.written.join(", ")}`];
      const report = scout.reportPath === null ? [] : [`  - report: ${scout.reportPath}`];
      return [`- ${short(scout.id)} (${scout.state}, started by ${await scoutStarter(scout)}): ${scout.concern}`, ...questions, ...written, ...report];
    }),
  );
  return scouts.length === 0 ? ["(none)"] : [usage, "", ...entries.flat()];
}

/** The turn's brief, the documents the session starts from (the header says which). */
async function orchestratingBrief(fold: WaveFold & { plan: string }, worktree: string, planDocument: string | null, situation: OrchestratingSituation): Promise<string> {
  const { before, tasks } = situation;
  const isGoalChanged = before !== null && before !== fold.goal;
  const detailSection = fold.detail === null ? [] : ["## Why you get this turn", "", fold.detail, ""];
  const goalBeforeSection = isGoalChanged ? ["## The goal before (your last finished turn was given it)", "", before, ""] : [];
  const isTasksShown = before !== null || tasks.length > 0;
  const tasksSection = !isTasksShown ? [] : ["## The wave's tasks", "", tasks.map((task) => `- ${task.key} (${task.state}): ${task.title}`).join("\n") || "(none)", ""];
  const earlierContracts = fold.after.length === 0 ? [] : ["## The contracts of the waves you come after", "", ...(await earlierContractsSection(fold)), ""];
  const startNowFirst = "Write first the tasks that can start now (they wait for no task, and no running task holds their files), the longest first, then those that wait.";
  const instruction =
    before === null
      ? `Write the wave's contracts and tasks, then end the turn with ${ORCHESTRATION_DONE_TOOL}. ${startNowFirst}`
      : isGoalChanged
        ? `The goal changed: write the tasks for what was added or changed (add_task; add_task with replaces for a task not done that no longer fits; change_task for a task of yours whose fields change; message_task for a started task the changed goal affects without changing its fields; contract_write for a contract that changes), add none for what the tasks cover already, then end the turn with ${ORCHESTRATION_DONE_TOOL}. ${startNowFirst}`
        : `The goal did not change: add the tasks the wave still lacks, from the code as it is now (add_task), then end the turn with ${ORCHESTRATION_DONE_TOOL}. ${startNowFirst}`;
  const goals = fold.goals ?? [];
  const servedLine = goals.length === 0 ? [] : [`The wave serves the goals: ${goals.join(", ")}`, ""];
  const mapSectionLines = await mapSection(fold, worktree);
  const mapLines = mapSectionLines.length === 0 ? [] : [...mapSectionLines, ""];
  return [
    ...mapLines,
    "## The plan",
    "",
    planDocument ?? `The store ${fold.plan} has no plan record.`,
    "",
    ...earlierContracts,
    "## Your contracts",
    "",
    ...(await contractsSection(fold)),
    "",
    `# Wave ${fold.tag}: ${fold.title}`,
    "",
    `The code is in ${worktree} (the wave's branch, read only). The memory store ${fold.plan} is the plan's (contracts, run/); the map is the repository's, read it with map_read.`,
    ...(await waveContractLines(fold, worktree)),
    ...(await stackLines(fold)),
    "",
    "## Goal",
    "",
    fold.goal,
    "",
    ...servedLine,
    ...detailSection,
    ...goalBeforeSection,
    ...tasksSection,
    "## What runs now",
    "",
    ...(await runningSection(situation.running)),
    "",
    "## The plan's scouts",
    "",
    ...(await scoutsSection(fold.plan)),
    "",
    instruction,
  ].join("\n");
}

/** The lower of two thinking levels, by the order of `THINKING_LEVELS`. */
const lowerLevel = (a: ThinkingLevel, b: ThinkingLevel): ThinkingLevel => (THINKING_LEVELS.indexOf(a) <= THINKING_LEVELS.indexOf(b) ? a : b);

// DECISION GATE: Orchestrator thinking per turn kind: factory, from the wave's level (orchestrate) or fixed levels (other turns)
/**
 * The thinking level of each kind of orchestrator turn, from its wave's level: orchestrating takes the wave's level,
 * an answer or a block ruling at most `medium`, a ruling on the wave (rejection or failed suites) always `high`.
 */
const TURN_THINKING = {
  orchestrate: (wave: ThinkingLevel) => wave,
  answer: (wave: ThinkingLevel) => lowerLevel("medium", wave),
  rule_on_block: (wave: ThinkingLevel) => lowerLevel("medium", wave),
  rule_on_rejection: (_wave: ThinkingLevel): ThinkingLevel => "high",
  relay: (wave: ThinkingLevel) => lowerLevel("medium", wave),
} satisfies Record<string, (wave: ThinkingLevel) => ThinkingLevel>;
type TurnKind = keyof typeof TURN_THINKING;

type TurnDeps = { cancelled: () => boolean; signal: AbortSignal; log: (text: string) => void };

/** The launch of an orchestrator turn: the repo's `orchestrator` role tier now. */
async function orchestratorAgent(repo: string, thinking: ThinkingLevel): Promise<AgentLaunch> {
  const settings = resolveSettings([await loadSettings(repo)]);
  const tier = roleTier(settings, "orchestrator");
  return { tier, model: settings.models[tier], thinking };
}

/** One turn of the wave's orchestrator in its session; `questionTask`: the task whose coder's question it answers. Null when cut short; `stdout` empty unless its pi exited 0. */
async function orchestratorTurn(exec: Exec, fold: WaveFold & { plan: string }, worktree: string, turn: { kind: TurnKind; prompt: string; questionTask: string | null }, deps: TurnDeps): Promise<{ stdout: string; edited: string[]; exitCode: number | null } | null> {
  const { dir, sessionId } = orchestratorHome(fold.id);
  await mkdir(dir, { recursive: true });
  return await withLock(join(dir, ORCHESTRATOR_TURN_LOCK), `the orchestrator of wave ${fold.tag} is busy`, Number.POSITIVE_INFINITY, async () => {
    const events = (await readWave(fold.id)).events;
    const messages = untoldMessages(events);
    const contractChanges = untoldContractChanges(events, fold.id);
    const messageLines = messages.map(({ text, question }) => (question === null ? `- ${text}` : `- To your question "${question}": ${text}`));
    const messageSection = messages.length === 0 ? [] : ["", `## The supervisor's messages on wave ${fold.tag} (not told before)`, "", ...messageLines];
    const contractNotes = contractChanges.map((event) => contractNote(event.name, event.changes ?? []));
    const contractSection = contractChanges.length === 0 ? [] : ["", "## Contract changes (not told before)", "", ...contractNotes];
    const prompt = [turn.prompt, ...messageSection, ...contractSection].join("\n");
    const env = { PI_CACHE_RETENTION: "short", [ORCHESTRATOR_PLAN_ENV]: fold.plan, [ORCHESTRATOR_WAVE_ENV]: fold.id, [ORCHESTRATOR_WORKTREE_ENV]: worktree, ...(turn.questionTask === null ? {} : { [ORCHESTRATOR_QUESTION_TASK_ENV]: turn.questionTask }) };
    // DECISION GATE: Orchestrator tier, model and thinking: factory, the repo's `orchestrator` role tier at each turn and TURN_THINKING
    const agent = await orchestratorAgent(fold.repo, TURN_THINKING[turn.kind](fold.thinking ?? DEFAULT_THINKING));
    await appendWaveEvent(fold.id, { kind: "orchestrator_launch", agent });
    const launch = { cwd: roleCwd("orchestrator", fold.repo), mapCommit: fold.base, worktree, dir, sessionId, tools: ORCHESTRATOR_TOOLS, agent, rolePrompt: undefined, prompt, env, log: deps.log, cancelled: deps.cancelled, takesAgentSlot: true };
    const run = await runRoleChild(exec, "orchestrator", launch);
    if (run === null || run.child.killed || deps.cancelled()) return null;
    const { child, edited } = run;
    const isToldAnything = messages.length > 0 || contractChanges.length > 0;
    if (child.exitCode === 0 && isToldAnything) await appendWaveEvent(fold.id, { kind: "told", count: messages.length, contracts: contractChanges.length });
    return { stdout: child.exitCode === 0 ? child.stdout : "", edited, exitCode: child.exitCode };
  }, deps.signal);
}

/** One orchestrating turn of the wave's orchestrator for the wave `fold`, reading `worktree`; `planDocument`: `plans.get`'s text, null for a store without a plan record. Null when cut short. */
export async function runOrchestrator(exec: Exec, fold: WaveFold & { plan: string }, worktree: string, planDocument: string | null, deps: TurnDeps, situation: OrchestratingSituation): Promise<OrchestratorRun | null> {
  const { dir } = orchestratorHome(fold.id);
  await mkdir(dir, { recursive: true });
  const briefFile = join(dir, "brief.md");
  await writeFile(briefFile, await orchestratingBrief(fold, worktree, planDocument, situation));
  const isGoalChanged = situation.before !== null && situation.before !== fold.goal;
  const opening = !isGoalChanged ? "A wave needs orchestrating" : `The goal of wave ${fold.tag} changed`;
  const prompt = `${opening}: its brief is in ${briefFile}, read it with the read tool.`;
  const run = await orchestratorTurn(exec, fold, worktree, { kind: "orchestrate", prompt, questionTask: null }, deps);
  return run === null ? null : { summary: orchestrationSummary(run.stdout), edited: run.edited };
}

const ORCHESTRATING_PROMPT = /^(?:A wave needs orchestrating|The goal of wave \S+ changed): its brief is in /;
const RULING_PROMPT = /^(?:Wave \S+ was rejected|Wave \S+ had its suites fail|Task \S+ \(\S+\) of wave \S+ is blocked)[^\n]*; rule on it:/;
const QUESTION_PROMPT = /^The coder of task (\S+) \([^)]*\) of wave \S+ asks, and waits for your answer:\n\n([\s\S]*)\n\nAnswer from the code/;
const RELAY_PROMPT = /^Changes reached wave \S+/;

/** What the orchestrator's turn started by `prompt` works on: orchestrating its wave, a ruling, relaying changes or a coder's question; null for none. */
export function turnSubject(prompt: string): "orchestrating" | "ruling" | "relaying" | { task: string; question: string } | null {
  if (ORCHESTRATING_PROMPT.test(prompt)) return "orchestrating";
  if (RULING_PROMPT.test(prompt)) return "ruling";
  if (RELAY_PROMPT.test(prompt)) return "relaying";
  const question = QUESTION_PROMPT.exec(prompt);
  return question ? { task: question[1] as string, question: question[2] as string } : null;
}

/** The text of the orchestrator's last assistant message in its JSONL stdout, empty when there is none. */
function lastAnswer(stdout: string): string {
  let answer = "";
  for (const event of jsonLines<OrchestratorEvent>(stdout)) {
    if (event.type === "message_end" && event.message?.role === "assistant") answer = messageText(event.message);
  }
  return answer.trim();
}

/**
 * The orchestrator's turn on the question of `task`'s coder in the wave `fold`: its answer (empty: it gave none, or it
 * passed the question on with `ask_supervisor`) and whether it edited. Null when cut short.
 */
export async function answerQuestion(exec: Exec, fold: WaveFold & { plan: string }, worktree: string, task: { id: string; key: string; question: string }, deps: TurnDeps): Promise<{ answer: string; passedOn: boolean; edited: string[] } | null> {
  const prompt = [
    `The coder of task ${task.key} (${task.id}) of wave ${fold.tag} asks, and waits for your answer:`,
    "",
    task.question,
    "",
    `Answer from the code and the contracts; your last message reaches the coder as the answer. A question only the owner can answer: pass it on with ask_supervisor, then the coder waits for the supervisor.`,
  ].join("\n");
  const run = await orchestratorTurn(exec, fold, worktree, { kind: "answer", prompt, questionTask: task.id }, deps);
  if (run === null) return null;
  const passedOn = jsonLines<OrchestratorEvent>(run.stdout).some((event) => event.type === "tool_execution_end" && event.toolName === "ask_supervisor" && !event.isError);
  return { answer: passedOn ? "" : lastAnswer(run.stdout), passedOn, edited: run.edited };
}

/**
 * The orchestrator's ruling turn on the block of `task` (null: the wave's rejection or failed suites, by `fold.stage`), `detail` what blocked it.
 * Answers whether it ran, false when cut short.
 */
export async function ruleOn(exec: Exec, fold: WaveFold & { plan: string }, worktree: string, task: { id: string; key: string } | null, detail: string, deps: TurnDeps): Promise<boolean> {
  const waveSubject = fold.stage === "blocked" ? `Wave ${fold.tag} had its suites fail before its merge` : `Wave ${fold.tag} was rejected after its fix tasks`;
  const closing = fold.stage === "blocked" && task === null
    ? "Read the output file the detail names and rule with add_task for a fix task that names the failing tests. What you leave unruled goes to the supervisor."
    : "Rule with retry_task (another round, with your message), add_task with replaces (a new task in place of the blocked one) or add_task for a fix. What you leave unruled goes to the supervisor.";
  const subject = task === null ? waveSubject : `Task ${task.key} (${task.id}) of wave ${fold.tag} is blocked after its rounds`;
  const prompt = [
    `${subject}; rule on it:`,
    "",
    detail,
    "",
    closing,
  ].join("\n");
  return (await orchestratorTurn(exec, fold, worktree, { kind: task === null ? "rule_on_rejection" : "rule_on_block", prompt, questionTask: null }, deps)) !== null;
}

/**
 * The orchestrator's turn on the messages and contract changes its building wave was not told: it passes each on to
 * the coders it affects. True: ran to its end (told recorded); false: its pi failed; null: cut short.
 */
export async function relayChanges(exec: Exec, fold: WaveFold & { plan: string }, worktree: string, tasks: OrchestratingSituation["tasks"], deps: TurnDeps): Promise<boolean | null> {
  const prompt = [
    `Changes reached wave ${fold.tag} while it builds. Its tasks:`,
    "",
    ...tasks.map((task) => `- ${task.key} (${task.state}): ${task.title}`),
    "",
    "Pass each change below on to the coders it affects: message_task with what it means for their task, change_task for a task whose fields change, add_task for work the wave lacks. Tell no coder a change that does not affect its task.",
  ].join("\n");
  const run = await orchestratorTurn(exec, fold, worktree, { kind: "relay", prompt, questionTask: null }, deps);
  return run === null ? null : run.exitCode === 0;
}
