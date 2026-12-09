/**
 * The repository's brainstorm inside a factory session: a Pi session that holds no task and whose origin (session id) is
 * marked by `brainstorm.open` (`brainstormSession` of src/brainstorm.ts, a file under the factory home). Once marked, the session gets
 * the supervisor's brainstorm tools, and each user turn carries the brainstorm's changes since the last one: the owner's
 * and the supervisor's verbatim, the factory's as counts per plan, with the live decisions most related to the turn's new ideas.
 * The seqs read so far live only in the session branch: the `details.logs` of its last `brainstorm-diff` message.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { card, fenced, type FactoryCard } from "../cards.ts";
import { BRAINSTORM_RECORDS, brainstormSession, itemsByPriority, openBrainstorm, type Brainstorm, type BrainstormRecordName, type BrainstormRoleName } from "../brainstorm.ts";
import { approvalPlanName, requireSpecificationEditable, startApprovedPlan } from "../feature-brainstorm.ts";
import { errorText } from "../util.ts";
import type { Item } from "memory-store";

export const BRAINSTORM_DIFF = "brainstorm-diff";

export type BranchEntry = { type: string; customType?: string; details?: unknown };
type LogRange = { from_seq: number; to_seq: number };
type TurnDiffDetails = { repo: string; logs: Record<string, LogRange>; card: FactoryCard };

const DIFF_HEADING = "The brainstorm's changes since your last turn (the user's edits through the views and other sessions' edits):";
const FACTORY_COUNTS_HEADING = "# the factory's writes per plan (read them with the brainstorm tool's list)";

/** The `by` of actions shown verbatim; every other `by` is the factory's, shown as counts. */
const VERBATIM_AUTHORS: ReadonlySet<string> = new Set<BrainstormRoleName>(["user", "supervisor"]);

const MAX_RELATED_DECISIONS = 5;
/** Shorter words ("the", "and", "a") overlap between any two texts. */
const MIN_TOKEN_LENGTH = 4;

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

/**
 * The tool, plus `startApprovedPlan` after a successful add or edit of a plan or specification, its outcome appended to
 * the text; an edit of a specification whose wave takes no new goal is refused before anything is written.
 */
function withApproval(brainstorm: Brainstorm, origin: string, tool: BrainstormTool): BrainstormTool {
  return {
    ...tool,
    async execute(...args: Parameters<BrainstormTool["execute"]>) {
      const { record, op, id, data } = args[1] as ToolParams;
      if (record === "specification" && op === "edit" && id !== undefined) {
        const refusal = await requireSpecificationEditable(brainstorm, id).then(() => null, (error: unknown) => errorText(error));
        if (refusal !== null) return { content: [{ type: "text" as const, text: refusal }], details: undefined, isError: true };
      }
      const answer = await tool.execute(...args);
      if (answer.isError || (op !== "add" && op !== "edit")) return answer;
      const written = op === "add" ? { plan_name: data?.plan_name } : (await brainstorm.log(record as BrainstormRecordName).state()).find((item) => item.id === id);
      const planName = approvalPlanName(record, (written ?? null) as Item | null);
      if (planName === undefined) return answer;
      const outcome = await startApprovedPlan(brainstorm.repo, planName, { origin }).then(
        ({ declared, updated, waiting }) =>
          `plan ${planName}: declared waves ${declared.join(", ") || "none"}; goals changed ${updated.join(", ") || "none"}; specifications waiting ${waiting.join(", ") || "none"}`,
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
  const planRecords = new Map((await brainstorm.logs.plan.state()).map((plan) => [plan.id, plan]));
  const countsByPlan = new Map<string, Map<BrainstormRecordName, Set<string>>>();
  for (const name of BRAINSTORM_RECORDS) {
    const log = brainstorm.log(name);
    const fromSeq = seen[name] ?? 0;
    const actions = await log.since(fromSeq);
    logs[name] = { from_seq: fromSeq, to_seq: Math.max(fromSeq, ...actions.map((action) => action.seq)) };
    const diff = log.schema("supervisor").diff(actions.filter((action) => VERBATIM_AUTHORS.has(action.by)));
    if (diff) parts.push(`# ${name}\n${diff}`);
    const factoryActions = actions.filter((action) => !VERBATIM_AUTHORS.has(action.by));
    if (factoryActions.length === 0) continue;
    const liveItems = new Map((await log.state()).map((item) => [item.id, item as Item]));
    for (const action of factoryActions) {
      const item = liveItems.get(action.id!);
      if (item === undefined) continue;
      const planId = planRecords.has(item.id) ? item.id : ((item.from ?? []) as string[]).find((id) => planRecords.has(id));
      if (planId === undefined) continue;
      const counts = countsByPlan.get(planId) ?? new Map<BrainstormRecordName, Set<string>>();
      countsByPlan.set(planId, counts);
      counts.set(name, (counts.get(name) ?? new Set()).add(item.id));
    }
  }
  if (countsByPlan.size > 0) {
    const lines = [...countsByPlan].map(([planId, counts]) => {
      const tallies = BRAINSTORM_RECORDS.filter((name) => counts.has(name)).map((name) => `${name} ${counts.get(name)!.size}`);
      return `- ${planRecords.get(planId)!.plan_name}: ${tallies.join(", ")}`;
    });
    parts.push([FACTORY_COUNTS_HEADING, ...lines].join("\n"));
  }
  return { text: parts.join("\n\n"), logs };
}

/** The distinct lowercase words of an item's title and text. */
function tokens(item: Item): Set<string> {
  const words = `${item.title ?? ""} ${item.text ?? ""}`.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return new Set(words.filter((word) => word.length >= MIN_TOKEN_LENGTH));
}

/** The decisions sharing the most words with `newIdeas` but naming none of them, for the supervisor to link or ask about; "" when none. */
function relatedDecisionsSection(newIdeas: Item[], decisions: Item[]): string {
  const newIdeaIds = newIdeas.map((idea) => idea.id);
  const ideaTokens = new Set(newIdeas.flatMap((idea) => [...tokens(idea)]));
  const unlinked = decisions.filter((decision) => VERBATIM_AUTHORS.has(decision.by) && !(decision.from as string[]).some((id) => newIdeaIds.includes(id)));
  const scored = unlinked.map((decision) => ({ decision, overlap: [...tokens(decision)].filter((token) => ideaTokens.has(token)).length }));
  const related = scored.filter(({ overlap }) => overlap > 0).sort((a, b) => b.overlap - a.overlap).slice(0, MAX_RELATED_DECISIONS);
  if (related.length === 0) return "";
  const lines = related.map(({ decision }) => {
    const from = decision.from as string[];
    return `- ${decision.id}: ${decision.title} (from: ${from.length > 0 ? from.join(", ") : "none"})`;
  });
  return [
    `# decisions that may bear on the new ideas ${newIdeaIds.join(", ")}`,
    "Link a decision that bears on a new idea by an edit of its `from` with a reason, or ask the owner.",
    ...lines,
  ].join("\n");
}

/** The marked brainstorm's turn diff for its supervisor, with the live decisions most related to the turn's new ideas. */
export async function brainstormDiffMessage(origin: string, branch: Iterable<BranchEntry>) {
  const mark = brainstormSession(origin);
  if (mark === null) return undefined;
  const brainstorm = await openBrainstorm(mark.repo);
  const diff = await supervisorDiffs(brainstorm, seenSeqs(mark.repo, branch));
  if (diff.text === "") return undefined;
  const ideaActionsSince = await brainstorm.logs.idea.since(diff.logs.idea.from_seq);
  const addedIdeaIds = new Set(ideaActionsSince.filter((action) => action.op === "add").map((action) => action.id!));
  const newIdeas = (await brainstorm.logs.idea.state()).filter((idea) => addedIdeaIds.has(idea.id)) as Item[];
  const section = relatedDecisionsSection(newIdeas, await itemsByPriority(brainstorm.logs.decision));
  return diffMessage(mark.repo, diff.logs, section === "" ? diff.text : `${diff.text}\n\n${section}`);
}
