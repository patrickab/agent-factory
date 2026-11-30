/**
 * The repository's brainstorm inside a factory session: a Pi session that holds no task and whose origin (session id) is
 * marked by `brainstorm.open` (`brainstormSession` of src/brainstorm.ts, a file under the factory home). Once marked, the session gets
 * the supervisor's brainstorm tools, and each user turn carries the brainstorm's changes since the last one,
 * with the live decisions not yet linked to the turn's new ideas.
 * `turnDiffMessage` builds the same message for any watch (`DiffWatch`), e.g. a role child's.
 * The seqs read so far live only in the session branch: the `details.logs` of its last `brainstorm-diff` message.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { card, fenced, type FactoryCard } from "../cards.ts";
import { BRAINSTORM_RECORDS, brainstormSession, itemsByPriority, openBrainstorm } from "../brainstorm.ts";
import { fillPlaceholders, logDiffs, type DiffWatch, type Item } from "../records.ts";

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
  pi.registerTool(brainstorm.role("supervisor").tool("brainstorm") as never);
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

function diffCard(watch: DiffWatch, logs: Record<string, LogRange>, text: string): FactoryCard {
  const names = watch.diffs.map(({ log, schema }) => {
    const added = logs[log].to_seq - logs[log].from_seq;
    return added > 0 ? `${log}.${schema} +${added}` : `${log}.${schema}`;
  });
  return card("brainstorm", "quiet", `changes: ${names.join(", ")}`, { text: fenced(text) });
}

function diffMessage(watch: DiffWatch, logs: Record<string, LogRange>, text: string) {
  const details: TurnDiffDetails = { repo: watch.repo, logs, card: diffCard(watch, logs, text) };
  return { customType: BRAINSTORM_DIFF, content: `${DIFF_HEADING}\n\n${text}`, display: true, details };
}

/** The message carrying the watched logs' changes since the branch's last diff message, undefined when none. */
export async function turnDiffMessage(watch: DiffWatch, branch: Iterable<BranchEntry>) {
  const { text, logs } = await logDiffs(watch, seenSeqs(watch.repo, branch));
  return text === "" ? undefined : diffMessage(watch, logs, text);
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
  const template = BRAINSTORM_RECORDS.map((name) => `{{${name}.supervisor.diff}}`).join("");
  const { watch } = await fillPlaceholders(template, mark.repo);
  const diff = await logDiffs(watch, seenSeqs(mark.repo, branch));
  if (diff.text === "") return undefined;
  const ideaActionsSince = await brainstorm.logs.idea.since(diff.logs.idea.from_seq);
  const addedIdeaIds = ideaActionsSince.filter((action) => action.op === "add").map((action) => action.id!);
  const liveIdeaIds = new Set((await brainstorm.logs.idea.state()).map((idea) => idea.id));
  const newIdeas = addedIdeaIds.filter((id) => liveIdeaIds.has(id));
  const section = unlinkedDecisionsSection(newIdeas, await itemsByPriority(brainstorm.logs.decision));
  return diffMessage(watch, diff.logs, section === "" ? diff.text : `${diff.text}\n\n${section}`);
}
