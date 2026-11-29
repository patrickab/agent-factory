/**
 * A wave's advisor: turns the wave's goal into its contracts and tasks. One Pi session per advised wave, in the wave's
 * own directory (`advisorDir`), resumed for every turn on that wave. The wave's runner calls its turns one after another;
 * the sessions of a plan's waves run side by side, each turn holding an agent slot.
 * - Launched like the reviewer (`runRoleChild`): its tools and read-only guard come from `pi/reviewer-tool.ts`,
 *   switched by `ADVISOR_PLAN_ENV`; a worktree it changed is put back and its turn is void
 * - An advising turn's brief (`brief.md`) holds the documents its session starts from: the goal, the plan document
 *   (`plans.get`'s text, fetched by the runner), the whole facts of the contracts the wave lists with the names of its
 *   own and the store's others, the map with stale marks and cited files, the plan's scouts
 * - Its turn ends with `advice_done {summary}`; the wave runner (`wave-runner.ts`) moves the stage
 * - A goal changed after a finished turn (`waves.update`) gets a turn too, told the goal before and the wave's tasks;
 *   so does a wave whose holders ended (the stage's `detail` says why), told its tasks to add what it still lacks
 * - Every turn on a wave is given the supervisor's messages not told yet (`untoldMessages`), after the prompt's text;
 *   then the contract changes of the contracts its wave lists not told yet (`untoldContractChanges`, never its own
 *   writes) as `contractNote`s; a turn that ran to its end records both told in one `told` event, one cut short or
 *   failed gives them again
 * - A coder's question in an advised wave is a turn too (`answerQuestion`): its last message is the answer, unless it passed the question on with `ask_supervisor`
 * - So is a ruling (`ruleOn`) on a task blocked after its rounds or on the wave's rejection: it rules with its tools
 */
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { withLock } from "./lock.ts";
import { runRoleChild } from "./review.ts";
import { markStaleFacts } from "./scout-map.ts";
import { ls } from "./store.ts";
import { planScouts, type PlanScout } from "./scouts.ts";
import { waveContractName } from "./core-contracts.ts";
import { AGENT_HELD_ENV, slotPool, takeSlot } from "./test-slots.ts";
import type { Exec } from "./run.ts";
import { messageText } from "./state.ts";
import { CONTRACT_DIR, contractNote, readContract } from "./contracts.ts";
import { jsonLines, short } from "./util.ts";
import { resolveSettings, roleModel } from "./settings.ts";
import { waveDir } from "./wave-poke.ts";
import { appendWaveEvent, readWave, untoldContractChanges, untoldMessages, type WaveFold } from "./waves.ts";

export const ADVICE_TOOL = "advice_done";
export const ADVISOR_PLAN_ENV = "FACTORY_ADVISOR_PLAN";
export const ADVISOR_WAVE_ENV = "FACTORY_ADVISOR_WAVE";
/** The task whose coder's question the advisor's turn answers: its `ask_supervisor` passes that question on. */
export const ADVISOR_QUESTION_TASK_ENV = "FACTORY_ADVISOR_QUESTION_TASK";
export const ADVISOR_WORKTREE_ENV = "FACTORY_ADVISOR_WORKTREE";
/** In the advisor's directory: held while a turn runs, so views know one does. */
export const ADVISOR_TURN_LOCK = "turn.lock";
export const ADVISOR_TOOLS = `read,grep,find,ls,bash,scout,feedback,contract_write,map_write,add_task,retry_task,order_wave,ask_supervisor,${ADVICE_TOOL}`;
/** The one session of a wave's advisor, in its directory. */
export const ADVISOR_SESSION_ID = "advisor";

/** The session directory, brief and turn lock of the advisor of wave `waveId`, beside the wave's reviews. */
export function advisorDir(waveId: string): string {
  return join(waveDir(waveId), "advisor");
}

/** What an advising turn produced: the `advice_done` summary (null: it ended without one) and whether it edited. */
export type AdvisorRun = { summary: string | null; edited: string[] };

/** The fields of the advisor's JSONL events that this module reads. */
type AdvisorEvent = { type?: string; toolName?: string; isError?: boolean; result?: { details?: { summary?: string } }; message?: Parameters<typeof messageText>[0] & { role?: string } };

/** The `advice_done` summary in the advisor's JSONL stdout, null when it never called it. */
function adviceSummary(stdout: string): string | null {
  let summary: string | null = null;
  for (const event of jsonLines<AdvisorEvent>(stdout)) {
    if (event.type === "tool_execution_end" && event.toolName === ADVICE_TOOL && !event.isError) summary = event.result?.details?.summary ?? null;
  }
  return summary;
}

/** A wave's goal changed after a finished turn: the goal that turn was given and the wave's tasks now. */
export type GoalChange = { before: string; tasks: { key: string; title: string; state: string }[] };

/** The plan's section: the goals the wave serves, then the plan document (`plans.get`'s text; null: no plan record). */
function planSection(fold: WaveFold, planDocument: string | null): string[] {
  const goals = fold.goals ?? [];
  const servedLine = goals.length === 0 ? [] : [`The wave serves the goals: ${goals.join(", ")}`, ""];
  return [...servedLine, planDocument ?? `The store ${fold.plan} has no plan record.`];
}

/** The contracts' section: every fact of the contracts the wave lists, then the names of its own and of the store's others. */
async function contractsSection(fold: WaveFold & { plan: string }, worktree: string): Promise<string[]> {
  const listed = fold.contracts ?? [];
  const contractTexts = await Promise.all(
    listed.map(async (name) => {
      const facts = await readContract(fold.plan, name);
      return [`### ${name}`, "", ...[...facts].map(([path, text]) => `#### ${path}\n\n${text}\n`)];
    }),
  );
  const entries = await ls(fold.plan, CONTRACT_DIR, worktree);
  const allNames = [...(entries?.dirs ?? []), ...(entries?.facts ?? [])].map((path) => basename(path, ".md"));
  const otherNames = allNames.filter((name) => !listed.includes(name));
  return [
    ...(listed.length === 0 ? ["(none listed)", ""] : contractTexts.flat()),
    `The wave's own contract (where advice_done stores your decisions): ${waveContractName(fold.tag)}`,
    `The store's other contracts: ${otherNames.join(", ") || "(none)"}`,
  ];
}

/** The map's section: every fact of `map/`, stale ones marked, each with the files it cites. */
async function mapSection(fold: WaveFold & { plan: string }, worktree: string): Promise<string[]> {
  const map = await ls(fold.plan, "map", worktree);
  const listing = map === null ? "" : await markStaleFacts(map.text, fold.plan, worktree, fold.base, true);
  return [listing.trim() || "(empty)"];
}

/** Who started a scout: a wave's tag (a removed wave's short id) or a task's short id. */
async function scoutStarter(scout: PlanScout): Promise<string> {
  const { kind, id } = scout.caller;
  if (kind !== "wave" || id === null) return `${kind} ${short(id)}`;
  const tag = await readWave(id).then((wave) => wave.fold.tag, () => short(id));
  return `wave ${tag}`;
}

/** The scouts' section: every scout of the plan's store with its state, starter, concern, questions, writes and report. */
async function scoutsSection(store: string): Promise<string[]> {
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

/**
 * The turn's brief, the documents the session starts from: the goal (with a `change`, the goal before and the tasks),
 * the plan document, the listed contracts' facts, the map with stale marks and cited files, the plan's scouts.
 */
async function advisingBrief(fold: WaveFold & { plan: string }, worktree: string, planDocument: string | null, change: GoalChange | undefined): Promise<string> {
  const isGoalChanged = change !== undefined && change.before !== fold.goal;
  const detailSection = fold.detail === null ? [] : ["## Why you get this turn", "", fold.detail, ""];
  const goalBeforeSection = isGoalChanged ? ["## The goal before (your last finished turn was given it)", "", change.before, ""] : [];
  const changeSections =
    change === undefined
      ? []
      : [
          ...goalBeforeSection,
          "## The wave's tasks",
          "",
          change.tasks.map((task) => `- ${task.key} (${task.state}): ${task.title}`).join("\n") || "(none)",
          "",
        ];
  const instruction =
    change === undefined
      ? `Write the wave's contracts and tasks, then end the turn with ${ADVICE_TOOL}.`
      : isGoalChanged
        ? `The goal changed: write the tasks for what was added or changed (add_task; add_task with replaces for a task not done that no longer fits; contract_write for a contract that changes), add none for what the tasks cover already, then end the turn with ${ADVICE_TOOL}.`
        : `The goal did not change: add the tasks the wave still lacks, from the code as it is now (add_task), then end the turn with ${ADVICE_TOOL}.`;
  return [
    `# Wave ${fold.tag}: ${fold.title}`,
    "",
    `The code is in ${worktree} (the wave's branch, read only). The memory store ${fold.plan} is the plan's.`,
    "",
    "## Goal",
    "",
    fold.goal,
    "",
    ...detailSection,
    ...changeSections,
    "## The plan",
    "",
    ...planSection(fold, planDocument),
    "",
    "## Your contracts",
    "",
    ...(await contractsSection(fold, worktree)),
    "",
    "## The map (facts marked [stale] cite files changed since)",
    "",
    ...(await mapSection(fold, worktree)),
    "",
    "## The plan's scouts",
    "",
    ...(await scoutsSection(fold.plan)),
    "",
    instruction,
  ].join("\n");
}

/** The thinking level of each kind of advisor turn: advising a wave is worth more thought than an answer or a block. */
const TURN_THINKING = { advise: "high", answer: "medium", rule_on_block: "medium", rule_on_rejection: "high" } as const;
type TurnKind = keyof typeof TURN_THINKING;

type TurnDeps = { cancelled: () => boolean; signal: AbortSignal; log: (text: string) => void };

/** One turn of the wave's advisor in its session; `questionTask`: the task whose coder's question it answers. Null when cut short. */
async function advisorTurn(exec: Exec, fold: WaveFold & { plan: string }, worktree: string, turn: { kind: TurnKind; prompt: string; questionTask: string | null }, deps: TurnDeps): Promise<{ stdout: string; edited: string[] } | null> {
  const dir = advisorDir(fold.id);
  await mkdir(dir, { recursive: true });
  return await withLock(join(dir, ADVISOR_TURN_LOCK), `the advisor of wave ${fold.tag} is busy`, Number.POSITIVE_INFINITY, async () => {
    const release = await takeSlot(slotPool("agent"), deps.cancelled);
    if (release === null) return null;
    try {
      const events = (await readWave(fold.id)).events;
      const messages = untoldMessages(events);
      const contractChanges = untoldContractChanges(events, fold.id);
      const messageLines = messages.map(({ text, question }) => (question === null ? `- ${text}` : `- To your question "${question}": ${text}`));
      const messageSection = messages.length === 0 ? [] : ["", `## The supervisor's messages on wave ${fold.tag} (not told before)`, "", ...messageLines];
      const contractNotes = contractChanges.map((event) => contractNote(event.name, event.changes ?? []));
      const contractSection = contractChanges.length === 0 ? [] : ["", "## Contract changes (not told before)", "", ...contractNotes];
      const prompt = [turn.prompt, ...messageSection, ...contractSection].join("\n");
      const env = { PI_CACHE_RETENTION: "long", [ADVISOR_PLAN_ENV]: fold.plan, [ADVISOR_WAVE_ENV]: fold.id, [ADVISOR_WORKTREE_ENV]: worktree, [AGENT_HELD_ENV]: "1", ...(turn.questionTask === null ? {} : { [ADVISOR_QUESTION_TASK_ENV]: turn.questionTask }) };
      const model = roleModel(resolveSettings([fold.overrides], ""), "advisor");
      const launch = { cwd: dir, worktree, dir, sessionId: ADVISOR_SESSION_ID, tools: ADVISOR_TOOLS, model, thinking: TURN_THINKING[turn.kind], rolePrompt: undefined, prompt, env, log: deps.log };
      const { child, edited } = await runRoleChild(exec, "advisor", launch);
      if (child.killed || deps.cancelled()) return null;
      const isToldAnything = messages.length > 0 || contractChanges.length > 0;
      if (child.exitCode === 0 && isToldAnything) await appendWaveEvent(fold.id, { kind: "told", count: messages.length, contracts: contractChanges.length });
      return { stdout: child.exitCode === 0 ? child.stdout : "", edited };
    } finally {
      await release();
    }
  }, deps.signal);
}

/** One advising turn of the wave's advisor for the wave `fold`, reading `worktree`; `planDocument`: `plans.get`'s text, null for a store without a plan record; `change` for a goal-change turn. Null when cut short. */
export async function runAdvisor(exec: Exec, fold: WaveFold & { plan: string }, worktree: string, planDocument: string | null, deps: TurnDeps, change?: GoalChange): Promise<AdvisorRun | null> {
  const dir = advisorDir(fold.id);
  await mkdir(dir, { recursive: true });
  const briefFile = join(dir, "brief.md");
  await writeFile(briefFile, await advisingBrief(fold, worktree, planDocument, change));
  const isGoalChanged = change !== undefined && change.before !== fold.goal;
  const opening = !isGoalChanged ? "A wave needs your advice" : `The goal of wave ${fold.tag} changed`;
  const prompt = `${opening}: its brief is in ${briefFile}, read it with the read tool.`;
  const run = await advisorTurn(exec, fold, worktree, { kind: "advise", prompt, questionTask: null }, deps);
  return run === null ? null : { summary: adviceSummary(run.stdout), edited: run.edited };
}

const ADVISING_PROMPT = /^(?:A wave needs your advice|The goal of wave \S+ changed): its brief is in /;
const RULING_PROMPT = /^(?:Wave \S+ was rejected|Task \S+ \(\S+\) of wave \S+ is blocked)[^\n]*; rule on it:/;
const QUESTION_PROMPT = /^The coder of task (\S+) \([^)]*\) of wave \S+ asks, and waits for your answer:\n\n([\s\S]*)\n\nAnswer from the code/;

/** What the advisor's turn started by `prompt` works on: advising its wave, a ruling or a coder's question; null for none. */
export function turnSubject(prompt: string): "advising" | "ruling" | { task: string; question: string } | null {
  if (ADVISING_PROMPT.test(prompt)) return "advising";
  if (RULING_PROMPT.test(prompt)) return "ruling";
  const question = QUESTION_PROMPT.exec(prompt);
  return question ? { task: question[1] as string, question: question[2] as string } : null;
}

/** The text of the advisor's last assistant message in its JSONL stdout, empty when there is none. */
function lastAnswer(stdout: string): string {
  let answer = "";
  for (const event of jsonLines<AdvisorEvent>(stdout)) {
    if (event.type === "message_end" && event.message?.role === "assistant") answer = messageText(event.message);
  }
  return answer.trim();
}

/**
 * The advisor's turn on the question of `task`'s coder in the wave `fold`: its answer (empty: it gave none, or it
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
  const run = await advisorTurn(exec, fold, worktree, { kind: "answer", prompt, questionTask: task.id }, deps);
  if (run === null) return null;
  const passedOn = jsonLines<AdvisorEvent>(run.stdout).some((event) => event.type === "tool_execution_end" && event.toolName === "ask_supervisor" && !event.isError);
  return { answer: passedOn ? "" : lastAnswer(run.stdout), passedOn, edited: run.edited };
}

/**
 * The advisor's ruling turn on the block of `task` (null: the wave's rejection), `detail` what blocked it; 
 * Answers whether it ran, false when cut short.
 */
export async function ruleOn(exec: Exec, fold: WaveFold & { plan: string }, worktree: string, task: { id: string; key: string } | null, detail: string, deps: TurnDeps): Promise<boolean> {
  const subject = task === null ? `Wave ${fold.tag} was rejected after its fix tasks` : `Task ${task.key} (${task.id}) of wave ${fold.tag} is blocked after its rounds`;
  const prompt = [
    `${subject}; rule on it:`,
    "",
    detail,
    "",
    "Rule with retry_task (another round, with your message), add_task with replaces (a new task in place of the blocked one) or add_task for a fix. What you leave unruled goes to the supervisor.",
  ].join("\n");
  return (await advisorTurn(exec, fold, worktree, { kind: task === null ? "rule_on_rejection" : "rule_on_block", prompt, questionTask: null }, deps)) !== null;
}
