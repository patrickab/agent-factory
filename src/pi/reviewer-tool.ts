/**
 * The factory tools of the role children: the wave's reviewer, orchestrator, architect (`factory-agent.ts`
 * loads it). A factory pi registers every role's tools once (`registerVariants`); a call reads the current agent's values
 * (`agentValue`), so a warm pi serves the next agent; `childRole` tells the roles apart by those values. A user's own
 * pi registers only `submit_verdict`.
 * - `submit_verdict` is the reviewer's one way to answer (`terminate: true` ends the run); `read_diff` the one way the
 *   diff reaches it (`REVIEW_DIFF_ENV`)
 * - A wave's reviewer session is resumed for every review: each tool result older than its assignment reaches the model
 *   as a `STUB_PREFIX` line through Pi's `context` hook; the same stubs at every request keep the cached prefix
 * - A wave's reviewer (`REVIEW_WAVE_ENV`) also has `scout`, `feedback`, and `notify_supervisor` (`registerReviewerTools`),
 *   and in a factory pi `factory` for the actions its role row lists (`waves.table`)
 * - `bash` refuses a command that writes (`read-only-bash.ts`)
 * - The plan's orchestrator (`ORCHESTRATOR_PLAN_ENV`, `orchestrator.ts`) has `factory` (its own wave's tasks, `factory-tool.ts`),
 *   `scout`, `feedback`, `contract_write`, `map_read` (the repository's map, `map-tools.ts`), `ask_supervisor`
 *   and `orchestration_done`; its earlier tool results stay in its context. Each closing entry but `breaking` carries an
 *   audience: the closing's lists hold every entry's text, its `owner_notes` only the owner's (contract owner-notes)
 * - The orchestrator is told once per crossing of `ORCHESTRATOR_NOTICE_TOKENS` output tokens since its last result
 *   (`registerOutputNotice`); no stop
 * - The plan's architect (`ARCHITECT_PLAN_ENV`, `architect.ts`) has `map_read`, `contract_write` (no wave
 *   listing) and `architect_done`, which ends its turn with its decisions and each specification's contracts
 */
import { readFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { arr, bool, int, map, nullable, obj, oneOf, opt, str, unknown, type Static } from "@earendil-works/pi-schema";
import { findWave, noteToSupervisor } from "../wave/wave-store.ts";
import { waveContractName, writePlanContract, writeWaveContract } from "../wave/contracts.ts";
import { CONTRACT_DIR, contractKind, decisionsFactText, type WaveDecision } from "../wave/contracts.ts";
import type { SpecificationContracts } from "../answers.ts";
import { ARCHITECT_DONE_TOOL, ARCHITECT_PLAN_ENV } from "../plan/architect.ts";
import { facts } from "../base/store.ts";
import { mapToolContext, registerMapTools } from "./map-tools.ts";
import { headCommit } from "repo-map";
import { ORCHESTRATION_DONE_TOOL, ORCHESTRATOR_PLAN_ENV, ORCHESTRATOR_QUESTION_TASK_ENV, ORCHESTRATOR_WAVE_ENV, ORCHESTRATOR_WORKTREE_ENV, type OrchestrationClosing } from "../wave/orchestrator.ts";
import type { OwnerNoteSection } from "../wave/wave-record.ts";
import { factoryToolError } from "../views/agent-view.ts";
import { REVIEW_DIFF_ENV, readDiffText, STUB_PREFIX } from "../task/reviewer.ts";
import { errorText, FactoryError, isRecord } from "../base/util.ts";
import { DECISION_ASK_PARAMS, decisionAsk, renderDecisionAsk } from "../base/decision-ask.ts";
import { registerFeedbackTool } from "./feedback-tool.ts";
import { guardReadOnlyBash } from "./read-only-bash.ts";
import { createScoutTracker, registerScoutTool } from "./scout-tool.ts";
import { FACTORY_TOOL_NAME, registerFactoryTool, toolError, toolText } from "./tool.ts";
import { callsTool, outputSpan, type SessionEntry } from "../task/output-limits.ts";
import { agentValue, assignmentStartedAt, isFactoryPi, REVIEW_PLAN_ENV, REVIEW_TASK_ENV, REVIEW_WAVE_ENV } from "./agent-values.ts";
import { registerVariants } from "./factory-agent.ts";

export const NOTIFY_TOOL = "notify_supervisor";

/** Whose reviewer this is: the wave, the task under review (null: none) and the plan store (null: none). */
export interface ReviewerIds {
  wave: string;
  task: string | null;
  plan: string | null;
}

const failed = (error: unknown) => toolError(factoryToolError(error));
const isBlank = (value: string) => value.trim() === "";
/** The non-blank strings of an optional list param ([] when absent). */
const stringList = (values: readonly string[] | undefined): string[] => (values ?? []).filter((value) => !isBlank(value));
const AUDIENCES = ["owner", "internal"];
/** The closing's audience-marked lists, each with its owner-notes section, in the order `owner_notes` lists them. */
const OWNER_NOTE_SECTIONS = { owner_changes: "can_do", deviations: "differs", limits: "limits", follow_ups: "open" } as const satisfies Record<string, OwnerNoteSection>;

const DECISION = obj({ decision: str(), reason: str() });
const CONTRACT_NAMES = arr(str());

const CONTRACT_WRITE_PARAMS = obj({
  name: str({ description: "The contract's name (A-Z a-z 0-9 . _ -)" }),
  op: map(unknown(), {
    description:
      "{op: add | update | retire | write_doc, path?, id?, description?, text?}: path names the fact inside a directory contract; id is needed for update/retire only when the path holds several facts; description is optional, a new fact path gets a default; write_doc takes only text",
  }),
});

// A plain string, checked in `closingOf`: a refusal there names the field with a valid example.
const AUDIENCE = str({
  description: "owner: the owner sees, uses or must decide it (it goes into the plan's owner notes); internal: how the factory or the code is built",
});
const entries = (description: string, options: { maxItems?: number } = {}) =>
  opt(arr(obj({ text: str(), audience: AUDIENCE }), { ...options, description: `${description}; each {text, audience}` }));

const ORCHESTRATION_DONE_PARAMS = obj({
  summary: str({ description: "What the wave builds and why, short" }),
  decisions: arr(DECISION, { minItems: 1, description: "The wave's decisions, each with the reason a later reader needs not to undo it" }),
  deviations: entries("Each requirement not met or met differently, with its reason"),
  owner_changes: entries("What the owner sees or does differently and how to try it, one line each"),
  breaking: opt(arr(str(), { description: "Removed or renamed actions, fields, events, stored formats" })),
  follow_ups: entries("Work the goal leaves for later", { maxItems: 2 }),
  limits: entries("Limits and risks the owner meets in use"),
});
type OrchestrationDoneParams = Static<typeof ORCHESTRATION_DONE_PARAMS>;

/** The closing `params` give, without its summary; throws naming the first entry without a valid audience. */
function closingOf(params: OrchestrationDoneParams): Omit<OrchestrationClosing, "summary"> {
  const lists = Object.entries(OWNER_NOTE_SECTIONS).map(([name, section]) => {
    const given = params[name as keyof typeof OWNER_NOTE_SECTIONS] ?? [];
    given.forEach(({ audience }, index) => {
      if (AUDIENCES.includes(audience)) return;
      throw new Error(`${ORCHESTRATION_DONE_TOOL}: ${name}[${index}].audience must be "owner" or "internal", e.g. {"text": "waves.retry now resumes a blocked wave", "audience": "owner"}`);
    });
    return { name, section, given: given.filter(({ text }) => !isBlank(text)) };
  });
  const texts = Object.fromEntries(lists.map(({ name, given }) => [name, given.map(({ text }) => text)])) as Record<keyof typeof OWNER_NOTE_SECTIONS, string[]>;
  const owner_notes = lists.flatMap(({ section, given }) => given.filter(({ audience }) => audience === "owner").map(({ text }) => ({ section, text })));
  return { ...texts, breaking: stringList(params.breaking), owner_notes };
}

const QUESTION_PARAMS = obj({
  question: str({ description: "The question, self-contained; one line in a structured ask" }),
  ...DECISION_ASK_PARAMS,
});
const NOTIFY_PARAMS = obj({ text: str({ description: "What the supervisor should know, short" }) });
const READ_DIFF_PARAMS = obj({ paths: opt(arr(str(), { description: "Only these files or directories" })) });

const VERDICT_PARAMS = obj({
  findings: arr(
    obj({
      file: str({ description: "Path relative to the repository root" }),
      line: nullable(int(), { description: "Line in the new version of the file, null when no single line applies" }),
      severity: oneOf(["blocker", "major", "minor"], {
        description: "blocker: breaks the task or the build. major: a real bug or a missed requirement. Only these reject. minor: everything else; stored, it never rejects",
      }),
      text: str({ description: "What breaks and why, one or two sentences" }),
      unchanged: opt(bool({ description: "true when this finding is that the file is missing from the change or unchanged: the factory checks it against the change's paths" })),
    }),
    { description: "Every problem found, an empty list when the change is fine" },
  ),
});

const ARCHITECT_DONE_PARAMS = obj({
  decisions: arr(DECISION, { minItems: 1, description: "Your decisions, each with the reason a later reader needs not to undo it" }),
  specifications: arr(obj({ specification: str(), provides: CONTRACT_NAMES, consumes: CONTRACT_NAMES }), {
    description: "Per specification: its id (`specification-<n>`) and the names of the contracts it provides and consumes",
  }),
});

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

/** Runs each write after the one before: Pi runs a block's calls at once, and a write may name a key written earlier in it. */
function inBlockOrder(): <T>(write: () => Promise<T>) => Promise<T> {
  let previous: Promise<unknown> = Promise.resolve();
  return (write) => {
    const next = previous.then(write);
    previous = next.catch(() => {});
    return next;
  };
}

/** `tool`'s decisions; throws naming the first incomplete one. */
function decisionEntries(decisions: WaveDecision[], tool: string): WaveDecision[] {
  if (decisions.length === 0) throw new Error(`${tool}: decisions must list at least one {decision, reason}, both non-empty`);
  decisions.forEach(({ decision, reason }, index) => {
    const missing = [isBlank(decision) ? "decision" : "", isBlank(reason) ? "reason" : ""].filter(Boolean);
    if (missing.length > 0) throw new Error(`${tool}: decision ${index + 1} lacks a non-empty ${missing.join(" and ")}`);
  });
  return decisions;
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
    parameters: CONTRACT_WRITE_PARAMS,
    execute: (_toolCallId, params: Static<typeof CONTRACT_WRITE_PARAMS>) => serialized(async () => {
      const name = params.name.replace(/\.md$/, "");
      if (isBlank(name)) return toolError("contract_write: name must not be empty");
      try {
        const result = await write(name, params.op);
        const fact = isRecord(result) && isRecord(result.fact) ? result.fact : undefined;
        return toolText(fact === undefined ? `Contract ${name} written.` : `Contract ${name} written: ${String(fact.path)}, fact id ${String(fact.id)}.`, result);
      } catch (error) {
        return failed(error);
      }
    }),
  });
}

export const ORCHESTRATOR_NOTICE_TOKENS = 40_000;
export const ORCHESTRATOR_NOTICE_TYPE = "factory-orchestrator-notice";
const ORCHESTRATOR_RESULT_TOOLS = [FACTORY_TOOL_NAME, "contract_write", "ask_supervisor", ORCHESTRATION_DONE_TOOL];

/** An orchestrator's span of output opens with a prompt or a call that returns a result. */
const opensOrchestratorSpan = (entry: SessionEntry): boolean =>
  callsTool(entry, ORCHESTRATOR_RESULT_TOOLS) || (entry.type === "message" && isRecord(entry.message) && entry.message.role === "user");

/** Tells the orchestrator once per crossing, before its next model turn, to submit what it has or ask the supervisor. */
export function registerOutputNotice(pi: ExtensionAPI): void {
  pi.on("turn_end", (event, ctx) => {
    const span = outputSpan(ctx.sessionManager.getBranch(), opensOrchestratorSpan, ORCHESTRATOR_NOTICE_TYPE);
    // An agent that made no tool call ends its turn: there is no next model turn to tell.
    const isDue = event.outcome === "completed" && event.toolResults.length > 0 && !span.isTold && span.tokens >= ORCHESTRATOR_NOTICE_TOKENS;
    if (!isDue) return;
    const text = `You have written ${ORCHESTRATOR_NOTICE_TOKENS} output tokens since your last result. Submit what you have through ${ORCHESTRATION_DONE_TOOL}, or ask the supervisor through ask_supervisor.`;
    return { entries: [...event.entries, { type: "custom_message" as const, customType: ORCHESTRATOR_NOTICE_TYPE, content: text, display: true }], continue: true };
  });
}

/** The plan's orchestrator's tools; `orchestration_done` ends its turn. */
function registerOrchestratorTools(pi: ExtensionAPI, ids: { wave: string; plan: string }): void {
  const serialized = inBlockOrder();
  registerOutputNotice(pi);
  registerFactoryTool(pi);
  // A warm pi serves the next agent: the factory tool's schema follows the assigned role.
  pi.on("session_start", () => registerFactoryTool(pi));
  registerScoutTool(pi, createScoutTracker({ isCoder: () => true, holds: () => false }), true);
  registerFeedbackTool(pi, { role: "orchestrator", context: async () => ({ task: null, wave: ids.wave, plan: ids.plan }) });
  pi.registerTool({
    name: ORCHESTRATION_DONE_TOOL,
    label: "Orchestration done",
    description: [
      "End your orchestrating or ruling turn: after an orchestrating turn the wave builds.",
      "- Call it exactly once, as your last action; a ruling turn (on a blocked task, a rejected wave or failed suites) ends with it too",
      "- The decisions are stored as a fact of the wave's own contract, read by its coders, its reviewer, the next orchestrating session and the plan's report; after a ruling, the decisions it took",
      "- deviations, owner_changes, breaking, follow_ups and limits: restate them in full for the goal, the code and the tasks as they stand on every call (after a ruling: as the ruling leaves them), since the latest call replaces the earlier ones; empty when nothing applies",
      "- Each entry of deviations, owner_changes, follow_ups and limits has an audience: owner when the owner sees, uses or must decide it (it goes into the plan's owner notes at its landing); internal when it is about how the factory or the code is built",
    ].join("\n"),
    promptSnippet: "End the orchestrating turn with a summary and the wave's decisions",
    parameters: ORCHESTRATION_DONE_PARAMS,
    execute: (_toolCallId, params: OrchestrationDoneParams) => serialized(async () => {
      const { summary } = params;
      if (isBlank(summary)) return toolError(`${ORCHESTRATION_DONE_TOOL}: summary must not be empty`);
      let closing;
      try {
        closing = closingOf(params);
      } catch (error) {
        return toolError(errorText(error));
      }
      try {
        const entries = decisionEntries(params.decisions, ORCHESTRATION_DONE_TOOL);
        const { tag } = (await findWave(ids.wave)).declaration;
        const name = waveContractName(tag);
        const isNewFact = (await facts(ids.plan, `${CONTRACT_DIR}/${name}/decisions`)).length === 0;
        const description = isNewFact ? { description: "The wave's decisions and their reasons" } : {};
        await writeWaveContract(ids.wave, ids.plan, name, { op: "add", path: "decisions", ...description, text: decisionsFactText(entries) });
      } catch (error) {
        return failed(error);
      }
      return { ...toolText("Orchestration recorded.", { summary, ...closing }), terminate: true };
    }),
  });
  registerContractWriteTool(pi, serialized, (name, op) => writeWaveContract(ids.wave, ids.plan, name, op));
  registerMapTools(pi, ["map_read"], async (ctx) => {
    const worktree = requiredValue(ORCHESTRATOR_WORKTREE_ENV, "orchestrator");
    const agent = { role: "orchestrator" as const, author: { role: "orchestrator", id: ids.wave }, plan: ids.plan, session: ctx.sessionManager.getSessionId() };
    return mapToolContext(worktree, await headCommit(worktree), agent);
  });
  pi.registerTool({
    name: "ask_supervisor",
    label: "Ask supervisor",
    description:
      "Ask the supervisor what your brief and contracts do not settle; never the owner. It returns at once; the answer reaches you at the start of your next turn on the wave. In a turn on a coder's question it passes that question on: the supervisor answers the coder.\n- A decision: fill `problem`, `implications` and `options` (each with its implications, exactly one `recommended`), and `default` when an option is safe to take unanswered\n- `question` alone: a free-text ask",
    promptSnippet: "Ask the supervisor what your brief and contracts do not settle",
    parameters: QUESTION_PARAMS,
    async execute(_toolCallId, params: Static<typeof QUESTION_PARAMS>) {
      let ask;
      try {
        ask = decisionAsk(params);
      } catch (error) {
        return toolError(`ask_supervisor: ${errorText(error)}`);
      }
      const text = ask ? renderDecisionAsk(ask) : params.question;
      try {
        // In a turn on a coder's question, that coder waits for the supervisor's answer.
        await noteToSupervisor(ids.wave, text, agentValue(ORCHESTRATOR_QUESTION_TASK_ENV) ?? null, "orchestrator", undefined, ask ?? undefined);
        return toolText("The supervisor gets the question. Go on with what does not depend on it.");
      } catch (error) {
        return failed(error);
      }
    },
  });
}

/** `scout`, `feedback` and `notify_supervisor` of a wave's reviewer; none ends the review. */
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
    parameters: NOTIFY_PARAMS,
    async execute(_toolCallId, { text }: Static<typeof NOTIFY_PARAMS>) {
      if (isBlank(text)) return toolError(`${NOTIFY_TOOL}: text must not be empty`);
      try {
        await noteToSupervisor(ids.wave, text, ids.task);
        return toolText("The supervisor gets the notice. Go on with the review.");
      } catch (error) {
        return failed(error);
      }
    },
  });
}

/** The architect's tools; a successful `architect_done` ends its turn with its decisions and specifications as details. */
function registerArchitectTools(pi: ExtensionAPI, store: () => string): void {
  const serialized = inBlockOrder();
  registerMapTools(pi, ["map_read"], async (ctx) => {
    const agent = { role: "architect" as const, author: { role: "architect", id: store() }, plan: store(), session: ctx.sessionManager.getSessionId() };
    return mapToolContext(process.cwd(), await headCommit(process.cwd()), agent);
  });
  registerContractWriteTool(pi, serialized, (name, op) => writePlanContract(store(), name, op));
  pi.registerTool({
    name: ARCHITECT_DONE_TOOL,
    label: "Architect done",
    description: "End your turn: your decisions with their reasons, and per specification the contracts it provides and consumes. Refused for a contract the plan's store lacks: write it with contract_write first.",
    promptSnippet: "Store the architect's decisions and each specification's contracts, ending the turn",
    parameters: ARCHITECT_DONE_PARAMS,
    execute: (_toolCallId, params: Static<typeof ARCHITECT_DONE_PARAMS>) => serialized(async () => {
      try {
        const decisions = decisionEntries(params.decisions, ARCHITECT_DONE_TOOL);
        const specifications = await architectSpecifications(store(), params.specifications);
        return { ...toolText(`Architecture recorded for ${specifications.length} specifications.`, { decisions, specifications }), terminate: true };
      } catch (error) {
        return failed(error);
      }
    }),
  });
}

/** `architect_done`'s specifications, checked: contract names the store holds. */
async function architectSpecifications(store: string, specifications: SpecificationContracts[]): Promise<SpecificationContracts[]> {
  for (const { provides, consumes } of specifications) {
    for (const name of [...provides, ...consumes]) {
      if ((await contractKind(store, name)) === null) throw new FactoryError("invalid", `${ARCHITECT_DONE_TOOL}: the store ${store} has no contract ${name}; write it with contract_write first`);
    }
  }
  return specifications;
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

const CHILD_ROLES = ["reviewer", "orchestrator", "architect"] as const;
type ChildRole = (typeof CHILD_ROLES)[number];

/** Which role child the current values name. */
function childRole(): ChildRole {
  if (agentValue(ORCHESTRATOR_PLAN_ENV) && agentValue(ORCHESTRATOR_WAVE_ENV)) return "orchestrator";
  if (agentValue(ARCHITECT_PLAN_ENV)) return "architect";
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
      parameters: READ_DIFF_PARAMS,
      async execute(_toolCallId, { paths }: Static<typeof READ_DIFF_PARAMS>) {
        const diffFile = agentValue(REVIEW_DIFF_ENV);
        if (!diffFile) return toolError("read_diff: this agent reviews no diff");
        return toolText(readDiffText(readFileSync(diffFile, "utf8"), paths), {});
      },
    });
    registerFactoryTool(pi);
    // A warm pi serves the next agent: the factory tool's schema follows the assigned role.
    pi.on("session_start", () => registerFactoryTool(pi));
  }
  pi.registerTool({
    name: "submit_verdict",
    label: "Submit verdict",
    description: "Submit the final review verdict: every finding, an empty list when the change is fine. Call it exactly once, as your last action.",
    promptSnippet: "Submit the final review verdict as a terminating tool call",
    parameters: VERDICT_PARAMS,
    async execute(_toolCallId, { findings }: Static<typeof VERDICT_PARAMS>) {
      return { ...toolText("Verdict recorded.", { findings }), terminate: true };
    },
  });
  if (isFactory) registerReviewerTools(pi, reviewerIds);
}

const REGISTER_CHILD_ROLE: Record<ChildRole, (pi: ExtensionAPI) => void> = {
  reviewer: registerReviewTools,
  orchestrator: (pi) => registerOrchestratorTools(pi, orchestratorIds),
  architect: (pi) => registerArchitectTools(pi, () => requiredValue(ARCHITECT_PLAN_ENV, "architect")),
};

export default function (pi: ExtensionAPI) {
  guardReadOnlyBash(pi);
  // A factory pi serves every role; a user's own pi has no values, so only the bare reviewer's verdict tool.
  const roles = isFactoryPi() ? CHILD_ROLES : (["reviewer"] as const);
  registerVariants(pi, roles, childRole, (role, rolePi) => REGISTER_CHILD_ROLE[role](rolePi));
}
