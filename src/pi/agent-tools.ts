/**
 * The agent tool table: every factory tool a t3 thread may get, Pi-free, by name. The tool server
 * (`agents/tool-server-runner.ts`) serves it, `agent-call.ts` runs one of its tools for a thread, and
 * `registerAgentTools` registers the same definitions in Pi, so Pi and thread agents run one implementation.
 * - A tool reads its agent values (`agent-values.ts`) at each call: on Pi from the assignment file, on a thread from
 *   the thread record; `cwd` and `sessionId` come from the call, never from the model. A tool several roles share
 *   tells them apart by those values (`childRole`)
 * - A throw inside a tool is an `isError` result naming the tool
 * - `factory` here is the thread's: its role is the thread record's, its schema the orchestrator's (a superset of every
 *   thread role's actions); the CLI child refuses an action outside the caller's role and scopes the orchestrator to
 *   its wave. A Pi agent keeps `registerFactoryTool` (`tool.ts`): its role's own schema and cards
 * - `factory` and `scout` read their schema from the checkout's CLI on first use (getters): `agent-call.ts` loads the
 *   table for every call and never needs them
 * - A coder thread (coder or documenter) finds its task by the thread record's `TASK_ID_VALUE`; its tools never write
 *   the task log, whose one writer is the task runner: `factory_ask_supervisor` and `factory_note` append to the
 *   task's tool outbox (`task/tool-outbox.ts`), a handover goes to its task at once. Their validation mirrors the Pi
 *   tools' (`task-session.ts`); the ask cannot end the run itself, so it tells the coder to end its turn
 * - `browser` drives only the running preview of a review (`task/review-browser.ts` holds its limits); refused
 *   without the review's preview URL value
 * - The turn-ending tools (`submit_verdict`, `orchestration_done`, `architect_done`) are never in the table: on a
 *   thread they are the role's typed handoff; their effects are exported by `reviewer-tool.ts`
 * - `SUPERVISOR_AGENT_TOOLS`, the table of a thread bound as supervisor (its supervisor binding): `factory` with the
 *   supervisor's schema, `brainstorm` as Pi's supervisor tool (`brainstorm-session.ts`) with its plan approval; both run
 *   as the session's (`origin`), the brainstorm only once `brainstorm.open` marked it; each answer carries the
 *   session's brainstorm digest at its head once (`threadSupervisorDigest`), told only when the tool did not throw
 */
import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { arr, map, obj, oneOf, opt, str, unknown, type Schema, type Static } from "@earendil-works/pi-schema";
import { headCommit } from "repo-map";
import { SCOUT_COMMIT_ENV, SCOUT_DIR_ENV, SCOUT_MAP_STORE_ENV, readScout } from "../agents/scouts.ts";
import { AGENT_ROLE_ENV, ROLES, SUPERVISOR_TOOLS, type ToolRole } from "../agents/agent-roles.ts";
import { readThreadRecord } from "../agents/tool-server.ts";
import { sessionFile } from "../agents/agent-runs.ts";
import type { AgentSession } from "../agents/agent-contexts.ts";
import { snapshotCommit } from "../base/git.ts";
import { TASK_ID_VALUE } from "../task/launch.ts";
import { sessionEntries } from "../task/session-inbox.ts";
import { rebuild, type Snapshot } from "../task/state.ts";
import { readTask, type TaskRecord } from "../task/tasks.ts";
import { appendOutbox } from "../task/tool-outbox.ts";
import { handOver } from "../wave/wave-update.ts";
import { ASK_PARAMS, NOTE_PARAMS } from "./task-session.ts";
import { brainstormOf, brainstormSession, openBrainstorm } from "../plan/brainstorm.ts";
import { BRAINSTORM_TOOL, supervisorBrainstormTool, threadSupervisorDigest } from "./brainstorm-session.ts";
import { DECISION_ASK_PARAMS, decisionAsk, renderDecisionAsk } from "../base/decision-ask.ts";
import { errorText, FactoryError, isRecord } from "../base/util.ts";
import { runCommand } from "../base/run.ts";
import { ARCHITECT_PLAN_ENV } from "../plan/architect.ts";
import { BROWSER_COMMANDS, runReviewBrowser } from "../task/review-browser.ts";
import { REVIEW_DIFF_ENV, readDiffText } from "../task/reviewer.ts";
import { factoryToolError } from "../views/agent-view.ts";
import { writePlanContract, writeWaveContract } from "../wave/contracts.ts";
import { ORCHESTRATOR_PLAN_ENV, ORCHESTRATOR_QUESTION_TASK_ENV, ORCHESTRATOR_WAVE_ENV, ORCHESTRATOR_WORKTREE_ENV } from "../wave/orchestrator.ts";
import { noteToSupervisor } from "../wave/wave-store.ts";
import { agentChildEnv, agentValue, isScoutPi, REVIEW_PLAN_ENV, REVIEW_TASK_ENV, REVIEW_WAVE_ENV } from "./agent-values.ts";
import { FEEDBACK_SPEC, recordFeedback, type FeedbackContext, type FeedbackParams } from "./feedback-tool.ts";
import { GIT_TOOL } from "./git-tool.ts";
import { MAP_TOOL_SPECS, mapToolContext, type MapTool, type MapToolContext } from "./map-tools.ts";
import { READ_ONLY_BASH_TOOL } from "./read-only-bash.ts";
import { createScoutTracker, REVIEW_SCOUT, reviewScoutCall } from "./scout-tool.ts";
import { callFactoryToolChild, cliJsonSync, FACTORY_TOOL_NAME, toolError, toolFailureLine, toolText } from "./tool.ts";

export type AgentToolCall = { cwd: string; sessionId: string; signal: AbortSignal };
export type AgentToolResult = { text: string; isError: boolean };

/** `parameters`: a JSON schema of type object; `label` and `promptSnippet` serve Pi only. */
export interface AgentTool {
  name: string;
  label: string;
  description: string;
  promptSnippet: string;
  parameters: Schema;
  // Method syntax: a tool names its own parameter type.
  execute(params: Record<string, unknown>, call: AgentToolCall): Promise<AgentToolResult>;
}

export const NOTIFY_TOOL = "notify_supervisor";

/** Whose reviewer this is: the wave, the task under review (null: none) and the plan store (null: none). */
export interface ReviewerIds {
  wave: string;
  task: string | null;
  plan: string | null;
}

/** The value `name` of the current agent; refused when the agent is not one that has it. */
export function requiredValue(name: string, role: string): string {
  const value = agentValue(name);
  if (!value) throw new FactoryError("refused", `only the ${role} has this tool (no ${name})`);
  return value;
}

// Read at each use: a warm pi runs another agent at its next assignment.
export const orchestratorIds = {
  get wave() {
    return requiredValue(ORCHESTRATOR_WAVE_ENV, "orchestrator");
  },
  get plan() {
    return requiredValue(ORCHESTRATOR_PLAN_ENV, "orchestrator");
  },
};
export const reviewerIds: ReviewerIds = {
  get wave() {
    return requiredValue(REVIEW_WAVE_ENV, "reviewer of a wave");
  },
  get task() {
    return agentValue(REVIEW_TASK_ENV) || null;
  },
  get plan() {
    return agentValue(REVIEW_PLAN_ENV) || null;
  },
};
export const architectStore = () => requiredValue(ARCHITECT_PLAN_ENV, "architect");

export const CHILD_ROLES = ["reviewer", "orchestrator", "architect"] as const;
export type ChildRole = (typeof CHILD_ROLES)[number];

/** Which role child the current values name. */
export function childRole(): ChildRole {
  if (agentValue(ORCHESTRATOR_PLAN_ENV) && agentValue(ORCHESTRATOR_WAVE_ENV)) return "orchestrator";
  if (agentValue(ARCHITECT_PLAN_ENV)) return "architect";
  return "reviewer";
}

/** Whose feedback a role child's is: an orchestrator's is its wave's own. */
export function roleFeedbackContext(role: ChildRole): FeedbackContext {
  if (role === "orchestrator") return { task: null, wave: orchestratorIds.wave, plan: orchestratorIds.plan };
  return { task: reviewerIds.task, wave: reviewerIds.wave, plan: reviewerIds.plan };
}

/** `read()` once, on first use. */
function once<Value>(read: () => Value): () => Value {
  let value: { read: Value } | undefined;
  return () => (value ??= { read: read() }).read;
}

const failure = (error: unknown): AgentToolResult => ({ text: factoryToolError(error), isError: true });
const isBlank = (value: string) => value.trim() === "";

/** A scout's map context: store, commit and directory from its values, its declaration from its record. */
async function scoutMapContext({ cwd, sessionId }: AgentToolCall): Promise<MapToolContext> {
  const mapStore = agentValue(SCOUT_MAP_STORE_ENV);
  const commit = agentValue(SCOUT_COMMIT_ENV);
  const scoutDir = agentValue(SCOUT_DIR_ENV);
  if (!mapStore || !commit || !scoutDir) throw new Error("the map tools run only in a scout (no map store, commit or scout directory in its values)");
  const { declaration } = await readScout(scoutDir);
  const author = { role: "scout", id: declaration.id };
  return { role: "scout", author, plan: declaration.plan, session: sessionId, store: mapStore, commit, cwd, scoutDir, writes: declaration.writes };
}

/** The task of a coder thread; null for any other agent. */
async function threadTask(): Promise<TaskRecord | null> {
  const id = agentValue(TASK_ID_VALUE);
  return id ? readTask(id) : null;
}

const taskSession = (record: TaskRecord): AgentSession => ({ dir: record.sessionDir, id: record.sessionId });

/** The task's state as its task log holds it; undefined before the task's first entry. */
async function taskSnapshot(record: TaskRecord): Promise<Snapshot | undefined> {
  return rebuild(await sessionEntries(await sessionFile(taskSession(record))));
}

/** A coder's map context: its worktree at a snapshot commit, since a coder never commits (as on Pi). */
async function taskMapContext(record: TaskRecord, { cwd, sessionId }: AgentToolCall): Promise<MapToolContext> {
  const role = record.role ?? "coder";
  const commit = await snapshotCommit(runCommand, cwd, `chore: the working tree of task ${record.id}`);
  return mapToolContext(cwd, commit, { role, author: { role, id: record.id }, plan: record.plan, session: sessionId });
}

/** `map_write`'s context: a coder's or a scout's. */
async function mapWriteContext(call: AgentToolCall): Promise<MapToolContext> {
  const task = await threadTask();
  return task === null ? scoutMapContext(call) : taskMapContext(task, call);
}

/** `map_read`'s context: a coder's or a scout's own, the orchestrator's worktree or the architect's cwd at their HEAD. */
async function mapReadContext(call: AgentToolCall): Promise<MapToolContext> {
  const task = await threadTask();
  if (task !== null) return taskMapContext(task, call);
  if (agentValue(SCOUT_MAP_STORE_ENV)) return scoutMapContext(call);
  const session = call.sessionId;
  const role = childRole();
  if (role === "orchestrator") {
    const worktree = requiredValue(ORCHESTRATOR_WORKTREE_ENV, "orchestrator");
    const agent = { role, author: { role, id: orchestratorIds.wave }, plan: orchestratorIds.plan, session };
    return mapToolContext(worktree, await headCommit(worktree), agent);
  }
  if (role === "architect") {
    const store = architectStore();
    return mapToolContext(call.cwd, await headCommit(call.cwd), { role, author: { role, id: store }, plan: store, session });
  }
  throw new FactoryError("refused", "map_read runs only in a scout, an orchestrator or an architect");
}

function mapTool<Params extends Record<string, unknown>>(name: string, { run, ...definition }: MapTool<Params, MapToolContext>, context: (call: AgentToolCall) => Promise<MapToolContext>): AgentTool {
  return {
    name,
    ...definition,
    async execute(params: Params, call) {
      const result = await run(params, await context(call));
      return { text: result.content.map((part) => part.text).join("\n"), isError: result.isError === true };
    },
  };
}

const READ_DIFF_PARAMS = obj({ paths: opt(arr(str(), { description: "Only these files or directories" })) });
const READ_DIFF_TOOL: AgentTool = {
  name: "read_diff",
  label: "Read diff",
  description: "The diff under review: every changed path first, then the patch (lockfiles last). paths: only these files or directories.",
  promptSnippet: "Read the diff under review",
  parameters: READ_DIFF_PARAMS,
  async execute({ paths }: Static<typeof READ_DIFF_PARAMS>) {
    const diffFile = agentValue(REVIEW_DIFF_ENV);
    if (!diffFile) return { text: "read_diff: this agent reviews no diff", isError: true };
    return { text: readDiffText(readFileSync(diffFile, "utf8"), paths), isError: false };
  },
};

const BROWSER_PARAMS = obj({
  command: oneOf(BROWSER_COMMANDS, { description: "One agent-browser command" }),
  args: opt(arr(str(), { description: "Its arguments: open takes a URL or path of the preview; refs (@e1) and selectors as agent-browser takes them; no global flags" })),
});
const BROWSER_TOOL: AgentTool = {
  name: "browser",
  label: "Browser",
  description: [
    "One agent-browser command on the running preview of the change under review; refused when no preview runs.",
    `- Commands: ${BROWSER_COMMANDS.join(", ")}`,
    "- an argument starting with `-` (e.g. a value `-5`) is refused: record such a check as not_checked, do not retry",
    "- open: a URL of the preview's origin or a path resolved against the preview URL; no other origin",
    "- snapshot is compact (add -i for interactive elements only); screenshot (optionally --full) answers the JPEG's path: look at it with read",
  ].join("\n"),
  promptSnippet: "Drive the running preview of the change under review",
  parameters: BROWSER_PARAMS,
  execute: (params: Static<typeof BROWSER_PARAMS>, { cwd }) => runReviewBrowser(params, agentValue, runCommand, cwd),
};

const NOTIFY_PARAMS = obj({ text: str({ description: "What the supervisor should know, short" }) });
/** `notify_supervisor` of the reviewer `ids` names: one quiet notice; the review goes on. */
export function notifySupervisorTool(ids: ReviewerIds): AgentTool {
  return {
    name: NOTIFY_TOOL,
    label: "Notify supervisor",
    description:
      "Tell the supervisor something about the plan while the wave can still be changed (a contract that does not fit, a task the wave lacks). One notice, as information; it returns at once and the review goes on.",
    promptSnippet: "Tell the supervisor something about the plan; the review goes on",
    parameters: NOTIFY_PARAMS,
    async execute({ text }: Static<typeof NOTIFY_PARAMS>) {
      if (isBlank(text)) return { text: `${NOTIFY_TOOL}: text must not be empty`, isError: true };
      try {
        await noteToSupervisor(ids.wave, text, ids.task);
        return { text: "The supervisor gets the notice. Go on with the review.", isError: false };
      } catch (error) {
        return failure(error);
      }
    },
  };
}

const QUESTION_PARAMS = obj({
  question: str({ description: "The question, self-contained; one line in a structured ask" }),
  ...DECISION_ASK_PARAMS,
});
const ASK_SUPERVISOR_TOOL: AgentTool = {
  name: "ask_supervisor",
  label: "Ask supervisor",
  description:
    "Ask the supervisor what your brief and contracts do not settle; never the owner. It returns at once; the answer reaches you at the start of your next turn on the wave. In a turn on a coder's question it passes that question on: the supervisor answers the coder.\n- A decision: fill `problem`, `implications` and `options` (each with its implications, exactly one `recommended`), and `default` when an option is safe to take unanswered\n- `question` alone: a free-text ask",
  promptSnippet: "Ask the supervisor what your brief and contracts do not settle",
  parameters: QUESTION_PARAMS,
  async execute(params: Static<typeof QUESTION_PARAMS>) {
    let ask;
    try {
      ask = decisionAsk(params);
    } catch (error) {
      return { text: `ask_supervisor: ${errorText(error)}`, isError: true };
    }
    const text = ask ? renderDecisionAsk(ask) : params.question;
    try {
      // In a turn on a coder's question, that coder waits for the supervisor's answer.
      await noteToSupervisor(orchestratorIds.wave, text, agentValue(ORCHESTRATOR_QUESTION_TASK_ENV) ?? null, "orchestrator", undefined, ask ?? undefined);
      return { text: "The supervisor gets the question. Go on with what does not depend on it.", isError: false };
    } catch (error) {
      return failure(error);
    }
  },
};

const CONTRACT_WRITE_PARAMS = obj({
  name: str({ description: "The contract's name (A-Z a-z 0-9 . _ -)" }),
  op: map(unknown(), {
    description:
      "{op: add | update | retire | write_doc, path?, id?, description?, text?}: path names the fact inside a directory contract; id is needed for update/retire only when the path holds several facts; description is optional, a new fact path gets a default; write_doc takes only text",
  }),
});

/** One fact op on a contract of the plan: the orchestrator's lists it on its wave, the architect's on none. */
function writeContract(name: string, op: unknown): Promise<unknown> {
  const role = childRole();
  if (role === "orchestrator") return writeWaveContract(orchestratorIds.wave, orchestratorIds.plan, name, op);
  if (role === "architect") return writePlanContract(architectStore(), name, op);
  throw new FactoryError("refused", "only the orchestrator and the architect write contracts");
}

const CONTRACT_WRITE_TOOL: AgentTool = {
  name: "contract_write",
  label: "Contract write",
  description: [
    "One memory-store op on a contract of the plan (the contract is created when new):",
    "- add, update or retire one fact of a directory contract",
    "- write_doc: the text of a document contract; a new name creates it, a later call replaces its text",
    "- The waves listing the contract work by it from then on; pending tasks read it at their start",
  ].join("\n"),
  promptSnippet: "Write a contract of the plan",
  parameters: CONTRACT_WRITE_PARAMS,
  async execute(params: Static<typeof CONTRACT_WRITE_PARAMS>) {
    const name = params.name.replace(/\.md$/, "");
    if (isBlank(name)) return { text: "contract_write: name must not be empty", isError: true };
    try {
      const result = await writeContract(name, params.op);
      const fact = isRecord(result) && isRecord(result.fact) ? result.fact : undefined;
      return { text: fact === undefined ? `Contract ${name} written.` : `Contract ${name} written: ${String(fact.path)}, fact id ${String(fact.id)}.`, isError: false };
    } catch (error) {
      return failure(error);
    }
  },
};

const CODER_ASK_TOOL: AgentTool = {
  name: "factory_ask_supervisor",
  label: "Ask the supervisor",
  description:
    "Ask whoever runs this factory task a question you cannot answer from the request or the code (a decision, missing information).\n- End your turn right after the call: the answer arrives as the next message and you continue the same round\n- Refused outside a running task\n- A decision: fill `problem`, `implications` and `options` (each with its implications, exactly one `recommended`), and `default` when an option is safe to take unanswered\n- `question` alone: a free-text ask",
  promptSnippet: "Ask the task's supervisor a blocking question, then end the turn; the answer comes as the next message",
  parameters: ASK_PARAMS,
  async execute(params: Static<typeof ASK_PARAMS>) {
    const fail = (text: string) => ({ text: `factory_ask_supervisor: ${text}`, isError: true });
    const task = await threadTask();
    const isRunning = task !== null && (await taskSnapshot(task))?.state === "running";
    if (task === null || !isRunning) return fail("only the coder of a running task may ask");
    let ask;
    try {
      ask = decisionAsk(params);
    } catch (error) {
      return fail(errorText(error));
    }
    const question = ask ? renderDecisionAsk(ask) : params.question;
    await appendOutbox(taskSession(task), { kind: "ask", question, ask });
    return { text: "Question recorded. End your turn now, with no further tool call: the answer arrives as the next message.", isError: false };
  },
};

const CODER_NOTE_TOOL: AgentTool = {
  name: "factory_note",
  label: "Note",
  description:
    'Leave a note; your turn goes on. By kind:\n- "handover": a point of your task for the wave\'s task `task` (its key); it reaches that task whatever its state; refused for a task in no wave\n- "contract_change": a contract change you request, with its exact shape\n- "risk": an open risk\n- "left": a point your request lists by its id in brackets (`point`) that you do not fix, with why in `text`\nContract changes and risks reach the supervisor with the wave\'s report.',
  promptSnippet: "Hand a point to another task of the wave, request a contract change or name a risk",
  parameters: NOTE_PARAMS,
  async execute({ kind, text, task: receiver, point }: Static<typeof NOTE_PARAMS>) {
    const fail = (reason: string) => ({ text: `factory_note: ${reason}`, isError: true });
    const task = await threadTask();
    const snapshot = task === null ? undefined : await taskSnapshot(task);
    if (task === null || snapshot === undefined) return fail("only the coder of a task may note");
    if (isBlank(text)) return fail("text must not be empty");
    if (point !== undefined && kind !== "left") return fail("point names a listed point of a left note only: leave it out");
    if (kind === "handover") {
      if (receiver === undefined || isBlank(receiver)) return fail("a handover needs task: the key of the wave's task it goes to");
      if (task.wave === null) return fail("this task belongs to no wave: name the point in your last message");
      return { text: `Handed over: ${await handOver(task.wave, task.id, receiver.trim(), text)}.`, isError: false };
    }
    if (receiver !== undefined) return fail("task names the receiver of a handover only: leave it out");
    if (kind !== "left") {
      await appendOutbox(taskSession(task), { kind: "note", note: { kind, text } });
      return { text: "Noted: the supervisor gets it with the wave's report.", isError: false };
    }
    if (point === undefined || isBlank(point)) return fail("a left note needs point: the id of the listed point you leave");
    if (!snapshot.task.request.includes(`[${point}]`)) return fail(`your request lists no point [${point}]`);
    await appendOutbox(taskSession(task), { kind: "note", note: { kind, text, point } });
    return { text: `Noted: point ${point} stays open with your reason.`, isError: false };
  },
};

const FEEDBACK_TOOL: AgentTool = {
  ...FEEDBACK_SPEC,
  async execute(params: FeedbackParams) {
    const task = await threadTask();
    if (task !== null) {
      const { text, isError } = await recordFeedback(params, task.role ?? "coder", async () => ({ task: task.id, wave: task.wave, plan: task.plan }));
      return { text, isError };
    }
    const role = childRole();
    const { text, isError } = await recordFeedback(params, role, async () => roleFeedbackContext(role));
    return { text, isError };
  },
};

const threadScouts = createScoutTracker({ isCoder: () => true, holds: () => false });
const reviewScoutParameters = once(() => REVIEW_SCOUT.parameters() as unknown as Schema);
const SCOUT_TOOL: AgentTool = {
  name: REVIEW_SCOUT.name,
  label: REVIEW_SCOUT.label,
  description: REVIEW_SCOUT.description,
  promptSnippet: REVIEW_SCOUT.promptSnippet,
  get parameters() {
    return reviewScoutParameters();
  },
  async execute(params, { cwd, sessionId, signal }) {
    if (isScoutPi()) return { text: "a scout starts no scout", isError: true };
    try {
      const { text } = await reviewScoutCall(threadScouts, params, signal, { cwd, origin: sessionId });
      return { text, isError: false };
    } catch (error) {
      return { text: toolFailureLine(error), isError: true };
    }
  },
};

const threadFactorySpec = once(() => cliJsonSync<{ description: string; parameters: Schema }>(["--tool-spec"], { ...agentChildEnv(), [AGENT_ROLE_ENV]: "orchestrator" }));
const THREAD_FACTORY_TOOL: AgentTool = {
  name: FACTORY_TOOL_NAME,
  label: "Factory",
  get description() {
    return threadFactorySpec().description;
  },
  promptSnippet: "Look up the factory's tasks and waves, and act on them as far as your role allows (help lists the actions)",
  get parameters() {
    return threadFactorySpec().parameters;
  },
  async execute(params, { cwd, sessionId, signal }) {
    const record = await readThreadRecord(sessionId);
    if (record === null) return { text: `${FACTORY_TOOL_NAME}: no factory thread record for session ${sessionId}`, isError: true };
    try {
      const { text } = await callFactoryToolChild({ params, role: record.role as ToolRole, cwd, origin: sessionId, signal });
      return { text, isError: false };
    } catch (error) {
      return { text: toolFailureLine(error), isError: true };
    }
  },
};

const supervisorFactorySpec = once(() => cliJsonSync<{ description: string; parameters: Schema }>(["--tool-spec"], { ...agentChildEnv(), [AGENT_ROLE_ENV]: "supervisor" }));
const SUPERVISOR_FACTORY_TOOL: AgentTool = {
  name: FACTORY_TOOL_NAME,
  label: "Factory",
  promptSnippet: THREAD_FACTORY_TOOL.promptSnippet,
  get description() {
    return supervisorFactorySpec().description;
  },
  get parameters() {
    return supervisorFactorySpec().parameters;
  },
  async execute(params, { cwd, sessionId, signal }) {
    try {
      const { text } = await callFactoryToolChild({ params, role: "supervisor", cwd, origin: sessionId, signal });
      return { text, isError: false };
    } catch (error) {
      return { text: toolFailureLine(error), isError: true };
    }
  },
};

// Schema and description are the same for every repository: read from a brainstorm of none, which touches no disk.
const supervisorBrainstormSpec = once(() => supervisorBrainstormTool(brainstormOf("", null), ""));
const SUPERVISOR_BRAINSTORM_TOOL: AgentTool = {
  name: BRAINSTORM_TOOL,
  label: "Brainstorm",
  get description() {
    return supervisorBrainstormSpec().description;
  },
  promptSnippet: "Read and write the brainstorm records of this session's repository",
  get parameters() {
    return supervisorBrainstormSpec().parameters as unknown as Schema;
  },
  async execute(params, { sessionId }) {
    const mark = brainstormSession(sessionId);
    if (mark === null) return { text: `${BRAINSTORM_TOOL}: this session opened no brainstorm: call ${FACTORY_TOOL_NAME} brainstorm.open first`, isError: true };
    const tool = supervisorBrainstormTool(await openBrainstorm(mark.repo, sessionId), sessionId);
    const answer = await tool.execute(sessionId, params);
    return { text: answer.content.map((part) => part.text).join("\n"), isError: answer.isError === true };
  },
};

/** A tool whose throw is an `isError` result naming it. */
function guarded(tool: AgentTool): AgentTool {
  // Over a prototype, not a spread: a spread would run the lazy schema getters at import.
  const wrapped: AgentTool = Object.create(tool);
  wrapped.execute = async (params, call) => {
    try {
      return await tool.execute(params, call);
    } catch (error) {
      return { text: `${tool.name}: ${errorText(error)}`, isError: true };
    }
  };
  return wrapped;
}

/** `tool` with the thread supervisor's brainstorm digest at the head of its answer. */
function withBrainstormDigest(tool: AgentTool): AgentTool {
  const wrapped: AgentTool = Object.create(tool);
  wrapped.execute = async (params, call) => {
    const digest = await threadSupervisorDigest(call.sessionId);
    const answer = await tool.execute(params, call);
    if (digest === null) return answer;
    await digest.tell();
    return { ...answer, text: `${digest.text}\n\n${answer.text}` };
  };
  return wrapped;
}

export const AGENT_TOOLS: readonly AgentTool[] = [
  mapTool("map_read", MAP_TOOL_SPECS.map_read, mapReadContext),
  mapTool("map_write", MAP_TOOL_SPECS.map_write, mapWriteContext),
  GIT_TOOL,
  READ_ONLY_BASH_TOOL,
  THREAD_FACTORY_TOOL,
  FEEDBACK_TOOL,
  SCOUT_TOOL,
  CONTRACT_WRITE_TOOL,
  ASK_SUPERVISOR_TOOL,
  CODER_ASK_TOOL,
  CODER_NOTE_TOOL,
  READ_DIFF_TOOL,
  BROWSER_TOOL,
  notifySupervisorTool(reviewerIds),
].map(guarded);

export const SUPERVISOR_AGENT_TOOLS: readonly AgentTool[] = [SUPERVISOR_FACTORY_TOOL, SUPERVISOR_BRAINSTORM_TOOL].map(withBrainstormDigest).map(guarded);

/** Whether `role`'s tool list (its factory tools and other tools) names `tool`; an unknown role names none. */
export function isToolOfRole(role: string, tool: string): boolean {
  if (role !== "supervisor" && !Object.hasOwn(ROLES, role)) return false;
  const { factoryTools, otherTools } = role === "supervisor" ? SUPERVISOR_TOOLS : ROLES[role as keyof typeof ROLES].tools;
  return factoryTools.includes(tool) || (Array.isArray(otherTools) && otherTools.includes(tool));
}

/** Registers `tool` in Pi; the call's cwd is the pi's own. */
export function registerAgentTool(pi: ExtensionAPI, tool: AgentTool): void {
  pi.registerTool({
    name: tool.name,
    label: tool.label,
    description: tool.description,
    promptSnippet: tool.promptSnippet,
    parameters: tool.parameters,
    async execute(_toolCallId, params: Record<string, unknown>, signal, _onUpdate, ctx) {
      const call = { cwd: process.cwd(), sessionId: ctx.sessionManager.getSessionId(), signal: signal ?? new AbortController().signal };
      const { text, isError } = await tool.execute(params, call);
      return isError ? toolError(text) : toolText(text);
    },
  });
}

/** Registers the table's tools `names` in Pi; never `factory`, whose Pi tool is `registerFactoryTool`'s. */
export function registerAgentTools(pi: ExtensionAPI, names: readonly string[]): void {
  for (const name of names) {
    const tool = AGENT_TOOLS.find((candidate) => candidate.name === name);
    if (tool === undefined || name === FACTORY_TOOL_NAME) throw new Error(`the agent tool table has no Pi tool ${name}`);
    registerAgentTool(pi, tool);
  }
}
