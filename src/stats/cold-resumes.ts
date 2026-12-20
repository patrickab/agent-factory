/**
 * Cold resumes of a plan's sessions (`run/cold-resumes.jsonl` of its store, a `Log` of `memory-store`): requests sent
 * after the prompt cache expired, so the session wrote its whole conversation into the cache again.
 * - `coldResumes` is the rule over one session's entries in Pi's shapes (`agentSessionEntries`: a Pi session's file or
 *   a thread's transcript); `recordColdResumes` scans every session the agent
 *   records of a plan's callers name (its own, its waves', their started tasks'), each with its record's role
 * - An orchestrator resume's cause is the turn recorded by its wave's launch the request falls under (`orchestratorTurnAt`)
 * - An item's `key` is `<sessionId>/<entry>`: a resume is added once, however often the scan runs
 */
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { orchestratorTurnAt, type WaveEvent, type WaveFile } from "../wave/wave-record.ts";
import { choice, line, Log, number, record, text, type Item } from "memory-store";
import { AGENT_ROLES, CACHE_RETENTION, type AgentRole } from "../agents/agent-roles.ts";
import { readAgentRecords, sessionRecords, type AgentCaller } from "../agents/agent-runs.ts";
import type { AgentSession } from "../agents/agent-contexts.ts";
import { agentSessionEntries } from "../agents/thread-transcript.ts";
import { memoryStoreRoot } from "../base/store.ts";
import type { Usage } from "../answers.ts";
import { callUsage, modelCall } from "../agents/metrics.ts";
import { isRecord } from "../base/util.ts";

const CACHE_LIFETIME_MS: Record<typeof CACHE_RETENTION, number> = { short: 5 * 60_000, long: 60 * 60_000 };

export interface ColdResume {
  at: string;
  entry: string;
  model: string;
  idleMs: number;
  cachedBefore: number;
  rewritten: number;
  cost: number;
  extraCost: number;
  cause: string;
}

type Entry = Record<string, unknown>;
type Message = Record<string, unknown>;

const message = (entry: Entry): Message | null => (entry.type === "message" && isRecord(entry.message) ? entry.message : null);
/** A cache touch is a model call (`metrics.ts`); only a message's can resume cold, a `usage` entry only warms. */
const isCacheTouch = (entry: Entry) => modelCall(entry) !== null;
const isRequest = (entry: Entry) => isCacheTouch(entry) && message(entry) !== null;
const touchOf = (entry: Entry): Message => modelCall(entry)!;
const modelOf = (entry: Entry) => `${String(touchOf(entry).provider)}/${String(touchOf(entry).model)}`;
const usageOf = (entry: Entry): Usage => callUsage(entry)!;
const costOf = (entry: Entry, kind: "input" | "cacheRead" | "cacheWrite"): number => {
  const usage = touchOf(entry).usage;
  const cost = isRecord(usage) && isRecord(usage.cost) ? usage.cost[kind] : 0;
  return typeof cost === "number" ? cost : 0;
};
const timeOf = (entry: Entry) => Date.parse(String(entry.timestamp));

const ORCHESTRATOR_CAUSES = { relaying: "relay", ruling: "ruling", orchestrating: "orchestrating" } as const;

function causeOf(entry: Entry, before: readonly Entry[], role: AgentRole, waveEvents: readonly WaveEvent[]): string {
  if (message(before.at(-1) ?? {})?.role === "toolResult") return "tool_wait";
  if (role === "reviewer") return "next_review";
  if (role === "coder" || role === "documenter") {
    const state = before.findLast((entry) => entry.type === "custom" && entry.customType === "factory-state");
    const reason = state !== undefined && isRecord(state.data) ? state.data.reason : undefined;
    return typeof reason === "string" ? reason : "other";
  }
  if (role === "orchestrator") {
    const turn = orchestratorTurnAt(waveEvents, String(entry.timestamp));
    if (turn === null) return "other";
    return typeof turn === "string" ? ORCHESTRATOR_CAUSES[turn] : "question";
  }
  return "other";
}

/** The cold resumes among the requests of one session file's entries, in file order; `waveEvents`: the log of the session's wave (none outside one). */
export function coldResumes(entries: readonly Entry[], role: AgentRole, waveEvents: readonly WaveEvent[]): ColdResume[] {
  const lifetimeMs = CACHE_LIFETIME_MS[CACHE_RETENTION];
  const resumes: ColdResume[] = [];
  entries.forEach((entry, index) => {
    if (!isRequest(entry) || index === 0) return;
    const before = entries.slice(0, index);
    const sinceCompaction = before.slice(before.findLastIndex((each) => each.type === "compaction") + 1);
    const previous = sinceCompaction.findLast((each) => isCacheTouch(each) && modelOf(each) === modelOf(entry));
    if (previous === undefined) return;
    const usage = usageOf(entry);
    const previousUsage = usageOf(previous);
    const cachedBefore = previousUsage.cacheRead + previousUsage.cacheWrite;
    const idleMs = timeOf(before.at(-1)!) - timeOf(previous);
    const isCold = idleMs > lifetimeMs && cachedBefore > 0 && usage.cacheRead < cachedBefore;
    if (!isCold) return;
    const uncachedTokens = usage.input + usage.cacheWrite;
    const uncachedRate = uncachedTokens === 0 ? 0 : (costOf(entry, "input") + costOf(entry, "cacheWrite")) / uncachedTokens;
    const lastRead = [...before, entry].findLast((each) => isCacheTouch(each) && usageOf(each).cacheRead > 0);
    const readRate = lastRead === undefined ? 0 : costOf(lastRead, "cacheRead") / usageOf(lastRead).cacheRead;
    resumes.push({
      at: String(entry.timestamp),
      entry: String(entry.id),
      model: modelOf(entry),
      idleMs,
      cachedBefore,
      rewritten: usage.cacheWrite,
      cost: usage.cost,
      extraCost: (cachedBefore - usage.cacheRead) * (uncachedRate - readRate),
      cause: causeOf(entry, before, role, waveEvents),
    });
  });
  return resumes;
}

const coldResumeRecord = record("cold_resume", {
  describe: "A request sent after the session's prompt cache expired",
  fields: {
    key: line({ required: true }),
    resumedAt: line(),
    plan: line(),
    wave: line(),
    waveId: line(),
    task: line(),
    role: choice(AGENT_ROLES),
    sessionId: line(),
    entry: line(),
    model: line(),
    idleMs: number(),
    cachedBefore: number(),
    rewritten: number(),
    cost: number(),
    extraCost: number(),
    cause: text(),
  },
});
export type ColdResumeItem = Item<typeof coldResumeRecord.fields>;

const coldResumesLog = (store: string) => new Log(coldResumeRecord, join(memoryStoreRoot(), store, "run", "cold-resumes.jsonl"), {});

/** Where a caller's sessions belong in the plan; `waveEvents`: its wave's log (none outside a wave). */
type Placement = { wave: string | null; waveId: string | null; task: string | null; waveEvents: readonly WaveEvent[] };
/** One session of a plan, where it belongs and the role its record names. */
type PlanSession = Placement & { session: AgentSession; role: AgentRole };

async function callerSessions(caller: AgentCaller, placement: Placement): Promise<PlanSession[]> {
  const records = sessionRecords(await readAgentRecords(caller));
  return records.map((record) => ({ ...placement, session: record.session, role: record.role }));
}

/** The sessions of the plan's callers: its own, each wave's and each started task's of a wave. */
async function planSessions(store: string, waves: readonly WaveFile[]): Promise<PlanSession[]> {
  const callers: [AgentCaller, Placement][] = [[{ kind: "plan", id: store }, { wave: null, waveId: null, task: null, waveEvents: [] }]];
  for (const { fold, events } of waves) {
    callers.push([{ kind: "wave", id: fold.id }, { wave: fold.tag, waveId: fold.id, task: null, waveEvents: events }]);
    const startedTasks = fold.tasks.filter((task) => task.started);
    for (const task of startedTasks) callers.push([{ kind: "task", id: task.id }, { wave: fold.tag, waveId: fold.id, task: task.key, waveEvents: events }]);
  }
  return (await Promise.all(callers.map(([caller, placement]) => callerSessions(caller, placement)))).flat();
}

/** Appends the cold resumes of every session of the plan `store` that its log does not hold yet. */
export async function recordColdResumes(store: string, waves: readonly WaveFile[]): Promise<void> {
  const sessions = await planSessions(store, waves);
  const log = coldResumesLog(store);
  const knownKeys = new Set((await log.state()).map((item) => item.key));
  const newItems: Partial<ColdResumeItem>[] = [];
  for (const session of sessions) {
    const entries = await agentSessionEntries(session.session);
    const sessionId = session.session.id;
    for (const resume of coldResumes(entries, session.role, session.waveEvents)) {
      const key = `${sessionId}/${resume.entry}`;
      if (knownKeys.has(key)) continue;
      knownKeys.add(key);
      const { at, ...fields } = resume;
      newItems.push({ ...fields, resumedAt: at, key, plan: store, wave: session.wave ?? "", waveId: session.waveId ?? "", task: session.task ?? "", role: session.role, sessionId });
    }
  }
  if (newItems.length === 0) return;
  await mkdir(dirname(log.file), { recursive: true });
  for (const item of newItems) await log.add(item, "factory");
}

/** The plan's cold resumes in the order added; none without a log. */
export async function readColdResumes(store: string): Promise<ColdResumeItem[]> {
  return coldResumesLog(store).state();
}
