/**
 * Cold resumes of a plan's sessions (`run/cold-resumes.jsonl` of its store, a `Log` of `memory-store`): requests sent
 * after the prompt cache expired, so the session wrote its whole conversation into the cache again.
 * - `coldResumes` is the rule over one Pi session file's entries; `recordColdResumes` scans every session of a plan
 * - An item's `key` is `<sessionId>/<entry>`: a resume is added once, however often the scan runs
 */
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { architectDir, readArchitectLog } from "./architect.ts";
import { orchestratorHome, turnSubject } from "./orchestrator.ts";
import { plannerDir, readPlannerLog } from "./planner.ts";
import { turnSession } from "./plan-views.ts";
import { choice, line, Log, number, record, text, type Item } from "memory-store";
import { reviewerSession } from "./review.ts";
import { ROLE_SETTINGS, type AgentRole, type RoleSettings } from "./role-settings.ts";
import { sessionEntries, sessionFilePath } from "./runner.ts";
import { scoutDirs, type ScoutCaller } from "./scouts.ts";
import { messageText } from "./state.ts";
import { memoryStoreRoot } from "./store.ts";
import type { TaskRecord } from "./tasks.ts";
import { isRecord, piUsage, type Usage } from "./util.ts";
import { waveReviewsDir } from "./wave-poke.ts";
import type { WaveFile } from "./waves.ts";

export const SESSION_ROLES = ["coder", "documenter", "reviewer", "orchestrator", "scout", "planner", "architect"] as const satisfies readonly AgentRole[];
export type SessionRole = (typeof SESSION_ROLES)[number];

const CACHE_LIFETIME_MS: Record<RoleSettings["cacheRetention"], number> = { short: 5 * 60_000, long: 60 * 60_000 };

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
const isRequest = (entry: Entry) => message(entry)?.role === "assistant" && isRecord(message(entry)!.usage);
const isCacheTouch = (entry: Entry) => isRequest(entry) || entry.type === "usage";
/** The usage record and provider/model of a cache touch: a message's, or a `usage` entry's own fields. */
const touchOf = (entry: Entry): Message => message(entry) ?? entry;
const modelOf = (entry: Entry) => `${String(touchOf(entry).provider)}/${String(touchOf(entry).model)}`;
const usageOf = (entry: Entry): Usage => piUsage(touchOf(entry).usage)!;
const costOf = (entry: Entry, kind: "input" | "cacheRead" | "cacheWrite"): number => {
  const usage = touchOf(entry).usage;
  const cost = isRecord(usage) && isRecord(usage.cost) ? usage.cost[kind] : 0;
  return typeof cost === "number" ? cost : 0;
};
const timeOf = (entry: Entry) => Date.parse(String(entry.timestamp));

const ORCHESTRATOR_CAUSES = { relaying: "relay", ruling: "ruling", orchestrating: "orchestrating" } as const;

function causeOf(before: readonly Entry[], role: SessionRole): string {
  if (message(before.at(-1) ?? {})?.role === "toolResult") return "tool_wait";
  if (role === "reviewer") return "next_review";
  if (role === "coder" || role === "documenter") {
    const state = before.findLast((entry) => entry.type === "custom" && entry.customType === "factory-state");
    const reason = state !== undefined && isRecord(state.data) ? state.data.reason : undefined;
    return typeof reason === "string" ? reason : "other";
  }
  if (role === "orchestrator") {
    const prompt = before.map(message).findLast((each) => each?.role === "user");
    const subject = prompt ? turnSubject(messageText(prompt)) : null;
    if (subject === null) return "other";
    return typeof subject === "string" ? ORCHESTRATOR_CAUSES[subject] : "question";
  }
  return "other";
}

/** The cold resumes among the requests of one session file's entries, in file order. */
export function coldResumes(entries: readonly Entry[], role: SessionRole): ColdResume[] {
  const lifetimeMs = CACHE_LIFETIME_MS[ROLE_SETTINGS[role].cacheRetention];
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
      cause: causeOf(before, role),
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
    role: choice(SESSION_ROLES),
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

/** One session of a plan and where it belongs. */
type PlanSession = { path: string | null | undefined; role: SessionRole; wave: string | null; waveId: string | null; task: string | null };

async function scoutSessions(caller: ScoutCaller, wave: string | null, waveId: string | null, task: string | null): Promise<PlanSession[]> {
  const dirs = await scoutDirs(caller);
  return Promise.all(dirs.map(async (dir) => ({ path: await turnSession(join(dir, "session")), role: "scout" as const, wave, waveId, task })));
}

async function waveSessions({ fold }: WaveFile, records: ReadonlyMap<string, TaskRecord>): Promise<PlanSession[]> {
  const at = { wave: fold.tag, waveId: fold.id };
  const orchestrator = orchestratorHome(fold.id);
  const sessions: PlanSession[] = [
    { ...at, task: null, role: "reviewer", path: await reviewerSession(waveReviewsDir(fold.id), fold.id) },
    { ...at, task: null, role: "orchestrator", path: await reviewerSession(orchestrator.dir, orchestrator.sessionId) },
    ...(await scoutSessions({ kind: "wave", id: fold.id }, fold.tag, fold.id, null)),
  ];
  for (const task of fold.tasks) {
    const taskRecord = task.taskId === null ? undefined : records.get(task.taskId);
    if (taskRecord === undefined) continue;
    sessions.push({ ...at, task: task.key, role: task.role ?? "coder", path: await sessionFilePath(taskRecord.sessionDir, taskRecord.sessionId) });
    sessions.push(...(await scoutSessions({ kind: "task", id: taskRecord.id }, fold.tag, fold.id, task.key)));
  }
  return sessions;
}

async function planSessions(store: string): Promise<PlanSession[]> {
  const turnPaths = async (dir: string, ids: string[]) => Promise.all(ids.map((id) => turnSession(join(dir, id))));
  const turnIds = (events: readonly { kind: string; id?: string }[]) => events.flatMap((event) => (event.kind === "turn" && event.id !== undefined ? [event.id] : []));
  const planner = await turnPaths(plannerDir(store), turnIds(await readPlannerLog(store)));
  const architect = await turnPaths(architectDir(store), turnIds(await readArchitectLog(store)));
  const outsideWaves = { wave: null, waveId: null, task: null };
  return [
    ...planner.map((path) => ({ ...outsideWaves, path, role: "planner" as const })),
    ...architect.map((path) => ({ ...outsideWaves, path, role: "architect" as const })),
    ...(await scoutSessions({ kind: "plan", id: store }, null, null, null)),
  ];
}

/** Appends the cold resumes of every session of the plan `store` that its log does not hold yet. */
export async function recordColdResumes(store: string, waves: readonly WaveFile[], records: ReadonlyMap<string, TaskRecord>): Promise<void> {
  const sessions = [...(await Promise.all(waves.map((wave) => waveSessions(wave, records)))).flat(), ...(await planSessions(store))];
  const log = coldResumesLog(store);
  const knownKeys = new Set((await log.state()).map((item) => item.key));
  const newItems: Partial<ColdResumeItem>[] = [];
  for (const session of sessions) {
    if (!session.path) continue;
    const entries = await sessionEntries(session.path);
    const sessionId = String(entries.find((entry) => entry.type === "session")?.id ?? "");
    for (const resume of coldResumes(entries, session.role)) {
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
