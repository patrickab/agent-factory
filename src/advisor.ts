/**
 * The plan's advisor: turns a wave's goal into its contracts and tasks. One Pi session per plan (`advisorDir`),
 * resumed for every advising turn of its waves, one turn at a time (the plan's lock, first come first served).
 * - Launched like the reviewer (`runRoleChild`): its tools and read-only guard come from `pi/reviewer-tool.ts`,
 *   switched by `ADVISOR_PLAN_ENV`; a worktree it changed is put back and its turn is void
 * - Its turn ends with `advice_done {summary}`; the wave runner (`wave-runner.ts`) moves the stage
 * - A goal changed after a finished turn (`waves.update`) gets a turn too, told the goal before and the wave's tasks;
 *   so does a wave whose holders ended (the stage's `detail` says why), told its tasks to add what it still lacks
 * - Every turn on a wave is given the supervisor's messages not told yet (`untoldMessages`), after the prompt's text;
 *   a turn that ran to its end records them told, one cut short or failed gives them again
 * - A coder's question in an advised wave is a turn too (`answerQuestion`): it goes before the waves waiting for one;
 *   its last message is the answer, unless it passed the question on with `ask_supervisor`
 * - So is a ruling (`ruleOn`) on a task blocked after its rounds or on the wave's rejection: it rules with its tools
 * - Its reads are recorded with the worktree's commit (`reads.jsonl`): a read superseded by a later one, or of a file
 *   changed on the target since, reaches the model as a stub (`pi/reviewer-tool.ts`); a wave's brief lists the latter
 */
import { appendFile, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { lockFile, lockHeld, withLock } from "./lock.ts";
import { runRoleChild } from "./review.ts";
import { changedPaths, isFactStale, markStaleFacts } from "./scout-map.ts";
import { ls, memoryStoreRoot, read } from "./store.ts";
import { AGENT_HELD_ENV, slotPool, takeSlot } from "./test-slots.ts";
import type { Exec } from "./run.ts";
import { messageText } from "./state.ts";
import { jsonLines } from "./util.ts";
import { resolveSettings, roleModel } from "./settings.ts";
import { appendWaveEvent, readWave, untoldMessages, type WaveFold } from "./waves.ts";

export const ADVICE_TOOL = "advice_done";
export const ADVISOR_PLAN_ENV = "FACTORY_ADVISOR_PLAN";
export const ADVISOR_WAVE_ENV = "FACTORY_ADVISOR_WAVE";
/** The task whose coder's question the advisor's turn answers: its `ask_supervisor` passes that question on. */
export const ADVISOR_QUESTION_TASK_ENV = "FACTORY_ADVISOR_QUESTION_TASK";
export const ADVISOR_WORKTREE_ENV = "FACTORY_ADVISOR_WORKTREE";
export const ADVISOR_TARGET_ENV = "FACTORY_ADVISOR_TARGET";
const READS_FILE = "reads.jsonl";
/** In the advisor's directory: held while a turn runs; `questions/<task id>`: held while a coder's question waits or runs. */
export const ADVISOR_TURN_LOCK = "turn.lock";
export const ADVISOR_QUESTIONS_DIR = "questions";
const QUESTION_WAIT_MS = 1000;
export const ADVISOR_TOOLS = `read,grep,find,ls,bash,scout,feedback,contract_write,map_write,add_task,retry_task,order_wave,ask_supervisor,${ADVICE_TOOL}`;
/** The one session of a plan's advisor, in its directory. */
export const ADVISOR_SESSION_ID = "advisor";

/** The advisor's session directory and turn lock of `plan`: in the plan's store, beside its waves. */
export function advisorDir(plan: string): string {
  return join(memoryStoreRoot(), plan, "run", "advisor");
}

/** One `read` of the advisor: its tool call, the path relative to the worktree, the worktree's commit then. */
export type AdvisorRead = { toolCallId: string; path: string; commit: string };

export async function recordRead(dir: string, read: AdvisorRead): Promise<void> {
  await appendFile(join(dir, READS_FILE), `${JSON.stringify(read)}\n`);
}

/** Every recorded read of the advisor in `dir`, oldest first. */
export async function advisorReads(dir: string): Promise<AdvisorRead[]> {
  const file = Bun.file(join(dir, READS_FILE));
  return (await file.exists()) ? jsonLines<AdvisorRead>(await file.text()) : [];
}

/** The reads whose file changed between their commit and `target`'s tip (an unknown commit counts as changed). */
export async function changedReads(reads: AdvisorRead[], worktree: string, target: string): Promise<AdvisorRead[]> {
  const changedByCommit = new Map<string, Set<string> | null>();
  for (const { commit } of reads) {
    if (!changedByCommit.has(commit)) changedByCommit.set(commit, await changedPaths(worktree, commit, target));
  }
  return reads.filter((read) => isFactStale([read.path], read.commit, target, changedByCommit.get(read.commit) ?? null));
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

/** The turn's brief: the goal (with a `change`, the goal before and the tasks), the plan's wave descriptions, the map listing with stale facts marked. */
async function advisingBrief(fold: WaveFold & { plan: string }, worktree: string, change: GoalChange | undefined): Promise<string> {
  const descriptions = await ls(fold.plan, "plan", worktree);
  const texts = descriptions === null ? [] : await read(fold.plan, descriptions.facts, worktree);
  const waves = texts.filter((text) => text !== null).join("\n\n");
  const map = await ls(fold.plan, "map", worktree);
  const listing = map === null ? "" : await markStaleFacts(map.text, fold.plan, worktree, fold.base);
  const changed = await changedReads(await advisorReads(advisorDir(fold.plan)), worktree, fold.target);
  const changedFiles = [...new Set(changed.map((read) => read.path))].map((path) => `- ${path}`).join("\n");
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
    "## The plan's waves",
    "",
    waves || "(none described)",
    "",
    "## The map (facts marked [stale] cite files changed since)",
    "",
    listing.trim() || "(empty)",
    "",
    "## Files changed on the target since you read them (your earlier reads of them are stubs: read again what you need)",
    "",
    changedFiles || "(none)",
    "",
    instruction,
  ].join("\n");
}

/** The thinking level of each kind of advisor turn: advising a wave is worth more thought than an answer or a block. */
const TURN_THINKING = { advise: "high", answer: "medium", rule_on_block: "medium", rule_on_rejection: "high" } as const;
type TurnKind = keyof typeof TURN_THINKING;

type TurnDeps = { cancelled: () => boolean; signal: AbortSignal; log: (text: string) => void };

/**
 * One turn of the plan's advisor, one at a time: a turn with a `mark` (a question's, a ruling's) marks itself waiting
 * (a pid lock `questions/<mark>`), a wave's turn yields the lock while a live one does. `questionTask`: the task whose
 * coder's question it answers. Null when cut short.
 */
async function advisorTurn(exec: Exec, fold: WaveFold & { plan: string }, worktree: string, turn: { kind: TurnKind; prompt: string; mark: string | null; questionTask: string | null }, deps: TurnDeps): Promise<{ stdout: string; edited: string[] } | null> {
  const dir = advisorDir(fold.plan);
  const questions = join(dir, ADVISOR_QUESTIONS_DIR);
  await mkdir(questions, { recursive: true });
  const mark = turn.mark === null ? null : join(questions, turn.mark);
  if (mark !== null) await lockFile(mark, `a turn on ${turn.mark} already waits for the advisor`);
  const isQuestionWaiting = async () => (await Promise.all((await readdir(questions)).map((name) => lockHeld(join(questions, name))))).includes(true);
  const run = async () => {
    const release = await takeSlot(slotPool("agent"), deps.cancelled);
    if (release === null) return null;
    try {
      const messages = untoldMessages((await readWave(fold.id)).events);
      const messageLines = messages.map(({ text, question }) => (question === null ? `- ${text}` : `- To your question "${question}": ${text}`));
      const prompt = messages.length === 0 ? turn.prompt : [turn.prompt, "", `## The supervisor's messages on wave ${fold.tag} (not told before)`, "", ...messageLines].join("\n");
      const env = { PI_CACHE_RETENTION: "long", [ADVISOR_PLAN_ENV]: fold.plan, [ADVISOR_WAVE_ENV]: fold.id, [ADVISOR_WORKTREE_ENV]: worktree, [ADVISOR_TARGET_ENV]: fold.target, [AGENT_HELD_ENV]: "1", ...(turn.questionTask === null ? {} : { [ADVISOR_QUESTION_TASK_ENV]: turn.questionTask }) };
      const model = roleModel(resolveSettings([fold.overrides], ""), "advisor");
      const launch = { cwd: dir, worktree, dir, sessionId: ADVISOR_SESSION_ID, tools: ADVISOR_TOOLS, model, thinking: TURN_THINKING[turn.kind], rolePrompt: undefined, prompt, env, log: deps.log };
      const { child, edited } = await runRoleChild(exec, "advisor", launch);
      if (child.killed || deps.cancelled()) return null;
      if (child.exitCode === 0 && messages.length > 0) await appendWaveEvent(fold.id, { kind: "told", count: messages.length });
      return { stdout: child.exitCode === 0 ? child.stdout : "", edited };
    } finally {
      await release();
    }
  };
  try {
    for (;;) {
      const ran = await withLock(join(dir, ADVISOR_TURN_LOCK), `the advisor of ${fold.plan} is busy`, Number.POSITIVE_INFINITY, async () => (mark === null && (await isQuestionWaiting()) ? "yield" : await run()), deps.signal);
      if (ran !== "yield" || deps.cancelled()) return ran === "yield" ? null : ran;
      await Bun.sleep(QUESTION_WAIT_MS);
    }
  } finally {
    if (mark !== null) await rm(mark, { force: true });
  }
}

/** One advising turn of the plan's advisor for the wave `fold`, reading `worktree`; `change` for a goal-change turn. Null when cut short. */
export async function runAdvisor(exec: Exec, fold: WaveFold & { plan: string }, worktree: string, deps: TurnDeps, change?: GoalChange): Promise<AdvisorRun | null> {
  const dir = advisorDir(fold.plan);
  await mkdir(dir, { recursive: true });
  const briefFile = join(dir, `wave-${fold.id.slice(0, WAVE_BRIEF_ID_LENGTH)}.md`);
  await writeFile(briefFile, await advisingBrief(fold, worktree, change));
  const isGoalChanged = change !== undefined && change.before !== fold.goal;
  const opening = !isGoalChanged ? "A wave needs your advice" : `The goal of wave ${fold.tag} changed`;
  const prompt = `${opening}: its brief is in ${briefFile}, read it with the read tool.`;
  const run = await advisorTurn(exec, fold, worktree, { kind: "advise", prompt, mark: null, questionTask: null }, deps);
  return run === null ? null : { summary: adviceSummary(run.stdout), edited: run.edited };
}

const WAVE_BRIEF_ID_LENGTH = 8;
const WAVE_PROMPT = /^(?:A wave needs your advice|The goal of wave \S+ changed): its brief is in \S*wave-([0-9a-f-]+)\.md/;
const QUESTION_PROMPT = /^The coder of task (\S+) \([^)]*\) of wave \S+ asks, and waits for your answer:\n\n([\s\S]*)\n\nAnswer from the code/;

/** What the advisor's turn started by `prompt` works on: a wave (the start of its id) or a coder's question; null for neither. */
export function turnSubject(prompt: string): { waveIdPrefix: string } | { task: string; question: string } | null {
  const wave = WAVE_PROMPT.exec(prompt);
  if (wave) return { waveIdPrefix: wave[1] as string };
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
  const run = await advisorTurn(exec, fold, worktree, { kind: "answer", prompt, mark: task.id, questionTask: task.id }, deps);
  if (run === null) return null;
  const passedOn = jsonLines<AdvisorEvent>(run.stdout).some((event) => event.type === "tool_execution_end" && event.toolName === "ask_supervisor" && !event.isError);
  return { answer: passedOn ? "" : lastAnswer(run.stdout), passedOn, edited: run.edited };
}

/**
 * The advisor's ruling turn on the block of `task` (null: the wave's rejection), `detail` what blocked it; it goes
 * before the waves waiting, like a question. Answers whether it ran, false when cut short.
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
  return (await advisorTurn(exec, fold, worktree, { kind: task === null ? "rule_on_rejection" : "rule_on_block", prompt, mark: task?.id ?? fold.id, questionTask: null }, deps)) !== null;
}
