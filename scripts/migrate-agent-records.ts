/**
 * One-time backfill of agent records (contract agent-records): `bun scripts/migrate-agent-records.ts`.
 * - One record per existing session file, found by role: task records (coder, documenter, a lone task's reviewer
 *   rounds), wave reviews dirs and orchestrator homes, architect turn dirs (`turn` events), scout dirs
 * - `at`: the session file's first entry's timestamp
 * - Idempotent: a session its caller's log already holds is skipped
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { readAgentRecords, recordAgentLaunch, sessionFile, type AgentCaller, type AgentRecord } from "../src/agents/agent-runs.ts";
import { architectDir, architectsRoot, readArchitectLog } from "../src/plan/architect.ts";
import type { AgentSession } from "../src/agents/context-launcher.ts";
import { orchestratorHome } from "../src/wave/orchestrator.ts";
import { taskReviewsDir } from "../src/agents/review.ts";
import { readScout, scoutDirs } from "../src/agents/scouts.ts";
import { listTasks } from "../src/task/tasks.ts";
import { ifMissing, readJsonl } from "../src/base/util.ts";
import { isWaveId, waveReviewsDir, wavesDir } from "../src/wave/wave-store.ts";

/** A launch to record, before its time is read from its session file. */
type FoundSession = Omit<AgentRecord, "at">;

const SESSION_SUFFIX = ".jsonl";

/** The sessions Pi wrote in `dir` (`<time>_<id>.jsonl`). */
async function sessionsIn(dir: string): Promise<AgentSession[]> {
  const names = (await ifMissing(readdir(dir), [])).filter((name) => name.endsWith(SESSION_SUFFIX) && name.includes("_"));
  return names.map((name) => ({ dir, id: name.slice(name.indexOf("_") + 1, -SESSION_SUFFIX.length) }));
}

async function taskSessions(): Promise<FoundSession[]> {
  const found: FoundSession[] = [];
  for (const task of await listTasks()) {
    const caller: AgentCaller = { kind: "task", id: task.id };
    const role = task.role ?? "coder";
    found.push({ handle: `${role}:${task.id}`, role, caller, session: { dir: task.sessionDir, id: task.sessionId } });
    for (const session of await sessionsIn(taskReviewsDir(task.sessionId))) found.push({ handle: `reviewer:${task.id}`, role: "task-reviewer", caller, session });
  }
  return found;
}

async function waveSessions(): Promise<FoundSession[]> {
  const waveIds = (await ifMissing(readdir(wavesDir()), [])).filter(isWaveId);
  return waveIds.flatMap((id): FoundSession[] => {
    const caller: AgentCaller = { kind: "wave", id };
    const orchestrator = orchestratorHome(id);
    return [
      { handle: `reviewer:${id}`, role: "reviewer", caller, session: { dir: waveReviewsDir(id), id } },
      { handle: `orchestrator:${id}`, role: "orchestrator", caller, session: { dir: orchestrator.dir, id: orchestrator.sessionId } },
    ];
  });
}

async function architectSessions(): Promise<FoundSession[]> {
  const found: FoundSession[] = [];
  for (const storeDir of await ifMissing(readdir(architectsRoot()), [])) {
    const store = decodeURIComponent(storeDir);
    const turnIds = (await readArchitectLog(store)).flatMap((event) => (event.kind === "turn" ? [event.id] : []));
    for (const turn of turnIds) {
      for (const session of await sessionsIn(join(architectDir(store), turn))) found.push({ handle: `architect:${store}`, role: "architect", caller: { kind: "plan", id: store }, session });
    }
  }
  return found;
}

async function scoutSessions(): Promise<FoundSession[]> {
  const found: FoundSession[] = [];
  for (const dir of await scoutDirs()) {
    const { declaration } = await readScout(dir);
    for (const session of await sessionsIn(join(dir, "session"))) found.push({ handle: `scout:${declaration.id}`, role: "scout", caller: declaration.caller, session });
  }
  return found;
}

/** The timestamp of the session file's first entry; a session file always starts with Pi's header. */
async function launchTime(path: string): Promise<string> {
  const [first] = await readJsonl<{ timestamp?: unknown }>(path);
  if (typeof first?.timestamp !== "string") throw new Error(`${path}: its first entry has no timestamp`);
  return first.timestamp;
}

const isSameSession = (a: AgentSession, b: AgentSession): boolean => a.dir === b.dir && a.id === b.id;

async function main(): Promise<void> {
  const found = [...(await taskSessions()), ...(await waveSessions()), ...(await architectSessions()), ...(await scoutSessions())];
  let added = 0;
  for (const launch of found) {
    const path = await sessionFile(launch.session);
    if (path === null) continue;
    const records = await readAgentRecords(launch.caller);
    if (records.some((record) => isSameSession(record.session, launch.session))) continue;
    await recordAgentLaunch({ ...launch, at: await launchTime(path) });
    added++;
  }
  console.log(`agent records: ${added} added`);
}

await main();
