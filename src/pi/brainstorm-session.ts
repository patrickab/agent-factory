/**
 * The repository's brainstorm inside a factory session: a Pi session that holds no task and whose origin (session id) is
 * marked by `brainstorm.open` (`brainstormSession` of src/brainstorm.ts, a file under the factory home). Once marked, the session gets
 * the supervisor's brainstorm tools, and each user turn carries the brainstorm's changes since the last one,
 * with the live decisions not yet linked to the turn's new ideas.
 * The seqs read so far live only in the session branch: the `details.logs` of its last `brainstorm-diff` message.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { card, fenced, type FactoryCard } from "../cards.ts";
import { BRAINSTORM_RECORDS, brainstormSession, itemsByPriority, openBrainstorm, type Brainstorm, type BrainstormRecordName } from "../brainstorm.ts";
import { approvalPlanName, startApprovedPlan } from "../feature-brainstorm.ts";
import { errorText } from "../util.ts";
import type { Item } from "memory-store";

export const BRAINSTORM_DIFF = "brainstorm-diff";

export type BranchEntry = { type: string; customType?: string; details?: unknown };
type LogRange = { from_seq: number; to_seq: number };
type TurnDiffDetails = { repo: string; logs: Record<string, LogRange>; card: FactoryCard };

const DIFF_HEADING = "The brainstorm's changes since your last turn (the user's edits through the views and other sessions' edits):";

const registered = new WeakSet<ExtensionAPI>();

/** Once `origin` is marked, open its brainstorm and register the supervisor's brainstorm tool, once per extension. */
export async function registerBrainstormTools(pi: ExtensionAPI, origin: string): Promise<void> {
  if (registered.has(pi)) return;
  const mark = brainstormSession(origin);
  if (mark === null) return;
  registered.add(pi);
  const brainstorm = await openBrainstorm(mark.repo);
  pi.registerTool(withApproval(brainstorm, origin, brainstorm.role("supervisor").tool("brainstorm")) as never);
}

type BrainstormTool = ReturnType<ReturnType<Brainstorm["role"]>["tool"]>;
type ToolParams = { record: string; op: string; id?: string; data?: Record<string, unknown> };

/** The tool, plus `startApprovedPlan` after a successful add or edit of a plan or specification, its outcome appended to the text. */
function withApproval(brainstorm: Brainstorm, origin: string, tool: BrainstormTool): BrainstormTool {
  return {
    ...tool,
    async execute(...args: Parameters<BrainstormTool["execute"]>) {
      const answer = await tool.execute(...args);
      const { record, op, id, data } = args[1] as ToolParams;
      if (answer.isError || (op !== "add" && op !== "edit")) return answer;
      const written = op === "add" ? { plan_name: data?.plan_name } : (await brainstorm.log(record as BrainstormRecordName).state()).find((item) => item.id === id);
      const planName = approvalPlanName(record, (written ?? null) as Item | null);
      if (planName === undefined) return answer;
      const outcome = await startApprovedPlan(brainstorm.repo, planName, { origin }).then(
        ({ declared, waiting }) => `plan ${planName}: declared waves ${declared.join(", ") || "none"}; specifications waiting ${waiting.join(", ") || "none"}`,
        (error: unknown) => `plan ${planName} did not start (the item stays written): ${errorText(error)}`,
      );
      return { ...answer, content: [...answer.content, { type: "text" as const, text: outcome }] };
    },
  };
}

/** Per log, the to_seq of the latest diff message on the branch that holds that log. */
function seenSeqs(repo: string, branch: Iterable<BranchEntry>): Record<string, number> {
  const seen: Record<string, number> = {};
  for (const entry of branch) {
    const details = entry.details as TurnDiffDetails | undefined;
    if (entry.type !== "custom_message" || entry.customType !== BRAINSTORM_DIFF || details?.repo !== repo) continue;
    for (const [log, range] of Object.entries(details.logs)) seen[log] = range.to_seq;
  }
  return seen;
}

function diffCard(logs: Record<string, LogRange>, text: string): FactoryCard {
  const names = Object.entries(logs).map(([log, range]) => {
    const added = range.to_seq - range.from_seq;
    return added > 0 ? `${log}.supervisor +${added}` : `${log}.supervisor`;
  });
  return card("brainstorm", "quiet", `changes: ${names.join(", ")}`, { text: fenced(text) });
}

function diffMessage(repo: string, logs: Record<string, LogRange>, text: string) {
  const details: TurnDiffDetails = { repo, logs, card: diffCard(logs, text) };
  return { customType: BRAINSTORM_DIFF, content: `${DIFF_HEADING}\n\n${text}`, display: true, details };
}

/** The supervisor's view of each brainstorm log's changes since the seqs `seen`, with the seq range read per log. */
async function supervisorDiffs(brainstorm: Brainstorm, seen: Record<string, number>): Promise<{ text: string; logs: Record<string, LogRange> }> {
  const logs: Record<string, LogRange> = {};
  const parts: string[] = [];
  for (const name of BRAINSTORM_RECORDS) {
    const log = brainstorm.log(name);
    const fromSeq = seen[name] ?? 0;
    const actions = await log.since(fromSeq);
    logs[name] = { from_seq: fromSeq, to_seq: Math.max(fromSeq, ...actions.map((action) => action.seq)) };
    const diff = log.schema("supervisor").diff(actions);
    if (diff) parts.push(`# ${name}\n${diff}`);
  }
  return { text: parts.join("\n\n"), logs };
}

/** The decisions that name none of `newIdeas`, listed for the supervisor to link or ask about; "" when none. */
function unlinkedDecisionsSection(newIdeas: string[], decisions: Item[]): string {
  const unlinked = decisions.filter((decision) => !(decision.ideas as string[]).some((idea) => newIdeas.includes(idea)));
  if (newIdeas.length === 0 || unlinked.length === 0) return "";
  const lines = unlinked.map((decision) => {
    const ideas = decision.ideas as string[];
    return `- ${decision.id}: ${decision.title} (ideas: ${ideas.length > 0 ? ideas.join(", ") : "none"})`;
  });
  return [
    `# decisions that may bear on the new ideas ${newIdeas.join(", ")}`,
    "Link a decision that bears on a new idea by an edit of its `ideas` with a reason, or ask the owner.",
    ...lines,
  ].join("\n");
}

/** The marked brainstorm's turn diff for its supervisor, with the live decisions not linked to the turn's new ideas. */
export async function brainstormDiffMessage(origin: string, branch: Iterable<BranchEntry>) {
  const mark = brainstormSession(origin);
  if (mark === null) return undefined;
  const brainstorm = await openBrainstorm(mark.repo);
  const diff = await supervisorDiffs(brainstorm, seenSeqs(mark.repo, branch));
  if (diff.text === "") return undefined;
  const ideaActionsSince = await brainstorm.logs.idea.since(diff.logs.idea.from_seq);
  const addedIdeaIds = ideaActionsSince.filter((action) => action.op === "add").map((action) => action.id!);
  const liveIdeaIds = new Set((await brainstorm.logs.idea.state()).map((idea) => idea.id));
  const newIdeas = addedIdeaIds.filter((id) => liveIdeaIds.has(id));
  const section = unlinkedDecisionsSection(newIdeas, await itemsByPriority(brainstorm.logs.decision));
  return diffMessage(mark.repo, diff.logs, section === "" ? diff.text : `${diff.text}\n\n${section}`);
}
