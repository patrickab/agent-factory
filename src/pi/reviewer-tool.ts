/**
 * The factory tools of the role children: wave and task reviewer, orchestrator, planner, architect (`factory-agent.ts`
 * loads it). A factory pi registers every role's tools once (`registerVariants`); a call reads the current agent's values
 * (`agentValue`), so a warm pi serves the next agent; `childRole` tells the roles apart by those values. A user's own
 * pi registers only `submit_verdict`.
 * - A role child with a watch (`DIFF_WATCH_ENV`) gets the watched logs' changes before each user turn (`turnDiffMessage`)
 * - `submit_verdict` is the reviewer's one way to answer (`terminate: true` ends the run); `read_diff` the one way the
 *   diff reaches it (`REVIEW_DIFF_ENV`)
 * - A wave's reviewer session is resumed for every review: each tool result older than its assignment reaches the model
 *   as a `STUB_PREFIX` line through Pi's `context` hook; the same stubs at every request keep the cached prefix
 * - A wave's reviewer (`REVIEW_WAVE_ENV`) also has `scout`, `feedback`, `notify_supervisor` and `start_fix` (`registerReviewerTools`)
 * - `bash` refuses a git command that changes the tree, the index, a branch or a remote (`changesGit`)
 * - The plan's orchestrator (`ORCHESTRATOR_PLAN_ENV`, `orchestrator.ts`) has `scout`, `feedback`, `contract_write`,
 *   `map_read`, `map_write`, `map_retire`, `module_map_write` (the repository's map, `map-tools.ts`), `add_task`, `change_task`, `retry_task`, `message_task`, `order_wave`, `ask_supervisor` and `orchestration_done`; its earlier tool results stay in its context
 * - The plan's planner (`PLANNER_PLAN_ENV`, `planner.ts`) has `scout`, `map_read`,
 *   `map_move`, `map_retire` (read in its turn's worktree), `brainstorm` with a brainstorm store and `plan_done`, which stores the execution plan and ends its turn
 * - The plan's architect (`ARCHITECT_PLAN_ENV`, `architect.ts`) has `map_read`, `contract_write` (no wave
 *   listing) and `architect_done`, which ends its turn with its decisions and each wave's contracts
 */
import { WAVE_TIERS, type Tier } from "../settings.ts";
import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { turnDiffMessage } from "./brainstorm-session.ts";
import type { DiffWatch } from "memory-store";
import { findWave, noteToSupervisor } from "../core-waves.ts";
import { wavesHolding } from "../wave-start.ts";
import { REVIEWER_FIX_CAP, startReviewerFix } from "../wave-fixes.ts";
import { orderWave } from "../core-plan.ts";
import { appendWaveEvents, listWaves, readWave } from "../waves.ts";
import { validateTaskSpecs } from "../wave-tasks.ts";
import { waveContractName, writePlanContract, writeWaveContract } from "../core-contracts.ts";
import { CONTRACT_DIR, contractKind } from "../contracts.ts";
import { ARCHITECT_DONE_TOOL, ARCHITECT_PLAN_ENV, type WaveContracts } from "../architect.ts";
import { facts } from "../store.ts";
import { mapToolContext, registerMapTools } from "./map-tools.ts";
import { ORCHESTRATION_DONE_TOOL, ORCHESTRATOR_PLAN_ENV, ORCHESTRATOR_QUESTION_TASK_ENV, ORCHESTRATOR_WAVE_ENV, ORCHESTRATOR_WORKTREE_ENV } from "../orchestrator.ts";
import { TASK_BODY_PROPERTIES } from "../task-shape.ts";
import { WAVE_TASK_FIELDS } from "../feature.ts";
import { callFactoryTool, factoryToolError } from "../factory-tool.ts";
import { DIFF_WATCH_ENV, REVIEW_DIFF_ENV, readDiffText, STUB_PREFIX } from "../review.ts";
import { readExecutionPlan, writeExecutionPlan } from "../execution-plan.ts";
import { PLANNED_WAVE, returnWaves, WAVE_RETURN } from "../feature-planner.ts";
import { PLAN_DONE_TOOL, PLANNER_BRAINSTORM_TOOL, PLANNER_PLAN_ENV, PLANNER_REPO_ENV } from "../planner.ts";
import { findBrainstorm } from "../brainstorm.ts";
import { FactoryError, isRecord } from "../util.ts";
import { registerFeedbackTool } from "./feedback-tool.ts";
import { createScoutTracker, registerScoutTool } from "./scout-tool.ts";
import { toolError, toolText } from "./tool.ts";
import { agentChildEnv, agentValue, assignmentStartedAt, isFactoryPi, REVIEW_PLAN_ENV, REVIEW_TASK_ENV, REVIEW_WAVE_ENV } from "./agent-values.ts";
import { registerVariants } from "./factory-agent.ts";

export const NOTIFY_TOOL = "notify_supervisor";
export const FIX_TOOL = "start_fix";

/** Whose reviewer this is: the wave, the task under review (null: none) and the plan store (null: none). */
export interface ReviewerIds {
  wave: string;
  task: string | null;
  plan: string | null;
}

/**
 * A git subcommand that changes the tree, the index, a branch or a remote, as a word after `git` and its global
 * options, anywhere in the command (`&&`, `;`, `|`, `$(...)`, `bash -c "..."`). A guard against a slip, not a sandbox:
 * an odd read-only command may be refused, and the worktree check after the run (`runReviewer`) is what holds the rule.
 */
const GIT_WRITE =
  /(^|[\s;&|("'`])git(\s+(-[Cc]\s+\S+|-{1,2}[\w-]+(=\S+)?))*\s+(commit|push|merge|rebase|reset|checkout|switch|restore|stash|cherry-pick|revert|am|apply|worktree|tag|clean|add|rm|mv|pull|fetch|branch\s+([^;&|]*\s)?-(d|D|m|M|-delete|-move))(?=$|[\s;&|)"'`])/;
const changesGit = (command: string): boolean => GIT_WRITE.test(command);

const failed = (error: unknown) => toolError(factoryToolError(error));
/** The body fields `change_task` passes on to `tasks.update`. */
const CHANGE_TASK_FIELDS = Object.keys(TASK_BODY_PROPERTIES).filter((field) => field !== "request");
const nonEmptyString = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value : undefined);

/** Replaces each tool result `stubOf` names a text for by that text after `STUB_PREFIX`, through Pi's `context` hook. */
function stubEarlierToolResults(pi: ExtensionAPI): void {
  pi.on("context", async (event) => {
    const startedAt = assignmentStartedAt();
    let changed = false;
    const messages = event.messages.map((message) => {
      if (message.role !== "toolResult" || message.timestamp >= startedAt) return message;
      changed = true;
      return { ...message, content: [{ type: "text" as const, text: `${STUB_PREFIX} ${message.toolName} result of an earlier review` }] };
    });
    return changed ? { messages } : undefined;
  });
}

/** An action of the orchestrator as the wave's session would take it: a ruling it settles is recorded as its decision. */
async function rulingCall(wave: string, params: Record<string, unknown>): Promise<void> {
  const { origin } = (await findWave(wave)).declaration;
  await callFactoryTool(params, "supervisor", { origin: origin ?? undefined });
}

/** The id of the wave's task `key`: its task's, or its pending spec's before it started. */
async function waveTaskId(wave: string, key: string): Promise<string> {
  const task = (await findWave(wave)).fold.tasks.find((candidate) => candidate.key === key);
  if (task === undefined) throw new FactoryError("refused", `no task ${key} in the wave`);
  return task.taskId ?? task.id;
}

/** Runs each write after the one before: Pi runs a block's calls at once, and a write may name a key written earlier in it. */
function inBlockOrder(): <T>(write: () => Promise<T>) => Promise<T> {
  let previous: Promise<unknown> = Promise.resolve();
  return (write) => {
    const next = previous.then(write);
    previous = next.catch(() => {});
    return next;
  };
}

/** The `{decision, reason}` items of `tool`'s decisions; throws naming the first incomplete one. */
function decisionEntries(raw: unknown, tool: string): { decision: string; reason: string }[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error(`${tool}: decisions must list at least one {decision, reason}, both non-empty`);
  return raw.map((item, index) => {
    const decision = nonEmptyString(isRecord(item) ? item.decision : undefined);
    const reason = nonEmptyString(isRecord(item) ? item.reason : undefined);
    const missing = [decision === undefined ? "decision" : "", reason === undefined ? "reason" : ""].filter(Boolean);
    if (missing.length > 0) throw new Error(`${tool}: decision ${index + 1} lacks a non-empty ${missing.join(" and ")}`);
    return { decision: decision as string, reason: reason as string };
  });
}

/** `contract_write`: one fact op on a contract of the plan through `write`; the orchestrator's and the architect's differ only in it. */
function registerContractWriteTool(pi: ExtensionAPI, serialized: ReturnType<typeof inBlockOrder>, write: (name: string, op: unknown) => Promise<unknown>): void {
  pi.registerTool({
    name: "contract_write",
    label: "Contract write",
    description: [
      "One memory-store op on a contract of the plan (the contract is created when new):",
      "- add, update or retire one fact of a directory contract",
      "- write_doc: the text of a document contract; a new name creates it, a later call replaces its text",
      "- The waves listing the contract work by it from then on; pending tasks read it at their start",
    ].join("\n"),
    promptSnippet: "Write a contract of the plan",
    parameters: {
      type: "object",
      required: ["name", "op"],
      properties: {
        name: { type: "string", description: "The contract's name (A-Z a-z 0-9 . _ -)" },
        op: { type: "object", description: "{op: add | update | retire | write_doc, path?, description?, text?}: path names the fact inside a directory contract; write_doc takes only text" },
      },
    } as never,
    execute: (_toolCallId, params: unknown) => serialized(async () => {
      const name = nonEmptyString(isRecord(params) ? params.name : undefined)?.replace(/\.md$/, "");
      if (name === undefined) return toolError("contract_write: name must not be empty");
      try {
        const result = await write(name, isRecord(params) ? params.op : undefined);
        return toolText(`Contract ${name} written.`, result);
      } catch (error) {
        return failed(error);
      }
    }),
  });
}

/** The plan's orchestrator's tools; `orchestration_done` ends its turn. */
function registerOrchestratorTools(pi: ExtensionAPI, ids: { wave: string; plan: string }): void {
  const serialized = inBlockOrder();
  registerScoutTool(pi, createScoutTracker({ isCoder: () => true, holds: () => false }), true);
  registerFeedbackTool(pi, { role: "orchestrator", context: async () => ({ task: null, wave: ids.wave, plan: ids.plan }) });
  pi.registerTool({
    name: ORCHESTRATION_DONE_TOOL,
    label: "Orchestration done",
    description: [
      "End your orchestrating turn: the wave then builds.",
      "- Call it exactly once, as your last action; also when add_task held tasks or order_wave queued the wave",
      "- The decisions are stored as a fact of the wave's own contract, read by its coders, its reviewer and the next orchestrating session",
    ].join("\n"),
    promptSnippet: "End the orchestrating turn with a summary and the wave's decisions",
    parameters: {
      type: "object",
      required: ["summary", "decisions"],
      properties: {
        summary: { type: "string", description: "What the wave builds and why, short" },
        decisions: {
          type: "array",
          minItems: 1,
          description: "The wave's decisions, each with the reason a later reader needs not to undo it",
          items: { type: "object", required: ["decision", "reason"], properties: { decision: { type: "string" }, reason: { type: "string" } } },
        },
      },
    } as never,
    execute: (_toolCallId, params: unknown) => serialized(async () => {
      const summary = nonEmptyString(isRecord(params) ? params.summary : undefined);
      if (summary === undefined) return toolError(`${ORCHESTRATION_DONE_TOOL}: summary must not be empty`);
      try {
        const decisions = decisionEntries(isRecord(params) ? params.decisions : undefined, ORCHESTRATION_DONE_TOOL).map(({ decision, reason }) => `- ${decision}\n  Why: ${reason}`);
        const name = waveContractName((await findWave(ids.wave)).declaration.tag);
        const isNewFact = (await facts(ids.plan, `${CONTRACT_DIR}/${name}/decisions`)).length === 0;
        const description = isNewFact ? { description: "The wave's decisions and their reasons" } : {};
        await writeWaveContract(ids.wave, ids.plan, name, { op: "add", path: "decisions", ...description, text: decisions.join("\n") });
      } catch (error) {
        return failed(error);
      }
      return { ...toolText("Orchestration recorded.", { summary }), terminate: true };
    }),
  });
  registerContractWriteTool(pi, serialized, (name, op) => writeWaveContract(ids.wave, ids.plan, name, op));
  registerMapTools(pi, ["map_read", "map_write", "map_retire", "module_map_write"], async () => mapToolContext(requiredValue(ORCHESTRATOR_WORKTREE_ENV, "orchestrator"), "orchestrator"));
  pi.registerTool({
    name: "add_task",
    label: "Add task",
    description: [
      "Add a task to the wave; it starts as soon as the tasks of after are done.",
      "- tests is required: its empty lists mean no test",
      "- Refused like waves.add: a title that is no conventional commit, files overlapping a task of the wave it does not wait for",
      "- Files an open wave not ordered with this one holds: the task is not added but recorded as held; the wave does not review, and you get a turn on it once those waves are merged or cancelled",
    ].join("\n"),
    promptSnippet: "Add a task to the wave; it starts at once",
    parameters: {
      type: "object",
      required: ["key", "title", "change", "files", "tests"],
      properties: {
        key: WAVE_TASK_FIELDS.key,
        title: WAVE_TASK_FIELDS.title,
        change: TASK_BODY_PROPERTIES.change,
        contracts: TASK_BODY_PROPERTIES.contracts,
        facts: TASK_BODY_PROPERTIES.facts,
        tests: TASK_BODY_PROPERTIES.tests,
        files: WAVE_TASK_FIELDS.files,
        after: WAVE_TASK_FIELDS.after,
        model: WAVE_TASK_FIELDS.model,
        role: WAVE_TASK_FIELDS.role,
        replaces: { ...WAVE_TASK_FIELDS.replaces, description: "A ruling on a blocked task: its key; that task is cancelled and this one takes its place in every after" },
      },
    } as never,
    execute: (_toolCallId, params: unknown) => serialized(async () => {
      if (!isRecord(params) || typeof params.change !== "string") return toolError("add_task: a task is written with change and tests, not with request");
      try {
        const files = isRecord(params) && Array.isArray(params.files) && params.files.every((file) => typeof file === "string") ? (params.files as string[]) : undefined;
        const holders = files === undefined ? [] : await wavesHolding(ids.wave, files);
        if (holders.length > 0) {
          validateTaskSpecs([params], (await readWave(ids.wave)).fold.tasks);
          const key = String((params as Record<string, unknown>).key);
          await appendWaveEvents(ids.wave, [{ kind: "held", key, by: holders.map((holder) => holder.id) }]);
          const tags = holders.map((holder) => holder.tag).join(", ");
          return toolText(
            `Task ${key} not added: the open waves ${tags} hold its files. The wave does not review; you get a turn on it once they are merged or cancelled, and write the task then from the code as it is then. Go on with the tasks that can be added and end the turn with ${ORCHESTRATION_DONE_TOOL}; do not wait.`,
            { held: key, by: holders },
          );
        }
        await rulingCall(ids.wave, { action: "waves.add", id: ids.wave, tasks: [params] });
        return toolText("Task added; it starts once what it waits for is done. Go on with the next.");
      } catch (error) {
        return failed(error);
      }
    }),
  });
  pi.registerTool({
    name: "order_wave",
    label: "Order wave",
    description: "Queue a wave of the plan after other waves: it starts on the target's tip once they are merged and gets its orchestrating turn then. The supervisor is told your reason. Refused for a wave with a started task or one of another plan.",
    promptSnippet: "Queue a wave of the plan after other waves",
    parameters: {
      type: "object",
      required: ["after", "why"],
      properties: {
        wave: { type: "string", description: "Tag, id or unique id prefix of a wave of the plan, default the wave of this turn" },
        after: { type: "array", items: { type: "string" }, description: "Tags or ids of the waves it waits for" },
        why: { type: "string", description: "Why it waits, for the supervisor" },
      },
    } as never,
    execute: (_toolCallId, params: unknown) => serialized(async () => {
      const record = isRecord(params) ? params : {};
      const why = nonEmptyString(record.why);
      const after = Array.isArray(record.after) && record.after.every((name) => typeof name === "string") ? (record.after as string[]) : undefined;
      if (why === undefined || after === undefined) return toolError("order_wave: why must not be empty and after must be a list of tags or ids");
      try {
        const named = nonEmptyString(record.wave);
        const newestOfTag = named === undefined ? undefined : (await listWaves()).filter((file) => file.fold.tag === named && file.fold.stage !== "cancelled").at(-1);
        const wave = newestOfTag ?? (await findWave(named ?? ids.wave));
        if (wave.declaration.plan !== ids.plan) return toolError(`order_wave: wave ${wave.fold.tag} is not of this plan`);
        await orderWave(wave.fold.id, after, why, agentChildEnv());
        return toolText(`Wave ${wave.fold.tag} queued: it starts on the target's tip once those waves are merged and gets its orchestrating turn then. The supervisor is told.`);
      } catch (error) {
        return failed(error);
      }
    }),
  });
  pi.registerTool({
    name: "change_task",
    label: "Change task",
    description: "Change fields of a task of this wave: each given field replaces that field whole. A pending task gets them; the coder of a started one is sent the changed parts. Refused without at least one field.",
    promptSnippet: "Change a task's fields",
    parameters: {
      type: "object",
      required: ["key"],
      properties: {
        key: { type: "string", description: "The task's key" },
        change: TASK_BODY_PROPERTIES.change,
        contracts: TASK_BODY_PROPERTIES.contracts,
        facts: TASK_BODY_PROPERTIES.facts,
        tests: TASK_BODY_PROPERTIES.tests,
      },
    } as never,
    execute: (_toolCallId, params: unknown) => serialized(async () => {
      const record = isRecord(params) ? params : {};
      const key = nonEmptyString(record.key);
      const fields = Object.fromEntries(CHANGE_TASK_FIELDS.filter((field) => record[field] !== undefined).map((field) => [field, record[field]]));
      if (key === undefined || Object.keys(fields).length === 0) return toolError(`change_task: give the key and at least one of ${CHANGE_TASK_FIELDS.join(", ")}`);
      try {
        await waveTaskId(ids.wave, key);
        await rulingCall(ids.wave, { action: "tasks.update", wave: ids.wave, key, ...fields });
        return toolText(`Task ${key} has the new ${Object.keys(fields).join(", ")}; the coder of a started task was told what changed.`);
      } catch (error) {
        return failed(error);
      }
    }),
  });
  pi.registerTool({
    name: "retry_task",
    label: "Retry task",
    description: "A ruling on a blocked task: another round of its coder, who gets your message.",
    promptSnippet: "Give a blocked task another round",
    parameters: { type: "object", required: ["key", "message"], properties: { key: { type: "string", description: "The blocked task's key" }, message: { type: "string", description: "What its coder does differently, self-contained" } } } as never,
    execute: (_toolCallId, params: unknown) => serialized(async () => {
      const key = nonEmptyString(isRecord(params) ? params.key : undefined);
      const message = nonEmptyString(isRecord(params) ? params.message : undefined);
      if (key === undefined || message === undefined) return toolError("retry_task: key and message must not be empty");
      try {
        const id = await waveTaskId(ids.wave, key);
        await rulingCall(ids.wave, { action: "tasks.retry", id });
        await rulingCall(ids.wave, { action: "tasks.message", id, text: message });
        return toolText(`Task ${key} retried with your message.`);
      } catch (error) {
        return failed(error);
      }
    }),
  });
  pi.registerTool({
    name: "message_task",
    label: "Message task",
    description: "Send the coder of a started task of this wave a message, nothing else: no field changes, no retry. Refused like tasks.message: a task not started, merging or done, or a wave past building.",
    promptSnippet: "Tell a started task's coder a change",
    parameters: { type: "object", required: ["key", "message"], properties: { key: { type: "string", description: "The started task's key" }, message: { type: "string", description: "What changes for its coder, self-contained" } } } as never,
    execute: (_toolCallId, params: unknown) => serialized(async () => {
      const key = nonEmptyString(isRecord(params) ? params.key : undefined);
      const message = nonEmptyString(isRecord(params) ? params.message : undefined);
      if (key === undefined || message === undefined) return toolError("message_task: key and message must not be empty");
      try {
        const id = await waveTaskId(ids.wave, key);
        await rulingCall(ids.wave, { action: "tasks.message", id, text: message });
        return toolText(`Task ${key}'s coder got your message.`);
      } catch (error) {
        return failed(error);
      }
    }),
  });
  pi.registerTool({
    name: "ask_supervisor",
    label: "Ask supervisor",
    description: "Ask the supervisor what the owner wants. It returns at once; the answer reaches you at the start of your next turn on the wave. In a turn on a coder's question it passes that question on: the supervisor answers the coder.",
    promptSnippet: "Ask the supervisor what the owner wants",
    parameters: { type: "object", required: ["question"], properties: { question: { type: "string", description: "The question, self-contained" } } } as never,
    async execute(_toolCallId, params: unknown) {
      const question = nonEmptyString(isRecord(params) ? params.question : undefined);
      if (question === undefined) return toolError("ask_supervisor: question must not be empty");
      try {
        // In a turn on a coder's question, that coder waits for the supervisor's answer.
        await noteToSupervisor(ids.wave, question, agentValue(ORCHESTRATOR_QUESTION_TASK_ENV) ?? null, "orchestrator");
        return toolText("The supervisor gets the question. Go on with what does not depend on it.");
      } catch (error) {
        return failed(error);
      }
    },
  });
}

/** `scout`, `feedback`, `notify_supervisor` and `start_fix` of a wave's reviewer; none ends the review. */
export function registerReviewerTools(pi: ExtensionAPI, ids: ReviewerIds): void {
  registerScoutTool(pi, createScoutTracker({ isCoder: () => true, holds: () => false }), true);
  registerFeedbackTool(pi, {
    role: "reviewer",
    context: async () => ({ task: ids.task, wave: ids.wave, plan: ids.plan }),
  });
  pi.registerTool({
    name: NOTIFY_TOOL,
    label: "Notify supervisor",
    description:
      "Tell the supervisor something about the plan while the wave can still be changed (a contract that does not fit, a task the wave lacks). One notice, as information; it returns at once and the review goes on.",
    promptSnippet: "Tell the supervisor something about the plan; the review goes on",
    parameters: { type: "object", required: ["text"], properties: { text: { type: "string", description: "What the supervisor should know, short" } } } as never,
    async execute(_toolCallId, params: unknown) {
      const value = nonEmptyString(isRecord(params) ? params.text : undefined);
      if (value === undefined) return toolError(`${NOTIFY_TOOL}: text must not be empty`);
      try {
        await noteToSupervisor(ids.wave, value, ids.task);
        return toolText("The supervisor gets the notice. Go on with the review.");
      } catch (error) {
        return failed(error);
      }
    },
  });
  pi.registerTool({
    name: FIX_TOOL,
    label: "Start fix",
    description: [
      "Add a `fix:` task to the wave: a coder writes the change and you review it like every task; it starts at once.",
      `- Refused beyond ${REVIEWER_FIX_CAP} per wave: tell the supervisor with ${NOTIFY_TOOL} instead`,
      "- Runs on the last tier of roles.coder unless model names a lighter one; a heavier one only for a fix that needs design (a new interface, a change across modules)",
    ].join("\n"),
    promptSnippet: "Start a fix: task in the wave for a coder",
    parameters: {
      type: "object",
      required: ["title", "request"],
      properties: {
        title: { type: "string", description: "A conventional commit title, e.g. `fix(api): handle empty input`" },
        request: { type: "string", description: "The complete request for the task's coder, who sees nothing else" },
        model: { type: "string", enum: [...WAVE_TIERS], description: "The coder's tier, one of roles.coder; default its last" },
      },
    } as never,
    async execute(_toolCallId, params: unknown) {
      const title = nonEmptyString(isRecord(params) ? params.title : undefined);
      const request = nonEmptyString(isRecord(params) ? params.request : undefined);
      if (title === undefined || request === undefined) return toolError(`${FIX_TOOL}: title and request must not be empty`);
      try {
        const model = isRecord(params) && WAVE_TIERS.includes(params.model as Tier) ? (params.model as Tier) : undefined;
        const key = await startReviewerFix(ids.wave, { title, request, ...(model ? { model } : {}) });
        return toolText(`Task ${key} added to the wave; it starts at once. Go on with the review.`, { key });
      } catch (error) {
        return failed(error);
      }
    },
  });
}

const parameters = {
  type: "object",
  required: ["findings"],
  properties: {
    findings: {
      type: "array",
      description: "Every problem found, an empty list when the change is fine",
      items: {
        type: "object",
        required: ["file", "line", "severity", "text"],
        properties: {
          file: { type: "string", description: "Path relative to the repository root" },
          line: {
            anyOf: [{ type: "integer" }, { type: "null" }],
            description: "Line in the new version of the file, null when no single line applies",
          },
          severity: {
            type: "string",
            enum: ["blocker", "major", "minor"],
            description: "blocker: breaks the task or the build. major: a real bug or a missed requirement. Only these reject. minor: everything else; stored, it never rejects",
          },
          text: { type: "string", description: "What breaks and why, one or two sentences" },
        },
      },
    },
  },
};

/** The planner's tools; a stored `plan_done` ends its turn. */
function registerPlannerTools(pi: ExtensionAPI, store: () => string): void {
  registerPlannerBrainstorm(pi);
  // A warm pi's planner of another repository: registered again with that repository's brainstorm.
  pi.on("session_start", () => registerPlannerBrainstorm(pi));
  registerScoutTool(pi, createScoutTracker({ isCoder: () => true, holds: () => false }), true);
  registerMapTools(pi, ["map_read", "map_move", "map_retire"], () => mapToolContext(process.cwd(), "planner"));
  pi.registerTool({
    name: PLAN_DONE_TOOL,
    label: "Plan done",
    description: [
      "End your planning turn: store the waves not started, whole and in order.",
      "- The factory declares each wave once every wave it comes after is merged",
      "- An invalid plan is refused with the rule it breaks: correct it and call again",
    ].join("\n"),
    promptSnippet: "Store the execution plan and end the planning turn",
    parameters: {
      type: "object",
      required: ["waves", "architect"],
      properties: {
        waves: { type: "array", items: PLANNED_WAVE, description: "The waves not started, in order, whole" },
        architect: {
          type: "boolean",
          description: "true: the architect writes the contracts between waves not started before any of them is declared",
        },
        returns: {
          type: "array",
          items: WAVE_RETURN,
          description: "Started waves returned to their orchestrators, each with its changed requirement, whole. Refused for a wave in review or merging or without an orchestrator",
        },
      },
    } as never,
    async execute(_toolCallId, params: unknown) {
      try {
        const architect = isRecord(params) && params.architect === true;
        const { plan } = await writeExecutionPlan(store(), isRecord(params) ? params.waves : undefined, "planner", architect);
        const returns = isRecord(params) && Array.isArray(params.returns) ? (params.returns as { wave: string; requirement: string }[]) : [];
        const returned = await returnWaves(store(), returns, { env: agentChildEnv() });
        const returnedText = returned.length > 0 ? ` Returned to their orchestrators: ${returned.join(", ")}.` : "";
        return { ...toolText(`Execution plan stored: ${plan.waves.length} waves.${returnedText}`, {}), terminate: true };
      } catch (error) {
        return failed(error);
      }
    },
  });
}

/** The architect's tools; a successful `architect_done` ends its turn with its decisions and waves as details. */
function registerArchitectTools(pi: ExtensionAPI, store: () => string): void {
  const serialized = inBlockOrder();
  registerMapTools(pi, ["map_read"], () => mapToolContext(process.cwd(), "architect"));
  registerContractWriteTool(pi, serialized, (name, op) => writePlanContract(store(), name, op));
  const names = { type: "array", items: { type: "string" } };
  pi.registerTool({
    name: ARCHITECT_DONE_TOOL,
    label: "Architect done",
    description: "End your turn: your decisions with their reasons, and per wave of the execution plan the contracts it provides and consumes. Refused for a tag not in the current execution plan or a contract the plan's store lacks: write it with contract_write first.",
    promptSnippet: "Store the architect's decisions and each wave's contracts, ending the turn",
    parameters: {
      type: "object",
      required: ["decisions", "waves"],
      properties: {
        decisions: {
          type: "array",
          minItems: 1,
          description: "Your decisions, each with the reason a later reader needs not to undo it",
          items: { type: "object", required: ["decision", "reason"], properties: { decision: { type: "string" }, reason: { type: "string" } } },
        },
        waves: {
          type: "array",
          description: "Per wave: its tag in the execution plan and the names of the contracts it provides and consumes",
          items: { type: "object", required: ["tag", "provides", "consumes"], properties: { tag: { type: "string" }, provides: names, consumes: names } },
        },
      },
    } as never,
    execute: (_toolCallId, params: unknown) => serialized(async () => {
      try {
        const decisions = decisionEntries(isRecord(params) ? params.decisions : undefined, ARCHITECT_DONE_TOOL);
        const waves = await architectWaves(store(), isRecord(params) ? params.waves : undefined);
        return { ...toolText(`Architecture recorded for ${waves.length} waves.`, { decisions, waves }), terminate: true };
      } catch (error) {
        return failed(error);
      }
    }),
  });
}

/** `architect_done`'s waves, checked: tags of the current execution plan, contract names the store holds. */
async function architectWaves(store: string, raw: unknown): Promise<WaveContracts[]> {
  if (!Array.isArray(raw)) throw new FactoryError("invalid", `${ARCHITECT_DONE_TOOL}: waves must be a list of {tag, provides, consumes}`);
  const tags = new Set((await readExecutionPlan(store))?.waves.map((wave) => wave.tag) ?? []);
  const isNameList = (value: unknown): value is string[] => Array.isArray(value) && value.every((name) => typeof name === "string");
  const waves: WaveContracts[] = [];
  for (const item of raw) {
    const tag = isRecord(item) ? item.tag : undefined;
    if (typeof tag !== "string" || !tags.has(tag)) throw new FactoryError("invalid", `${ARCHITECT_DONE_TOOL}: ${String(tag)} is no entry of the current execution plan`);
    if (!isNameList(item.provides) || !isNameList(item.consumes)) throw new FactoryError("invalid", `${ARCHITECT_DONE_TOOL}: wave ${tag} needs provides and consumes, lists of contract names`);
    for (const name of [...item.provides, ...item.consumes]) {
      if ((await contractKind(store, name)) === null) throw new FactoryError("invalid", `${ARCHITECT_DONE_TOOL}: the store ${store} has no contract ${name}; write it with contract_write first`);
    }
    waves.push({ tag, provides: item.provides, consumes: item.consumes });
  }
  return waves;
}

/** The planner's brainstorm tool when its repository has a brainstorm store; findBrainstorm, never openBrainstorm: a planner turn creates none. */
function registerPlannerBrainstorm(pi: ExtensionAPI): void {
  const repo = agentValue(PLANNER_REPO_ENV);
  const brainstorm = repo ? findBrainstorm(repo) : undefined;
  if (brainstorm) pi.registerTool(brainstorm.role("planner").tool(PLANNER_BRAINSTORM_TOOL));
}

/** The value `name` of the current agent; refused when the agent is not one that has it. */
function requiredValue(name: string, role: string): string {
  const value = agentValue(name);
  if (!value) throw new FactoryError("refused", `only the ${role} has this tool (no ${name})`);
  return value;
}

// Read at each use: a warm pi runs another agent at its next assignment.
const orchestratorIds = {
  get wave() {
    return requiredValue(ORCHESTRATOR_WAVE_ENV, "orchestrator");
  },
  get plan() {
    return requiredValue(ORCHESTRATOR_PLAN_ENV, "orchestrator");
  },
};
const reviewerIds: ReviewerIds = {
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

const CHILD_ROLES = ["reviewer", "orchestrator", "architect", "planner"] as const;
type ChildRole = (typeof CHILD_ROLES)[number];

/** Which role child the current values name; the task reviewer is a `reviewer` without a wave. */
function childRole(): ChildRole {
  if (agentValue(ORCHESTRATOR_PLAN_ENV) && agentValue(ORCHESTRATOR_WAVE_ENV)) return "orchestrator";
  if (agentValue(ARCHITECT_PLAN_ENV)) return "architect";
  if (agentValue(PLANNER_PLAN_ENV)) return "planner";
  return "reviewer";
}

/** The reviewer's tools; outside a factory pi only `submit_verdict`. */
function registerReviewTools(pi: ExtensionAPI): void {
  const isFactory = isFactoryPi();
  stubEarlierToolResults(pi);
  if (isFactory) {
    pi.registerTool({
      name: "read_diff",
      label: "Read diff",
      description: "The diff under review: every changed path first, then the patch (lockfiles last). paths: only these files or directories.",
      promptSnippet: "Read the diff under review",
      parameters: { type: "object", properties: { paths: { type: "array", items: { type: "string" }, description: "Only these files or directories" } } },
      async execute(_toolCallId, params) {
        const { paths } = params as { paths?: string[] };
        const diffFile = agentValue(REVIEW_DIFF_ENV);
        if (!diffFile) return toolError("read_diff: this agent reviews no diff");
        return toolText(readDiffText(readFileSync(diffFile, "utf8"), paths), {});
      },
    });
  }
  pi.registerTool({
    name: "submit_verdict",
    label: "Submit verdict",
    description: "Submit the final review verdict: every finding, an empty list when the change is fine. Call it exactly once, as your last action.",
    promptSnippet: "Submit the final review verdict as a terminating tool call",
    parameters,
    async execute(_toolCallId, params) {
      return { ...toolText("Verdict recorded.", { findings: (params as { findings: unknown }).findings }), terminate: true };
    },
  });
  if (isFactory) registerReviewerTools(pi, reviewerIds);
}

const REGISTER_CHILD_ROLE: Record<ChildRole, (pi: ExtensionAPI) => void> = {
  reviewer: registerReviewTools,
  orchestrator: (pi) => registerOrchestratorTools(pi, orchestratorIds),
  architect: (pi) => registerArchitectTools(pi, () => requiredValue(ARCHITECT_PLAN_ENV, "architect")),
  planner: (pi) => registerPlannerTools(pi, () => requiredValue(PLANNER_PLAN_ENV, "planner")),
};

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", (event) => {
    if (event.toolName === "bash" && changesGit(String((event.input as { command?: unknown }).command))) {
      return { block: true, reason: "Refused: you never change the worktree, the index, a branch or a remote; you read and give instructions." };
    }
    return undefined;
  });
  pi.on("before_agent_start", async (event, ctx) => {
    const diffWatch = agentValue(DIFF_WATCH_ENV);
    if (!diffWatch || event.messageType !== "user") return undefined;
    const message = await turnDiffMessage(JSON.parse(diffWatch) as DiffWatch, ctx.sessionManager.getBranch());
    return message === undefined ? undefined : { message };
  });
  // A factory pi serves every role; a user's own pi has no values, so only the bare reviewer's verdict tool.
  const roles = isFactoryPi() ? CHILD_ROLES : (["reviewer"] as const);
  registerVariants(pi, roles, childRole, (role, rolePi) => REGISTER_CHILD_ROLE[role](rolePi));
}
