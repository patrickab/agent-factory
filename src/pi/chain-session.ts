/**
 * The repository's chain inside a factory session: a Pi session that holds no task and whose origin (session id) is
 * marked by `chain.open` (`chainSession` of src/chain.ts, a file under the factory home). Once marked, the session gets
 * the supervisor's chain tools, and each user turn carries the chain's changes since the last one.
 * The seqs read so far live only in the session branch: the `details.logs` of its last `chain-diff` message.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { card, fenced, type FactoryCard } from "../cards.ts";
import { CHAIN_RECORDS, chainSession, openChain, type ChainRecordName } from "../chain.ts";
import type { Log } from "../records.ts";

export const CHAIN_DIFF = "chain-diff";

type BranchEntry = { type: string; customType?: string; details?: unknown };
type LogRange = { from_seq: number; to_seq: number };
type ChainDiffDetails = { repo: string; logs: Record<ChainRecordName, LogRange>; card: FactoryCard };

const DIFF_HEADING = "The chain's changes since your last turn (the user's edits through the views and other sessions' edits):";

const registered = new WeakSet<ExtensionAPI>();

/** Once `origin` is marked, open its chain and register the supervisor's chain tool, once per extension. */
export async function registerChainTools(pi: ExtensionAPI, origin: string): Promise<void> {
  if (registered.has(pi)) return;
  const mark = chainSession(origin);
  if (mark === null) return;
  registered.add(pi);
  const chain = await openChain(mark.repo);
  pi.registerTool(chain.role("supervisor").tool("chain") as never);
}

function lastToSeqs(repo: string, branch: Iterable<BranchEntry>): Partial<Record<ChainRecordName, number>> {
  let logs: Partial<Record<ChainRecordName, LogRange>> = {};
  for (const entry of branch) {
    const details = entry.details as ChainDiffDetails | undefined;
    if (entry.type === "custom_message" && entry.customType === CHAIN_DIFF && details?.repo === repo) logs = details.logs;
  }
  return Object.fromEntries(Object.entries(logs).map(([name, range]) => [name, range.to_seq]));
}

function diffCard(logs: Record<ChainRecordName, LogRange>, text: string): FactoryCard {
  const counts = CHAIN_RECORDS.map((name) => ({ name, added: logs[name].to_seq - logs[name].from_seq })).filter(({ added }) => added > 0);
  const title = `chain: ${counts.map(({ name, added }) => `${name} +${added}`).join(", ")}`;
  return card("chain", "quiet", title, { text: fenced(text) });
}

/** The message carrying the marked chain's changes since the branch's last diff message, undefined when none. */
export async function chainDiffMessage(origin: string, branch: Iterable<BranchEntry>) {
  const mark = chainSession(origin);
  if (mark === null) return undefined;
  const chain = await openChain(mark.repo);
  const fromSeqs = lastToSeqs(mark.repo, branch);
  const since = new Map<Log, number>(CHAIN_RECORDS.map((name) => [chain.log(name), fromSeqs[name] ?? 0]));
  const context = await chain.role("supervisor").context(since);
  if (context.text === "") return undefined;
  const logEntries = CHAIN_RECORDS.map((name) => [name, { from_seq: since.get(chain.log(name))!, to_seq: context.seqs.get(chain.log(name))! }]);
  const logs = Object.fromEntries(logEntries) as Record<ChainRecordName, LogRange>;
  const details: ChainDiffDetails = { repo: mark.repo, logs, card: diffCard(logs, context.text) };
  return { customType: CHAIN_DIFF, content: `${DIFF_HEADING}\n\n${context.text}`, display: true, details };
}
