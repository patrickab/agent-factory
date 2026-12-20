/**
 * The factory tools of the role children: the wave's reviewer, orchestrator, architect (`factory-agent.ts`
 * loads it). A factory pi registers every role's tools once (`registerVariants`); a call reads the current agent's values
 * (`agentValue`), so a warm pi serves the next agent; `childRole` tells the roles apart by those values. A user's own
 * pi registers only `submit_verdict`.
 * - Every tool but `factory` and the turn-ending ones is a definition of the agent tool table (`agent-tools.ts`), which
 *   threads get too; the turn-ending tools' effects are the exported `recordOrchestration` and `recordArchitecture`,
 *   which a thread's handoff runs instead of the tool; a verdict is checked by `parseVerdict` on both paths
 * - `VERDICT_PARAMS` and the handoff schema of `roles/reviewer.role.md` stay identical
 * - `submit_verdict` is the reviewer's one way to answer (`terminate: true` ends the run); `read_diff` the one way the
 *   diff reaches it (`REVIEW_DIFF_ENV`); `browser` is registered at every review so the session's tools stay the same,
 *   and refuses when the review runs no preview
 * - A wave's reviewer session is resumed for every review: each tool result older than its assignment reaches the model
 *   as a `STUB_PREFIX` line through Pi's `context` hook; the same stubs at every request keep the cached prefix
 * - A wave's reviewer (`REVIEW_WAVE_ENV`) also has `scout`, `feedback`, and `notify_supervisor` (`registerReviewerTools`),
 *   and in a factory pi `factory` for the actions its role row lists (`waves.table`)
 * - `bash` refuses a command that writes (`read-only-bash.ts`)
 * - The plan's orchestrator (`ORCHESTRATOR_PLAN_ENV`, `orchestrator.ts`) has `factory` (its own wave's tasks, `factory-tool.ts`),
 *   `scout`, `feedback`, `contract_write`, `map_read`, `ask_supervisor` and `orchestration_done`; its earlier tool
 *   results stay in its context. Each closing entry but `breaking` carries an audience: the closing's lists hold every
 *   entry's text, its `owner_notes` only the owner's (contract owner-notes)
 * - The orchestrator is told once per crossing of `ORCHESTRATOR_NOTICE_TOKENS` output tokens since its last result
 *   (`registerOutputNotice`); no stop
 * - The plan's architect (`ARCHITECT_PLAN_ENV`, `architect.ts`) has `map_read`, `contract_write` (no wave
 *   listing) and `architect_done`, which ends its turn with its decisions and each specification's contracts
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { arr, bool, int, nullable, obj, oneOf, opt, str, type Static } from "@earendil-works/pi-schema";
import { findWave } from "../wave/wave-store.ts";
import { CONTRACT_DIR, contractKind, decisionsFactText, waveContractName, writeWaveContract, type WaveDecision } from "../wave/contracts.ts";
import { UI_CHECK_RESULTS, type SpecificationContracts } from "../answers.ts";
import { ARCHITECT_DONE_TOOL } from "../plan/architect.ts";
import { facts } from "../base/store.ts";
import { ORCHESTRATION_DONE_TOOL, type OrchestrationClosing } from "../wave/orchestrator.ts";
import type { OwnerNoteSection } from "../wave/wave-record.ts";
import { factoryToolError } from "../views/agent-view.ts";
import { parseVerdict, STUB_PREFIX } from "../task/reviewer.ts";
import { FactoryError, isRecord } from "../base/util.ts";
import { registerFeedbackTool } from "./feedback-tool.ts";
import { guardReadOnlyBash } from "./read-only-bash.ts";
import { createScoutTracker, registerScoutTool } from "./scout-tool.ts";
import { FACTORY_TOOL_NAME, registerFactoryTool, toolError, toolText } from "./tool.ts";
import { callsTool, outputSpan, type SessionEntry } from "../task/output-limits.ts";
import { assignmentStartedAt, isFactoryPi } from "./agent-values.ts";
import { registerVariants } from "./factory-agent.ts";
import {
  AGENT_TOOLS,
  architectStore,
  CHILD_ROLES,
  childRole,
  notifySupervisorTool,
  orchestratorIds,
  registerAgentTool,
  registerAgentTools,
  reviewerIds,
  roleFeedbackContext,
  type AgentTool,
  type ChildRole,
  type ReviewerIds,
} from "./agent-tools.ts";

export { NOTIFY_TOOL, type ReviewerIds } from "./agent-tools.ts";

const failed = (error: unknown) => toolError(factoryToolError(error));
const isBlank = (value: string) => value.trim() === "";
/** The non-blank strings of an optional list param ([] when absent). */
const stringList = (values: readonly string[] | undefined): string[] => (values ?? []).filter((value) => !isBlank(value));
const AUDIENCES = ["owner", "internal"];
/** The closing's audience-marked lists, each with its owner-notes section, in the order `owner_notes` lists them. */
const OWNER_NOTE_SECTIONS = { owner_changes: "can_do", deviations: "differs", limits: "limits", follow_ups: "open" } as const satisfies Record<string, OwnerNoteSection>;

const DECISION = obj({ decision: str(), reason: str() });
const CONTRACT_NAMES = arr(str());

// A plain string, checked in `closingOf`: a refusal there names the field with a valid example.
const AUDIENCE = str({
  description: "owner: the owner sees, uses or must decide it (it goes into the plan's owner notes); internal: how the factory or the code is built",
});
const entries = (description: string, options: { maxItems?: number } = {}) =>
  opt(arr(obj({ text: str(), audience: AUDIENCE }), { ...options, description: `${description}; each {text, audience}` }));

export const ORCHESTRATION_DONE_PARAMS = obj({
  summary: str({ description: "What the wave builds and why, short" }),
  decisions: arr(DECISION, { minItems: 1, description: "The wave's decisions, each with the reason a later reader needs not to undo it" }),
  deviations: entries("Each requirement not met or met differently, with its reason"),
  owner_changes: entries("What the owner sees or does differently and how to try it, one line each"),
  breaking: opt(arr(str(), { description: "Removed or renamed actions, fields, events, stored formats" })),
  follow_ups: entries("Work the goal leaves for later", { maxItems: 2 }),
  limits: entries("Limits and risks the owner meets in use"),
});
export type OrchestrationDoneParams = Static<typeof ORCHESTRATION_DONE_PARAMS>;

/** The closing `params` give, without its summary; throws naming the first entry without a valid audience. */
function closingOf(params: OrchestrationDoneParams): Omit<OrchestrationClosing, "summary"> {
  const lists = Object.entries(OWNER_NOTE_SECTIONS).map(([name, section]) => {
    const given = params[name as keyof typeof OWNER_NOTE_SECTIONS] ?? [];
    given.forEach(({ audience }, index) => {
      if (AUDIENCES.includes(audience)) return;
      throw new FactoryError("invalid", `${ORCHESTRATION_DONE_TOOL}: ${name}[${index}].audience must be "owner" or "internal", e.g. {"text": "waves.retry now resumes a blocked wave", "audience": "owner"}`);
    });
    return { name, section, given: given.filter(({ text }) => !isBlank(text)) };
  });
  const texts = Object.fromEntries(lists.map(({ name, given }) => [name, given.map(({ text }) => text)])) as Record<keyof typeof OWNER_NOTE_SECTIONS, string[]>;
  const owner_notes = lists.flatMap(({ section, given }) => given.filter(({ audience }) => audience === "owner").map(({ text }) => ({ section, text })));
  return { ...texts, breaking: stringList(params.breaking), owner_notes };
}

export const VERDICT_PARAMS = obj({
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
  ui_checks: opt(
    arr(
      obj({
        check: str({ minLength: 1, description: "What was exercised in the preview: a UI check the task's Tests name, or one you chose" }),
        result: oneOf([...UI_CHECK_RESULTS], { description: "passed, failed, or not_checked when it could not be run" }),
        screenshot: opt(str({ description: "Absolute path of the screenshot of a failing check: required when result is failed" })),
        detail: opt(str({ description: "What was seen, or why it was not checked" })),
      }),
      { description: "The UI checks run in the running preview; they never reject on their own: a failing one also needs a blocker finding" },
    ),
  ),
});
export type VerdictParams = Static<typeof VERDICT_PARAMS>;

export const ARCHITECT_DONE_PARAMS = obj({
  decisions: arr(DECISION, { minItems: 1, description: "Your decisions, each with the reason a later reader needs not to undo it" }),
  specifications: arr(obj({ specification: str(), provides: CONTRACT_NAMES, consumes: CONTRACT_NAMES }), {
    description: "Per specification: its id (`specification-<n>`) and the names of the contracts it provides and consumes",
  }),
});
export type ArchitectDoneParams = Static<typeof ARCHITECT_DONE_PARAMS>;

/** `tool`'s decisions; throws naming the first incomplete one. */
function decisionEntries(decisions: WaveDecision[], tool: string): WaveDecision[] {
  if (decisions.length === 0) throw new FactoryError("invalid", `${tool}: decisions must list at least one {decision, reason}, both non-empty`);
  decisions.forEach(({ decision, reason }, index) => {
    const missing = [isBlank(decision) ? "decision" : "", isBlank(reason) ? "reason" : ""].filter(Boolean);
    if (missing.length > 0) throw new FactoryError("invalid", `${tool}: decision ${index + 1} lacks a non-empty ${missing.join(" and ")}`);
  });
  return decisions;
}

/**
 * `orchestration_done`'s effect: checks the closing and adds its decisions as a fact of the wave's own contract; answers
 * the closing. Throws `invalid` for a blank summary, an entry without a valid audience or an incomplete decision.
 */
export async function recordOrchestration(params: OrchestrationDoneParams, ids: { wave: string; plan: string }): Promise<OrchestrationClosing> {
  const { summary } = params;
  if (isBlank(summary)) throw new FactoryError("invalid", `${ORCHESTRATION_DONE_TOOL}: summary must not be empty`);
  const closing = closingOf(params);
  const decisions = decisionEntries(params.decisions, ORCHESTRATION_DONE_TOOL);
  const { tag } = (await findWave(ids.wave)).declaration;
  const name = waveContractName(tag);
  const isNewFact = (await facts(ids.plan, `${CONTRACT_DIR}/${name}/decisions`)).length === 0;
  const description = isNewFact ? { description: "The wave's decisions and their reasons" } : {};
  await writeWaveContract(ids.wave, ids.plan, name, { op: "add", path: "decisions", ...description, text: decisionsFactText(decisions) });
  return { summary, ...closing };
}

/** `architect_done`'s effect: checks the decisions and that the plan's store `store` holds every contract named. */
export async function recordArchitecture(store: string, params: ArchitectDoneParams): Promise<{ decisions: WaveDecision[]; specifications: SpecificationContracts[] }> {
  const decisions = decisionEntries(params.decisions, ARCHITECT_DONE_TOOL);
  for (const { provides, consumes } of params.specifications) {
    for (const name of [...provides, ...consumes]) {
      if ((await contractKind(store, name)) === null) throw new FactoryError("invalid", `${ARCHITECT_DONE_TOOL}: the store ${store} has no contract ${name}; write it with contract_write first`);
    }
  }
  return { decisions, specifications: params.specifications };
}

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

/** Registers the table's `contract_write` so that its calls run in block order through `serialized`. */
function registerContractWriteTool(pi: ExtensionAPI, serialized: ReturnType<typeof inBlockOrder>): void {
  const tool = AGENT_TOOLS.find(({ name }) => name === "contract_write")!;
  const inOrder: AgentTool = Object.create(tool);
  inOrder.execute = (params, call) => serialized(() => tool.execute(params, call));
  registerAgentTool(pi, inOrder);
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
function registerOrchestratorTools(pi: ExtensionAPI): void {
  const serialized = inBlockOrder();
  registerOutputNotice(pi);
  registerFactoryTool(pi);
  // A warm pi serves the next agent: the factory tool's schema follows the assigned role.
  pi.on("session_start", () => registerFactoryTool(pi));
  registerScoutTool(pi, createScoutTracker({ isCoder: () => true, holds: () => false }), true);
  registerFeedbackTool(pi, { role: "orchestrator", context: async () => roleFeedbackContext("orchestrator") });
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
      try {
        const closing = await recordOrchestration(params, orchestratorIds);
        return { ...toolText("Orchestration recorded.", closing), terminate: true };
      } catch (error) {
        return failed(error);
      }
    }),
  });
  registerContractWriteTool(pi, serialized);
  registerAgentTools(pi, ["map_read", "ask_supervisor"]);
}

/** `scout`, `feedback` and `notify_supervisor` of a wave's reviewer; none ends the review. */
export function registerReviewerTools(pi: ExtensionAPI, ids: ReviewerIds): void {
  registerScoutTool(pi, createScoutTracker({ isCoder: () => true, holds: () => false }), true);
  registerFeedbackTool(pi, {
    role: "reviewer",
    context: async () => ({ task: ids.task, wave: ids.wave, plan: ids.plan }),
  });
  registerAgentTool(pi, notifySupervisorTool(ids));
}

/** The architect's tools; a successful `architect_done` ends its turn with its decisions and specifications as details. */
function registerArchitectTools(pi: ExtensionAPI): void {
  const serialized = inBlockOrder();
  registerAgentTools(pi, ["map_read"]);
  registerContractWriteTool(pi, serialized);
  pi.registerTool({
    name: ARCHITECT_DONE_TOOL,
    label: "Architect done",
    description: "End your turn: your decisions with their reasons, and per specification the contracts it provides and consumes. Refused for a contract the plan's store lacks: write it with contract_write first.",
    promptSnippet: "Store the architect's decisions and each specification's contracts, ending the turn",
    parameters: ARCHITECT_DONE_PARAMS,
    execute: (_toolCallId, params: ArchitectDoneParams) => serialized(async () => {
      try {
        const architecture = await recordArchitecture(architectStore(), params);
        return { ...toolText(`Architecture recorded for ${architecture.specifications.length} specifications.`, architecture), terminate: true };
      } catch (error) {
        return failed(error);
      }
    }),
  });
}

/** The reviewer's tools; outside a factory pi only `submit_verdict`. */
function registerReviewTools(pi: ExtensionAPI): void {
  const isFactory = isFactoryPi();
  stubEarlierToolResults(pi);
  if (isFactory) {
    registerAgentTools(pi, ["read_diff", "browser"]);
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
    async execute(_toolCallId, params: VerdictParams) {
      // The details keep the parameters' shape: the factory parses them with the thread's handoff (`parseVerdict`).
      const verdict = parseVerdict(params);
      if (typeof verdict === "string") return failed(new FactoryError("invalid", `submit_verdict: ${verdict}`));
      return { ...toolText("Verdict recorded.", params), terminate: true };
    },
  });
  if (isFactory) registerReviewerTools(pi, reviewerIds);
}

const REGISTER_CHILD_ROLE: Record<ChildRole, (pi: ExtensionAPI) => void> = {
  reviewer: registerReviewTools,
  orchestrator: registerOrchestratorTools,
  architect: registerArchitectTools,
};

export default function (pi: ExtensionAPI) {
  guardReadOnlyBash(pi);
  // A factory pi serves every role; a user's own pi has no values, so only the bare reviewer's verdict tool.
  const roles = isFactoryPi() ? CHILD_ROLES : (["reviewer"] as const);
  registerVariants(pi, roles, childRole, (role, rolePi) => REGISTER_CHILD_ROLE[role](rolePi));
}
