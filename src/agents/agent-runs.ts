/**
 * Agent records (contract agent-records): one record per launch of an agent, in its caller's log
 * `<factory home>/agents/<callerKey>.jsonl`, so a reader finds an agent's sessions from records, not from a role's paths.
 * - Written only by the two launch points before `startAgent`: `runTaskCommand` (`runner.ts`) and `runRoleChildOnce`
 *   (`role-child.ts`); a rerun or follow-up in the same session appends another record
 * - `handleRecords` is the one lookup of an agent by its handle (or a unique id prefix of it)
 * - `sessionFile` is the one finder of a session's file, for launchers and readers alike
 * - `sessionThreads`, `sessionThread` and `recordSessionThread` are the one reader and writer of `<dir>/thread.json`:
 *   factory session id -> the engine session ids of its t3 threads, oldest first, for read-only roles and coders alike;
 *   a one-run role's session gains a thread per run, a coder's keeps one
 * - Light on purpose: the runner, the reviewer child, the pi-slot host and the scripts load it; no views, waves or scouts
 */
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SessionId } from "harness-bridge";
import type { AgentRole } from "./agent-roles.ts";
import type { AgentSession } from "./agent-contexts.ts";
import { factoryHome } from "../base/settings.ts";
import { FactoryError, ifMissing, readJsonl, writeAtomic } from "../base/util.ts";

/** `id`: the task's, the wave's, the session's, the plan's store or the workspace's (null for a caller without one: the CLI). */
export type AgentCaller = { kind: "task" | "wave" | "plan" | "session" | "workspace"; id: string | null };
/** `handle`: `<type>:<id>` (`contexts.get`'s handle); `at`: the launch, ISO. */
export type AgentRecord = { handle: string; role: AgentRole; caller: AgentCaller; session: AgentSession; at: string };

/** The caller's file and directory name: `<kind>-<id URI-encoded>` (`none` for a caller without id). */
export function callerKey(caller: AgentCaller): string {
  return `${caller.kind}-${encodeURIComponent(caller.id ?? "none")}`;
}

const agentsDir = (): string => join(factoryHome(), "agents");
const callerLog = (caller: AgentCaller): string => join(agentsDir(), `${callerKey(caller)}.jsonl`);

/** Appends the record with one write, so launches from different processes never tear a line. */
export async function recordAgentLaunch(record: AgentRecord): Promise<void> {
  await mkdir(agentsDir(), { recursive: true });
  await appendFile(callerLog(record.caller), `${JSON.stringify(record)}\n`);
}

/** The caller's records in file order; none without a log. */
export async function readAgentRecords(caller: AgentCaller): Promise<AgentRecord[]> {
  return readJsonl<AgentRecord>(callerLog(caller));
}

/** The first record of each distinct session, in order: a rerun or follow-up appends a record of the same session. */
export function sessionRecords(records: readonly AgentRecord[]): AgentRecord[] {
  const firsts = new Map<string, AgentRecord>();
  for (const record of records) {
    const key = `${record.session.dir}\0${record.session.id}`;
    if (!firsts.has(key)) firsts.set(key, record);
  }
  return [...firsts.values()];
}

/** The distinct sessions the records of `handle` name, in order of their first launch. */
export function agentSessions(records: readonly AgentRecord[], handle: string): AgentSession[] {
  return sessionRecords(records.filter((record) => record.handle === handle)).map((record) => record.session);
}

/** The Pi session ids of the distinct sessions of `handle`, oldest first. */
export function agentSessionIds(records: readonly AgentRecord[], handle: string): string[] {
  return agentSessions(records, handle).map((session) => session.id);
}

/**
 * Every record of the agent `<type>:<id>`, `id` its own or a unique prefix of it, over every caller's log; none without
 * a match. A prefix that matches more than one handle is `invalid`.
 */
export async function handleRecords(handle: string): Promise<AgentRecord[]> {
  const logs = (await ifMissing(readdir(agentsDir()), [])).filter((name) => name.endsWith(".jsonl"));
  const records = (await Promise.all(logs.map((name) => readJsonl<AgentRecord>(join(agentsDir(), name))))).flat();
  const handles = new Set(records.map((record) => record.handle));
  const matches = handles.has(handle) ? [handle] : [...handles].filter((each) => each.startsWith(handle));
  if (matches.length > 1) throw new FactoryError("invalid", `"${handle}" matches ${matches.length} agents (${matches.join(", ")}), give more of the id`);
  return records.filter((record) => record.handle === matches[0]);
}

/** The session's file `<time>_<id>.jsonl` in its dir, null before it exists. */
export async function sessionFile(session: AgentSession): Promise<string | null> {
  const name = (await ifMissing(readdir(session.dir), [])).find((file) => file.endsWith(`_${session.id}.jsonl`));
  return name === undefined ? null : join(session.dir, name);
}

/** Per session dir: factory session id -> engine session ids of its threads, oldest first. */
const THREADS_FILE = "thread.json";

async function readThreads(dir: string): Promise<Record<string, SessionId[]>> {
  return JSON.parse(await ifMissing(readFile(join(dir, THREADS_FILE), "utf8"), "{}")) as Record<string, SessionId[]>;
}

/** Every t3 thread of the session, oldest first; none when it has none. */
export async function sessionThreads(session: AgentSession): Promise<SessionId[]> {
  return (await readThreads(session.dir))[session.id] ?? [];
}

/** The session's last t3 thread, the one a run resumes; null when it has none. */
export async function sessionThread(session: AgentSession): Promise<SessionId | null> {
  return (await sessionThreads(session)).at(-1) ?? null;
}

/** Appends `thread` to the session's threads unless it is already the last; null drops its entry. */
export async function recordSessionThread(session: AgentSession, thread: SessionId | null): Promise<void> {
  const { [session.id]: earlier = [], ...others } = await readThreads(session.dir);
  if (thread !== null && earlier.at(-1) === thread) return;
  const threads = thread === null ? others : { ...others, [session.id]: [...earlier, thread] };
  await writeAtomic(join(session.dir, THREADS_FILE), JSON.stringify(threads));
}

/** The file of the latest session the records of `handle` name, null before its launch. */
export async function latestSessionFile(records: readonly AgentRecord[], handle: string): Promise<string | null> {
  const session = agentSessions(records, handle).at(-1);
  return session === undefined ? null : sessionFile(session);
}
