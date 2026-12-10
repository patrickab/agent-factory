/**
 * The tools `preview_claim` and `preview_release` (contract preview-tools) over the preview pool (`preview-slots.ts`).
 *
 * - Registered once for every role by `factory-agent.ts`; the role filter (`roleTools`) shows them to coders,
 *   documenters and wave reviewers only
 * - The holder is derived at each claim from the current agent: a coder kind holds for its session's task, a wave
 *   reviewer for `FACTORY_REVIEW_TASK`, or `FACTORY_REVIEW_WAVE` in the wave's fit pass
 * - A slot is held by this process until `preview_release` or `agent_settled` (pi's final idle; `agent_end` is not)
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { claimPreviewSlot, type PreviewHolder, releasePreviewSlot } from "../pool/preview-slots.ts";
import type { AgentRole } from "../agents/agent-roles.ts";
import { sessionTask } from "../task/tasks.ts";
import { errorText } from "../base/util.ts";
import { agentValue, REVIEW_TASK_ENV, REVIEW_WAVE_ENV } from "./agent-values.ts";
import { toolError, toolText } from "./tool.ts";

/** Who a claim of the current agent holds its slot for. */
export async function previewHolder(role: AgentRole | undefined, sessionId: string): Promise<PreviewHolder> {
  if (role === "coder" || role === "documenter") {
    const task = await sessionTask(sessionId);
    if (task === undefined) throw new Error("this session holds no task");
    return { task: task.id, role: "coder" };
  }
  if (role === "reviewer") {
    const reviewed = agentValue(REVIEW_TASK_ENV) || agentValue(REVIEW_WAVE_ENV);
    if (!reviewed) throw new Error(`the reviewer has neither ${REVIEW_TASK_ENV} nor ${REVIEW_WAVE_ENV}`);
    return { task: reviewed, role: "reviewer" };
  }
  throw new Error(`the role ${role ?? "(none)"} has no preview slots`);
}

export function registerPreviewTools(pi: ExtensionAPI, currentRole: () => AgentRole | undefined): void {
  pi.registerTool({
    name: "preview_claim",
    label: "Preview claim",
    description:
      "Serve your working tree's current state (uncommitted edits included) in a preview slot and get its URL to look at with agent_browser.\n- You hold the slot until preview_release or the end of your turn\n- Call it again after more edits: the held slot switches to the new state\n- May wait in a queue while every slot is held",
    promptSnippet: "Serve your working tree in a preview slot and get its URL",
    parameters: { type: "object", properties: {} } as never,
    async execute(_toolCallId, _params, signal, _onUpdate, ctx) {
      try {
        const holder = await previewHolder(currentRole(), ctx.sessionManager.getSessionId());
        const claim = await claimPreviewSlot({ folder: ctx.cwd, holder, signal });
        const runner = claim.restarted ? "runner restarted" : "runner reloaded";
        return toolText(
          `Preview slot ${claim.slot} serves ${claim.url} at commit ${claim.commit} (${runner}). You hold it until preview_release or the end of your turn.`,
          claim,
        );
      } catch (error) {
        return toolError(`preview_claim: ${errorText(error)}`);
      }
    },
  });
  pi.registerTool({
    name: "preview_release",
    label: "Preview release",
    description: "Release the preview slot you hold, so others can use it. Your turn's end releases it too.",
    promptSnippet: "Release your preview slot",
    parameters: { type: "object", properties: {} } as never,
    async execute() {
      const released = await releasePreviewSlot();
      return toolText(released ? "Preview slot released." : "You hold no preview slot.");
    },
  });
  pi.on("agent_settled", async () => {
    await releasePreviewSlot();
  });
}
