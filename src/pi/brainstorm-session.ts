/**
 * The repository's brainstorm inside a factory session: a Pi session that holds no task and whose origin (session id) is
 * marked by `brainstorm.open` (`brainstormSession` of src/brainstorm.ts, a file under the factory home). Once marked, the session gets
 * the supervisor's brainstorm tools, and each user turn carries the brainstorm's changes since the last one,
 * with the live decisions not yet linked to the turn's new ideas.
 * The seqs read so far live only in the session branch: the `details.logs` of its last `brainstorm-diff` message.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { card, fenced, type FactoryCard } from "../cards.ts";
import { BRAINSTORM_RECORDS, brainstormSession, itemsByPriority, openBrainstorm, type BrainstormRecordName } from "../brainstorm.ts";
import type { Item, Log } from "../records.ts";

export const BRAINSTORM_DIFF = "brainstorm-diff";

type BranchEntry = { type: string; customType?: string; details?: unknown };
type LogRange = { from_seq: number; to_seq: number };
type BrainstormDiffDetails = { repo: string; logs: Record<BrainstormRecordName, LogRange>; card: FactoryCard };

const DIFF_HEADING = "The brainstorm's changes since your last turn (the user's edits through the views and other sessions' edits):";

const registered = new WeakSet<ExtensionAPI>();

/** Once `origin` is marked, open its brainstorm and register the supervisor's brainstorm tool, once per extension. */
export async function registerBrainstormTools(pi: ExtensionAPI, origin: string): Promise<void> {
  if (registered.has(pi)) return;
  const mark = brainstormSession(origin);
  if (mark === null) return;
  registered.add(pi);
  const brainstorm = await openBrainstorm(mark.repo);
  pi.registerTool(brainstorm.role("supervisor").tool("brainstorm") as never);
}

function lastToSeqs(repo: string, branch: Iterable<BranchEntry>): Partial<Record<BrainstormRecordName, number>> {
  let logs: Partial<Record<BrainstormRecordName, LogRange>> = {};
  for (const entry of branch) {
    const details = entry.details as BrainstormDiffDetails | undefined;
    if (entry.type === "custom_message" && entry.customType === BRAINSTORM_DIFF && details?.repo === repo) logs = details.logs;
  }
  return Object.fromEntries(Object.entries(logs).map(([name, range]) => [name, range.to_seq]));
}

function diffCard(logs: Record<BrainstormRecordName, LogRange>, text: string): FactoryCard {
  const counts = BRAINSTORM_RECORDS.map((name) => ({ name, added: logs[name].to_seq - logs[name].from_seq })).filter(({ added }) => added > 0);
  const title = `brainstorm: ${counts.map(({ name, added }) => `${name} +${added}`).join(", ")}`;
  return card("brainstorm", "quiet", title, { text: fenced(text) });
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

/** The message carrying the marked brainstorm's changes since the branch's last diff message, undefined when none. */
export async function brainstormDiffMessage(origin: string, branch: Iterable<BranchEntry>) {
  const mark = brainstormSession(origin);
  if (mark === null) return undefined;
  const brainstorm = await openBrainstorm(mark.repo);
  const fromSeqs = lastToSeqs(mark.repo, branch);
  const since = new Map<Log, number>(BRAINSTORM_RECORDS.map((name) => [brainstorm.log(name), fromSeqs[name] ?? 0]));
  const context = await brainstorm.role("supervisor").context(since);
  if (context.text === "") return undefined;
  const ideaActionsSince = await brainstorm.logs.idea.since(since.get(brainstorm.logs.idea)!);
  const addActions = ideaActionsSince.filter((action) => action.op === "add");
  const addedIdeaIds = addActions.map((action) => action.id!);
  const liveIdeaIds = new Set((await brainstorm.logs.idea.state()).map((idea) => idea.id));
  const newIdeas = addedIdeaIds.filter((id) => liveIdeaIds.has(id));
  const section = unlinkedDecisionsSection(newIdeas, await itemsByPriority(brainstorm.logs.decision));
  const text = section === "" ? context.text : `${context.text}\n\n${section}`;
  const logEntries = BRAINSTORM_RECORDS.map((name) => [name, { from_seq: since.get(brainstorm.log(name))!, to_seq: context.seqs.get(brainstorm.log(name))! }]);
  const logs = Object.fromEntries(logEntries) as Record<BrainstormRecordName, LogRange>;
  const details: BrainstormDiffDetails = { repo: mark.repo, logs, card: diffCard(logs, text) };
  return { customType: BRAINSTORM_DIFF, content: `${DIFF_HEADING}\n\n${text}`, display: true, details };
}
