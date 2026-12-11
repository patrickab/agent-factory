/**
 * The tool `feedback {kind, what, cost?, suggestion?}`: an agent reports a problem that cost runtime or context.
 *
 * - Returns at once and never ends the turn: no `terminate`, no wake of anyone
 * - `context` says which task, wave and plan store the entry belongs to; the entry is stored as an item of the plan store's feedback log (`feedback.ts`)
 *   and the result's `details` hold it, so it stays in the session without a store
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { obj, oneOf, opt, str, type Static } from "@earendil-works/pi-schema";
import { FEEDBACK_KINDS, type FeedbackEntry } from "../answers.ts";
import { storeFeedback } from "../plan/feedback.ts";
import { errorText } from "../base/util.ts";
import { toolError, toolText } from "./tool.ts";

export const FEEDBACK_TOOL = "feedback";

/** Whose feedback it is: null when the session holds neither task nor wave; `task` null for a wave's own. */
export interface FeedbackContext {
  task: string | null;
  wave: string | null;
  plan: string | null;
}

export interface FeedbackToolGate {
  role: string;
  context(ctx: ExtensionContext): Promise<FeedbackContext | null>;
}

const FEEDBACK_PARAMS = obj({
  kind: oneOf(FEEDBACK_KINDS, { description: "What the problem concerns" }),
  what: str({ description: "What happened; required, not empty" }),
  cost: opt(str({ description: 'What it cost, e.g. "2 avoidable reviewer and coder rounds"' })),
  suggestion: opt(str({ description: "What would have avoided it" })),
});

export function registerFeedbackTool(pi: ExtensionAPI, gate: FeedbackToolGate): void {
  pi.registerTool({
    name: FEEDBACK_TOOL,
    label: "Feedback",
    description:
      "Report one problem with the factory's work, when it happens: what cost runtime or context (read much and needed little, waited, repeated a command, had to guess or re-read).\n- Returns at once; your turn goes on\n- Refused in a session that holds no task",
    promptSnippet: "Report what cost runtime or context, one call per problem, when it happens",
    parameters: FEEDBACK_PARAMS,
    async execute(_toolCallId, params: Static<typeof FEEDBACK_PARAMS>, _signal, _onUpdate, ctx) {
      const fail = (text: string) => toolError(`${FEEDBACK_TOOL}: ${text}`);
      const { kind, what, cost, suggestion } = params;
      if (what.trim() === "") return fail("what must not be empty");
      const optional = (value: string | undefined) => (value !== undefined && value.trim() !== "" ? value : null);
      try {
        const whose = await gate.context(ctx);
        if (whose === null || (!whose.task && !whose.wave)) return fail("this session holds no task");
        const entry: FeedbackEntry = { kind, what, cost: optional(cost), suggestion: optional(suggestion), task: whose.task, wave: whose.wave, role: gate.role };
        const stored = await storeFeedback(whose.plan, entry);
        return toolText(stored ? "Feedback recorded." : "Feedback recorded on the task.", entry);
      } catch (error) {
        return fail(errorText(error));
      }
    },
  });
}
