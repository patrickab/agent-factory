/**
 * The committer child: a read-only agent that writes the conventional commit message of a change no factory coder
 * made (a workspace's landing) from its diff. One fresh session per call (`writeCommitMessage`).
 * - The diff is in its prompt (`reviewPatch`, cut at `PATCH_MAX_CHARS`); it is asked for the format
 *   `parseCommitMessage` reads (`COMMIT_MESSAGE_FORMAT`)
 * - Its answer: on a t3 thread the handoff `{ message }` (`roles/committer.role.md`), on Pi its last text
 * - No message for an answer that is none, and for a failed, cancelled, rate-limited or editing run: the caller falls
 *   back (`commitMessageFallback`)
 * - It runs as a read-only role child (`agents/role-child.ts`) in the caller's slot, which must be at a detached
 *   checkout of the change; agent record, rate-limit rerun and thread revoke are there
 */
import type { TaskDiff } from "../base/git.ts";
import { roleTier, type ModelSettings } from "../base/settings.ts";
import type { AgentCaller } from "../agents/agent-runs.ts";
import { compose } from "../agents/context-launcher.ts";
import { composedPrompt, rateLimitError, runRoleChild, type RoleRun } from "../agents/role-child.ts";
import { isAssistantEnd, type PiEvent } from "../pool/pi-slot-host.ts";
import type { PiSlot } from "../pool/pi-slots.ts";
import type { AgentLaunch, Usage } from "../answers.ts";
import { addUsage, NO_USAGE, piUsage } from "../base/util.ts";
import { COMMIT_MESSAGE_FORMAT, parseCommitMessage, type CommitMessage } from "./commitmsg.ts";
import { reviewPatch } from "./reviewer.ts";
import { messageText } from "./state.ts";

const PATCH_MAX_CHARS = 100_000;
const INSTRUCTION = `Answer the commit message of the change above, nothing else:\n${COMMIT_MESSAGE_FORMAT}`;

export interface CommitWriterLaunch {
  /** At a detached checkout of the change: the committer may read its files. */
  slot: PiSlot;
  /** The session directory of its run. */
  dir: string;
  /** Who its agent record and cost belong to. */
  caller: AgentCaller;
  diff: Pick<TaskDiff, "paths" | "patch">;
  /** The repository's resolved model settings: the committer's model is chosen from them. */
  settings: ModelSettings;
  log: (text: string) => void;
  cancelled: () => boolean;
}

export interface CommitWriterRun {
  /** Null: no valid message, the caller falls back. */
  message: CommitMessage | null;
  agent: AgentLaunch;
  usage: Usage;
}

/** One run of the committer on `input.diff`: its message, the launch it ran with and the usage of its messages. */
export async function writeCommitMessage(input: CommitWriterLaunch): Promise<CommitWriterRun> {
  // DECISION GATE: Committer model: factory, the `scout` role's tier; the committer has no setting of its own
  const tier = roleTier(input.settings, "scout");
  const agent: AgentLaunch = { tier, model: input.settings.models[tier], thinking: null };
  const context = await compose("committer", { root: input.slot.dir, diff: reviewPatch(input.diff, PATCH_MAX_CHARS), instruction: INSTRUCTION });
  const prompt = composedPrompt(context);
  const run = await runRoleChild("committer", {
    slot: input.slot,
    dir: input.dir,
    sessionId: crypto.randomUUID(),
    agentRole: "committer",
    handle: `committer:${input.caller.id ?? input.caller.kind}`,
    caller: input.caller,
    agent,
    rolePrompt: undefined,
    prompt: prompt.text,
    promptParts: prompt.parts,
    log: input.log,
    cancelled: input.cancelled,
  });
  if (run === null) return { message: null, agent, usage: NO_USAGE };
  const isCleanEnd = run.end.kind === "settled" && !input.cancelled() && run.edited.length === 0 && rateLimitError(run.events) === null;
  return { message: isCleanEnd ? parseCommitMessage(answerText(run)) : null, agent, usage: runUsage(run) };
}

/** A thread's handoff message, else the last assistant text of the run. */
function answerText(run: RoleRun): string {
  if (run.handoff !== null) return (run.handoff as { message: string }).message;
  const texts = assistantMessages(run.events).map((message) => messageText(message).trim());
  return texts.filter((text) => text !== "").at(-1) ?? "";
}

function runUsage(run: RoleRun): Usage {
  return assistantMessages(run.events).reduce<Usage>((sum, message) => addUsage(sum, piUsage(message.usage)), NO_USAGE);
}

function assistantMessages(events: readonly PiEvent[]): { content?: unknown; usage?: unknown }[] {
  return events.filter(isAssistantEnd).map((event) => event.message as { content?: unknown; usage?: unknown });
}
