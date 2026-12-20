/**
 * The repository's brainstorm inside a factory session: a Pi session that holds no task and whose origin (session id) is
 * marked by `brainstorm.open` (`brainstormSession` of src/plan/brainstorm.ts, a file under the factory home). Once marked, the session gets
 * the supervisor's brainstorm tool, whose adds are stamped with this session (`sessions`), and each user turn carries the
 * changes since the last one to the records whose `sessions` names this session: the user's verbatim, this session's own
 * writes as one line each (id, op, field names), the factory's as counts per own plan. Other sessions' records and records
 * without `sessions` never show; the tool's explicit reads still see every record.
 * Everything read lives in the session branch, so a reload keeps it: the seqs read so far are the `details.logs` of its last
 * `brainstorm-diff` message; the seqs this session wrote are the `details.seqs` of its `brainstorm` tool results. `by` cannot
 * tell supervisor sessions apart: all of them write as `supervisor`.
 * The tool's help names each field's format from the record schemas (src/plan/brainstorm.ts); its `data` description
 * restates the one supervisors got wrong: lines fields are arrays.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { fenced } from "../views/cards.ts";
import { card, type FactoryCard } from "../base/card.ts";
import { BRAINSTORM_RECORDS, type BrainstormRecordName } from "../answers.ts";
import { brainstormSession, markBrainstormSession, openBrainstorm, sessionsOf, type Brainstorm, type BrainstormRoleName } from "../plan/brainstorm.ts";
import { approvalPlanName, requireSpecificationEditable, startApprovedPlan } from "../plan/plan-approval.ts";
import { errorText } from "../base/util.ts";
import type { Action, Item } from "memory-store";

export const BRAINSTORM_DIFF = "brainstorm-diff";
const BRAINSTORM_TOOL = "brainstorm";

export type BranchEntry = { type: string; customType?: string; details?: unknown; message?: unknown };
type LogRange = { from_seq: number; to_seq: number };
type TurnDiffDetails = { repo: string; logs: Record<string, LogRange>; card: FactoryCard };
/** The `details` of a `brainstorm` tool result: per log, the seqs the call appended. */
type OwnWriteDetails = { repo: string; seqs: Record<string, number[]> };
type ToolResultMessage = { role?: string; toolName?: string; details?: unknown };

const DATA_DESCRIPTION =
  'field values, each in the format its field names in the description; a lines field (today, requirements, constraints, from) is an array of single-line strings, e.g. {"today": ["first line", "second line"]}, never one string';

const DIFF_HEADING = "The changes to this session's brainstorm records since your last turn (the user's edits through the views; your own writes as one line each):";
const FACTORY_COUNTS_HEADING = "# the factory's writes per plan (read them with the brainstorm tool's list)";

/** The `by` of actions shown verbatim; every other `by` is the factory's, shown as counts. */
const VERBATIM_AUTHORS: ReadonlySet<string> = new Set<BrainstormRoleName>(["user", "supervisor"]);

const registered = new WeakSet<ExtensionAPI>();

/** Once `origin` is marked, open its brainstorm and register the supervisor's brainstorm tool, once per extension. */
export async function registerBrainstormTools(pi: ExtensionAPI, origin: string): Promise<void> {
  if (registered.has(pi)) return;
  const mark = brainstormSession(origin);
  if (mark === null) return;
  registered.add(pi);
  const brainstorm = await openBrainstorm(mark.repo, origin);
  pi.registerTool(withApproval(brainstorm, origin, brainstorm.role("supervisor").tool(BRAINSTORM_TOOL)) as never);
}

type BrainstormTool = ReturnType<ReturnType<Brainstorm["role"]>["tool"]>;
type ToolAnswer = Awaited<ReturnType<BrainstormTool["execute"]>>;
/** The brainstorm tool whose write results carry this session's own seqs. */
type RecordingTool = Omit<BrainstormTool, "execute"> & {
  execute(...args: Parameters<BrainstormTool["execute"]>): Promise<Omit<ToolAnswer, "details"> & { details: OwnWriteDetails | undefined }>;
};
type ToolParams = { record: string; op: string; id?: string; data?: Record<string, unknown> };

/**
 * The tool, recording in its result's `details` the seq its write appended, plus `startApprovedPlan` after a successful
 * add or edit of a plan or specification, its outcome appended to the text; an edit of a specification whose wave takes
 * no new goal is refused before anything is written.
 */
function withApproval(brainstorm: Brainstorm, origin: string, tool: BrainstormTool): RecordingTool {
  // Writes run one at a time: calls sent in parallel would read the same seq before and each take the first add after it.
  let previousWrite: Promise<unknown> = Promise.resolve();
  const { parameters } = tool;
  return {
    ...tool,
    parameters: { ...parameters, properties: { ...parameters.properties, data: { type: "object", description: DATA_DESCRIPTION } } },
    async execute(...args: Parameters<BrainstormTool["execute"]>) {
      const { record, op, id, data } = args[1] as ToolParams;
      if (record === "specification" && op === "edit" && id !== undefined) {
        const refusal = await requireSpecificationEditable(brainstorm, id).then(() => null, (error: unknown) => errorText(error));
        if (refusal !== null) return { content: [{ type: "text" as const, text: refusal }], details: undefined, isError: true };
      }
      const isWrite = op !== "list" && (BRAINSTORM_RECORDS as readonly string[]).includes(record);
      const log = isWrite ? brainstorm.log(record as BrainstormRecordName) : undefined;
      if (log === undefined) return tool.execute(...args);
      const write = previousWrite.then(async () => {
        const seqBefore = await log.lastSeq();
        const answer = await tool.execute(...args);
        if (answer.isError) return { answer, ownAction: undefined };
        // Each write op appends exactly one action; another session writing meanwhile may append beside it.
        const isThisWrite = (action: Action) => action.by === "supervisor" && action.op === op && (op === "add" || action.id === id);
        return { answer, ownAction: (await log.since(seqBefore)).find(isThisWrite) };
      });
      previousWrite = write.catch(() => undefined);
      const { answer, ownAction } = await write;
      if (answer.isError) return answer;
      const details: OwnWriteDetails = { repo: brainstorm.repo, seqs: { [record]: ownAction === undefined ? [] : [ownAction.seq] } };
      const recorded = { ...answer, details };
      if (op !== "add" && op !== "edit") return recorded;
      const written = op === "add" ? { plan_name: data?.plan_name } : (await brainstorm.log(record as BrainstormRecordName).state()).find((item) => item.id === id);
      const planName = approvalPlanName(record, (written ?? null) as Item | null);
      if (planName === undefined) return recorded;
      const outcome = await startApprovedPlan(brainstorm.repo, planName, { origin }).then(
        ({ declared, updated, waiting }) =>
          `plan ${planName}: declared waves ${declared.join(", ") || "none"}; goals changed ${updated.join(", ") || "none"}; specifications waiting ${waiting.join(", ") || "none"}`,
        (error: unknown) => `plan ${planName} did not start (the item stays written): ${errorText(error)}`,
      );
      return { ...recorded, content: [...recorded.content, { type: "text" as const, text: outcome }] };
    },
  };
}

/** Per log, the to_seq of the latest diff message on the branch that holds that log, over the mark's baseline. */
function seenSeqs(repo: string, baseline: Record<string, number>, branch: Iterable<BranchEntry>): Record<string, number> {
  const seen: Record<string, number> = { ...baseline };
  for (const entry of branch) {
    const details = entry.details as TurnDiffDetails | undefined;
    if (entry.type !== "custom_message" || entry.customType !== BRAINSTORM_DIFF || details?.repo !== repo) continue;
    for (const [log, range] of Object.entries(details.logs)) seen[log] = range.to_seq;
  }
  return seen;
}

/** Per log, the seqs this session's own `brainstorm` tool calls appended, read from their results on the branch. */
function ownSeqs(repo: string, branch: Iterable<BranchEntry>): Map<string, Set<number>> {
  const own = new Map<string, Set<number>>();
  for (const entry of branch) {
    const message = entry.message as ToolResultMessage | undefined;
    if (entry.type !== "message" || message?.role !== "toolResult" || message.toolName !== BRAINSTORM_TOOL) continue;
    const details = message.details as OwnWriteDetails | undefined;
    if (details?.repo !== repo) continue;
    for (const [log, seqs] of Object.entries(details.seqs)) own.set(log, new Set([...(own.get(log) ?? []), ...seqs]));
  }
  return own;
}

/** One line for a write of this session: the supervisor already holds its values. */
function ownWriteLine(action: Action): string {
  const fieldNames = Object.keys(action.data ?? {}).join(", ");
  return `seq ${action.seq} ${action.op} ${action.id} by you${fieldNames === "" ? "" : `: ${fieldNames}`}`;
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

/**
 * The supervisor's view of each brainstorm log's changes since the seqs `seen` to the records of session `origin`, with
 * the seq range read per log; the range spans every action, so other records' changes are passed over for good.
 */
async function supervisorDiffs(
  brainstorm: Brainstorm,
  origin: string,
  seen: Record<string, number>,
  own: Map<string, Set<number>>,
): Promise<{ text: string; logs: Record<string, LogRange> }> {
  const logs: Record<string, LogRange> = {};
  const parts: string[] = [];
  const sessionPlans = (await brainstorm.logs.plan.state()).filter((plan) => sessionsOf(plan).includes(origin));
  const planRecords = new Map(sessionPlans.map((plan) => [plan.id, plan]));
  const countsByPlan = new Map<string, Map<BrainstormRecordName, Set<string>>>();
  for (const name of BRAINSTORM_RECORDS) {
    const log = brainstorm.log(name);
    const fromSeq = seen[name];
    const history = await log.since(0);
    // A record's sessions are set on its add or by the edit that adopts it; read from the log, they outlive a remove.
    const sessionsById = new Map(history.filter((action) => action.data?.sessions !== undefined).map((action) => [action.id, sessionsOf(action.data)]));
    const isSessionRecord = (action: Action) => sessionsById.get(action.id)?.includes(origin) ?? false;
    const changes = history.filter((action) => action.seq > fromSeq);
    logs[name] = { from_seq: fromSeq, to_seq: Math.max(fromSeq, ...changes.map((action) => action.seq)) };
    const actions = changes.filter(isSessionRecord);
    const ownSeqsOfLog = own.get(name) ?? new Set<number>();
    const shown = log.schema("supervisor");
    const verbatimActions = actions.filter((action) => VERBATIM_AUTHORS.has(action.by));
    const lines = verbatimActions.map((action) => (ownSeqsOfLog.has(action.seq) ? ownWriteLine(action) : shown.diff([action]))).filter((line) => line !== "");
    if (lines.length > 0) parts.push(`# ${name}\n${lines.join("\n")}`);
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

/** The marked brainstorm's turn diff for its supervisor. */
export async function brainstormDiffMessage(origin: string, branch: Iterable<BranchEntry>) {
  const mark = brainstormSession(origin);
  if (mark === null) return undefined;
  // A mark from before baselines were stored: its first turn sets the baseline and sends no history.
  if (mark.seqs === undefined) {
    await markBrainstormSession(origin, mark.repo);
    return undefined;
  }
  const brainstorm = await openBrainstorm(mark.repo);
  const entries = [...branch];
  const diff = await supervisorDiffs(brainstorm, origin, seenSeqs(mark.repo, mark.seqs, entries), ownSeqs(mark.repo, entries));
  if (diff.text === "") return undefined;
  return diffMessage(mark.repo, diff.logs, diff.text);
}
