/**
 * Context records (contract `agent-context`): per agent session, what its launches got as context, and the cache share
 * of its first answer, in `<session dir>/contexts/<session id>.jsonl`.
 * - Append only: the launcher and the agent's Pi plugin write the same file from different processes
 * - Writers: `compose`'s callers (`context-launcher.ts`) and the task's plugin; readers: `contexts.get`, the views
 */
import { appendFile, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { AgentRole } from "./agent-roles.ts";
import { readJsonl } from "../base/util.ts";

/** Estimated characters per token: a part's token count is an estimate, no tokenizer runs. */
const CHARS_PER_TOKEN = 4;

/** One rendered part of an agent's first context, as the agent got it. */
export type ContextPartRecord = { name: string; source: string; stable: boolean; chars: number; tokens: number; text: string };

export function contextPart(name: string, source: string, stable: boolean, text: string): ContextPartRecord {
  return { name, source, stable, chars: text.length, tokens: Math.ceil(text.length / CHARS_PER_TOKEN), text };
}

/** A line of an agent session's context record: a launch opens, `parts` adds to it, `first_answer` gives its first request's cache share. */
export type ContextEntry =
  | { type: "launch"; at: string; role: AgentRole; parts: ContextPartRecord[] }
  | { type: "parts"; parts: ContextPartRecord[] }
  | { type: "first_answer"; cacheShare: number | null };

/** One launch of an agent session with its parts; `cacheShare` null until answered or without input tokens. */
export type AgentContext = { role: AgentRole; at: string; parts: ContextPartRecord[]; cacheShare: number | null };

/** An agent's Pi session: its folder and session id. */
export type AgentSession = { dir: string; id: string };

// A subfolder: a `.jsonl` beside the session files would be found as a session.
const contextsDir = (dir: string): string => join(dir, "contexts");
const contextFile = (session: AgentSession): string => join(contextsDir(session.dir), `${session.id}.jsonl`);

/** Appends `entry` to the session's context record; append only, since launcher and plugin write from different processes. */
export async function recordContext(session: AgentSession, entry: ContextEntry): Promise<void> {
  await mkdir(contextsDir(session.dir), { recursive: true });
  await appendFile(contextFile(session), `${JSON.stringify(entry)}\n`);
}

/** The session's launches in file order; lines before any launch are skipped. */
export async function readAgentContexts(session: AgentSession): Promise<AgentContext[]> {
  const contexts: AgentContext[] = [];
  const answered = new Set<AgentContext>();
  for (const entry of await readJsonl<ContextEntry>(contextFile(session))) {
    if (entry.type === "launch") {
      contexts.push({ role: entry.role, at: entry.at, parts: [...entry.parts], cacheShare: null });
      continue;
    }
    const latest = contexts.at(-1);
    if (latest === undefined) continue;
    if (entry.type === "parts") latest.parts.push(...entry.parts);
    else if (!answered.has(latest)) {
      latest.cacheShare = entry.cacheShare;
      answered.add(latest);
    }
  }
  return contexts;
}

/** The launches of every session recorded in `dir`, ordered by `at`; [] without records. */
export async function readDirContexts(dir: string): Promise<AgentContext[]> {
  const files = await readdir(contextsDir(dir)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const sessionIds = files.filter((file) => file.endsWith(".jsonl")).map((file) => file.slice(0, -".jsonl".length));
  const perSession = await Promise.all(sessionIds.map((id) => readAgentContexts({ dir, id })));
  return perSession.flat().sort((left, right) => left.at.localeCompare(right.at));
}
