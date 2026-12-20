/**
 * A wave's orchestrator: turns the wave's goal into its contracts and tasks. One Pi session per orchestrated wave, stored in the
 * wave's own directory (`orchestratorHome`), with the map of its goal (`goalMap`): the index with files ends its system
 * prompt, the full views of the directories the goal names go into the brief; resumed for every turn on that wave. The
 * wave's runner calls its turns one after another; the sessions of a plan's waves run side by side, each turn in a pi-slot
 * of its own at the wave branch's tip as the turn starts (detached), released at the turn's end.
 * - Launched like the reviewer (`withRoleSlot`, `runRoleChild`): its tools and read-only guard come from `pi/reviewer-tool.ts`,
 *   switched by `ORCHESTRATOR_PLAN_ENV`; a folder it changed is put back and its turn is void; its slot links the
 *   wave's cross-repository dependencies (`waveSlotDependencies`)
 * - An orchestrating turn's brief (`brief.md`) holds the documents its session starts from: the goal, the wave's tasks with
 *   their states, the plan document (`plans.get`'s text, fetched by the runner), the whole facts of the contracts the wave
 *   lists with the names of its own and the store's others, those of the contracts the waves it comes after list, what runs
 *   now (free pi-slots, the started tasks of the open waves on its target), the plan's scouts
 * - Its turn ends with `orchestration_done {summary, deviations, owner_changes, breaking, follow_ups, limits}`, the entries
 *   marked owner also as `owner_notes`; the wave runner (`wave-build.ts`) moves the stage
 * - With a t3 engine the session is one thread per wave (`runRoleChild`), resumed for every turn: the closing is its
 *   typed handoff (the role file's), recorded by `TurnDeps.recordClosing` (`orchestration_done`'s effect, which lives
 *   in pi/ and is handed down by the runner entry); an answer turn sends `ANSWER_HANDOFF` instead. How a thread's turn
 *   ends is told by the turn's last prompt line (`ThreadHandoff.ending`), never by the role text Pi shares
 * - A goal changed after a finished turn (`waves.update`) gets a turn too, told the goal before and the wave's tasks;
 *   so does a wave whose holders ended (the stage's `detail` says why), told its tasks to add what it still lacks
 * - Every turn on a wave is given the supervisor's messages not told yet (`untoldMessages`), after the prompt's text;
 *   then the contract changes of the contracts its wave lists not told yet (`untoldContractChanges`, never its own
 *   writes) as `contractNote`s; then the handoffs of its coders who finished not told yet (`untoldTaskHandoffs`, contract
 *   coder-handoffs: told once the coder's report holds one, while its gates and review still run); then the messages of
 *   its branch's syncs not told yet (`untoldSyncMessages`, contract target-sync; a silent sync has none); a turn that ran
 *   to its end records all four told in one `told` event, one cut short or failed gives them again
 * - A coder's question in an orchestrated wave is a turn too (`answerQuestion`): its last message is the answer, unless it passed the question on with `ask_supervisor`
 * - So is a ruling (`ruleOn`) on a task blocked after its rounds or on the wave's rejection or failed suites: it rules with its tools,
 *   then ends with `orchestration_done`, restating the closing as it stands after the ruling (the plan report reads the last one)
 * - A building wave holding anything not told (`untoldItems`) gets a relay turn (`relayChanges`):
 *   it passes changes on to its coders and acts on handoffs and syncs (continue, or change what is pending); its closing is
 *   recorded as an `orchestrated` event, as a ruling's is
 * - Each turn records what it works on (`OrchestratorTurn`, given by its caller) in its `orchestrator_launch`; views and
 *   stats read a turn's subject from there, never from its prompt
 */
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { withLock } from "../base/lock.ts";
import { composedPrompt, runRoleChild, withRoleSlot, type ComposedPrompt } from "../agents/role-child.ts";
import type { PiEvent } from "../pool/pi-slot-host.ts";
import { git } from "../base/git.ts";
import { runCommand } from "../base/run.ts";
import { compose } from "../agents/context-launcher.ts";
import { deliveredUses, goalMap, type MapContext } from "../agents/context-map.ts";
import { recordMapUse } from "../agents/map-use.ts";
import { ls } from "../base/store.ts";
import { planScouts, type PlanScout } from "../agents/scouts.ts";
import { waveContractName } from "./contracts.ts";
import { lookPiSlots } from "../pool/pi-slots.ts";
import { ROLES } from "../agents/agent-roles.ts";
import { type AgentLaunch, THINKING_LEVELS, type ThinkingLevel } from "../answers.ts";
import { messageText } from "../task/state.ts";
import { sessionSummary } from "../task/task-views.ts";
import { tasksById } from "../task/tasks.ts";
import { sessionFile } from "../agents/agent-runs.ts";
import { CONTRACT_DIR, contractNote, contractsByStability, readContract } from "./contracts.ts";
import { FactoryError, short } from "../base/util.ts";
import { loadSettings, resolveSettings, roleTier } from "../base/settings.ts";
import { untoldContractChanges, untoldHandoffs, untoldMessages, untoldSyncMessages, DEFAULT_THINKING, type OrchestratorTurn, type OwnerNote, type WaveEvent, type WaveFold } from "./wave-record.ts";
import { waveDir, appendWaveEvent, readWave, readWaveSyncs, waveSlotDependencies } from "./wave-store.ts";
import { saveDeadTaskWork } from "../task/merge.ts";
import type { Json, JsonSchema } from "harness-bridge";
import { connectEngine } from "../base/engine.ts";

export const ORCHESTRATION_DONE_TOOL = "orchestration_done";
export const ORCHESTRATOR_PLAN_ENV = ROLES.orchestrator.planValue;
export const ORCHESTRATOR_WAVE_ENV = "FACTORY_ORCHESTRATOR_WAVE";
/** The task whose coder's question the orchestrator's turn answers: its `ask_supervisor` passes that question on. */
export const ORCHESTRATOR_QUESTION_TASK_ENV = "FACTORY_ORCHESTRATOR_QUESTION_TASK";
export const ORCHESTRATOR_WORKTREE_ENV = "FACTORY_ORCHESTRATOR_WORKTREE";
/** In the orchestrator's directory: held while a turn runs, so views know one does. */
export const ORCHESTRATOR_TURN_LOCK = "turn.lock";
/** The session directory (brief, turn lock) and the session id of the orchestrator of wave `waveId`, beside the wave's reviews; the id holds the wave, so `findSession` finds this wave's session. */
export function orchestratorHome(waveId: string): { dir: string; sessionId: string } {
  return { dir: join(waveDir(waveId), "orchestrator"), sessionId: `orchestrator-${waveId}` };
}

/** The orchestrator's closing of a wave, restated in full by every `orchestration_done`. */
export type OrchestrationClosing = {
  summary: string;
  deviations: string[];
  owner_changes: string[];
  breaking: string[];
  follow_ups: string[];
  limits: string[];
  owner_notes: OwnerNote[];
};

/** `orchestration_done`'s effect on a thread's closing handoff: checks it, stores its decisions in the wave's contract, answers the closing. */
export type RecordClosing = (handoff: Json, ids: { wave: string; plan: string }) => Promise<OrchestrationClosing>;

/** What an orchestrating turn produced: the last `orchestration_done` closing (null: it ended without one) and whether it edited. */
export type OrchestratorRun = { closing: OrchestrationClosing | null; edited: string[] };

/** The fields of the orchestrator's events that this module reads. */
type OrchestratorEvent = { type?: string; toolName?: string; isError?: boolean; result?: { details?: Partial<OrchestrationClosing> }; message?: Parameters<typeof messageText>[0] & { role?: string } };

/** The last successful `orchestration_done` closing in the orchestrator's events, null when it never called it. */
export function orchestrationClosing(events: readonly PiEvent[]): OrchestrationClosing | null {
  let closing: OrchestrationClosing | null = null;
  for (const event of events as OrchestratorEvent[]) {
    if (event.type !== "tool_execution_end" || event.toolName !== ORCHESTRATION_DONE_TOOL || event.isError) continue;
    const details = event.result?.details;
    if (details?.summary === undefined) continue;
    const { summary, deviations = [], owner_changes = [], breaking = [], follow_ups = [], limits = [], owner_notes = [] } = details;
    closing = { summary, deviations, owner_changes, breaking, follow_ups, limits, owner_notes };
  }
  return closing;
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
      const facts = await readContract(fold.plan, name, true);
      return [`### ${name}`, "", ...[...facts].map(([path, text]) => `#### ${path}\n\n${text}\n`)];
    }),
  );
  return listed.length === 0 ? ["(none listed)", ""] : contractTexts.flat();
}

/** The lines naming the wave's own contract and the store's contracts it does not list. */
async function waveContractLines(fold: WaveFold & { plan: string }): Promise<string[]> {
  const listed = fold.contracts ?? [];
  const entries = await ls(fold.plan, CONTRACT_DIR);
  const allNames = [...(entries?.dirs ?? []), ...(entries?.facts ?? [])].map((path) => basename(path, ".md"));
  const otherNames = allNames.filter((name) => !listed.includes(name));
  return [
    `The wave's own contract (where orchestration_done stores your decisions): ${waveContractName(fold.tag)}`,
    `The store's other contracts: ${otherNames.join(", ") || "(none)"}`,
  ];
}

/** Per wave this one comes after: its tag and every fact of the contracts it lists that this wave does not. */
async function earlierContractsSection(fold: WaveFold & { plan: string }): Promise<string[]> {
  const ownContracts = fold.contracts ?? [];
  const sections = await Promise.all(
    fold.after.map(async (id) => {
      const earlier = (await readWave(id)).fold;
      const names = contractsByStability(earlier.contracts ?? []).filter((name) => !ownContracts.includes(name));
      const contracts = await Promise.all(names.map(async (name) => [`#### ${name}`, "", ...[...(await readContract(fold.plan, name, true))].map(([path, text]) => `##### ${path}\n\n${text}\n`)]));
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
  if (notMerged.length === 0) return [];
  const tags = notMerged.map((earlier) => earlier.tag).join(", ");
  return [`Its branch starts on a stack commit holding the changes of the waves ${tags}, not merged yet: their code is in its files, not in its history (git log shows one stack commit, none of their commits).`];
}

/** The free pi-slots now; the caller's own turn holds one of them. */
export async function freeSlotLine(): Promise<string> {
  const { cap, slots } = await lookPiSlots();
  const heldCount = slots.filter((entry) => entry.owner !== null).length;
  return `Free pi-slots: ${Math.max(0, cap - heldCount)} of ${cap} (your own turn holds one).`;
}

/** The started, unfinished tasks of the open waves on the wave's target. */
async function runningSection(running: OrchestratingSituation["running"]): Promise<string[]> {
  const slotLine = await freeSlotLine();
  const taskLines = running.map((task) => `- ${task.wave} ${task.key} (${task.state}): ${task.files.join(", ") || "(no declared files)"}`);
  return [slotLine, "", ...(taskLines.length === 0 ? ["(no task runs)"] : taskLines)];
}

/** Who started a scout: a wave's tag (a removed wave's short id), a task's short id or its plan. */
async function scoutStarter(scout: PlanScout): Promise<string> {
  const { kind, id } = scout.caller;
  if (kind === "plan") return "the plan";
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
async function orchestratingBrief(fold: WaveFold & { plan: string }, folder: string, goalMapViews: string | undefined, planDocument: string | null, situation: OrchestratingSituation): Promise<ComposedPrompt> {
  const { before, tasks } = situation;
  const isGoalChanged = before !== null && before !== fold.goal;
  const isTasksShown = before !== null || tasks.length > 0;
  const startNowFirst = "Write first the tasks that can start now (they wait for no task, and no running task holds their files), the longest first, then those that wait.";
  const instruction =
    before === null
      ? `Write the wave's contracts and tasks, then end the turn with ${ORCHESTRATION_DONE_TOOL}. ${startNowFirst} The wave may start with a first task or a few and no further plan: each coder's handoff reaches you as soon as its report is written, and you add the next tasks then.`
      : isGoalChanged
        ? `The goal changed: write the tasks for what was added or changed (waves.add; waves.add with replaces for a task not done that no longer fits; tasks.update for a task of yours whose fields change; tasks.message for a started task the changed goal affects without changing its fields; contract_write for a contract that changes), add none for what the tasks cover already, then end the turn with ${ORCHESTRATION_DONE_TOOL}. ${startNowFirst}`
        : `The goal did not change: add the tasks the wave still lacks, from the code as it is now (waves.add), then end the turn with ${ORCHESTRATION_DONE_TOOL}. ${startNowFirst}`;
  const specifications = fold.specifications ?? [];
  const header = [
    `# Wave ${fold.tag}: ${fold.title}`,
    "",
    `The code is in ${folder} (the wave's branch, read only). The memory store ${fold.plan} is the plan's (contracts, run/); the map is the repository's: its index with files is in your system prompt, the full views of the directories your goal names follow the goal, map_read reads any other directory or file.`,
    ...(await waveContractLines(fold)),
    ...(await stackLines(fold)),
  ];
  const lines = (section: string[]): string => section.join("\n").trim();
  const context = await compose("orchestrator", {
    root: folder,
    planDocument: planDocument ?? `The store ${fold.plan} has no plan record.`,
    earlierContracts: fold.after.length === 0 ? undefined : lines(await earlierContractsSection(fold)),
    ownContracts: lines(await contractsSection(fold)),
    header: lines(header),
    goal: fold.goal,
    mapViews: goalMapViews,
    specifications: specifications.length === 0 ? undefined : `The wave serves the specifications: ${specifications.join(", ")}`,
    why: fold.detail ?? undefined,
    goalBefore: isGoalChanged ? before : undefined,
    tasks: isTasksShown ? tasks.map((task) => `- ${task.key} (${task.state}): ${task.title}`).join("\n") || "(none)" : undefined,
    running: lines(await runningSection(situation.running)),
    scouts: lines(await scoutsSection(fold.plan)),
    instruction,
  });
  return composedPrompt(context);
}

/** The heading under which a turn is given the handoffs of coders who finished (contract coder-handoffs). */
const HANDOFFS_HEADING = "## Handoffs of coders who finished (not told before)";

/** The heading under which a turn is given the messages of its branch's syncs (contract target-sync). */
const SYNCS_HEADING = "## Syncs of the wave branch (not told before)";

/** The handoff told for a `done` task whose coder's report holds none: the orchestrator still learns that it ended. */
const NO_HANDOFF = "(no handoff)";

/**
 * The handoffs of the wave's started tasks no turn of its orchestrator was told yet (contract coder-handoffs); `events` its log.
 * A task not cancelled has one once its report holds one, whatever its state; a `done` task without one has `NO_HANDOFF`.
 */
export async function untoldTaskHandoffs(fold: WaveFold, events: readonly WaveEvent[]): Promise<{ key: string; title: string; handoff: string }[]> {
  const records = await tasksById();
  const handoffs = await Promise.all(
    fold.tasks.map(async ({ key, title, id, started }) => {
      const record = started ? records.get(id) : undefined;
      if (record === undefined) return { key, title, handoff: null };
      const summary = await sessionSummary(await sessionFile({ dir: record.sessionDir, id: record.sessionId }));
      const state = summary.snapshot?.state;
      if (state === "cancelled") return { key, title, handoff: null };
      const handoff = summary.handoff ?? (state === "done" ? NO_HANDOFF : null);
      return { key, title, handoff };
    }),
  );
  return untoldHandoffs(events, handoffs);
}

export interface UntoldItems {
  messages: ReturnType<typeof untoldMessages>;
  contractChanges: ReturnType<typeof untoldContractChanges>;
  handoffs: Awaited<ReturnType<typeof untoldTaskHandoffs>>;
  syncMessages: string[];
  isEmpty: boolean;
}

/** What the wave's orchestrator was not told yet: what its next turn is given, and what makes a building wave's relay due. */
export async function untoldItems(fold: WaveFold, events: readonly WaveEvent[]): Promise<UntoldItems> {
  const messages = untoldMessages(events);
  const contractChanges = untoldContractChanges(events, fold.id);
  const handoffs = await untoldTaskHandoffs(fold, events);
  const syncMessages = untoldSyncMessages(events, await readWaveSyncs(fold.id));
  const isEmpty = messages.length === 0 && contractChanges.length === 0 && handoffs.length === 0 && syncMessages.length === 0;
  return { messages, contractChanges, handoffs, syncMessages, isEmpty };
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

export type TurnDeps = { cancelled: () => boolean; signal: AbortSignal; log: (text: string) => void; recordClosing: RecordClosing };

/** How a thread's turn ends: its output schema (null: the role file's handoff) and the prompt's last line that says so. */
type ThreadHandoff = { schema: JsonSchema | null; ending: string };

const CLOSING_HANDOFF: ThreadHandoff = {
  schema: null,
  ending: `On this run ${ORCHESTRATION_DONE_TOOL} is no tool: end the turn with its parameters as your final structured answer.`,
};

/** A thread's handoff for an answer to a coder's question; a Pi turn answers with its last message. */
const ANSWER_HANDOFF: ThreadHandoff = {
  schema: {
    type: "object",
    properties: { answer: { type: "string", description: "Your answer, as the coder gets it; empty when you passed the question on with ask_supervisor" } },
    required: ["answer"],
    additionalProperties: false,
  },
  ending: "On this run end the turn with your answer as the answer field of your final structured answer, empty when you passed the question on.",
};

/** What a turn that was not cut short produced; `events` empty and `handoff` null unless it settled. */
type TurnRun = { events: PiEvent[]; handoff: Json | null; edited: string[]; isSettled: boolean };

/**
 * The closing a turn ended with: a thread's handoff, recorded; on Pi the last `orchestration_done` in its events. Null
 * when it ended without one, or `recordClosing` refused the handoff (logged; the turn counts as unclosed).
 */
async function turnClosing(fold: WaveFold & { plan: string }, run: TurnRun, deps: TurnDeps): Promise<OrchestrationClosing | null> {
  if (run.handoff === null) return orchestrationClosing(run.events);
  try {
    return await deps.recordClosing(run.handoff, { wave: fold.id, plan: fold.plan });
  } catch (error) {
    if (!(error instanceof FactoryError)) throw error;
    deps.log(`the orchestrator's closing was refused: ${error.message}`);
    return null;
  }
}

/** The launch of an orchestrator turn: the repo's `orchestrator` role tier now. */
async function orchestratorAgent(repo: string, thinking: ThinkingLevel): Promise<AgentLaunch> {
  const settings = resolveSettings([await loadSettings(repo)]);
  const tier = roleTier(settings, "orchestrator");
  return { tier, model: settings.models[tier], thinking };
}

/**
 * One turn of the wave's orchestrator in its session, in a pi-slot at the wave branch's tip; `prompt` gets the session's
 * folder and the map of the goal at the wave's base; `questionTask`: the task whose coder's question it answers; `subject`:
 * what it works on, recorded in its `orchestrator_launch`; `handoff`: how it ends on a thread, absent: with the closing.
 * Null when cut short.
 */
async function orchestratorTurn(fold: WaveFold & { plan: string }, turn: { kind: TurnKind; subject: OrchestratorTurn; prompt: (folder: string, map: MapContext) => Promise<{ text: string; parts?: ComposedPrompt["parts"] }>; questionTask: string | null; handoff?: ThreadHandoff }, deps: TurnDeps): Promise<TurnRun | null> {
  const handoff = turn.handoff ?? CLOSING_HANDOFF;
  const isThread = (await connectEngine(deps.log)) !== null;
  const endingSection = isThread ? ["", handoff.ending] : [];
  const { dir, sessionId } = orchestratorHome(fold.id);
  await mkdir(dir, { recursive: true });
  return await withLock(join(dir, ORCHESTRATOR_TURN_LOCK), `the orchestrator of wave ${fold.tag} is busy`, Number.POSITIVE_INFINITY, async () => {
    const wave = await readWave(fold.id);
    const { events } = wave;
    const { messages, contractChanges, handoffs, syncMessages, isEmpty } = await untoldItems(wave.fold, events);
    const messageLines = messages.map(({ text, question }) => (question === null ? `- ${text}` : `- To your question "${question}": ${text}`));
    const messageSection = messages.length === 0 ? [] : ["", `## The supervisor's messages on wave ${fold.tag} (not told before)`, "", ...messageLines];
    const contractNotes = contractChanges.map((event) => contractNote(event.name, event.changes ?? []));
    const contractSection = contractChanges.length === 0 ? [] : ["", "## Contract changes (not told before)", "", ...contractNotes];
    const handoffNotes = handoffs.map(({ key, title, handoff }) => `### ${key}: ${title}\n\n${handoff}\n`);
    const handoffSection = handoffs.length === 0 ? [] : ["", HANDOFFS_HEADING, "", ...handoffNotes];
    const syncSection = syncMessages.length === 0 ? [] : ["", SYNCS_HEADING, "", ...syncMessages.map((message) => `${message}\n`)];
    // DECISION GATE: Orchestrator tier, model and thinking: factory, the repo's `orchestrator` role tier at each turn and TURN_THINKING
    const agent = await orchestratorAgent(fold.repo, TURN_THINKING[turn.kind](fold.thinking ?? DEFAULT_THINKING));
    await appendWaveEvent(fold.id, { kind: "orchestrator_launch", agent, turn: turn.subject });
    const tip = await git(runCommand, fold.repo, ["rev-parse", `refs/heads/${fold.branch}`]);
    const slotRequest = { repo: fold.repo, checkout: { commit: tip }, dependencies: waveSlotDependencies(fold), owner: { kind: "wave" as const, id: fold.id }, child: false, session: { dir, id: sessionId }, cancelled: deps.cancelled, saveDeadHolderWork: saveDeadTaskWork };
    const run = await withRoleSlot(slotRequest, async (slot, folder) => {
      const map = await goalMap(folder, fold.goal ?? "", fold.base);
      const turnPrompt = await turn.prompt(folder, map);
      const prompt = [turnPrompt.text, ...messageSection, ...contractSection, ...handoffSection, ...syncSection, ...endingSection].join("\n");
      const values = { [ORCHESTRATOR_PLAN_ENV]: fold.plan, [ORCHESTRATOR_WAVE_ENV]: fold.id, [ORCHESTRATOR_WORKTREE_ENV]: folder, ...(turn.questionTask === null ? {} : { [ORCHESTRATOR_QUESTION_TASK_ENV]: turn.questionTask }) };
      const systemMap = { mapIndex: map.inputs.mapIndex };
      const launch = { slot, systemMap, dir, sessionId, agentRole: "orchestrator" as const, handle: `orchestrator:${fold.id}`, caller: { kind: "wave" as const, id: fold.id }, agent, rolePrompt: undefined, prompt, promptParts: turnPrompt.parts, values, log: deps.log, cancelled: deps.cancelled, ...(handoff.schema === null ? {} : { outputSchema: handoff.schema }) };
      const run = await runRoleChild("orchestrator", launch);
      // The index in the system prompt delivers no directory; only an orchestrating turn's brief holds the goal's views.
      const briefViews = turn.kind === "orchestrate" ? map.delivered : [];
      await recordMapUse(fold.plan, deliveredUses(briefViews, "orchestrator", sessionId));
      return run;
    });
    if (run === null || run.end.kind === "cancelled" || deps.cancelled()) return null;
    const isSettled = run.end.kind === "settled";
    const toldHandoffs = handoffs.length === 0 ? {} : { handoffs: handoffs.map(({ key }) => key) };
    const toldSyncs = syncMessages.length === 0 ? {} : { syncs: syncMessages.length };
    if (isSettled && !isEmpty) await appendWaveEvent(fold.id, { kind: "told", count: messages.length, contracts: contractChanges.length, ...toldHandoffs, ...toldSyncs });
    return { events: isSettled ? run.events : [], handoff: isSettled ? run.handoff : null, edited: run.edited, isSettled };
  }, deps.signal);
}

/** One orchestrating turn of the wave's orchestrator for the wave `fold`; `planDocument`: `plans.get`'s text, null for a store without a plan record. Null when cut short. */
export async function runOrchestrator(fold: WaveFold & { plan: string }, planDocument: string | null, deps: TurnDeps, situation: OrchestratingSituation): Promise<OrchestratorRun | null> {
  const { dir } = orchestratorHome(fold.id);
  await mkdir(dir, { recursive: true });
  const briefFile = join(dir, "brief.md");
  const isGoalChanged = situation.before !== null && situation.before !== fold.goal;
  const opening = !isGoalChanged ? "A wave needs orchestrating" : `The goal of wave ${fold.tag} changed`;
  // The brief names the turn's folder, known once its slot is.
  const prompt = async (folder: string, map: MapContext) => {
    const brief = await orchestratingBrief(fold, folder, map.inputs.mapViews, planDocument, situation);
    await writeFile(briefFile, brief.text);
    return { text: `${opening}: its brief is in ${briefFile}, read it with the read tool.`, parts: brief.parts };
  };
  const run = await orchestratorTurn(fold, { kind: "orchestrate", subject: "orchestrating", prompt, questionTask: null }, deps);
  return run === null ? null : { closing: await turnClosing(fold, run, deps), edited: run.edited };
}

/** The text of the orchestrator's last assistant message in its events, empty when there is none. */
function lastAnswer(events: readonly PiEvent[]): string {
  let answer = "";
  for (const event of events as OrchestratorEvent[]) {
    if (event.type === "message_end" && event.message?.role === "assistant") answer = messageText(event.message);
  }
  return answer.trim();
}

/**
 * The orchestrator's turn on the question of `task`'s coder in the wave `fold`: its answer (empty: it gave none, or it
 * passed the question on with `ask_supervisor`) and whether it edited. Null when cut short.
 */
export async function answerQuestion(fold: WaveFold & { plan: string }, task: { id: string; key: string; question: string }, deps: TurnDeps): Promise<{ answer: string; passedOn: boolean; edited: string[] } | null> {
  const prompt = [
    `The coder of task ${task.key} (${task.id}) of wave ${fold.tag} asks, and waits for your answer:`,
    "",
    task.question,
    "",
    `Answer from the code and the contracts; your last message reaches the coder as the answer. A question your code and the contracts do not settle: pass it on to the supervisor (never the owner) with ask_supervisor, as a structured ask (question, problem, implications, options with one recommended, a default when one is safe), then the coder waits for the supervisor.`,
  ].join("\n");
  const run = await orchestratorTurn(fold, { kind: "answer", subject: { task: task.key, question: task.question }, prompt: async () => ({ text: prompt }), questionTask: task.id, handoff: ANSWER_HANDOFF }, deps);
  if (run === null) return null;
  const passedOn = (run.events as OrchestratorEvent[]).some((event) => event.type === "tool_execution_end" && event.toolName === "ask_supervisor" && !event.isError);
  const answer = run.handoff === null ? lastAnswer(run.events) : (run.handoff as { answer: string }).answer.trim();
  return { answer: passedOn ? "" : answer, passedOn, edited: run.edited };
}

/**
 * The orchestrator's ruling turn on the block of `task` (null: the wave's rejection or failed suites, by `fold.reason`), `detail` what blocked it.
 * Answers the turn's closing (null: it ended without `orchestration_done`), null when cut short.
 */
export async function ruleOn(fold: WaveFold & { plan: string }, task: { id: string; key: string } | null, detail: string, deps: TurnDeps): Promise<{ closing: OrchestrationClosing | null } | null> {
  const isRejected = fold.reason === "rejected";
  const waveSubject = !isRejected ? `Wave ${fold.tag} had its suites fail before its merge` : `Wave ${fold.tag} was rejected after its fix tasks`;
  const howToRule = !isRejected && task === null
    ? "Read the output file the detail names and rule with waves.add of a fix task that names the failing tests. What you leave unruled goes to the supervisor."
    : "Rule with tasks.retry (another round, with your message), waves.add with replaces (a new task in place of the blocked one) or waves.add of a fix task. What you leave unruled goes to the supervisor.";
  const closing = `Then end the turn with ${ORCHESTRATION_DONE_TOOL}, restating its closing in full for the code and the tasks as they stand after this ruling: the deviations, owner changes and breaking changes the wave's code does not contradict, and as decisions the ones this ruling took.`;
  const subject = task === null ? waveSubject : `Task ${task.key} (${task.id}) of wave ${fold.tag} is blocked after its rounds`;
  const prompt = [
    `${subject}; rule on it:`,
    "",
    detail,
    "",
    howToRule,
    closing,
  ].join("\n");
  const run = await orchestratorTurn(fold, { kind: task === null ? "rule_on_rejection" : "rule_on_block", subject: "ruling", prompt: async () => ({ text: prompt }), questionTask: null }, deps);
  return run === null ? null : { closing: await turnClosing(fold, run, deps) };
}

/**
 * The orchestrator's turn on the messages, contract changes, coders' handoffs and branch syncs its building wave was not told:
 * it passes each change on to the coders it affects and acts on each handoff and sync. A closing it ends with is recorded as an
 * `orchestrated` event, so the report reads the closing after the plan changed. True: ran to its end (told recorded);
 * false: its pi failed; null: cut short.
 */
export async function relayChanges(fold: WaveFold & { plan: string }, tasks: OrchestratingSituation["tasks"], deps: TurnDeps): Promise<boolean | null> {
  const prompt = [
    `Changes, handoffs of coders who finished or syncs of its branch reached wave ${fold.tag} while it builds. Its tasks:`,
    "",
    ...tasks.map((task) => `- ${task.key} (${task.state}): ${task.title}`),
    "",
    "Pass each change below on to the coders it affects: tasks.message with what it means for their task, tasks.update for a task whose fields change, waves.add for work the wave lacks. Tell no coder a change that does not affect its task.",
    `Act on each handoff under "${HANDOFFS_HEADING}" by your rule After each coder's handoff: continue, or change what is pending.`,
    `For each sync under "${SYNCS_HEADING}": its running coders get it from the factory; re-brief or re-plan the pending tasks it affects (tasks.update, tasks.message, waves.add).`,
  ].join("\n");
  const run = await orchestratorTurn(fold, { kind: "relay", subject: "relaying", prompt: async () => ({ text: prompt }), questionTask: null }, deps);
  if (run === null) return null;
  const closing = await turnClosing(fold, run, deps);
  if (closing !== null) await appendWaveEvent(fold.id, { kind: "orchestrated", ...closing, goal: fold.goal as string });
  return run.isSettled;
}
